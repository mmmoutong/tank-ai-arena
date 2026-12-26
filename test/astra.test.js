import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { samples } from '../src/demo.js'
import { installEntrant, roster } from '../src/roster.js'
import { loadVM, Bot, config, Match } from '../src/runtime.js'
import { createGame, step, pack, snapshot } from '../src/engine.js'

const source = readFileSync(new URL('../strategies/6.3astra.js', import.meta.url), 'utf8')
const [astra] = roster(source)
const vm = await loadVM()

test('6.3astra 只替换未修改的同名示例，保留参赛者的本地版本', () => {
  const local = { ...samples[0], id: 'local', version: '自定义', code: '// local' }
  const list = installEntrant([...samples, local], astra)
  assert.deepEqual(list, [astra, ...samples.slice(1), local])
  assert.deepEqual(installEntrant(list, astra), list)
  const edited = { ...samples[0], code: '// different' }
  assert.deepEqual(installEntrant([edited], astra), [astra, edited])
  assert.equal(samples[0].version, '示例')
})

test('6.3astra 在独立运行环境中躲开即将折返的自有炮弹', () => {
  const g = createGame(
    { slots: [7, 3], seed: 1, duel: true },
    {
      walls: [
        [180, 180, 180, 240],
        [180, 240, 180, 300],
      ],
      spawn: [
        { x: 280, y: 240, angle: Math.PI / 2 },
        { x: 890, y: 450, angle: Math.PI },
      ],
    },
  )
  const me = g.tanks[0]
  me.ammo--
  g.bullets.push({ id: g.nextBullet++, owner: 7, x: 218, y: 240, vx: -240, vy: 0, ttl: 400, bounces: 0 })
  const bot = new Bot(vm, source, config(g, me))
  try {
    for (let i = 0; i < 40; i++) {
      const action = bot.call(JSON.stringify(snapshot(g)), me.cooldown, me.ammo)
      step(g, [action, pack(0, 0, false)])
    }
    assert.equal(me.alive, true)
    assert.equal(g.bullets[0].bounces, 1)
    assert.ok(g.bullets[0].x > me.x)
  } finally {
    bot.close()
  }
})

test('6.3astra 打破拐角僵局，消灭静止目标', () => {
  const idle = { code: 'function update(){return {move:0,turn:0,fire:false}}' }
  for (const seed of [147927096, 2802362857]) {
    const match = new Match(vm, { slots: [0, 1], seed, duel: true }, [astra, idle], true)
    try {
      while (!match.g.done) match.advance()
      assert.deepEqual(match.errors, [])
      assert.equal(match.g.result[0].id, 0)
      assert.equal(match.g.result[0].win, true)
      assert.equal(match.g.result[0].kills, 1)
    } finally {
      match.close()
    }
  }
})
