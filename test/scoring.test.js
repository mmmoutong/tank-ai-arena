import test from 'node:test'
import assert from 'node:assert/strict'
import { createGame, schedule, score, step } from '../src/engine.js'
import { stats } from '../src/db.js'
import { replay } from '../src/replay.js'

const tank = (id, death, kills = 0, forfeit = false) => ({ id, death, kills, forfeit })

test('混战击杀奖励封顶，第三名两杀高于第二名零杀，独胜仍居首', () => {
  for (let n = 2; n <= 10; n++) {
    const tanks = Array.from({ length: n }, (_, id) => tank(id, id ? n - id : 0))
    tanks[1].kills = n - 1
    const result = score(tanks, 100, false)
    assert.equal(result[0].points, 80)
    assert.ok(result[1].points < 80)
    assert.equal(result.at(-1).placement, 0)
  }
  const tanks = Array.from({ length: 10 }, (_, id) => tank(id, id ? 10 - id : 0))
  tanks[2].kills = 2
  const result = score(tanks, 100, false)
  assert.equal(result[1].points.toFixed(2), '53.33')
  assert.equal(result[2].points.toFixed(2), '66.67')
  tanks[2].kills = 5
  assert.equal(score(tanks, 100, false)[2].points, result[2].points)
  tanks[0].kills = 2
  assert.equal(score(tanks, 100, false)[0].points, 100)
})

test('超时和同时阵亡均分名次分，击杀独立结算，交换输入顺序不改变得分', () => {
  const tanks = [tank(0, 0), tank(1, 0, 1), tank(2, 300), tank(3, 300)]
  const result = score(tanks, 5400, false)
  assert.deepEqual(
    result.map((r) => r.points),
    [50, 60, 10, 10],
  )
  assert.ok(result.every((r) => !r.win && r.victory === 0))
  const reversed = score(tanks.reverse(), 5400, false).sort((a, b) => a.id - b.id)
  assert.deepEqual(reversed, result)
})

test('混战异常按当时出局保留得分，单挑双异常双方记负，普通平局各得50分', () => {
  const rows = score([tank(0, 0), tank(1, 50, 1, true), tank(2, 20)], 50, false)
  assert.equal(rows[1].points, 40)
  assert.equal(rows[1].forfeit, true)
  const g = createGame(schedule('duel', 2, 1, 77, 3)[0])
  step(g, [255, 255])
  assert.ok(g.result.every((t) => t.points === 0 && t.forfeit && !t.win))
  const { table, pairs } = stats([{}, {}], [g.result], 3)
  assert.ok(table.every((t) => t.forfeits === 1 && t.rank === 1))
  assert.deepEqual(pairs[0][1], [0, 0, 1])
  assert.deepEqual(pairs[1][0], [0, 0, 1])
  const duel = (a, b) => score([a, b], 60, true).map((t) => t.points)
  assert.deepEqual(duel(tank(0, 0), tank(1, 0)), [50, 50])
  assert.deepEqual(duel(tank(0, 0, 1), tank(1, 60)), [100, 0])
  assert.deepEqual(duel(tank(0, 60, 0, true), tank(1, 60)), [100, 0])
})

test('场均分排名不受出场次数影响，同分并列，未出场不排位', () => {
  const match = (a, b) => score([tank(a, 0), tank(b, 1)], 1, true)
  const entries = [0, 1, 2, 3, 4].map((id) => ({ id }))
  const results = [match(0, 2), match(1, 2), match(1, 2), match(3, 1)]
  const { table } = stats(entries, results)
  assert.deepEqual(
    table.map((r) => [r.id, r.rank, r.average]),
    [
      [0, 1, 100],
      [3, 1, 100],
      [1, 3, 66.67],
      [2, 4, 0],
      [4, null, null],
    ],
  )
  assert.equal(stats(entries, results, 2).table[0].id, 1)
})

test('旧赛程与旧版随机赛程的指令回放保留旧积分', () => {
  for (const version of [1, 2, 3]) {
    const [job] = schedule('cup', 3, 1, 664, version)
    const log = new Uint8Array([4, 255, 255])
    const g = replay({ version: 1, ticks: 1, log, job })(1)
    assert.deepEqual(
      g.result.map((t) => t.points),
      version === 3 ? [80, 15, 15] : [3, 1.5, 1.5],
    )
  }
})
