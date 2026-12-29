import { createGame, step, RULES, arenaRules } from './engine.js'
export function replay(record) {
  if (record.version !== (record.job?.version === 4 ? 2 : 1)) throw Error('此版本的回放暂不兼容')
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

// Ignore scores and event lists supplied by backups. Rebuild them from the
// original versioned schedule and validated action bytes.
export function restoreRecord(job, v) {
  const maxLength =
    4 * Math.ceil(((job.version === 4 ? arenaRules.limit : RULES.limit) * job.slots.length) / 3)
  if (typeof v.log !== 'string' || v.log.length > maxLength) throw Error('回放记录过长')
  let log
  try { log = Uint8Array.from(atob(v.log), (c) => c.charCodeAt(0)) } catch { throw Error('回放动作记录损坏，导入已取消') }
  const ticks = log.length / job.slots.length
  if (
    !Number.isInteger(ticks) ||
    ticks < 1 ||
    ticks > (job.version === 4 ? arenaRules.limit : RULES.limit) ||
    log.some((n) => n > (job.version === 4 ? 35 : 17) && n !== 255)
  )
    throw Error('回放指令无效')
  const errors = (Array.isArray(v.errors) ? v.errors : [])
    .slice(0, 96)
    .filter(
      (e) => e && Number.isInteger(e.tick) && job.slots.includes(e.id) && typeof e.message === 'string',
    )
    .map((e) => ({ id: e.id, tick: e.tick, message: e.message.slice(0, 200) }))
  const rec = { version: job.version === 4 ? 2 : 1, job, ticks, log, errors },
    g = replay(rec)(ticks)
  if (!g.done || g.tick !== ticks) throw Error('不完整的回放')
  return { ...rec, result: g.result, events: g.events, timeline: g.timeline }
}
