import { replayHeader, replayData } from './src/archive.js'
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs'
import { basename } from 'node:path'
import assert from 'node:assert/strict'
import { loadVM, Match } from './src/runtime.js'
import { schedule } from './src/engine.js'
import { exhibition } from './src/exhibition.js'
import { probe } from './src/probe.js'
import { restoreRecord } from './src/replay.js'

const out = (data) => console.log(JSON.stringify(data))
async function main() {
  const [file, ...flags] = process.argv.slice(2)
  const seed = Number(flags.find((f) => f.startsWith('--seed='))?.slice(7) ?? 6825)
  if (
    !file ||
    !file.endsWith('.js') ||
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 4294967295 ||
    flags.some((f) => !['--save', '--full'].includes(f) && !/^--seed=\d+$/.test(f))
  )
    throw Error('用法 node check.mjs strategy.js [--full] [--seed=6825] [--save]')
  const full = flags.includes('--full')
  const code = readFileSync(file, 'utf8')
  const name = basename(file, '.js').slice(0, 32) || 'strategy'
  const hero = { name, version: 'v5', color: exhibition[9].color, code }
  const vm = await loadVM()
  const diagnostic = probe(vm, code)
  out({ type: 'probe', scenarios: 6, ...diagnostic })
  if (diagnostic.warning) process.exitCode = 1
  const dir = flags.includes('--save') ? mkdtempSync('arena-' + seed + '-') : null
  const opponents = exhibition.slice(0, 9)
  for (const mode of ['cup', 'duel']) {
    const duel = mode === 'duel'
    const maps = full ? (duel ? 3 : 10) : 1
    const series = duel ? opponents.slice(0, full ? 9 : 1).map((e) => [hero, e]) : [[hero, ...opponents]]
    const totals = {
      rounds: 0,
      wins: 0,
      points: 0,
      kills: 0,
      pressures: 0,
      errors: 0,
      selfHits: 0,
      outside: 0,
    }
    for (const [index, entries] of series.entries()) {
      const key = (seed + (duel ? (index + 1) * 1009 : 0)) >>> 0
      const records = []
      for (const job of schedule(mode, entries.length, maps, key, 4, 5)) {
        const match = new Match(vm, job, entries, true)
        let r
        try {
          while (!match.g.done) match.advance()
          r = match.record()
        } finally {
          match.close()
        }
        const row = r.result.find((t) => t.id === 0)
        const encoded = replayData(r)
        const replay = restoreRecord(job, encoded)
        assert.deepEqual(replay.result, r.result)
        assert.deepEqual(replay.timeline, r.timeline)
        records.push(encoded)
        const counts = {
          rounds: 1,
          wins: Number(row.win),
          points: row.points,
          kills: row.kills,
          pressures: row.pressures,
          errors: r.errors.length,
          selfHits: r.events.filter((e) => e.by === 0 && e.target === 0).length,
          outside: r.events.filter((e) => e.target === 0 && e.cause === 'outside').length,
        }
        for (const k of Object.keys(totals)) totals[k] += counts[k]
        if (r.errors.length) process.exitCode = 1
        out({
          type: 'match',
          mode,
          seed: job.seed,
          opponent: duel ? entries[1].name : undefined,
          ticks: r.ticks,
          rank: row.rank,
          firstError: r.errors[0],
          ...counts,
        })
      }
      if (dir)
        writeFileSync(
          dir + '/' + mode + '-' + index + '.arena.json',
          JSON.stringify({
            ...(await replayHeader({ scheduleVersion: 4, physics: 5, entries, maps, mode, seed: key })),
            records,
          }),
        )
    }
    out({
      type: 'summary',
      mode,
      seed,
      ...totals,
      average: +(totals.points / totals.rounds).toFixed(2),
      winRate: +(totals.wins / totals.rounds).toFixed(4),
      dir,
    })
  }
}
main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
