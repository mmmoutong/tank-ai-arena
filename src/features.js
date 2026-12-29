import { dangerEstimator } from './engine.js'
import { graph, routes, cellOf, distance2, clearPath } from './zone.js'

export const INPUTS = 384
const item = (type) => (({ rapid: 1, super: 2, mine: 3 })[type] ?? 0) / 3

// obs-v1. Public observations only, no access to future games or opponent actions.
export function observationEncoder(cfg) {
  const edges = graph(cfg.walls)
  const hazard = dangerEstimator(cfg.walls)
  const maze = edges.map((neighbors, i) =>
    [i - 16, i + 1, i + 16, i - 1].reduce(
      (mask, k, j) => (neighbors.includes(k) ? mask : mask | (1 << j)),
      0,
    ),
  )
  const paths = new Map()
  return (s, c) => {
    const me = s.tanks.find((t) => t.id === cfg.id)
    const here = cellOf(me)
    if (!paths.has(here)) paths.set(here, routes(edges, here).dist)
    const dist = paths.get(here)
    const nearest = (list) => list.slice().sort((a, b) => distance2(a, me) - distance2(b, me) || a.id - b.id)
    const foes = nearest(s.tanks.filter((t) => t.alive && t !== me))
    const a = new Float32Array(INPUTS)
    const rel = (t) => [(t.x - me.x) / 960, (t.y - me.y) / 540]
    const zone = s.zone
    a.set([
      +(cfg.mode === 'duel'),
      s.tick / 4020,
      foes.length / 9,
      me.x / 960,
      me.y / 540,
      Math.cos(me.angle),
      Math.sin(me.angle),
      me.vx / 108,
      me.vy / 108,
      me.ammo / 5,
      me.cooldown / 18,
      item(me.item),
      +me.superReady,
      Math.max(0, me.rapidUntil - s.tick) / 240,
      me.outsideTicks / 120,
      zone.phase / 6,
      zone.nextTick === null ? 0 : (zone.nextTick - s.tick) / 900,
      +(c?.touchingWall ?? false),
      +(c?.blockedByWall ?? false),
      +(c?.blockedByTank ?? false),
      ...(c?.wallNormal ?? [0, 0]),
      Math.min(c?.stuckTicks ?? 0, 60) / 60,
      (c?.directionChanges ?? 0) / 60,
      (c?.displacement ?? 0) / 108,
      (c?.travelDistance ?? 0) / 108,
      ...[here - 16, here + 1, here + 16, here - 1].map((k) => +edges[here].includes(k)),
      +(s.tick >= 60),
      (c?.windowTicks ?? 0) / 60,
    ])
    foes.forEach((t, i) =>
      a.set(
        [
          ...rel(t),
          t.vx / 108,
          t.vy / 108,
          Math.cos(t.angle),
          Math.sin(t.angle),
          t.ammo / 5,
          t.cooldown / 18,
          dist[cellOf(t)] / 144,
          +clearPath(me, t, cfg.walls, 6),
        ],
        32 + 10 * i,
      ),
    )
    nearest(s.bullets)
      .slice(0, 10)
      .forEach((p, i) =>
        a.set(
          [
            ...rel(p),
            p.vx / 240,
            p.vy / 240,
            p.remaining / 10,
            p.ttl / 600,
            +(p.owner === me.id),
            hazard(me, p),
          ],
          122 + 8 * i,
        ),
      )
    nearest(s.mines)
      .slice(0, 4)
      .forEach((m, i) =>
        a.set(
          [
            ...rel(m),
            +(m.owner === me.id),
            +(m.armTick <= s.tick),
            m.explodeTick === null ? -1 : (m.explodeTick - s.tick) / 36,
          ],
          202 + 5 * i,
        ),
      )
    nearest(s.pickups)
      .slice(0, 3)
      .forEach((p, i) => a.set([...rel(p), item(p.type), (p.expireTick - s.tick) / 600], 222 + 4 * i))
    if (s.drop) a.set([...rel(s.drop), item(s.drop.type), (s.drop.readyTick - s.tick) / 120], 234)
    a[238] = zone.cells.includes(here) ? 1 : 0
    a[239] = zone.nextCells.includes(here) ? 1 : 0
    for (let i = 0; i < 144; i++) a[240 + i] = maze[i] / 64
    for (const i of zone.cells) a[240 + i] += 0.25
    for (const i of zone.nextCells) a[240 + i] += 0.5
    return a
  }
}

export function selectAction(scores) {
  if (scores?.length !== 36 || !scores.every(Number.isFinite)) throw Error('logits 必须是 36 个有限分数')
  let best = 0
  for (let i = 1; i < 36; i++) if (scores[i] > scores[best]) best = i
  return best
}
