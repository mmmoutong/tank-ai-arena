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
import { config } from '../src/runtime.js'

const project = fileURLToPath(new URL('../', import.meta.url))
const build = mkdtempSync(join(tmpdir(), 'tank-kit-'))
const root = join(build, 'tank-arena-v4')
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
try {
  // Explicit allowlist. No local entries, downloads, secrets, or saved matches.
  for (const file of ['README.md', 'check.mjs', 'starter.js']) copy('kit/' + file, file)
  for (const file of ['docs/AI.md', 'examples/patrol.js', 'test/v4.test.js']) copy(file)
  for (const name of [
    'engine',
    'runtime',
    'scoring',
    'stats',
    'items',
    'zone',
    'probe',
    'replay',
    'exhibition',
    'palette',
  ])
    copy('src/' + name + '.js')
  const lock = JSON.parse(readFileSync(join(project, 'package-lock.json'), 'utf8'))
  const modules = [
    'quickjs-emscripten-core',
    '@jitl/quickjs-singlefile-cjs-release-sync',
    '@jitl/quickjs-ffi-types',
  ]
  const dependencies = Object.fromEntries(
    modules.slice(0, 2).map((name) => [name, lock.packages['node_modules/' + name].version]),
  )
  const pkg = { name: 'tank-arena-v4-kit', version: '4.0.0', private: true, type: 'module', dependencies }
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
  const g = createGame(schedule('duel', 2, 1, 1097)[0])
  for (let tick = 0; tick < 60; tick++) step(g, [4, 4])
  const s = snapshot(g)
  json('fixtures/config.json', config(g, g.tanks[0]))
  json('fixtures/state.json', { ...s, me: s.tanks[0] })
  step(g, [pack(-1, 1, true), 4])
  json('fixtures/after.json', { tick: g.tick, me: snapshot(g).tanks[0], bullets: g.bullets })
  const output = resolve(project, 'output/v4')
  mkdirSync(output, { recursive: true })
  const name = 'tank-arena-v4.zip'
  execFileSync('zip', ['-X', '-q', '-r', name, 'tank-arena-v4'], { cwd: build })
  copyFileSync(join(build, name), join(output, name))
  copyFileSync(join(project, 'docs/提交提示词.txt'), join(output, '提交提示词.txt'))
  console.log('参赛包已生成', join(output, name))
} finally {
  rmSync(build, { recursive: true, force: true })
}
