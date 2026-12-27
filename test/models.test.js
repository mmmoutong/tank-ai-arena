import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { installModels, migrateRoster, retiredEntries } from '../src/roster.js'
import { samples } from '../src/demo.js'
import { exhibition } from '../src/exhibition.js'
import { loadVM, Match } from '../src/runtime.js'
import { probe } from '../src/probe.js'
import { schedule } from '../src/engine.js'
import { replay } from '../src/replay.js'

test('迁移保留用户修改版和本地副本，仅移除同身份同版本原稿，重复安装不影响阵容', async () => {
  const orig = { id: 'model:minmax', name: 'minmax', version: '1.0', code: 'original' }
  const edit = { ...orig, code: 'edited' },
    copy = { ...orig, id: 'custom' },
    old = { ...samples[0], code: 'edited' }
  assert.equal((await retiredEntries([edit])).size, 0)
  const migrate = (list) => migrateRoster(list, new Set(['original']), exhibition)
  assert.deepEqual(migrate([]), exhibition)
  const kept = migrate([orig, edit, copy, old, ...samples])
  assert.deepEqual(kept, [edit, copy, old, ...exhibition])
  assert.deepEqual(migrate(kept), kept)
  assert.deepEqual(installModels(installModels([], exhibition), exhibition), exhibition)
  assert.ok(exhibition.every((e) => e.version === '示例'))
})

test('v1–3 旧赛事实录与重跑逐字节一致', async () => {
  const fixtures = JSON.parse(readFileSync(new URL('./fixtures/old-rounds.json', import.meta.url)))
  for (const f of fixtures) {
    const record = {
      version: 1,
      job: f.job,
      log: new Uint8Array(Buffer.from(f.bytes, 'base64')),
      ticks: f.ticks,
    }
    const end = replay(record)(f.ticks)
    assert.deepEqual(end.events, f.events)
    assert.deepEqual(end.result, f.result)
    const m = new Match(await loadVM(), f.job, samples, true)
    try {
      while (!m.g.done) m.advance()
      assert.deepEqual(m.record().log, record.log)
      assert.deepEqual(m.g.result, f.result)
    } finally {
      m.close()
    }
  }
})

test('v4 演示策略试跑与同种子复赛、倒退、快进完全一致', async () => {
  const vm = await loadVM()
  for (const b of exhibition) assert.equal(probe(vm, b.code).warning, '')
  const run = () => {
    const m = new Match(vm, schedule('cup', 10, 1, 6825)[0], exhibition, true)
    try {
      while (!m.g.done) m.advance()
      return m.record()
    } finally {
      m.close()
    }
  }
  const r = run()
  assert.deepEqual(r.errors, [])
  assert.deepEqual(run(), r)
  const play = replay(r)
  for (let i = 0; i < r.ticks; i += 8) play(i)
  assert.deepEqual(play(r.ticks).timeline, r.timeline)
  assert.equal(play(0).tick, 0)
  assert.deepEqual(play(r.ticks).result, r.result)
})
test('脚本试跑诊断旧接口、非法动作、计算超额与孤立异常', async () => {
  const vm = await loadVM()
  assert.throws(() => probe(vm, 'function update(){return {move:1,turn:0,fire:true}}'), /useItem/)
  assert.throws(
    () => probe(vm, 'function update(){return {move:.5,turn:0,fire:true,useItem:false}}'),
    /指令格式/,
  )
  assert.throws(() => probe(vm, 'function update(){while(true){}}'), /超过计算额度/)
  assert.match(
    probe(
      vm,
      'function update(s){if(s.tick===7) throw Error("oops");return {move:0,turn:0,fire:false,useItem:false}}',
    ).warning,
    /第 7 步/,
  )
})

test('说明中的完整输入和下一步结果可由公开 API 复现，示例可完成实战', async () => {
  const { createGame, step, snapshot, pack } = await import('../src/engine.js')
  const { config } = await import('../src/runtime.js')
  const prompt = readFileSync(new URL('../docs/AI.md', import.meta.url), 'utf8')
  const [cfg, state, after] = [...prompt.matchAll(/```json\n(.*?)\n```/gs)].map((m) => JSON.parse(m[1]))
  const job = schedule('duel', 2, 1, 1097)[0]
  const g = createGame(job)
  const plain = (x) => JSON.parse(JSON.stringify(x))
  for (let i = 0; i < 60; i++) step(g, [4, 4])
  assert.deepEqual(plain(config(g, g.tanks[0])), cfg)
  const s = snapshot(g)
  assert.deepEqual(plain({ ...s, me: s.tanks[0] }), state)
  step(g, [pack(-1, 1, true), 4])
  assert.deepEqual(plain({ tick: g.tick, me: snapshot(g).tanks[0], bullets: g.bullets }), after)
  const code = prompt.match(/```js\n(.*?)\n```/s)[1]
  const m = new Match(await loadVM(), job, [{ code }, exhibition[0]], true)
  try {
    while (!m.g.done) m.advance()
    assert.deepEqual(m.errors, [])
  } finally {
    m.close()
  }
})

test('赛事导入按版本校验动作，不能伪造分数，拒绝非法字节和多余步', async () => {
  const { restoreRecord } = await import('../src/replay.js')
  const v4 = schedule('duel', 2, 1, 123)[0],
    v3 = schedule('duel', 2, 1, 123, 3)[0]
  const raw = (...bytes) => ({ log: Buffer.from(bytes).toString('base64'), result: [{ points: 999 }] })
  assert.equal(restoreRecord(v4, raw(35, 255)).result[0].points, 100)
  assert.throws(() => restoreRecord(v4, raw(36, 255)), /无效/)
  assert.throws(() => restoreRecord(v3, raw(18, 255)), /无效/)
  assert.throws(() => restoreRecord(v4, raw(4, 4)), /不完整/)
  assert.throws(() => restoreRecord(v4, raw(4, 255, 4, 4)), /不完整/)
  for (const f of JSON.parse(readFileSync(new URL('./fixtures/old-rounds.json', import.meta.url)))) {
    assert.deepEqual(restoreRecord(f.job, { log: f.bytes }).result, f.result)
  }
})
