// Deterministic model. No browser, wall-clock, or renderer dependencies.
export const RULES = Object.freeze({
  width: 960,
  height: 540,
  cell: 60,
  wallRadius: 3,
  radius: 13,
  speed: 108,
  reverse: 84,
  turn: 3.6,
  bulletSpeed: 240,
  bulletRadius: 3,
  bounces: 'unlimited',
  cooldown: 18,
  ammo: 5,
  lifetime: 600,
  hz: 60,
  limit: 5400,
})
const R = RULES,
  C = 16,
  rows = 9,
  N = C * rows
export function rng(seed) {
  let x = seed >>> 0
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0
    return x / 4294967296
  }
}
function shuffle(a, random) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
export function schedule(mode, n, maps, seed) {
  const jobs = []
  for (let m = 0; m < maps; m++) {
    const key = (seed + Math.imul(m, 2654435761)) >>> 0
    if (mode === 'duel') {
      for (let a = 0; a < n; a++)
        for (let b = a + 1; b < n; b++)
          for (const slots of [
            [a, b],
            [b, a],
          ])
            jobs.push({ seed: key, slots, map: m, duel: true })
    } else {
      const order = shuffle(
        Array.from({ length: n }, (_, i) => i),
        rng(key ^ 0x8791),
      )
      for (let i = 0; i < n; i++) {
        jobs.push({ seed: key, slots: order.slice(), map: m, duel: false })
        order.unshift(order.pop())
      }
    }
  }
  return jobs
}
export function maze(seed, count) {
  const rand = rng(seed),
    edges = [],
    walls = [],
    root = Array.from({ length: N }, (_, i) => i)
  function find(i) {
    while (root[i] !== i) i = root[i]
    return i
  }
  for (let i = 0; i < N; i++) {
    let x = (i % C) * 60,
      y = Math.floor(i / C) * 60
    if (x) edges.push([i, i - 1, x, y, x, y + 60])
    if (y) edges.push([i, i - C, x, y, x + 60, y])
  }
  // A spanning tree guarantees reachability. Extra openings make loops.
  for (const [a, b, ...w] of shuffle(edges, rand)) {
    const l = find(a),
      r = find(b)
    if (l !== r) root[l] = r
    else if (rand() < 0.72) walls.push(w)
  }
  const W = R.width,
    H = R.height
  walls.push([3, 3, W - 3, 3], [3, H - 3, W - 3, H - 3], [3, 3, 3, H - 3], [W - 3, 3, W - 3, H - 3])
  const cells = Array.from({ length: N }, (_, i) => ({
    x: (i % C) * 60 + 30,
    y: Math.floor(i / C) * 60 + 30,
  }))
  const spawn = [cells[Math.floor(rand() * N)]]
  while (spawn.length < count) {
    let best = 0,
      p
    for (const c of cells) {
      const d = Math.min(...spawn.map((s) => (s.x - c.x) ** 2 + (s.y - c.y) ** 2)) * (0.6 + 0.4 * rand())
      if (d > best) {
        p = c
        best = d
      }
    }
    spawn.push(p)
  }
  return { walls, spawn: spawn.map(({ x, y }) => ({ x, y, angle: Math.atan2(H / 2 - y, W / 2 - x) })) }
}
const clamp = (x, a, b) => Math.min(b, Math.max(a, x))
function nearby(walls) {
  const grid = Array.from({ length: N }, () => [])
  for (const w of walls) {
    const [a, b, c, d] = w
    for (
      let y = Math.max(0, Math.floor((b - 22) / 60));
      y <= Math.min(rows - 1, Math.floor((d + 22) / 60));
      y++
    )
      for (
        let x = Math.max(0, Math.floor((a - 22) / 60));
        x <= Math.min(C - 1, Math.floor((c + 22) / 60));
        x++
      )
        grid[y * C + x].push(w)
  }
  return grid
}
const at = (g, x, y) => g.grid[clamp(Math.floor(y / 60), 0, 8) * C + clamp(Math.floor(x / 60), 0, 15)]
export function createGame(job, layout = maze(job.seed, job.slots.length)) {
  const { walls, spawn } = layout
  const tanks = job.slots.map((id, i) => ({
    ...spawn[i],
    id,
    vx: 0,
    vy: 0,
    alive: true,
    cooldown: 0,
    ammo: 5,
    kills: 0,
    death: 0,
  }))
  return {
    job,
    walls,
    grid: nearby(walls),
    tanks,
    bullets: [],
    events: [],
    tick: 0,
    done: false,
    nextBullet: 0,
  }
}
export function snapshot(g) {
  return {
    tick: g.tick,
    tanks: g.tanks.map(({ id, x, y, angle, vx, vy, alive }) => ({ id, x, y, angle, vx, vy, alive })),
    bullets: g.bullets,
  }
}
function pushWalls(g, t) {
  for (const [a, b, c, d] of at(g, t.x, t.y)) {
    const x = t.x - clamp(t.x, a, c),
      y = t.y - clamp(t.y, b, d),
      sq = x * x + y * y
    if (sq < 256 && sq > 0) {
      const f = 16 / Math.sqrt(sq) - 1
      t.x += x * f
      t.y += y * f
    }
  }
}
// Input byte: ternary movement + ternary turn + fire. 4 = idle, 255 = forfeit.
export function pack(move, turn, fire) {
  return move + 1 + (turn + 1) * 3 + (fire ? 9 : 0)
}
function moveAll(g, actions) {
  const ts = g.tanks
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i],
      a = actions[i]
    if (!t.alive) continue
    t.px = t.x
    t.py = t.y
    if (t.cooldown) t.cooldown--
    if (a === 255) continue
    t.angle += ((Math.floor((a % 9) / 3) - 1) * R.turn) / 60
    t.angle = Math.atan2(Math.sin(t.angle), Math.cos(t.angle))
    const v = [-R.reverse, 0, R.speed][a % 3] / 60
    t.x += v * Math.cos(t.angle)
    t.y += v * Math.sin(t.angle)
    pushWalls(g, t)
  }
  for (let i = 0; i < ts.length; i++)
    for (let j = i + 1; j < ts.length; j++) {
      const a = ts[i],
        b = ts[j],
        dx = b.x - a.x,
        dy = b.y - a.y
      if (a.alive && b.alive && dx * dx + dy * dy < 26 * 26) {
        // Both yield. Restore last legal positions below if a chain is blocked.
        const f = (26 / Math.sqrt(dx * dx + dy * dy) - 1) * 0.5
        a.x -= dx * f
        a.y -= dy * f
        b.x += dx * f
        b.y += dy * f
        pushWalls(g, a)
        pushWalls(g, b)
      }
    }
  for (let pass = 0; pass < ts.length; pass++) {
    let blocked = false
    for (let i = 0; i < ts.length; i++)
      for (let j = i + 1; j < ts.length; j++) {
        const a = ts[i],
          b = ts[j]
        if (a.alive && b.alive && (a.x - b.x) ** 2 + (a.y - b.y) ** 2 < 675.99999) {
          a.x = a.px
          a.y = a.py
          b.x = b.px
          b.y = b.py
          blocked = true
        }
      }
    if (!blocked) break
  }
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i],
      a = actions[i]
    if (!t.alive) continue
    t.vx = (t.x - t.px) * 60
    t.vy = (t.y - t.py) * 60
    if (a >= 9 && a <= 17 && !t.cooldown && t.ammo) {
      t.ammo--
      t.cooldown = R.cooldown
      const dx = Math.cos(t.angle),
        dy = Math.sin(t.angle)
      // Start inside hull, before any wall, so a flush shot cannot jump a wall.
      g.bullets.push({
        id: g.nextBullet++,
        owner: t.id,
        x: t.x + dx * 9,
        y: t.y + dy * 9,
        vx: dx * R.bulletSpeed,
        vy: dy * R.bulletSpeed,
        ttl: R.lifetime,
        bounces: 0,
      })
    }
  }
}
// Sweep a point against wall capsules expanded by projectile radius.
// At flat corners resolve both contact normals, including exact ties.
function fly(g, p) {
  let remain = 1 / 60
  for (let iteration = 0; iteration < 4 && remain > 1e-10; iteration++) {
    let first = remain + 1,
      nx = 0,
      ny = 0
    const { x, y, vx, vy } = p
    function hit(t, ax, ay) {
      if (t < -1e-8 || t > remain || t > first + 1e-9 || vx * ax + vy * ay >= -1e-8) return
      if (t < first - 1e-9) {
        nx = ax
        ny = ay
        first = Math.max(0, t)
      } else if (Math.abs(nx * ay - ny * ax) > 1e-6) {
        nx += ax
        ny += ay
      }
    }
    for (const [a, b, c, d] of at(g, x, y)) {
      if (x < a - 10 || x > c + 10 || y < b - 10 || y > d + 10) continue
      if (a === c && vx) {
        const side = -Math.sign(vx),
          t = (a + side * 6 - x) / vx,
          h = y + t * vy
        if (h >= b && h <= d) hit(t, side, 0)
      } else if (b === d && vy) {
        const side = -Math.sign(vy),
          t = (b + side * 6 - y) / vy,
          h = x + t * vx
        if (h >= a && h <= c) hit(t, 0, side)
      }
      for (let k = 0; k < 2; k++) {
        const dx = x - (k ? c : a),
          dy = y - (k ? d : b),
          v = dx * vx + dy * vy
        if (v >= 0 || dx * dx + dy * dy > 100) continue
        const disc = v * v - 57600 * (dx * dx + dy * dy - 36)
        if (disc >= 0) {
          const t = (-v - Math.sqrt(disc)) / 57600
          hit(t, (dx + vx * t) / 6, (dy + vy * t) / 6)
        }
      }
    }
    let dt = Math.min(first, remain),
      victim = null
    for (const tank of g.tanks) {
      if (!tank.alive || (p.owner === tank.id && !p.bounces)) continue
      const dx = x - tank.x,
        dy = y - tank.y,
        sq = dx * dx + dy * dy
      if (sq > 400) continue
      const v = dx * vx + dy * vy,
        disc = v * v - 57600 * (sq - 256)
      if (disc < 0) continue
      let t = sq <= 256 ? 0 : (-v - Math.sqrt(disc)) / 57600
      if (t >= 0 && t <= dt) {
        dt = t
        victim = tank
      }
    }
    p.x += vx * dt
    p.y += vy * dt
    if (victim) return victim
    if (first > remain) break
    remain -= dt
    if (nx * nx + ny * ny > 1.001) {
      p.vx = -vx
      p.vy = -vy
    } else {
      const f = 2 * (vx * nx + vy * ny)
      p.vx -= nx * f
      p.vy -= ny * f
    }
    p.bounces++
  }
}
export function step(g, actions) {
  if (g.done) return
  moveAll(g, actions)
  g.tick++
  const dead = new Map(),
    ts = g.tanks
  for (let i = 0; i < ts.length; i++) if (ts[i].alive && actions[i] === 255) dead.set(ts[i], null)
  const left = []
  for (const p of g.bullets) {
    const hit = fly(g, p)
    p.ttl--
    if (hit && !dead.has(hit)) dead.set(hit, p)
    if (hit || !p.ttl) ts.find((t) => t.id === p.owner).ammo++
    else left.push(p)
  }
  g.bullets = left
  for (const [t, p] of dead) {
    t.alive = false
    t.death = g.tick
    if (p && p.owner !== t.id) ts.find((a) => a.id === p.owner).kills++
    g.events.push({
      tick: g.tick,
      target: t.id,
      by: p?.owner ?? null,
      bounces: p?.bounces || 0,
      x: t.x,
      y: t.y,
    })
  }
  if (g.tick >= R.limit || (dead.size && ts.filter((t) => t.alive).length <= 1)) {
    g.done = true
    g.result = score(ts, g.tick, g.job.duel)
  }
}
export function score(ts, tick, duel) {
  return ts
    .map((t) => {
      const end = t.death || Infinity,
        above = ts.filter((u) => (u.death || Infinity) > end).length
      const ties = ts.filter((u) => t.death === u.death).length
      const rank = 1 + above + (ties - 1) / 2
      return {
        id: t.id,
        rank,
        points: ts.length + (duel ? 0 : 1) - rank,
        kills: t.kills,
        ticks: t.death || tick,
        win: rank === 1,
      }
    })
    .sort((a, b) => a.rank - b.rank)
}
