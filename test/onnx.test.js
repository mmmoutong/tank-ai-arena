import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import proto from 'onnx-proto'
import * as ort from 'onnxruntime-web/wasm'
import { inspectModel, modelLimit } from '../src/model-format.js'
import { observationEncoder, selectAction } from '../src/features.js'
import { schedule, createGame, snapshot, step } from '../src/engine.js'
import { config } from '../src/runtime.js'
import { arenaLimit } from '../src/round-pool.js'

const file = readFileSync(new URL('../examples/ArenaSmoke.onnx', import.meta.url))
function change(edit) {
  const p = proto.onnx.ModelProto,
    m = p.decode(file)
  edit(m.graph)
  return p.encode(m).finish()
}
test('ONNX WASM 实际运行参赛样例，固定动作与同分取小号', async () => {
  const { info, data } = inspectModel(file)
  assert.equal(info.macs, 1680)
  ort.env.wasm.numThreads = 1
  const s = await ort.InferenceSession.create(data)
  try {
    for (const [feature, expected] of [
      [-1, 5],
      [18, 0],
      [19, 6],
      [30, 17],
    ]) {
      const x = new Float32Array(384)
      if (feature >= 0) x[feature] = 1
      const { logits } = await s.run({ obs: new ort.Tensor('float32', x, [1, 384]) })
      assert.equal(selectAction(logits.data), expected)
    }
  } finally {
    await s.release()
  }
  assert.equal(selectAction(new Float32Array(36)), 0)
  for (const v of [Infinity, NaN]) assert.throws(() => selectAction(new Float32Array(36).fill(v)), /有限/)
  assert.throws(() => selectAction([1]))
})
test('模型格式、动态尺寸、外部权重、文件大小、运算预算', () => {
  assert.throws(() => inspectModel(new Uint8Array(modelLimit + 1)), /16 MiB/)
  assert.throws(() => inspectModel(change((g) => (g.node[1].opType = 'Loop'))), /Loop/)
  assert.throws(
    () => inspectModel(change((g) => (g.input[0].type.tensorType.shape.dim[0] = { dimParam: 'batch' }))),
    /obs/,
  )
  assert.throws(() => inspectModel(change((g) => (g.output[0].name = 'unknown'))), /logits/)
  assert.throws(() => inspectModel(change((g) => (g.initializer[0].dataLocation = 1))), /内嵌/)
  assert.throws(() => inspectModel(change((g) => (g.initializer[0].dims = [384, 5]))), /长度/)
  assert.throws(
    () =>
      inspectModel(
        change((g) => {
          g.initializer.push(
            { name: 'a', dims: [2048, 1], dataType: 1, rawData: Buffer.alloc(8192) },
            { name: 'matrixB', dims: [1, 2048], dataType: 1, rawData: Buffer.alloc(8192) },
          )
          g.node.push({ opType: 'MatMul', input: ['a', 'matrixB'], output: ['excess'] })
        }),
      ),
    /400 万/,
  )
})
test('两种赛制 obs 全程有限且不修改公开快照', () => {
  for (const mode of ['duel', 'cup']) {
    const job = schedule(mode, 10, 1, 123, 4, 5)[0],
      g = createGame(job),
      me = g.tanks[0]
    const encode = observationEncoder(config(g, me))
    while (!g.done && me.alive) {
      const s = snapshot(g),
        before = JSON.stringify(s),
        a = encode(s, me.collision)
      assert.equal(a.length, 384)
      assert.equal(a[0], +(mode === 'duel'))
      assert(a.every(Number.isFinite))
      assert.equal(JSON.stringify(s), before)
      step(
        g,
        g.tanks.map((_, i) => (i ? 4 : g.tick < 500 ? 5 : 13)),
      )
    }
  }
})
test('混合对局按权重与临时空间收紧并行数，相同文件只计一次', () => {
  const device = { hardwareConcurrency: 8, deviceMemory: 8 }
  const models = Array.from({ length: 10 }, (_, hash) => ({ hash, kind: 'onnx' }))
  assert.equal(arenaLimit(device, []), 6)
  assert.equal(arenaLimit(device, models), 1)
  assert.equal(arenaLimit(device, models.fill(models[0])), 2)
})
