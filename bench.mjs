import { performance } from 'node:perf_hooks'
import { loadVM, Match } from './src/runtime.js'
import { schedule } from './src/engine.js'
import { samples } from './src/demo.js'
import { replay } from './src/replay.js'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { roster } from './src/roster.js'
import { stats } from './src/db.js'

const astra = process.argv.includes('--astra')
const entries = astra
  ? roster(readFileSync(new URL('./strategies/6.3astra.js', import.meta.url), 'utf8'))
  : samples
const maps = astra ? 10 : 3
const seed = astra ? 635517 : 6825
const mod = await loadVM()
for (const mode of ['cup', 'duel']) {
  const jobs = schedule(mode, entries.length, maps, seed),
    start = performance.now()
  let ticks = 0,
    calls = 0,
    storage = 0,
    errors = 0
  const roundtimes = [],
    records = [],
    results = []
  let ricochets = 0,
    selfHits = 0
  for (const job of jobs) {
    const match = new Match(mod, job, entries, true)
    while (!match.g.done) {
      calls += match.g.tanks.filter((t) => t.alive).length
      match.advance()
    }
    const r = match.record()
    match.close()
    assert.equal(
      r.result.reduce((s, t) => s + t.points, 0),
      job.duel ? 1 : 36,
    )
    assert.deepEqual(replay(r)(r.ticks).result, r.result)
    if (astra) {
      records.push({ log: Buffer.from(r.log).toString('base64'), errors: r.errors })
      results.push(r.result)
      ricochets += r.events.filter((e) => e.by === 0 && e.target !== 0 && e.bounces > 0).length
      selfHits += r.events.filter((e) => e.by === 0 && e.target === 0).length
    }
    ticks += r.ticks
    errors += r.errors.length
    roundtimes.push(r.ticks)
    storage += r.log.length + JSON.stringify({ ...r, log: null }).length
  }
  const seconds = (performance.now() - start) / 1000
  console.log({
    mode,
    rounds: jobs.length,
    ticks,
    calls,
    seconds,
    bytes: storage,
    errors,
    simSpeed: ticks / 60 / seconds,
    maxRSSKiB: process.resourceUsage().maxRSS,
    fullLength: roundtimes.filter((t) => t === 5400).length,
  })
  assert.equal(errors, 0)
  if (astra) {
    const { table, pairs } = stats(entries, results)
    const file = 'output/astra/' + mode + '-' + seed + '.arena.json'
    mkdirSync('output/astra', { recursive: true })
    writeFileSync(file, JSON.stringify({ kind: 'run', version: 1, entries, maps, mode, seed, records }))
    console.table(
      table.map(({ name, version, points, wins, kills, played }) => ({
        name,
        version,
        points,
        wins,
        kills,
        played,
      })),
    )
    console.log({ file, ricochets, selfHits })
    if (mode === 'duel')
      console.log(
        '6.3astra W/D/L',
        pairs[0].reduce((tot, row) => row.map((n, i) => n + tot[i]), [0, 0, 0]),
      )
  }
}
