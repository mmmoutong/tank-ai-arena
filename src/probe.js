import { createEntrant, config } from './runtime.js'
import { createGame, schedule, snapshot, step } from './engine.js'
import { updateZone } from './zone.js'
import { updateItems } from './items.js'

// A real opening, followed by isolated stress fixtures. No probe is a ranked match.
export function probe(mod, code) {
  const warnings = []
  let calls = 0,
    peak = 0
  for (const [title, n, start] of [
    ['开局禁射', 2, 0],
    ['密集弹幕', 10, 120],
    ['末段回头弹', 2, 240],
    ['补给与地雷', 4, 779],
    ['缩圈转移', 4, 1498],
    ['非连续编号单挑', 2, 3898],
  ]) {
    const job = schedule(n === 2 ? 'duel' : 'cup', n, 1, 9305 + start, 4, 5)[0]
    if (start === 3898) job.slots = [7, 2]
    const g = createGame(job),
      me = g.tanks[0]
    const bot = createEntrant(mod, { code }, config(g, me))
    let streak = 0,
      first
    try {
      for (let i = 0; i < (start === 0 ? 125 : 18) && me.alive && !g.done; i++) {
        if (i === 1 && start) {
          g.tick = start
          updateZone(g)
          updateItems(g)
          if (start === 120 || start === 240) {
            for (const t of start === 120 ? g.tanks : [me]) {
              for (let j = 0; j < (start === 120 ? 4 : 1); j++) {
                const angle = (j * Math.PI) / 2,
                  dx = Math.cos(angle),
                  dy = Math.sin(angle)
                g.bullets.push({
                  id: g.nextBullet++,
                  owner: t.id,
                  x: t.x + 26 * dx,
                  y: t.y + 26 * dy,
                  vx: -240 * dx,
                  vy: -240 * dy,
                  bounces: 5,
                  remaining: 0,
                  super: false,
                  ttl: 90,
                })
                t.ammo--
              }
            }
          }
          if (start === 779) {
            me.item = 'super'
            const t = g.tanks[1]
            g.mines.push({
              id: g.nextMine++,
              owner: t.id,
              x: t.x,
              y: t.y,
              armTick: 780,
              expireTick: 1200,
              explodeTick: null,
            })
          }
        }
        const actions = Array(n).fill(4)
        calls++
        try {
          actions[0] = bot.call(JSON.stringify(snapshot(g)), me.cooldown, me.ammo, me.collision)
          peak = Math.max(peak, 32 - bot.budget)
          streak = 0
        } catch (e) {
          const message = title + ' · 第 ' + g.tick + ' 步 · ' + e.message
          first ??= message
          if (++streak === 3) throw Error(first + ' · 连续三次错误，实战将异常出局')
          warnings.push(message)
        }
        step(g, actions)
      }
    } finally {
      bot.close()
    }
  }
  return {
    calls,
    peak,
    warning: warnings.length ? warnings[0] + ' · 共 ' + warnings.length + ' 次可恢复错误' : '',
  }
}
