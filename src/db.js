import { openDB } from 'idb'
import { schedule, scheduleVersion } from './engine.js'
import { migrateRoster, retiredEntries } from './roster.js'
const db =
  typeof indexedDB === 'undefined'
    ? null
    : openDB('arena-local', 1, {
        upgrade(d) {
          for (const name of ['bots', 'runs', 'rounds']) d.createObjectStore(name)
        },
      })
export async function bots(defaults) {
  const database = await db
  const key = 'installed:arena-v4'
  const existing = await database.get('bots', 1)
  if (await database.get('bots', key)) return (await database.get('bots', 1)) ?? defaults
  const retired = await retiredEntries(existing ?? [])
  const tx = database.transaction('bots', 'readwrite')
  const store = tx.store
  const list = await store.get(1)
  if (await store.get(key)) return list ?? defaults
  const updated = migrateRoster(list ?? [], retired, defaults)
  await store.put(updated, 1)
  await store.put(true, key)
  await tx.done
  return updated
}
export async function saveBots(list) {
  await (await db).put('bots', list, 1)
}
export { stats } from './stats.js'
export function runJobs(run) {
  return schedule(run.mode, run.entries.length, run.maps, run.seed, run.scheduleVersion ?? 1)
}
export function newRun(mode, entries, maps, seed, version = scheduleVersion) {
  const jobs = schedule(mode, entries.length, maps, seed, version)
  return {
    id: crypto.randomUUID(),
    time: Date.now(),
    mode,
    entries,
    maps,
    seed,
    scheduleVersion: version,
    total: jobs.length,
    done: 0,
  }
}
export const listRuns = async () => (await (await db).getAll('runs')).sort((a, b) => b.time - a.time)
export const putRun = async (r) => (await db).put('runs', r, r.id)
export async function commit(run, index, record) {
  const tx = (await db).transaction(['runs', 'rounds'], 'readwrite')
  const a = tx.objectStore('runs'),
    b = tx.objectStore('rounds')
  const current = await a.get(run.id)
  if (!current) throw Error('该赛事已删除')
  if (!(await b.getKey([run.id, index]))) {
    await b.add(record, [run.id, index])
    current.done++
    await a.put(current, run.id)
  }
  await tx.done
  run.done = current.done
}
export const readRound = async (id, i) => (await db).get('rounds', [id, i])
const range = (id) => IDBKeyRange.bound([id, 0], [id, 1e8])
// Keep only what the standings and the round list need in memory.
// Full logs and timelines remain in IndexedDB for replay and export.
export function roundSummary({ result, job, ticks, errors }) {
  return { result, job, ticks, errorCount: errors.length }
}
export async function* recordBatches(id, end = 1e8) {
  const database = await db
  const size = 256
  let start = 0
  while (start < end) {
    const store = database.transaction('rounds').store
    const bounds = IDBKeyRange.bound([id, start], [id, end], false, true)
    const [keys, records] = await Promise.all([store.getAllKeys(bounds, size), store.getAll(bounds, size)])
    if (!keys.length) break
    yield { keys, records }
    start = keys.at(-1)[1] + 1
    if (keys.length < size) break
  }
}
export async function loadSummaries(id) {
  const out = []
  for await (const { keys, records } of recordBatches(id)) {
    records.forEach((r, i) => {
      out[keys[i][1]] = roundSummary(r)
    })
  }
  return out
}
export async function removeRun(id) {
  const tx = (await db).transaction(['rounds', 'runs'], 'readwrite')
  tx.objectStore('rounds').delete(range(id))
  tx.objectStore('runs').delete(id)
  await tx.done
}
