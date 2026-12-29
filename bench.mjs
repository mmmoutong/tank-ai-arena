import { replayHeader, replayData } from './src/archive.js'
import { performance } from 'node:perf_hooks'
import { loadVM, Match } from './src/runtime.js'
import { schedule, scheduleVersion } from './src/engine.js'
import { exhibition } from './src/exhibition.js'
import { replay } from './src/replay.js'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { roster } from './src/roster.js'
import { stats } from './src/db.js'

const astra = process.argv.includes('--astra')
const entries = astra
  ? roster(readFileSync(new URL('./strategies/6.3astra.js', import.meta.url), 'utf8'))
  : exhibition
const version = astra ? 3 : scheduleVersion
const maps = astra ? 10 : 3
const seed = astra ? 635517 : 6825
const mod = await loadVM()
for (const mode of ['cup', 'duel']) {
  const rounds = !astra && mode === 'cup' ? 30 : maps
  const jobs = schedule(mode, entries.length, rounds, seed, version, astra ? 3 : 5),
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
  const metrics = []
  for (const job of jobs) {
    const match = new Match(mod, job, entries, true)
    const contested = new Set()
    while (!match.g.done) {
      if (!astra)
        for (const p of match.g.pickups) {
          if (
            match.g.tanks.filter((t) => t.alive && (t.x - p.x) ** 2 + (t.y - p.y) ** 2 <= 120 ** 2).length >=
            2
          )
            contested.add(p.id)
        }
      calls += match.g.tanks.filter((t) => t.alive).length
      match.advance()
    }
    const r = match.record()
    match.close()
    assert.ok(r.result.every((t) => t.points >= 0 && t.points <= 100))
    if (job.duel)
      assert.equal(
        r.result.reduce((s, t) => s + t.points, 0),
        100,
      )
    else {
      const placement = r.result.reduce((s, t) => s + t.placement, 0)
      assert.ok(Math.abs(placement - (astra ? 30 : 7.5) * entries.length) < 1e-8)
      for (const t of r.result) assert.equal(t.points, t.placement + t.combat + (t.pressure ?? 0) + t.victory)
    }
    assert.deepEqual(replay(r)(r.ticks).result, r.result)
    if (!astra) {
      const timeline = r.timeline
      assert.deepEqual(replay(r)(r.ticks).timeline, timeline)
      const fights = timeline
        .filter(
          (e) =>
            e.type === 'pressure' ||
            (e.type === 'death' && ['bullet', 'mine'].includes(e.cause) && e.by !== e.target),
        )
        .map((e) => e.tick)
      const at = [0, ...fights, r.ticks]
      const count = (type) => timeline.filter((e) => e.type === type).length
      metrics.push({
        first: fights[0] ?? null,
        gap: Math.max(...at.slice(1).map((t, i) => t - at[i])),
        contested: contested.size,
        early: r.events.filter((e) => e.tick <= 120).length,
        drops: count('drop'),
        pickups: count('pickup'),
        uses: count('use'),
        pressure: count('pressure'),
        outside: r.events.filter((e) => e.cause === 'outside').length,
        draw: !r.result[0].win,
      })
    }
    records.push(replayData(r))
    if (astra) {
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
    fullLength: roundtimes.filter((t) => t === (astra ? 5400 : 4020)).length,
  })
  assert.equal(errors, 0)
  if (!astra) {
    const sum = (k) => metrics.reduce((a, b) => a + b[k], 0)
    const summary = {
      firstSeconds: sum('first') / 60 / metrics.filter((m) => m.first).length,
      longestGap: Math.max(...metrics.map((m) => m.gap)) / 60,
      contested: sum('contested'),
      early: sum('early'),
      drops: sum('drops'),
      pickups: sum('pickups'),
      uses: sum('uses'),
      pressure: sum('pressure'),
      outside: sum('outside'),
      draws: sum('draw'),
    }
    console.log(summary)
    mkdirSync('output/v5', { recursive: true })
    writeFileSync(
      'output/v5/' + mode + '.arena.json',
      JSON.stringify({
        ...(await replayHeader({ scheduleVersion: version, physics: 5, entries, maps: rounds, mode, seed })),
        records,
      }),
    )
    writeFileSync(
      'output/v5/' + mode + '.metrics.json',
      JSON.stringify({ summary, metrics, roundtimes }, null, 2),
    )
  }
  if (astra) {
    const { table, pairs } = stats(entries, results, version)
    const file = 'output/astra/' + mode + '-' + seed + '.arena.json'
    mkdirSync('output/astra', { recursive: true })
    writeFileSync(
      file,
      JSON.stringify({
        ...(await replayHeader({ scheduleVersion: version, entries, maps, mode, seed })),
        records,
      }),
    )
    console.table(
      table.map(({ name, version, average, wins, kills, played }) => ({
        name,
        version,
        average,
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
