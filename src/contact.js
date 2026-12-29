// Only v5 uses the iterative solver. Old action logs rely on the single v4 pass.
export function resetContact(t) {
  t.contact = { blockedByWall: false, blockedByTank: false, wallNormal: [0, 0] }
}

export function resolveContacts(g, pushWalls) {
  const live = g.tanks.filter((t) => t.alive)
  // Project each pair apart again after walls absorb a share of a correction.
  // Tiny residuals or impossible chains use the legacy legal-position fallback.
  for (let pass = 0; pass < 32; pass++) {
    let free = true
    for (let i = 0; i < live.length; i++) {
      const a = live[i]
      for (let j = i + 1; j < live.length; j++) {
        const b = live[j]
        const dx = b.x - a.x,
          dy = b.y - a.y
        if (dx * dx + dy * dy >= 676 - 1e-8) continue
        a.contact.blockedByTank = b.contact.blockedByTank = true
        free = false
        const d = Math.hypot(dx, dy)
        if (!d) continue
        const share = (26 / d - 1) / 2
        a.x -= dx * share
        a.y -= dy * share
        b.x += dx * share
        b.y += dy * share
        pushWalls(g, a)
        pushWalls(g, b)
      }
    }
    if (free) break
  }
}

export function recordContact(g, t, nearby) {
  const c = t.contact
  c.touchingWall = false
  for (const [x, y, u, v] of nearby) {
    const dx = t.x - Math.max(x, Math.min(u, t.x)),
      dy = t.y - Math.max(y, Math.min(v, t.y))
    if (dx * dx + dy * dy > 256.00001) continue
    c.touchingWall = true
    c.wallNormal = [dx / 16, dy / 16]
    break
  }
  const distance = Math.hypot(t.x - t.px, t.y - t.py)
  const stopped = t.move && distance < 0.25 && (c.blockedByTank || c.blockedByWall)
  c.stuckTicks = stopped ? (t.collision?.stuckTicks ?? 0) + 1 : 0
  const h = (g.histories[t.id] ??= [])
  if (h.length === 60) h.shift()
  h.push({ x: t.px, y: t.py, move: t.move, distance })
  let last = 0
  c.directionChanges = c.travelDistance = 0
  c.windowTicks = h.length
  for (const s of h) {
    if (s.move && last === -s.move) c.directionChanges++
    if (s.move) last = s.move
    c.travelDistance += s.distance
  }
  c.displacement = Math.hypot(t.x - h[0].x, t.y - h[0].y)
  t.collision = c
  delete t.contact
}
