// Deterministic two-layer ONNX smoke-test player. No training or converter.
import proto from 'onnx-proto'
import { writeFileSync } from 'node:fs'
import { INPUTS } from '../src/features.js'
const { ModelProto } = proto.onnx
const port = (name, n) => ({
  name,
  type: { tensorType: { elemType: 1, shape: { dim: [{ dimValue: 1 }, { dimValue: n }] } } },
})
const tensor = (name, dims, data) => ({ name, dims, dataType: 1, rawData: new Uint8Array(data.buffer) })
const weights = new Float32Array(INPUTS * 4)
for (const [i, j] of [
  [18, 0],
  [19, 1],
  [5, 2],
  [30, 3],
])
  weights[i * 4 + j] = 1
const scores = new Float32Array(4 * 36),
  bias = new Float32Array(36)
bias[5] = 1
scores[0] = 5
scores[36 + 6] = 5
scores[72 + 8] = 2
scores[108 + 17] = 2.1
const model = {
  irVersion: 8,
  opsetImport: [{ domain: '', version: 17 }],
  graph: {
    name: 'ArenaSmoke',
    input: [port('obs', INPUTS)],
    output: [port('logits', 36)],
    initializer: [tensor('w', [INPUTS, 4], weights), tensor('v', [4, 36], scores), tensor('b', [36], bias)],
    node: [
      { opType: 'MatMul', input: ['obs', 'w'], output: ['h'] },
      { opType: 'Relu', input: ['h'], output: ['z'] },
      { opType: 'Gemm', input: ['z', 'v', 'b'], output: ['logits'] },
    ],
  },
}
writeFileSync(new URL('../examples/ArenaSmoke.onnx', import.meta.url), ModelProto.encode(model).finish())
