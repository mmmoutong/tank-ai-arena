import { modelLimit, maxActivations } from './model-limits.js'

// Each worker still receives an entire, unmodified job. Only the current
// round is visible to the UI and eligible for the next sequential commit.
export function workerLimit({ hardwareConcurrency = 2, deviceMemory } = {}) {
  return Math.max(1, Math.min(deviceMemory <= 4 ? 2 : 6, hardwareConcurrency - 1))
}

export function arenaLimit(device, entries) {
  const normal = workerLimit(device)
  const weights = new Map(entries.filter((e) => e.kind === 'onnx').map((e) => [e.hash, e.info]))
  if (!weights.size) return normal
  const cost = [...weights.values()].reduce(
    (sum, v) => sum + (v?.bytes ?? modelLimit) + 4 * (v?.activations ?? maxActivations),
    0,
  )
  const budget = (device.deviceMemory <= 4 ? 48 : 128) * 1024 * 1024
  return Math.max(1, Math.min(normal, 3, Math.floor(budget / (32 * 1024 * 1024 + cost))))
}

export class RoundPool {
  constructor({ jobs, entries, records, limit, createWorker, onFrame, onEnd, onFault }) {
    Object.assign(this, { jobs, entries, records, limit, createWorker, onFrame, onEnd, onFault })
    this.running = new Map()
    this.ready = new Map()
    this.idle = []
  }

  start(index, controls) {
    this.index = index
    this.cursor ??= index
    this.control(controls)
    if (this.ready.has(index)) {
      const data = this.ready.get(index)
      this.ready.delete(index)
      this.onEnd(index, data)
    }
  }

  control({ fast, paused, speed }) {
    this.fast = fast
    this.paused = paused
    this.speed = speed
    for (const [index, slot] of this.running) {
      const hold = paused || (!fast && index !== this.index)
      if (slot.paused === hold && slot.fast === fast && slot.speed === speed) continue
      Object.assign(slot, { paused: hold, fast, speed })
      slot.worker.postMessage({ type: 'control', fast, paused: hold, speed })
      this.guard(slot)
    }
    this.fill()
  }

  fill() {
    if (this.stopped || this.paused) return
    const { fast, speed, limit, jobs, entries } = this
    // Bound speculative work even if the first game is unusually slow.
    const end = Math.min(jobs.length, this.index + (fast ? 3 * limit : 1))
    while (this.cursor < end && this.running.size < (fast ? limit : 1)) {
      const index = this.cursor++
      if (this.records[index]) continue
      try {
        const worker = this.idle.pop() ?? this.createWorker()
        const slot = { worker, paused: false, fast, speed }
        this.running.set(index, slot)
        worker.onerror = (e) => this.fail(e.message || '比赛引擎加载失败')
        worker.onmessage = ({ data }) => {
          if (this.running.get(index) !== slot) return
          if (data.type === 'fault') return this.fail(data.error)
          if (data.type !== 'end') {
            this.guard(slot)
            if (data.type === 'frame' && index === this.index) this.onFrame(data.frame)
            return
          }
          clearTimeout(slot.timer)
          this.running.delete(index)
          this.idle.push(worker)
          if (index === this.index) this.onEnd(index, data)
          else this.ready.set(index, data)
          this.fill()
        }
        worker.postMessage({ type: 'run', entries, job: jobs[index], fast, speed })
        this.guard(slot)
      } catch (e) {
        this.fail(e.message)
        return
      }
    }
  }

  guard(slot) {
    clearTimeout(slot.timer)
    if (slot.paused) return
    slot.timer = setTimeout(() => {
      if (document.hidden) return this.guard(slot)
      this.fail('计算线程长时间未响应，已停止模拟。已保存的比赛可继续。')
    }, 15000)
  }

  fail(message) {
    if (this.stopped) return
    this.stop()
    this.onFault(message)
  }

  stop() {
    this.stopped = true
    for (const slot of this.running.values()) {
      clearTimeout(slot.timer)
      slot.worker.terminate()
    }
    for (const worker of this.idle) worker.terminate()
    this.running.clear()
    this.ready.clear()
    this.idle = []
  }
}
