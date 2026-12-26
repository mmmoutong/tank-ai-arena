import { performance } from 'node:perf_hooks'
import { loadVM, Match } from './src/runtime.js'
import { schedule } from './src/engine.js'
import { samples } from './src/demo.js'
import { replay } from './src/replay.js'
import assert from 'node:assert/strict'
const mod = await loadVM()
for (const mode of ['cup', 'duel']) {
  const jobs = schedule(mode, 8, 3, 6825),
    start = performance.now()
  let ticks = 0,
    calls = 0,
    storage = 0,
    errors = 0
  const roundtimes = []
  for (const job of jobs) {
    const match = new Match(mod, job, samples)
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
}
