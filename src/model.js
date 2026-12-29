import * as ort from 'onnxruntime-web/wasm'
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { inspectModel } from './model-format.js'
import { observationEncoder, INPUTS, selectAction } from './features.js'
import { schedule, createGame, snapshot, step } from './engine.js'
import { config, createEntrant } from './runtime.js'

ort.env.wasm.wasmPaths = { wasm: new URL(wasm, self.location.href).href }
ort.env.wasm.numThreads = 1
ort.env.wasm.proxy = false

export async function openModel(bytes, measure) {
  const { info, data } = inspectModel(bytes)
  const session = await ort.InferenceSession.create(data, {
    executionProviders: ['wasm'],
    executionMode: 'sequential',
    graphOptimizationLevel: 'basic',
  })
  return {
    info,
    player(cfg) {
      const encode = observationEncoder(cfg)
      return {
        async decide(state, collision) {
          const start = measure ? performance.now() : 0
          const obs = new ort.Tensor('float32', encode(state, collision), [1, INPUTS])
          const ready = measure ? performance.now() : 0
          let logits
          try {
            logits = (await session.run({ obs })).logits
            if (measure) measure(ready - start, performance.now() - ready)
            return selectAction(logits.data)
          } finally {
            logits?.dispose()
            obs.dispose()
          }
        },
        close() {},
      }
    },
    close: () => session.release(),
  }
}

export async function probeModel(entry) {
  const times = []
  let features = 0,
    inference = 0,
    calls = 0,
    warmup
  const model = await openModel(entry.bytes, (a, b) => {
    calls++
    if (!warmup) {
      features += a
      inference += b
    }
  })
  try {
    const actions = new Set()
    for (const [mode, n] of [
      ['duel', 2],
      ['cup', 10],
    ]) {
      const job = schedule(mode, n, 1, 6825, 4, 5)[0]
      const g = createGame(job),
        me = g.tanks[0]
      const player = createEntrant(null, entry, config(g, me), new Map([[entry.hash, model]]))
      for (let i = 0; i < 72 && !g.done && me.alive; i++) {
        warmup = i < 2
        const state = snapshot(g),
          start = performance.now()
        const action = await player.decide(state, me.collision)
        if (!warmup) times.push(performance.now() - start)
        actions.add(action)
        const moves = new Uint8Array(n).fill(4)
        moves[0] = action
        step(g, moves)
      }
      player.close()
    }
    times.sort((a, b) => a - b)
    return {
      ...model.info,
      p95: times[Math.floor(times.length * 0.95)],
      calls,
      features: features / times.length,
      inference: inference / times.length,
      actions: actions.size,
    }
  } finally {
    await model.close()
  }
}
