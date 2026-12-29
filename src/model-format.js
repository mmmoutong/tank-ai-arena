import proto from 'onnx-proto'
import { INPUTS } from './features.js'
import { modelLimit, maxMacs, maxActivations, maxNodes, modelSizeLabel, macLabel } from './model-limits.js'

export { modelLimit }

const unary = new Set(['Relu', 'Tanh', 'Sigmoid', 'Identity', 'Abs', 'Neg', 'Softsign', 'Softplus'])
const binary = new Set(['Add', 'Sub', 'Mul', 'Div'])
const fail = (why) => {
  throw Error('ONNX · ' + why)
}
const elements = (shape) => shape.reduce((a, b) => a * b, 1)
const equal = (a, b) => a.length === b.length && a.every((x, i) => x === b[i])

// Constrain shapes and work before constructing an inference session. Reject
// dynamic, sparse, external and nested graphs. Run only the validated graph.
export function inspectModel(bytes) {
  if (!bytes?.length || bytes.length > modelLimit) fail(`需要一个不超过 ${modelSizeLabel} 的模型`)
  let model
  try {
    model = proto.onnx.ModelProto.decode(bytes)
  } catch {
    fail('无法解析文件')
  }
  const g = model.graph,
    opset = Number(model.opsetImport[0]?.version)
  if (
    !g ||
    model.opsetImport.length !== 1 ||
    model.opsetImport[0].domain ||
    opset < 13 ||
    opset > 21 ||
    model.functions?.length ||
    model.trainingInfo?.length ||
    g.sparseInitializer.length
  )
    fail('仅支持标准 ONNX opset 13–21 单图')
  function port(list, name, n) {
    const v = list[0],
      type = v?.type?.tensorType
    if (
      list.length !== 1 ||
      v.name !== name ||
      type?.elemType !== 1 ||
      !equal(type.shape?.dim.map((d) => Number(d.dimValue)) ?? [], [1, n])
    )
      fail(name + ' 要求 float32[1,' + n + ']')
  }
  port(g.input, 'obs', INPUTS)
  port(g.output, 'logits', 36)
  if (!g.node.length || g.node.length > maxNodes || g.initializer.length > 256)
    fail(`最多 ${maxNodes} 个节点，256 组常量`)
  const shapes = new Map([['obs', [1, INPUTS]]])
  const put = (name, shape) => {
    if (
      !name ||
      shapes.has(name) ||
      shape.length > 2 ||
      shape.some((x) => !Number.isSafeInteger(x) || x < 1 || x > modelLimit / Float32Array.BYTES_PER_ELEMENT)
    )
      fail('重复名称或无效形状')
    shapes.set(name, shape)
  }
  for (const t of g.initializer) {
    if (t.dataType !== 1 || t.dataLocation || t.externalData.length || t.segment)
      fail('权重必须内嵌且使用 float32')
    const shape = t.dims.map(Number)
    put(t.name, shape)
    if (t.rawData.length && t.floatData.length) fail('同一权重不能同时使用两种编码')
    if ((t.rawData.length || t.floatData.length * 4) !== elements(shape) * 4) fail('权重长度不匹配')
  }
  let macs = 0,
    activations = 0
  for (const n of g.node) {
    const op = n.opType,
      args = n.input.map((name) => shapes.get(name))
    if (n.domain || n.output.length !== 1 || args.some((a) => !a))
      fail('仅支持标准单输出节点且需按依赖顺序排列')
    let [a, b, bias] = args,
      out
    const attrs = new Map()
    for (const v of n.attribute) {
      if (
        v.g ||
        v.graphs.length ||
        v.t ||
        v.tensors.length ||
        op !== 'Gemm' ||
        attrs.has(v.name) ||
        !['transA', 'transB', 'alpha', 'beta'].includes(v.name) ||
        (v.name.startsWith('trans')
          ? v.type !== 2 || ![0, 1].includes(Number(v.i))
          : v.type !== 1 || !Number.isFinite(v.f))
      )
        fail(op + ' 不支持属性 ' + v.name)
      attrs.set(v.name, Number(v.i))
    }
    if (unary.has(op) && args.length === 1) out = a
    else if (binary.has(op) && args.length === 2) {
      const width = Math.max(a.length, b.length)
      out = Array.from({ length: width }, (_, i) => {
        const x = a.at(i - width) ?? 1,
          y = b.at(i - width) ?? 1
        if (x !== y && x !== 1 && y !== 1) fail(op + ' 形状不匹配')
        return Math.max(x, y)
      })
    } else if (
      (op === 'MatMul' || op === 'Gemm') &&
      (args.length === 2 || (op === 'Gemm' && args.length === 3)) &&
      a.length === 2 &&
      b.length === 2
    ) {
      if (attrs.get('transA')) a = [a[1], a[0]]
      if (attrs.get('transB')) b = [b[1], b[0]]
      if (a[1] !== b[0]) fail(op + ' 矩阵维度不匹配')
      out = [a[0], b[1]]
      if (bias?.some((v, i) => v !== 1 && v !== out.at(i - bias.length))) fail('偏置形状不匹配')
      macs += a[0] * a[1] * b[1]
    } else fail('不支持的运算或输入数量 ' + op)
    put(n.output[0], out)
    activations += elements(out)
    if (macs > maxMacs) fail(`超出每步 ${macLabel}`)
    if (activations > maxActivations) fail(`超出每步 ${maxActivations / 10000} 万个节点输出元素`)
  }
  if (!equal(shapes.get('logits') ?? [], [1, 36]) || !g.node.some((n) => n.output[0] === 'logits'))
    fail('输出形状不匹配')
  // Never feed unchecked value_info, execution metadata or extra fields to WASM.
  const graph = {
    name: 'arena',
    input: g.input,
    output: g.output,
    initializer: g.initializer.map(({ name, dims, dataType, rawData, floatData }) => ({
      name,
      dims,
      dataType,
      ...(rawData.length ? { rawData } : { floatData }),
    })),
    node: g.node.map(({ input, output, opType, attribute }) => ({
      input,
      output,
      opType,
      attribute: attribute.map(({ name, type, f, i }) => ({ name, type, ...(type === 1 ? { f } : { i }) })),
    })),
  }
  const data = proto.onnx.ModelProto.encode({
    irVersion: model.irVersion,
    opsetImport: model.opsetImport,
    graph,
  }).finish()
  return { info: { macs, activations, opset, bytes: bytes.length }, data }
}
