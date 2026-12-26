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
function sendFrame() {
  const { tick, tanks, bullets, events, done } = match.g
  post('frame', { frame: { tick, tanks, bullets, events, done } })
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
    if (!fast) sendFrame()
    if (match.g.done) {
      const record = match.record()
      const { tick, tanks, bullets, events, done, result } = match.g
      close()
      post('end', { record, finalFrame: { tick, tanks, bullets, events, done, result } })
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
    match = new Match(mod, data.job, data.entries, data.type === 'check')
    if (data.type === 'check') {
      for (let i = 0; i < 90 && !match.g.done; i++) match.advance()
      const err = match.errors.find((x) => x.id === 0)
      close()
      post('checked', { error: err?.message })
      return
    }
    last = performance.now()
    debt = 0
    pump()
  } catch (e) {
    close()
    post('fault', { error: e.message })
  }
}
