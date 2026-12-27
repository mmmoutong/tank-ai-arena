import { probe } from './probe.js'
import { loadVM, Match } from './runtime.js'
let match,
  timer,
  speed = 1,
  last,
  debt = 0,
  fast = false,
  paused = false
const post = (type, data = {}) => postMessage({ type, ...data })
function close() {
  clearTimeout(timer)
  match?.close()
  match = null
}
function frame() {
  const { tick, tanks, bullets, events, done, result, zone, drop, pickups, mines, timeline, fx } = match.g
  return { tick, tanks, bullets, events, done, result, zone, drop, pickups, mines, timeline, fx }
}
function pump() {
  if (!match || paused) return
  try {
    const now = performance.now()
    debt += Math.min(now - last, 125) * 0.06 * speed
    last = now
    while (!match.g.done && (fast || debt >= 1)) {
      match.advance()
      if (!fast) debt--
      if (performance.now() - now > 30) break
    }
    if (!fast && !match.g.done) post('frame', { frame: frame() })
    if (match.g.done) {
      const record = match.record()
      const finalFrame = frame()
      close()
      post('end', { record, finalFrame })
    } else {
      if (fast) post('pulse', { tick: match.g.tick })
      timer = setTimeout(pump, fast ? 0 : Math.max(1, Math.min(16, ((1 - debt) * 16.666) / speed)))
    }
  } catch (e) {
    close()
    post('fault', { error: String(e) })
  }
}
onmessage = async ({ data }) => {
  try {
    if (data.type === 'control') {
      speed = data.speed
      paused = data.paused
      fast = data.fast
      clearTimeout(timer)
      last = performance.now()
      pump()
      return
    }
    close()
    speed = data.speed || 1
    fast = data.fast
    paused = false
    const mod = await loadVM()
    if (data.type === 'check') return post('checked', probe(mod, data.entries[0].code))
    match = new Match(mod, data.job, data.entries)
    last = performance.now()
    debt = 0
    pump()
  } catch (e) {
    close()
    post('fault', { error: e.message })
  }
}
