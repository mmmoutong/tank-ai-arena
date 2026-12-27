import test from 'node:test'
import assert from 'node:assert/strict'
import { createGame, pack, schedule, step, snapshot, arenaRules as R } from '../src/engine.js'
import { clearPath, cellOf, distance2, routes, updateZone, outside } from '../src/zone.js'
import { collect, updateItems } from '../src/items.js'
import { arenaScore } from '../src/scoring.js'
import { stats } from '../src/stats.js'
const tank = (x, y, angle = 0) => ({ x, y, angle })
const open = (spawn = [tank(100, 90), tank(300, 90, Math.PI)], walls = [], duel = spawn.length === 2) => {
  const job = { version: 4, mode: duel ? 'duel' : 'cup', duel, slots: spawn.map((_, i) => i), seed: 548 }
  return createGame(job, { spawn, walls })
}
function advance(g, n, actions = g.tanks.map(() => 4)) {
  for (let i = 0; i < n; i++) step(g, actions)
}
function bullet(g, x, y, extra = {}) {
  const p = {
    id: g.nextBullet++,
    x,
    y,
    vx: 240,
    vy: 0,
    ttl: 600,
    owner: 0,
    bounces: 0,
    remaining: 5,
    super: false,
    ...extra,
  }
  g.bullets.push(p)
  g.tanks[p.owner].ammo--
  return p
}
test('900 张不同人数的地图满足间距、通视、迷宫与安全区转移限制', () => {
  for (let n = 2; n <= 10; n++)
    for (const job of schedule('cup', n, 100, 9100 + n)) {
      const g = createGame(job)
      for (const [i, a] of g.tanks.entries()) {
        const { dist, queue } = routes(g.edges, cellOf(a))
        assert.equal(queue.length, 144)
        for (const b of g.tanks.slice(i + 1)) {
          assert.ok(distance2(a, b) >= R.minSpawnDistance ** 2)
          assert.ok(dist[cellOf(b)] >= R.minSpawnSteps)
          assert.ok(distance2(a, b) >= R.minSightDistance ** 2 || !clearPath(a, b, g.walls, 6))
        }
      }
      for (let j = 1; j < 6; j++) {
        const current = new Set(g.stages[j - 1]),
          next = g.stages[j]
        const q = [next[0]],
          seen = new Set(q),
          safe = new Set(next)
        for (const v of q)
          for (const u of g.edges[v])
            if (safe.has(u) && !seen.has(u)) {
              seen.add(u)
              q.push(u)
            }
        assert.equal(seen.size, next.length)
        for (let k = 0; k < 7; k++)
          for (const u of [...seen]) for (const v of g.edges[u]) if (current.has(v)) seen.add(v)
        assert.equal(current.size, seen.size)
      }
    }
})
test('36 种动作。第 59 步禁射，第 60 步倒车同时转向射击，按新车头方向出膛', () => {
  const set = new Set()
  for (const m of [-1, 0, 1])
    for (const t of [-1, 0, 1])
      for (const f of [true, false]) for (const u of [true, false]) set.add(pack(m, t, f, u))
  assert.deepEqual(
    [...set].sort((a, b) => a - b),
    Array.from({ length: 36 }, (_, i) => i),
  )
  const g = open(),
    a = g.tanks[0]
  advance(g, 60, [13, 4])
  assert.equal(g.nextBullet, 0)
  assert.equal(a.ammo, 5)
  assert.equal(a.cooldown, 0)
  step(g, [pack(-1, 1, true), 4])
  assert.ok(a.x < 100)
  assert.ok(Math.abs(a.angle - 0.06) < 1e-10)
  assert.ok(Math.abs(g.bullets[0].vy - 240 * Math.sin(0.06)) < 1e-8)
  assert.equal(g.bullets[0].vx > 0, true)
  assert.equal(snapshot(g).tanks[0].cooldown, 17)
})
test('单挑互射或同时异常都是 50，单边异常 100∶0', () => {
  const g = open()
  g.tick = 60
  step(g, [13, 13])
  advance(g, 60)
  assert.deepEqual(
    g.result.map((t) => [t.points, t.kills]),
    [
      [50, 1],
      [50, 1],
    ],
  )
  const h = open()
  step(h, [255, 255])
  assert.deepEqual(
    h.result.map((t) => t.points),
    [50, 50],
  )
  assert.deepEqual(stats([{}, {}], [h.result], 4).pairs[0][1], [0, 1, 0])
  const j = open()
  step(j, [4, 255])
  assert.deepEqual(
    j.result.map((t) => t.points),
    [100, 0],
  )
})
test('最后一次反弹后仍可命中、自伤，下一面墙销毁并归还弹药', () => {
  for (const max of [5, 10])
    for (const target of [0, 1, null]) {
      const spawn = [tank(90, 220), tank(300, 330)]
      if (target !== null) spawn[target] = tank(85, 90)
      const g = open(spawn, [
        [120, 60, 120, 120],
        [60, 60, 60, 120],
      ])
      const p = bullet(g, 112, 90, { super: max === 10, remaining: 1, bounces: max - 1 })
      advance(g, 1)
      assert.equal(p.remaining, 0)
      assert.equal(p.bounces, max)
      assert.equal(g.bullets.length, 1)
      advance(g, 14)
      assert.equal(g.bullets.length, 0)
      assert.equal(g.tanks[0].ammo, 5)
      assert.equal(g.events[0]?.target, target ?? undefined)
      assert.equal(g.tanks[0].kills, target === 1 ? 1 : 0)
    }
})
test('预告与落点一致，缩圈与空投同一步，闭圈不再投放', () => {
  const g = open()
  for (let tick = 0; tick <= R.closeTick; tick++) {
    g.tick = tick
    updateZone(g)
    updateItems(g)
    if (tick === 780) {
      assert.equal(g.drop.readyTick, 900)
      assert.ok(g.zone.nextCells.includes(cellOf(g.drop)))
    }
    if (g.drop) g.preview = g.drop
    if (tick % 300 === 0 && tick > 0 && tick < R.closeTick) assert.equal(g.pickups.at(-1), g.preview)
    if (tick >= 3780) assert.equal(g.drop, null)
  }
  assert.deepEqual(
    g.timeline.filter((e) => e.tick === 900).map((e) => e.type),
    ['zone', 'drop'],
  )
  assert.deepEqual(g.pickups, [])
})
test('回圈重置，边界算安全，差一步、闭圈原计时和双方同时淘汰', () => {
  const g = open()
  g.safe = new Set([18, 21])
  const a = g.tanks[0]
  a.x = 120
  assert.equal(outside(g, a), false)
  a.x = 100
  advance(g, 119)
  assert.equal(a.outsideTicks, 119)
  a.x = 120
  advance(g, 1)
  assert.equal(a.outsideTicks, 0)
  a.x = 100
  advance(g, 120)
  assert.equal(g.events[0].cause, 'outside')
  assert.equal(g.result[0].kills, 0)
  for (const prior of [0, 1, 90]) {
    const j = open()
    j.tick = 3900
    updateZone(j)
    j.tanks[0].outsideTicks = prior
    advance(j, 120)
    assert.equal(j.tick, 4020 - prior)
    assert.deepEqual(
      j.result.map((t) => t.points),
      prior ? [100, 0] : [50, 50],
    )
  }
})
test('单槽拾取不替换，同距不抢，按距离分配且不受数组顺序影响', () => {
  for (const flip of [true, false]) {
    const g = open([tank(75, 90), tank(105, 90)])
    const [a, b] = g.tanks
    if (flip) g.tanks.reverse()
    g.pickups = [{ type: 'rapid', x: 90, y: 90, expireTick: 300 }]
    collect(g)
    assert.equal(g.pickups.length, 1)
    a.x = 77
    a.item = 'mine'
    step(
      g,
      [22, 22].map((n, i) => (g.tanks[i] === b ? n : 4)),
    )
    assert.equal(a.item, 'mine')
    assert.equal(b.item, 'rapid')
    assert.equal(b.rapidUntil, 0)
    step(g, [22, 22])
    assert.equal(b.rapidUntil, 241)
  }
})
test('极速装填 7 步间隔，不突破弹量。强化仅消耗于成功发射', () => {
  const g = open(),
    a = g.tanks[0]
  a.item = 'rapid'
  g.tick = 60
  advance(g, 35, [31, 4])
  assert.equal(a.rapidUntil, 300)
  assert.equal(g.nextBullet, 5)
  assert.equal(a.ammo, 0)
  advance(g, 1, [13, 4])
  assert.equal(g.nextBullet, 5)
  const j = open(),
    b = j.tanks[0]
  b.item = 'super'
  b.cooldown = 2
  j.tick = 60
  step(j, [31, 4])
  assert.ok(b.superReady)
  advance(j, 20, [13, 4])
  assert.deepEqual(
    j.bullets.map((p) => [p.super, p.remaining]),
    [
      [true, 10],
      [false, 5],
    ],
  )
  assert.equal(b.superReady, false)
})
test('地雷延迟引爆、遮挡、自伤、射击清雷及布设者阵亡后仍记击杀', () => {
  const g = open([tank(90, 90), tank(130, 90), tank(100, 121)], [[60, 120, 120, 120]])
  g.tanks[0].item = 'mine'
  step(g, [22, 4, 4])
  g.tanks[1].x = 115
  advance(g, 59)
  assert.equal(g.mines[0].explodeTick, null)
  advance(g, 1)
  assert.equal(g.mines[0].explodeTick, 96)
  advance(g, 35)
  assert.equal(g.events.length, 0)
  advance(g, 1)
  assert.deepEqual(
    g.events.map((e) => e.target),
    [0, 1],
  )
  assert.equal(g.tanks[0].kills, 1)
  assert.equal(g.timeline.find((e) => e.type === 'blast').tick, 97)
  const h = open([tank(90, 90), tank(123, 90), tank(300, 90)])
  h.tanks[0].item = 'mine'
  step(h, [22, 4, 4])
  step(h, [255, 4, 4])
  bullet(h, 77, 90, { owner: 2 })
  advance(h, 1)
  assert.equal(h.events[1].cause, 'mine')
  assert.equal(h.tanks[0].kills, 1)
})
test('十车进攻计分、击杀与压制封顶，胜者不一定积分第一', () => {
  const tanks = Array.from({ length: 10 }, (_, id) => ({
    id,
    death: id ? 100 - id : 0,
    kills: 0,
    pressures: 0,
  }))
  Object.assign(tanks[0], { kills: 1 })
  Object.assign(tanks[2], { kills: 3, pressures: 2 })
  const rows = arenaScore(tanks, 100, false)
  assert.equal(rows[0].points, 45)
  assert.equal(rows[2].points.toFixed(2), '51.67')
  for (const k of [4, 5, 6]) {
    Object.assign(tanks[0], { kills: k, pressures: 5 })
    const r = arenaScore(tanks, 100, false)[0]
    assert.equal(r.combat, Math.min(5, k) * 10)
    assert.equal(r.kills, k)
    assert.equal(r.points, k === 4 ? 90 : 100)
  }
})
test('压制只奖励射手，排除墙挡、重复、自弹、擦边、同弹后续命中', () => {
  for (const kind of ['ok', 'wall', 'self', 'miss', 'kill', 'repeat']) {
    const g = open(
      [tank(45, 200), tank(150, 90, Math.PI / 2), tank(220, 90)],
      kind === 'wall' ? [[120, 60, 120, 120]] : [],
    )
    const p = bullet(g, 55, kind === 'miss' ? 70 : 90, {
      ttl: kind === 'kill' ? 60 : 34,
      owner: kind === 'self' ? 1 : 0,
    })
    if (kind === 'repeat') bullet(g, 55, 90, { ttl: 35 })
    advance(g, 1)
    advance(g, 42, [4, 5, 4])
    assert.equal(g.tanks[0].pressures, ['ok', 'repeat'].includes(kind) ? 1 : 0, kind)
    assert.equal(g.tanks[1].pressures, 0)
    if (kind === 'kill') assert.equal(g.tanks[0].kills, 1)
    if (kind === 'ok') assert.equal(g.timeline.find((e) => e.type === 'pressure').bullet, p.id)
  }
})
