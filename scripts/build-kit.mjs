import { build as bundle } from 'vite'
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { createGame, pack, schedule, snapshot, step } from '../src/engine.js'
import { observationEncoder } from '../src/features.js'
import { config } from '../src/runtime.js'

const project = fileURLToPath(new URL('../', import.meta.url))
const build = mkdtempSync(join(tmpdir(), 'tank-kit-'))
const output = resolve(project, 'output/v5')
mkdirSync(output, { recursive: true })

function kit(kind) {
  const name = 'tank-arena-v5-' + kind
  const root = join(build, name)
  const prompt = kind.toUpperCase() + '参赛提示词.txt'
  function target(path) {
    const dest = join(root, path)
    mkdirSync(dirname(dest), { recursive: true })
    return dest
  }
  function copy(src, dst = src) {
    copyFileSync(join(project, src), target(dst))
  }
  function json(path, obj) {
    writeFileSync(target(path), JSON.stringify(obj, null, 2) + '\n')
  }
  // Both archives contain the same public physics. All other files are type-specific.
  copy('LICENSE')
  for (const file of ['contact', 'engine', 'scoring', 'items', 'zone']) copy('src/' + file + '.js')
  copy('docs/' + prompt, 'prompt.txt')
  function archive() {
    execFileSync('zip', ['-X', '-q', '-r', name + '.zip', name], { cwd: build })
    copyFileSync(join(build, name + '.zip'), join(output, name + '.zip'))
    copyFileSync(join(root, 'prompt.txt'), join(output, prompt))
    console.log('已生成', name + '.zip', prompt)
  }
  return { copy, json, target, archive }
}

function fixture(mode) {
  const g = createGame(schedule(mode, mode === 'duel' ? 2 : 10, 1, 1097, 4, 5)[0])
  for (let tick = 0; tick < 60; tick++)
    step(
      g,
      g.tanks.map(() => 4),
    )
  const me = g.tanks[0],
    s = snapshot(g)
  return { g, cfg: config(g, me), state: { ...s, me: { ...s.tanks[0], collision: me.collision } } }
}

function buildJS() {
  const { copy, json, archive } = kit('js')
  for (const file of ['README.md', 'check.mjs', 'starter.js']) copy('kit/' + file, file)
  for (const file of ['docs/AI.md', 'examples/patrol.js', 'test/v4.test.js', 'test/v5.test.js']) copy(file)
  for (const file of ['archive', 'runtime', 'stats', 'probe', 'replay', 'exhibition', 'palette'])
    copy('src/' + file + '.js')
  const lock = JSON.parse(readFileSync(join(project, 'package-lock.json'), 'utf8'))
  const modules = [
    'quickjs-emscripten-core',
    '@jitl/quickjs-singlefile-cjs-release-sync',
    '@jitl/quickjs-ffi-types',
  ]
  const dependencies = Object.fromEntries(
    modules.slice(0, 2).map((name) => [name, lock.packages['node_modules/' + name].version]),
  )
  const pkg = { name: 'tank-arena-v5-kit', version: '5.0.0', private: true, type: 'module', dependencies }
  const packages = { '': pkg }
  for (const name of modules) {
    const path = 'node_modules/' + name
    packages[path] = lock.packages[path]
    for (const f of ['package.json', 'LICENSE']) copy(path + '/' + f)
    for (const f of readdirSync(join(project, path, 'dist')))
      if (/\.[mc]?js$/.test(f)) copy(path + '/dist/' + f)
  }
  json('package.json', pkg)
  json('package-lock.json', {
    name: pkg.name,
    version: pkg.version,
    lockfileVersion: 3,
    requires: true,
    packages,
  })
  const { g, cfg, state } = fixture('duel')
  json('fixtures/config.json', cfg)
  json('fixtures/state.json', state)
  step(g, [pack(-1, 1, true), 4])
  json('fixtures/after.json', { tick: g.tick, me: snapshot(g).tanks[0], bullets: g.bullets })
  archive()
}

async function buildONNX() {
  const { copy, json, target, archive } = kit('onnx')
  for (const file of ['README.md', 'check.mjs']) copy('kit/onnx/' + file, file)
  for (const file of ['docs/ONNX.md', 'examples/ArenaSmoke.onnx', 'src/features.js', 'src/model-limits.js'])
    copy(file)
  json('package.json', { name: 'tank-arena-v5-onnx-kit', private: true, type: 'module' })
  for (const mode of ['duel', 'cup']) {
    const { cfg, state } = fixture(mode)
    const dir = 'fixtures/' + mode + '/'
    json(dir + 'config.json', cfg)
    json(dir + 'state.json', state)
    json(dir + 'obs.json', Array.from(observationEncoder(cfg)(state, state.me.collision)))
  }
  const actions = []
  for (const useItem of [false, true])
    for (const fire of [false, true])
      for (const turn of [-1, 0, 1])
        for (const move of [-1, 0, 1])
          actions.push({ id: pack(move, turn, fire, useItem), move, turn, fire, useItem })
  json('fixtures/actions.json', actions)

  // Bundle only the static validator. The inference runtime stays in the arena.
  const [result] = await bundle({
    configFile: false,
    logLevel: 'error',
    build: { write: false, lib: { entry: join(project, 'src/model-format.js'), formats: ['es'] } },
  })
  const chunks = result.output.filter((file) => file.type === 'chunk')
  if (chunks.length !== 1 || chunks[0].imports.length) throw Error('ONNX 离线检查器存在外部依赖')
  writeFileSync(target('validator.mjs'), chunks[0].code)
  const deps = new Set()
  for (const id of chunks[0].moduleIds) {
    const pkg = id.match(/node_modules\/((?:@[^/]+\/)?[^/]+)/)?.[1]
    if (pkg) deps.add(pkg)
  }
  for (const pkg of deps) copy('node_modules/' + pkg + '/LICENSE', 'licenses/' + pkg + '/LICENSE')
  archive()
}

try {
  buildJS()
  await buildONNX()
} finally {
  rmSync(build, { recursive: true, force: true })
}
