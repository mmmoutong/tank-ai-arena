import { probe } from './probe.js'
import { loadVM, Match } from './runtime.js'
import { readModel } from './db.js'
import { fingerprint } from './archive.js'

// Worker lifetime = one tournament. Share weights, never player state.
const models = new Map()
let match,
  timer,
  speed = 1,
  last,
  debt = 0,
  fast = false,
  paused = false,
  busy = false,
  revision = 0
const post = (type, data = {}) => postMessage({ type, ...data })
function frame() {
  const { tick, tanks, bullets, events, done, result, zone, drop, pickups, mines, timeline, fx } = match.g
  return { tick, tanks, bullets, events, done, result, zone, drop, pickups, mines, timeline, fx }
}
function fault(e) {
  clearTimeout(timer)
  match?.close()
  match = null
  post('fault', { error: e.message || String(e) })
}
async function pump() {
  if (!match || paused || busy) return
  busy = true
  try {
    const now = performance.now()
    if (!fast) debt += Math.min(now - last, 125) * 0.06 * speed
    last = now
    const epoch = revision
    while (!match.g.done && !paused && epoch === revision && (fast || debt >= 1)) {
      if (!fast) debt--
      const pending = match.advance()
      if (pending) await pending
      if (performance.now() - now > 30) break
    }
    if (match.g.done) {
      const record = match.record(),
        finalFrame = frame()
      match.close()
      match = null
      post('end', { record, finalFrame })
    } else if (!paused) {
      if (fast) post('pulse')
      else post('frame', { frame: frame() })
      timer = setTimeout(pump, fast ? 0 : Math.max(1, Math.min(16, ((1 - debt) * 16.666) / speed)))
    }
  } catch (e) {
    fault(e)
  } finally {
    busy = false
  }
}

onmessage = async ({ data }) => {
  try {
    if (data.type === 'control') {
      if (data.fast !== fast || data.paused !== paused) debt = 0
      revision++
      speed = data.speed
      fast = data.fast
      paused = data.paused
      clearTimeout(timer)
      last = performance.now()
      pump()
      return
    }
    if (data.type === 'check') {
      const entry = data.entries[0]
      const result =
        entry.kind === 'onnx'
          ? await (await import('./model.js')).probeModel(entry)
          : probe(await loadVM(), entry.code)
      post('checked', result)
      return
    }
    clearTimeout(timer)
    speed = data.speed || 1
    fast = data.fast
    paused = false
    const mod = await loadVM()
    for (const id of data.job.slots) {
      const e = data.entries[id]
      if (e.kind !== 'onnx' || models.has(e.hash)) continue
      const bytes = await readModel(e.hash)
      if (!bytes || (await fingerprint(bytes)) !== e.hash) throw Error('缺少原版模型 · ' + e.name)
      const { openModel } = await import('./model.js')
      models.set(e.hash, await openModel(bytes))
    }
    match = new Match(mod, data.job, data.entries, false, models)
    last = performance.now()
    debt = 0
    pump()
  } catch (e) {
    fault(e)
  }
}
