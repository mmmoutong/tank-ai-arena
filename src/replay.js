import { createGame, step } from './engine.js'
export function replay(record) {
  if (record.version !== 1) throw Error('此版本的回放暂不兼容')
  let g = createGame(record.job)
  const n = g.tanks.length
  return (frame) => {
    const target = Math.min(record.ticks, Math.max(0, Math.floor(frame)))
    if (g.tick > target) g = createGame(record.job)
    while (g.tick < target && !g.done) {
      const i = g.tick * n
      step(g, record.log.subarray(i, i + n))
    }
    return g
  }
}
