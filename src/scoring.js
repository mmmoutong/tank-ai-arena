import { clearPath, distance2 } from './zone.js'

// Track one actual straight segment at a time. Work only inside the short
// response window, never rerun contestants to guess what they intended.
export function observeThreat(g, p) {
  if (g.job.duel || p.ttl < 6 || g.pressClaims.has(p.id)) return
  const active = g.threats.get(p.id)
  if (active?.bounce === p.bounces) return
  if (active) g.threats.delete(p.id)
  if (!g.tanks.some((t) => t.id === p.owner && t.alive)) return
  let candidate
  for (const t of g.tanks) {
    if (!t.alive || t.id === p.owner || distance2(t, p) > 156 ** 2) continue
    const dx = t.x - p.x,
      dy = t.y - p.y,
      vx = t.vx - p.vx,
      vy = t.vy - p.vy
    const a = vx * vx + vy * vy,
      b = dx * vx + dy * vy
    const disc = b * b - a * (dx * dx + dy * dy - 256)
    if (b >= 0 || disc < 0) continue
    const dt = (-b - Math.sqrt(disc)) / a
    const steps = Math.ceil(dt * 60)
    if (steps < 6 || steps > 24 || steps >= p.ttl) continue
    const point = { x: t.x + t.vx * dt, y: t.y + t.vy * dt }
    if (!clearPath(t, point, g.walls, 15.99)) continue
    if (candidate && (dt > candidate.dt || (dt === candidate.dt && t.id > candidate.target))) continue
    candidate = {
      by: p.owner,
      target: t.id,
      bullet: p.id,
      bounce: p.bounces,
      dt,
      point,
      start: g.tick - 1,
      until: g.tick - 1 + steps,
      heading: t.angle,
      speed: t.move,
    }
  }
  if (candidate) g.threats.set(p.id, candidate)
}

export function checkThreat(g, p, removed, dead) {
  const threat = g.threats.get(p.id)
  if (!threat) return
  if (removed || threat.bounce !== p.bounces) {
    g.threats.delete(p.id)
    return
  }
  const t = g.tanks.find((t) => t.id === threat.target)
  if (t.angle !== threat.heading || t.move !== threat.speed) threat.changed = true
  if (g.tick < threat.until) return
  g.threats.delete(p.id)
  if (!t.alive || dead.has(t) || !threat.changed || distance2(t, threat.point) < 10 ** 2) return
  // Finalize only once the projectile has expired or the round ends. A
  // subsequent kill from the same projectile must not also score pressure.
  g.pressClaims.set(p.id, {
    type: 'pressure',
    tick: g.tick,
    by: p.owner,
    target: t.id,
    bullet: p.id,
    x: t.x,
    y: t.y,
    from: threat.start,
    expected: threat.point,
  })
}

export function settlePressure(g, removed, done) {
  for (const [id, e] of g.pressClaims) {
    if (removed.has(id) && removed.get(id)) {
      g.pressClaims.delete(id)
      continue
    }
    if (!done && !removed.has(id)) continue
    g.pressClaims.delete(id)
    const shooter = g.tanks.find((t) => t.id === e.by)
    if (shooter.death && shooter.death <= e.tick) continue
    if (g.tanks.some((t) => t.id === e.target && t.death === e.tick)) continue
    const key = e.by + ':' + e.target
    const ticks = g.pressHistory.get(key) ?? []
    if (ticks.some((t) => Math.abs(t - e.tick) < 60)) continue
    ticks.push(e.tick)
    g.pressHistory.set(key, ticks)
    shooter.pressures++
    g.timeline.push({ ...e, confirmed: g.tick })
    g.timeline.sort((a, b) => a.tick - b.tick)
  }
}

export function arenaScore(tanks, tick, duel) {
  return tanks
    .map((t) => {
      const end = t.death || Infinity
      const above = tanks.filter((u) => (u.death || Infinity) > end).length
      const tied = tanks.filter((u) => u.death === t.death).length
      const rank = 1 + above + (tied - 1) / 2
      const win = rank === 1 && !t.death
      const row = {
        id: t.id,
        rank,
        win,
        kills: t.kills,
        pressures: t.pressures ?? 0,
        ticks: t.death || tick,
        forfeit: !!t.forfeit,
      }
      if (duel) return { ...row, points: win ? 100 : rank === 1.5 ? 50 : 0 }
      const placement = (15 * (tanks.length - rank)) / (tanks.length - 1)
      const combat = Math.min(t.kills, 5) * 10
      const pressure = Math.min(row.pressures, 3) * 5
      const victory = win ? 20 : 0
      return {
        ...row,
        placement,
        combat,
        pressure,
        victory,
        points: placement + combat + pressure + victory,
      }
    })
    .sort((a, b) => a.rank - b.rank || a.id - b.id)
}
