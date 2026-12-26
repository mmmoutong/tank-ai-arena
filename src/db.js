import { openDB } from 'idb'
import { schedule } from './engine.js'
import { installEntrant } from './roster.js'
const db =
  typeof indexedDB === 'undefined'
    ? null
    : openDB('arena-local', 1, {
        upgrade(d) {
          for (const name of ['bots', 'runs', 'rounds']) d.createObjectStore(name)
        },
      })
export async function bots(defaults) {
  const tx = (await db).transaction('bots', 'readwrite')
  const store = tx.store
  const list = await store.get(1)
  const key = 'installed:' + defaults[0].id
  if (await store.get(key)) return list ?? defaults
  const updated = list ? installEntrant(list, defaults[0]) : defaults
  await store.put(updated, 1)
  await store.put(true, key)
  await tx.done
  return updated
}
export async function saveBots(list) {
  await (await db).put('bots', list, 1)
}
export function stats(entries, results) {
  const table = entries.map((e, id) => ({ id, ...e, points: 0, wins: 0, kills: 0, ticks: 0, played: 0 }))
  const pairs = table.map(() => table.map(() => [0, 0, 0]))
  for (const result of results) {
    if (!result) continue
    for (const a of result) {
      const row = table[a.id]
      row.points += a.points
      row.kills += a.kills
      row.ticks += a.ticks
      row.played++
      if (a.win) row.wins++
      if (result.length === 2) {
        const b = result.find((r) => r !== a)
        pairs[a.id][b.id][a.rank === 1 ? 0 : a.rank === 2 ? 2 : 1]++
      }
    }
  }
  return { table: table.sort((a, b) => b.points - a.points), pairs }
}
export function newRun(mode, entries, maps, seed) {
  const jobs = schedule(mode, entries.length, maps, seed)
  return {
    id: crypto.randomUUID(),
    time: Date.now(),
    mode,
    entries,
    maps,
    seed,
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
export async function loadRecords(id) {
  const tx = (await db).transaction('rounds')
  const [keys, records] = await Promise.all([tx.store.getAllKeys(range(id)), tx.store.getAll(range(id))])
  let out = []
  records.forEach((r, i) => {
    out[keys[i][1]] = r
  })
  return out
}
export async function removeRun(id) {
  const tx = (await db).transaction(['rounds', 'runs'], 'readwrite')
  tx.objectStore('rounds').delete(range(id))
  tx.objectStore('runs').delete(id)
  await tx.done
}
