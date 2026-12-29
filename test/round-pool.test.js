import assert from 'node:assert/strict'
import test from 'node:test'
import { RoundPool, workerLimit } from '../src/round-pool.js'

const fast = { fast: true, speed: 1, paused: false }
const watch = { ...fast, fast: false }

function setup(t, { count = 10, limit = 3, records = [] } = {}) {
  const jobs = Array.from({ length: count }, (_, map) => ({ map }))
  const workers = [], started = [], ended = [], frames = [], faults = []
  const pool = new RoundPool({
    jobs, entries: [], records, limit,
    createWorker() {
      const worker = {
        postMessage(data) {
          if (data.type === 'run') {
            this.job = data.job
            started.push(data.job.map)
          }
          this.last = data
        },
        send(data) {
          this.onmessage({ data })
        },
        finish() {
          this.send({ type: 'end', record: this.job })
        },
        terminate() {
          this.terminated = true
        },
      }
      workers.push(worker)
      return worker
    },
    onEnd(index, data) {
      assert.equal(data.record, jobs[index])
      ended.push(index)
    },
    onFrame: (frame) => frames.push(frame),
    onFault: (message) => faults.push(message),
  })
  t.after(() => pool.stop())
  return { pool, workers, started, ended, frames, faults }
}

test('parallelism leaves CPU headroom and limits memory on smaller devices', () => {
  assert.equal(workerLimit(), 1)
  assert.equal(workerLimit({ hardwareConcurrency: 1 }), 1)
  assert.equal(workerLimit({ hardwareConcurrency: 4 }), 3)
  assert.equal(workerLimit({ hardwareConcurrency: 16 }), 6)
  assert.equal(workerLimit({ hardwareConcurrency: 8, deviceMemory: 4 }), 2)
})

test('out-of-order finishes reuse workers but only emit the next unsaved round', (t) => {
  const { pool, workers, started, ended } = setup(t, { count: 6, records: [{}, {}, , {}] })
  pool.start(2, fast)
  assert.deepEqual(started, [2, 4, 5])
  workers[2].finish()
  workers[1].finish()
  assert.deepEqual(ended, [])
  workers[0].finish()
  assert.deepEqual(ended, [2])
  pool.start(4, fast)
  pool.start(5, fast)
  assert.deepEqual(ended, [2, 4, 5])
  assert.deepEqual(started, [2, 4, 5])
})

test('a slow round cannot create an unbounded backlog', (t) => {
  const { pool, workers, started } = setup(t, { count: 10000, limit: 2 })
  pool.start(0, fast)
  for (let i = 1; i < 6; i++) workers[1].finish()
  assert.deepEqual(started, [0, 1, 2, 3, 4, 5])
  assert.equal(workers.length, 2)
  workers[0].finish()
  pool.start(1, fast)
  assert.equal(started.at(-1), 6)
})

test('watch, fast, pause and resume keep the same current job and isolate other frames', (t) => {
  const { pool, workers, started, frames } = setup(t)
  pool.start(0, watch)
  assert.deepEqual(started, [0])
  pool.control(fast)
  assert.deepEqual(started, [0, 1, 2])
  pool.control({ ...fast, paused: true })
  assert.ok(workers.every((w) => w.last.paused))
  workers[2].finish()
  assert.deepEqual(started, [0, 1, 2])
  pool.control(watch)
  workers[1].send({ type: 'frame', frame: 1 })
  workers[0].send({ type: 'frame', frame: 0 })
  assert.deepEqual(frames, [0])
  assert.equal(workers[1].last.paused, true)
  workers[0].finish()
  pool.start(1, watch)
  assert.equal(workers[1].last.paused, false)
  assert.deepEqual(started, [0, 1, 2])
  pool.control(fast)
  assert.deepEqual(started, [0, 1, 2, 3, 4])
})

test('a failed worker stops the pool and late results cannot leak into another run', (t) => {
  const { pool, workers, faults, ended } = setup(t)
  pool.start(0, fast)
  workers[1].finish()
  workers[2].send({ type: 'fault', error: 'stopped' })
  workers[0].finish()
  assert.deepEqual(ended, [])
  assert.deepEqual(faults, ['stopped'])
  assert.ok(workers.every((w) => w.terminated))
  assert.equal(pool.ready.size, 0)
})

test('10,000 jobs finish exactly once in schedule order with six reusable workers', (t) => {
  const count = 10000
  const { pool, workers, started, ended } = setup(t, { count, limit: 6 })
  for (let i = 0; i < count; i++) {
    pool.start(i, fast)
    if (ended.length <= i) {
      // Finish later games first to exercise buffering throughout the run.
      const busy = [...pool.running.values()].reverse()
      for (const { worker } of busy) worker.finish()
    }
    assert.equal(ended.length, i + 1)
    assert.equal(ended[i], i)
  }
  assert.equal(workers.length, 6)
  assert.equal(pool.ready.size, 0)
  assert.deepEqual(started, ended)
})

test('unresponsive inference stops the batch without committing a forfeit', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { pool, workers, faults, ended } = setup(t, { count: 1 })
  globalThis.document = { hidden: false }
  t.after(() => { delete globalThis.document })
  pool.start(0, fast)
  t.mock.timers.tick(15000)
  assert.match(faults[0], /未响应/)
  assert.ok(workers[0].terminated)
  assert.deepEqual(ended, [])
})
