import test from 'node:test'
import assert from 'node:assert/strict'
import { createGame, step, snapshot, schedule } from '../src/engine.js'
import { Match, loadVM } from '../src/runtime.js'
import { restoreRecord } from '../src/replay.js'
import { replayHeader, replayData, parseRoster, bindRoster, fingerprint } from '../src/archive.js'

const walls = [
  [3, 3, 957, 3],
  [3, 537, 957, 537],
  [3, 3, 3, 537],
  [957, 3, 957, 537],
]
const tank = (x, y, angle = 0) => ({ x, y, angle })
function game(spawn, physics = 5, slots = spawn.map((_, i) => i)) {
  const duel = slots.length === 2
  return createGame(
    { mode: duel ? 'duel' : 'cup', version: 4, physics, duel, slots, seed: 1 },
    { walls, spawn },
  )
}
function legal(g) {
  for (const [i, a] of g.tanks.entries()) {
    assert.ok(a.x >= 19 - 1e-6 && a.y >= 19 - 1e-6 && a.x <= 941 + 1e-6 && a.y <= 521 + 1e-6)
    for (const b of g.tanks.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 26 - 1e-6)
  }
}
test('双车挤墙时保留沿墙移动，旧版保留原有回退', () => {
  for (const version of [4, 5]) {
    const g = game([tank(19, 210, Math.PI / 2), tank(45, 210, (3 * Math.PI) / 4)], version)
    for (let i = 0; i < 60; i++) {
      step(g, [5, 5])
      legal(g)
      if (i === 0 && version === 5) assert.equal(g.tanks[0].collision.blockedByTank, true)
    }
    if (version === 4) assert.equal(g.tanks[0].y, 210)
    else assert(g.tanks[0].y > 280)
  }
})
test('墙角多车挤压保持合法，正面受阻可立刻倒车', () => {
  const jam = game([
    tank(19, 19),
    tank(45, 19, Math.PI),
    tank(19, 45, -Math.PI / 2),
    tank(45, 45, (-3 * Math.PI) / 4),
  ])
  for (let i = 0; i < 90; i++) {
    step(jam, [4, 5, 5, 5])
    legal(jam)
  }
  const g = game([tank(19, 100, Math.PI), tank(280, 280)])
  const me = g.tanks[0]
  for (let i = 0; i < 12; i++) step(g, [5, 4])
  assert.equal(me.collision.stuckTicks, 12)
  assert.equal(me.collision.blockedByTank, false)
  assert.equal(me.collision.blockedByWall, true)
  assert.equal(me.collision.touchingWall, true)
  step(g, [3, 4])
  assert(me.x > 20)
  assert.equal(me.collision.stuckTicks, 0)
  assert.equal(me.collision.directionChanges, 1)
})
test('自由换向不改动作，滚动统计最近一秒', () => {
  const g = game([tank(130, 100), tank(280, 280)])
  for (let i = 0; i < 100; i++) step(g, [i % 2 ? 3 : 5, 4])
  const c = g.tanks[0].collision
  assert.equal(c.directionChanges, 59)
  assert.equal(c.windowTicks, 60)
  assert.ok(Math.abs(c.travelDistance - 96) < 1e-6 && Math.abs(c.displacement - 12) < 1e-6)
  assert.equal('collision' in snapshot(g).tanks[0], false)
})
test('步末反弹自伤与提前 0.001 像素一致，旧物理仍按原规则重演', () => {
  for (const [version, y, points] of [
    [4, 22, 100],
    [5, 22, 50],
    [5, 21.999, 50],
  ]) {
    const g = game([tank(170, y, -Math.PI / 2), tank(500, 19, -Math.PI / 2)], version)
    g.tick = 60
    step(g, [13, 13])
    assert.equal(g.result.find((r) => r.id === 0).points, points)
  }
})
function double(slots, offset = 0, owner = 0) {
  const g = game(
    slots.map((id) => [tank(40, 180), tank(180, 167), tank(180 + offset, 193)][id]),
    5,
    slots,
  )
  g.bullets.push({
    id: 7,
    x: 168,
    y: 180,
    vx: 240,
    vy: 0,
    ttl: 42,
    bounces: owner ? 1 : 0,
    remaining: 5,
    owner,
  })
  g.tanks.find((t) => t.id === owner).ammo--
  g.pressClaims.set(7, { bullet: 7, by: owner, target: 2, tick: 0 })
  step(g, [4, 4, 4])
  return g
}
test('首个接触时刻相同则同弹双杀，顺序无关，不重复返弹或给压制分', () => {
  for (const order of [
    [0, 1, 2],
    [0, 2, 1],
  ]) {
    const g = double(order)
    assert.equal(g.tanks[0].kills, 2)
    assert.equal(g.tanks[0].ammo, 5)
    assert.equal(g.tanks[0].pressures, 0)
    assert.equal(g.bullets.length, 0)
    assert.deepEqual(
      g.events.map((e) => e.bullet),
      [7, 7],
    )
    assert.deepEqual(
      double(order, 0.0001).events.map((e) => e.target),
      [1],
    )
  }
  const g = double([0, 1, 2], 0, 1)
  assert.equal(g.tanks[1].kills, 1)
  assert.equal(g.tanks[1].alive, false)
})
test('异步选手同帧决策，JS 只见本车历史，三次异常淘汰且可纯回放', async () => {
  const vm = await loadVM(),
    job = schedule('duel', 2, 1, 562, 4, 5)[0]
  const js = {
    code: `function update(s){
  if((s.me.collision===null)!==(s.tick===0)||s.tanks.some(t=>t!==s.me&&'collision' in t))throw Error('历史异常')
  return {move:1,turn:0,fire:false,useItem:false}
 }`,
  }
  const models = new Map([
    [
      'm',
      {
        player: () => ({
          close() {},
          async decide(s) {
            await Promise.resolve()
            if (s.tick) throw Error('secret')
            return 5
          },
        }),
      },
    ],
  ])
  const m = new Match(vm, job, [js, { kind: 'onnx', hash: 'm' }], true, models)
  try {
    for (let i = 0; i < 4; i++) {
      const pending = m.advance()
      assert.equal(m.g.tick, i)
      await pending
      assert.equal(m.g.tick, i + 1)
    }
    assert.equal(m.errors.length, 3)
    assert.equal(m.g.done, true)
    const r = m.record(),
      data = replayData(r)
    assert.ok(!JSON.stringify(data).includes('secret'))
    assert.deepEqual(restoreRecord(job, data).result, r.result)
  } finally {
    m.close()
  }
})
test('纯回放白名单、接口版本和同名异版匹配', async () => {
  const base = { name: 'arena', version: '1.0', color: '#ffaabb' }
  const js = { ...base, code: 'private-source' },
    hash = await fingerprint('model')
  const h = await replayHeader({
    scheduleVersion: 4,
    physics: 5,
    entries: [js, { ...base, kind: 'onnx', hash, bytes: 'private-bytes' }],
  })
  assert.ok(!JSON.stringify(h).includes('private'))
  const entries = parseRoster(h.entries)
  assert.equal((await bindRoster(entries, [{ ...js, code: 'wrong' }], async () => false)).missing.length, 2)
  const ok = await bindRoster(entries, [js], async (x) => x === hash)
  assert.deepEqual(ok.missing, [])
  assert.equal(ok.bound[0].code, js.code)
  h.entries[1].api = 5
  assert.throws(() => parseRoster(h.entries))
})
