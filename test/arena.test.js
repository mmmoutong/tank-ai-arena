import test from 'node:test'
import assert from 'node:assert/strict'
import { createGame, pack, step, maze, score, schedule, snapshot } from '../src/engine.js'
import { Match, loadVM, Bot, config } from '../src/runtime.js'
import { samples } from '../src/demo.js'
import { replay } from '../src/replay.js'
import { newRun, runJobs, stats } from '../src/db.js'
import { maxEntrants } from '../src/roster.js'
const vm = await loadVM()
const still = pack(0, 0, false),
  shoot = pack(0, 0, true)
const job = { seed: 30, slots: [0, 1], duel: true }
function open(
  walls = [],
  spawn = [
    { x: 100, y: 100, angle: 0 },
    { x: 300, y: 100, angle: Math.PI },
  ],
) {
  return createGame(
    { ...job, duel: spawn.length === 2, slots: spawn.map((_, i) => i) },
    { walls, spawn },
  )
}
function advance(g, n = 1) {
  for (let i = 0; i < n; i++)
    step(
      g,
      g.tanks.map(() => still),
    )
}
const idle = 'function update(){return {move:0,turn:0,fire:false}}'
test('同一个种子布局可重现，每张地图的全部格子连通，出生点不重叠', () => {
  for (let seed = 1; seed <= 80; seed++) {
    const { walls, spawn } = maze(seed, 8)
    assert.deepEqual(maze(seed, 8), { walls, spawn })
    assert.equal(new Set(spawn.map((p) => p.x + ',' + p.y)).size, 8)
    const blocked = new Set()
    for (const [x, y, x2] of walls.slice(0, -4)) {
      const i = x / 60 + (y / 60) * 16,
        j = i - (x === x2 ? 1 : 16)
      blocked.add(i + '-' + j)
      blocked.add(j + '-' + i)
    }
    const seen = new Set([0])
    for (const i of seen)
      for (const j of [i + 1, i - 1, i - 16, i + 16])
        if (j >= 0 && j < 144 && Math.abs((i % 16) - (j % 16)) < 2 && !blocked.has(i + '-' + j))
          seen.add(j)
    assert.equal(seen.size, 144)
  }
})
test('混战每局换图，单挑每对交手次数相同且不复用地图', () => {
  for (let n = 2; n <= maxEntrants; n++) {
    for (const mode of ['watch', 'cup', 'duel']) {
      const jobs = schedule(mode, n, 3, 42)
      const count = mode === 'duel' ? n * (n - 1) / 2 : 1
      assert.equal(jobs.length, 3 * count)
      assert.equal(new Set(jobs.map((j) => j.seed)).size, jobs.length)
      assert.deepEqual(jobs, schedule(mode, n, 3, 42))
      assert.notDeepEqual(jobs, schedule(mode, n, 3, 43))
      for (let i = 0; i < jobs.length; i += count) {
        const pairs = jobs.slice(i, i + count).map((j) => [...j.slots].sort().join())
        assert.equal(new Set(pairs).size, count)
      }
    }
  }
})
test('十车随机开局使用不同迷宫，出生格不重叠，朝向随机且可以复现', () => {
  const run = newRun('cup', Array.from({ length: 10 }), 100, 42)
  const jobs = runJobs(run)
  assert.equal(run.total, 100)
  assert.deepEqual(jobs, runJobs(JSON.parse(JSON.stringify(run))))
  const layouts = new Set()
  for (const job of jobs) {
    const { walls, tanks } = createGame(job)
    layouts.add(JSON.stringify(walls.slice().sort()))
    assert.equal(new Set(tanks.map((t) => t.x + ',' + t.y)).size, 10)
    assert.ok(tanks.some((t) => t.angle !== Math.atan2(270 - t.y, 480 - t.x)))
    assert.deepEqual(tanks, createGame(job).tanks)
  }
  assert.equal(layouts.size, 100)
})
test('旧版赛事仍能按原来的出生点轮换和朝向续跑', () => {
  for (let n = 2; n <= maxEntrants; n++) {
    const old = { entries: Array.from({ length: n }), maps: 3, seed: 42 }
    const jobs = runJobs({ ...old, mode: 'cup' }),
      duels = runJobs({ ...old, mode: 'duel' })
    assert.deepEqual(jobs, schedule('cup', n, 3, 42, 1))
    assert.equal(jobs[0].seed, 42)
    for (const t of createGame(jobs[0]).tanks)
      assert.equal(t.angle, Math.atan2(270 - t.y, 480 - t.x))
    assert.equal(jobs.length, n * 3)
    assert.equal(duels.length, 3 * n * (n - 1))
    for (let i = 0; i < n; i++)
      for (let m = 0; m < 3; m++)
        assert.equal(new Set(jobs.filter((j) => j.map === m).map((j) => j.slots[i])).size, n)
    for (let i = 0; i < duels.length; i += 2)
      assert.deepEqual(duels[i].slots, duels[i + 1].slots.slice().reverse())
    assert.equal(new Set(duels.map((j) => j.slots.join() + '-' + j.seed)).size, duels.length)
  }
})
test('车炮一体和移动边界', () => {
  const g = open([[150, 0, 150, 200]])
  for (let i = 0; i < 120; i++) step(g, [pack(1, 0, false), still])
  assert.equal(g.tanks[0].x, 134)
  for (let i = 0; i < 5; i++) step(g, [pack(-1, 0, false), still])
  step(g, [pack(-1, 1, true), still])
  assert.ok(g.tanks[0].x < 134)
  assert.ok(Math.abs(g.tanks[0].angle - 0.06) < 1e-10)
  assert.ok(g.bullets[0].vy > 0)
})
test('炮弹反射且可自伤，紧贴墙面也不得穿墙', () => {
  for (const x of [116, 160]) {
    const g = open([[x, 0, x, 200]])
    step(g, [shoot, still])
    advance(g, 40)
    assert.equal(g.events[0].by, 0)
    assert.equal(g.events[0].target, 0)
    assert.equal(g.events[0].bounces, 1)
    assert.equal(g.result[0].id, 1)
  }
})
test('炮弹互相穿过，同步阵亡得平局', () => {
  const g = open()
  step(g, [shoot, shoot])
  advance(g, 60)
  assert.equal(g.events.length, 2)
  assert.equal(g.events[0].tick, g.events[1].tick)
  assert.deepEqual(
    g.result.map((t) => t.points),
    [0.5, 0.5],
  )
})
test('只剩一车立即判胜，不等待余弹', () => {
  const g = open()
  step(g, [shoot, still])
  advance(g, 2)
  step(g, [still, shoot])
  advance(g, 80)
  assert.equal(g.result[0].id, 0)
  assert.equal(g.bullets.length, 1)
  const tick = g.tick
  advance(g, 40)
  assert.equal(g.tick, tick)
})
test('冷却 18 步，最多 5 发，600 步到期归还额度', () => {
  const g = open()
  g.tanks[0].angle = 1.5
  for (let i = 0; i < 100; i++) {
    step(g, [shoot, still])
    assert.equal(g.bullets.length, Math.min(5, Math.floor(i / 18) + 1))
  }
  advance(g, 499)
  assert.equal(g.tanks[0].ammo, 0)
  advance(g)
  assert.equal(g.tanks[0].ammo, 1)
})
test('旧版超时并列和中途并列积分守恒，2 人混战和单挑使用各自计分表', () => {
  const ts = [0, 0, 120, 120, 100, 90, 30, 20].map((death, id) => ({ death, id, kills: 0 }))
  const result = score(ts, 5400, false, false)
  assert.deepEqual(
    result.map((t) => t.points),
    [7.5, 7.5, 5.5, 5.5, 4, 3, 2, 1],
  )
  assert.equal(
    result.reduce((s, t) => s + t.points, 0),
    36,
  )
  const g = open()
  advance(g, 5400)
  assert.equal(g.tick, 5400)
  assert.equal(g.done, true)
  assert.equal(g.result[0].points, 0.5)
  assert.equal(score(g.tanks, g.tick, false, false)[0].points, 1.5)
  assert.deepEqual(stats(samples.slice(0, 2), [g.result]).pairs[1][0], [0, 1, 0])
})
test('局内记忆独立，每步 60 Hz，同步快照不会被策略改写', () => {
  const entries = samples.map(() => ({
    code: `let calls=0
    function update(s){
      if(s.tick!==calls++||s.tanks[0].x===-1||typeof fetch!=='undefined'||typeof Date!=='undefined'||typeof process!=='undefined'||typeof document!=='undefined')throw Error()
      s.tanks[0].x=-1;return {move:0,turn:0,fire:false}
    }`,
  }))
  for (let k = 0; k < 2; k++) {
    const m = new Match(vm, schedule('cup', 8, 1, 24, 3)[0], entries)
    for (let i = 0; i < 60; i++) m.advance()
    assert.deepEqual(m.errors, [])
    assert.equal(m.record().log.length, 480)
    assert.ok(m.g.tanks[0].x > 0)
    m.close()
  }
})
test('解析失败可读，缺少 update 拒绝，异常和死循环连续三次出局', () => {
  const g = createGame(job)
  for (const s of ['function update(', 'const x=42'])
    assert.throws(() => new Bot(vm, s, config(g, g.tanks[0])), /SyntaxError|update/)
  for (const code of [
    'function update(){while(true){}}',
    'function update(){return 2}',
    'function update(){throw Error("bad")}',
  ]) {
    const m = new Match(vm, job, [{ code }, { code: idle }])
    m.advance()
    m.advance()
    assert.equal(m.g.done, false)
    m.advance()
    assert.equal(m.g.result[0].id, 1)
    assert.equal(m.errors.length, 3)
    assert.deepEqual(replay(m.record())(3).result, m.g.result)
    m.close()
  }
})
test('合法指令重置连续错误次数', () => {
  const m = new Match(vm, job, [
    { code: 'function update(s){if(s.tick%3!==2)throw Error();return {move:0,turn:0,fire:false}}' },
    { code: idle },
  ])
  for (let i = 0; i < 10; i++) m.advance()
  assert.equal(m.g.tanks[0].alive, true)
  m.close()
})
test('策略复赛、回放、向后跳转结果一致', () => {
  const run = () => {
    const m = new Match(vm, schedule('cup', 8, 1, 6825, 3)[0], samples)
    while (!m.g.done) m.advance()
    const r = m.record()
    m.close()
    return r
  }
  const a = run(),
    b = run()
  assert.deepEqual(a, b)
  const get = replay(a),
    end = get(a.ticks)
  assert.deepEqual(end.events, a.events)
  assert.deepEqual(end.result, a.result)
  assert.equal(get(0).tick, 0)
  assert.deepEqual(snapshot(get(a.ticks)), snapshot(end))
})
