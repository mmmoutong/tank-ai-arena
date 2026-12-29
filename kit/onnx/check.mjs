import { readFileSync, statSync } from 'node:fs'
import { inspectModel, modelLimit } from './validator.mjs'

try {
  const file = process.argv[2]
  if (!file || !/\.onnx$/i.test(file)) throw Error('用法 node check.mjs player.onnx')
  if (statSync(file).size > modelLimit) throw Error('文件超过 ' + modelLimit / 1024 / 1024 + ' MiB')
  const { info } = inspectModel(readFileSync(file))
  console.log(JSON.stringify({ ...info, status: '静态检查通过，尚未执行推理' }))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
