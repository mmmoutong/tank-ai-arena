import { cellOf, center, distance2, clearPath, stageAt, routes } from './zone.js'

export const itemRules = {
  dropInterval: 300,
  preview: 120,
  pickupRadius: 20,
  pickupLife: 600,
  rapidDuration: 240,
  rapidCooldown: 7,
  superBounces: 10,
  mineArm: 60,
  mineDelay: 36,
  mineLife: 480,
  mineTrigger: 26,
  mineBlast: 36,
  mineHit: 10,
}
const I = itemRules
export const itemNames = { rapid: '极速装填', super: '超级反弹', mine: '地雷' }
export const itemColors = { rapid: '#ffdc69', super: '#c59bff', mine: '#ff876a' }

function landingCell(g, at) {
  const cells = g.stages[stageAt(at)]
  if (!cells.length) return
  const players = g.tanks.filter((t) => t.alive)
  const paths = players.map((t) => routes(g.edges, cellOf(t)).dist)
  let best = -Infinity,
    choice
  for (const id of cells) {
    const d = paths.map((path) => path[id]).sort((a, b) => a - b)
    // Prefer a contested junction over a dead end or a tank's current cell.
    const score =
      g.dropRandom() * 5 +
      Math.min(g.edges[id].length, 3) -
      Math.abs(d[1] - d[0]) -
      (d[0] < 2 ? 10 : 0) -
      (d[0] > 6 ? d[0] - 6 : 0) -
      (g.pickups.some((p) => cellOf(p) === id) ? 20 : 0)
    if (score > best) {
      choice = id
      best = score
    }
  }
  return choice
}

// Called before publishing this tick's snapshot. Landing and zone times cannot
// drift with fast-forward or a suspended browser tab.
export function updateItems(g) {
  const tick = g.tick
  g.pickups = g.pickups.filter((p) => tick < p.expireTick && g.safe.has(cellOf(p)))
  g.mines = g.mines.filter((m) => tick < m.expireTick)
  if ((tick + I.preview) % I.dropInterval === 0) {
    const readyTick = tick + I.preview
    const cell = landingCell(g, readyTick)
    if (cell !== undefined) {
      const type = Object.keys(itemNames)[Math.floor(g.dropRandom() * 3)]
      g.drop = {
        id: readyTick / I.dropInterval,
        type,
        ...center(cell),
        readyTick,
        expireTick: readyTick + I.pickupLife,
      }
      g.timeline.push({ type: 'preview', tick, item: type, ...center(cell) })
    }
  }
  if (g.drop?.readyTick === tick) {
    g.pickups.push(g.drop)
    g.timeline.push({ type: 'drop', tick, item: g.drop.type, x: g.drop.x, y: g.drop.y })
    g.drop = null
  }
}

export function collect(g) {
  g.pickups = g.pickups.filter((p) => {
    let winner = null,
      best = Infinity
    for (const t of g.tanks) {
      if (!t.alive || t.item) continue
      const d = distance2(t, p)
      if (d > I.pickupRadius ** 2 || !clearPath(t, p, g.walls)) continue
      if (d < best) {
        winner = t
        best = d
      } else if (d === best) winner = null
    }
    if (!winner) return true
    winner.item = p.type
    g.timeline.push({ type: 'pickup', tick: g.tick, by: winner.id, item: p.type, x: p.x, y: p.y })
    return false
  })
}

export function useItem(g, t) {
  const item = t.item
  if (!item) return
  if (item === 'mine') {
    if (g.mines.some((m) => m.owner === t.id)) return
    g.mines.push({
      id: g.nextMine++,
      owner: t.id,
      x: t.x,
      y: t.y,
      armTick: g.tick + I.mineArm,
      expireTick: g.tick + I.mineLife,
      explodeTick: null,
    })
  } else if (item === 'rapid') {
    if (t.rapidUntil > g.tick) return
    t.rapidUntil = g.tick + I.rapidDuration
  } else {
    if (t.superReady) return
    t.superReady = true
  }
  t.item = null
  g.timeline.push({ type: 'use', tick: g.tick + 1, by: t.id, item, x: t.x, y: t.y })
}

// Sweep the projectile segment, stopping at the nearest mine before any wall.
export function mineIntercept(g, p, duration) {
  let mine = null,
    time = duration
  for (const m of g.mines) {
    if (m.owner === p.owner && g.tick - 1 < m.armTick) continue
    const x = p.x - m.x,
      y = p.y - m.y
    if (Math.abs(x) > 14 || Math.abs(y) > 14) continue
    const d = x * x + y * y - I.mineHit ** 2,
      v = x * p.vx + y * p.vy
    const disc = v * v - 57600 * d
    if (disc < 0) continue
    const dt = d <= 0 ? 0 : (-v - Math.sqrt(disc)) / 57600
    if (dt < 0 || dt > time || !clearPath(m, p, g.walls)) continue
    time = dt
    mine = m
  }
  if (!mine) return false
  mine.explodeTick = g.tick - 1
  return true
}

export function resolveMines(g, dead) {
  g.mines = g.mines.filter((m) => {
    if (
      m.explodeTick === null &&
      g.tick - 1 >= m.armTick &&
      g.tanks.some(
        (t) =>
          t.alive &&
          !dead.has(t) &&
          t.id !== m.owner &&
          distance2(m, t) <= I.mineTrigger ** 2 &&
          clearPath(m, t, g.walls),
      )
    ) {
      m.explodeTick = g.tick - 1 + I.mineDelay
      m.expireTick = Math.max(m.expireTick, m.explodeTick + 1)
      g.timeline.push({ type: 'armed', tick: g.tick, by: m.owner, x: m.x, y: m.y })
    }
    if (m.explodeTick === null || m.explodeTick > g.tick - 1) return true
    for (const t of g.tanks)
      if (t.alive && !dead.has(t) && distance2(m, t) <= I.mineBlast ** 2 && clearPath(m, t, g.walls))
        dead.set(t, { owner: m.owner, cause: 'mine', bounces: 0 })
    g.timeline.push({ type: 'blast', tick: g.tick, by: m.owner, x: m.x, y: m.y })
    return false
  })
}
