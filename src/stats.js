import { scheduleVersion, usesBalancedScoring } from './engine.js'
export function stats(entries, results, version = scheduleVersion) {
  const table = entries.map((e) => ({
    ...e,
    points: 0,
    wins: 0,
    kills: 0,
    ticks: 0,
    played: 0,
    forfeits: 0,
    pressures: 0,
  }))
  const pairs = table.map(() => table.map(() => [0, 0, 0]))
  for (const result of results) {
    if (!result) continue
    for (const a of result) {
      const row = table[a.id]
      row.points += a.points
      row.kills += a.kills
      row.pressures += a.pressures ?? 0
      row.ticks += a.ticks
      row.played++
      if (a.win) row.wins++
      if (a.forfeit) row.forfeits++
      if (result.length === 2) {
        const b = result.find((r) => r !== a)
        pairs[a.id][b.id][a.win ? 0 : (version < 4 && a.forfeit) || b.win ? 2 : 1]++
      }
    }
  }
  // Keep full precision until the last step. Equal displayed scores share a rank.
  for (const row of table) {
    row.average = row.played ? Number((row.points / row.played).toFixed(2)) : null
    row.score = usesBalancedScoring(version) ? row.average : row.points
  }
  table.sort((a, b) => (b.score ?? -1) - (a.score ?? -1))
  for (const [index, row] of table.entries()) {
    row.rank =
      row.score === null
        ? null
        : row.score === table[index - 1]?.score
          ? table[index - 1].rank
          : index + 1
  }
  return { table, pairs }
}
