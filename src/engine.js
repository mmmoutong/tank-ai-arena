import { resetContact, resolveContacts, recordContact } from './contact.js'
import { zoneRules, chooseSpawns, buildZones, updateZone, outside } from './zone.js'
import { itemRules, collect, updateItems, useItem, mineIntercept, resolveMines } from './items.js'
import { arenaScore, observeThreat, checkThreat, settlePressure } from './scoring.js'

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
export const arenaRules = Object.freeze({
  ...RULES,
  ...zoneRules,
  ...itemRules,
  bounces: 5,
  limit: zoneRules.closeTick + zoneRules.outsideLimit,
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
// Backups use the schedule version to reconstruct both maps and scoring.
export const scheduleVersion = 4
export const usesBalancedScoring = (version) => version >= 3
export function schedule(mode, n, maps, seed, version = scheduleVersion, physics = 4) {
  if (version === 1) return legacySchedule(mode, n, maps, seed)
  if (version !== 2 && version !== 3 && version !== scheduleVersion) throw Error('不支持的赛程版本')
  const random = rng(seed)
  const players = Array.from({ length: n }, (_, i) => i)
  const jobs = []
  function add(slots) {
    // The full-period RNG and odd multiplier keep map seeds distinct and
    // separate the maze generator's sequence from the schedule's sequence.
    const key = Math.imul(random() * 4294967296, 2654435761) >>> 0
    jobs.push({
      seed: key,
      slots: shuffle(slots, random),
      map: jobs.length,
      duel: mode === 'duel',
      randomSpawn: true,
      ...(version >= 4 ? { version, mode } : {}),
      ...(version === 4 && physics === 5 ? { physics: 5 } : {}),
      balancedScoring: usesBalancedScoring(version),
    })
  }
  for (let i = 0; i < maps; i++) {
    if (mode !== 'duel') add(players.slice())
    else {
      const pairs = []
      for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) pairs.push([a, b])
      for (const pair of shuffle(pairs, random)) add(pair)
    }
  }
  return jobs
}

// Version 1 saves depend on the original slot rotation and inward-facing spawns.
function legacySchedule(mode, n, maps, seed) {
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
export function maze(seed, count, randomSpawn = false, modern = false) {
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
    else if (rand() < (modern ? 0.65 : 0.72)) walls.push(w)
  }
  const W = R.width,
    H = R.height
  walls.push([3, 3, W - 3, 3], [3, H - 3, W - 3, H - 3], [3, 3, 3, H - 3], [W - 3, 3, W - 3, H - 3])
  const cells = Array.from({ length: N }, (_, i) => ({
    x: (i % C) * 60 + 30,
    y: Math.floor(i / C) * 60 + 30,
  }))
  if (modern) {
    const spawn = chooseSpawns(shuffle(cells, rng(seed ^ 0x653311)), walls, count, rng(seed ^ 0x7a917))
    return spawn ? { walls, spawn } : null
  }
  if (randomSpawn) {
    const spawn = shuffle(cells, rand).slice(0, count)
    for (const tank of spawn) tank.angle = rand() * 2 * Math.PI - Math.PI
    return { walls, spawn }
  }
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
function layoutFor(job) {
  if (job.version !== 4) return maze(job.seed, job.slots.length, job.randomSpawn)
  for (let i = 0; i < 64; i++) {
    const layout = maze((job.seed + Math.imul(i, 0x7533fe1d)) >>> 0, job.slots.length, true, true)
    if (layout) return layout
  }
  throw Error('无法生成合规出生点')
}
export function createGame(job, layout = layoutFor(job)) {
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
    ...(job.version === 4
      ? {
          outsideTicks: 0,
          item: null,
          rapidUntil: 0,
          superReady: false,
          pressures: 0,
          move: 0,
          lastShot: -100,
        }
      : {}),
  }))
  const g = {
    job,
    walls,
    grid: nearby(walls),
    ...(job.physics === 5 ? { histories: [] } : {}),
    tanks,
    bullets: [],
    events: [],
    tick: 0,
    done: false,
    nextBullet: 0,
  }
  if (job.version === 4) {
    Object.assign(g, buildZones(walls, rng(job.seed ^ 0x75652)), {
      dropRandom: rng(job.seed ^ 0xc557ae),
      drop: null,
      pickups: [],
      mines: [],
      nextMine: 0,
      timeline: [],
      fx: [],
      threats: new Map(),
      pressClaims: new Map(),
      pressHistory: new Map(),
    })
    updateZone(g)
  }
  return g
}
export function snapshot(g) {
  if (g.zone)
    return {
      tick: g.tick,
      zone: g.zone,
      drop: g.drop,
      pickups: g.pickups,
      mines: g.mines,
      bullets: g.bullets,
      tanks: g.tanks.map(
        ({ id, x, y, angle, vx, vy, alive, item, rapidUntil, superReady, outsideTicks, cooldown, ammo }) => ({
          id,
          x,
          y,
          angle,
          vx,
          vy,
          alive,
          item,
          rapidUntil,
          superReady,
          outsideTicks,
          cooldown,
          ammo,
        }),
      ),
    }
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
      if (t.contact && sq < 256 - 1e-8) t.contact.blockedByWall = true
      const f = 16 / Math.sqrt(sq) - 1
      t.x += x * f
      t.y += y * f
    }
  }
}
// Input byte: ternary movement + ternary turn + fire. 4 = idle, 255 = forfeit.
export function pack(move, turn, fire, use = false) {
  return move + 1 + (turn + 1) * 3 + (fire ? 9 : 0) + (use ? 18 : 0)
}
function moveAll(g, actions) {
  const ts = g.tanks
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i],
      a = actions[i]
    if (!t.alive) continue
    if (g.histories) resetContact(t)
    t.px = t.x
    t.py = t.y
    if (!g.zone && t.cooldown) t.cooldown--
    if (a === 255) continue
    if (g.zone) {
      t.move = (a % 3) - 1
      if (a >= 18) useItem(g, t)
    }
    t.angle += ((Math.floor((a % 9) / 3) - 1) * R.turn) / 60
    t.angle = Math.atan2(Math.sin(t.angle), Math.cos(t.angle))
    const v = [-R.reverse, 0, R.speed][a % 3] / 60
    t.x += v * Math.cos(t.angle)
    t.y += v * Math.sin(t.angle)
    pushWalls(g, t)
  }
  if (g.histories) resolveContacts(g, pushWalls)
  else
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
    if (g.histories) recordContact(g, t, at(g, t.x, t.y))
    t.vx = (t.x - t.px) * 60
    t.vy = (t.y - t.py) * 60
    if (a !== 255 && a % 18 >= 9 && !t.cooldown && t.ammo && (!g.zone || g.tick >= arenaRules.fireFrom)) {
      t.ammo--
      t.cooldown = t.rapidUntil > g.tick ? arenaRules.rapidCooldown : R.cooldown
      if (g.zone) t.lastShot = g.tick + 1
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
        ...(g.zone
          ? {
              super: t.superReady,
              remaining: t.superReady ? arenaRules.superBounces : arenaRules.bounces,
            }
          : {}),
      })
      if (g.zone) t.superReady = false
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
    const end = Math.min(first, remain)
    let dt = end,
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
      if (g.job.physics === 5) {
        // Equal *first contact*, never all hits within the same 1/60 second.
        if (t < 0 || t > end || t > dt + 1e-10) continue
        if (!victim || t < dt - 1e-10) victim = []
        dt = Math.min(t, dt)
        victim.push({ tank, time: t })
      } else if (t >= 0 && t <= dt) {
        dt = t
        victim = tank
      }
    }
    if (g.zone && g.mines.length && mineIntercept(g, p, dt)) return false
    p.x += vx * dt
    p.y += vy * dt
    if (victim)
      return Array.isArray(victim) ? victim.filter((h) => h.time <= dt + 1e-10).map((h) => h.tank) : victim
    if (first > remain) break
    if (g.zone) {
      g.fx.push({
        ...(g.job.physics === 5 ? { bullet: p.id } : {}),
        tick: g.tick,
        x: p.x,
        y: p.y,
        owner: p.owner,
        super: p.super,
      })
      if (!p.remaining) return false
      p.remaining--
    }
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
    if (g.job.physics === 5 && remain <= 1e-10 && p.bounces === 1) {
      const owner = g.tanks.find((t) => t.id === p.owner)
      if (owner?.alive && (p.x - owner.x) ** 2 + (p.y - owner.y) ** 2 <= 256) return [owner]
    }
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
  const removed = g.zone ? new Map() : null
  for (const p of g.bullets) {
    if (g.zone) observeThreat(g, p)
    const hit = fly(g, p)
    p.ttl--
    if (hit) {
      for (const target of Array.isArray(hit) ? hit : [hit]) if (!dead.has(target)) dead.set(target, p)
    }
    const gone = hit !== undefined || p.ttl === 0
    if (g.zone) {
      checkThreat(g, p, gone, dead)
      if (gone) removed.set(p.id, !!hit)
    }
    if (gone) ts.find((t) => t.id === p.owner).ammo++
    else left.push(p)
  }
  g.bullets = left
  if (g.zone) {
    resolveMines(g, dead)
    for (const t of ts)
      if (t.alive && !dead.has(t)) {
        t.outsideTicks = outside(g, t) ? t.outsideTicks + 1 : 0
        if (t.outsideTicks >= arenaRules.outsideLimit)
          dead.set(t, { cause: 'outside', owner: null, bounces: 0 })
      }
  }
  for (const [t, p] of dead) {
    t.alive = false
    t.death = g.tick
    if (!p) t.forfeit = true
    if (p && p.owner !== null && p.owner !== t.id) ts.find((a) => a.id === p.owner).kills++
    g.events.push({
      tick: g.tick,
      target: t.id,
      by: p?.owner ?? null,
      ...(g.zone ? { type: 'death', cause: p?.cause ?? (p ? 'bullet' : 'fault'), bullet: p?.id } : {}),
      bounces: p?.bounces || 0,
      x: t.x,
      y: t.y,
    })
  }
  if (g.zone) {
    if (dead.size) g.timeline.push(...g.events.slice(-dead.size))
    g.done = ts.filter((t) => t.alive).length <= 1 || g.tick >= arenaRules.limit
    collect(g)
    settlePressure(g, removed, g.done)
    g.fx = g.fx.filter((e) => g.tick - e.tick < 10)
    if (g.done) g.result = arenaScore(ts, g.tick, g.job.duel)
    else {
      for (const t of ts) if (t.cooldown) t.cooldown--
      updateZone(g)
      updateItems(g)
    }
    return
  }
  if (g.tick >= R.limit || (dead.size && ts.filter((t) => t.alive).length <= 1)) {
    g.done = true
    g.result = score(ts, g.tick, g.job.duel, !!g.job.balancedScoring)
  }
}
export function score(ts, tick, duel, balanced = true) {
  // Only a duel needs to break a same-tick tie in favour of a valid finish.
  const finish = (t) => (t.death || Infinity) - (balanced && duel && t.forfeit ? 0.5 : 0)
  return ts
    .map((t) => {
      const end = finish(t),
        above = ts.filter((u) => finish(u) > end).length
      const ties = ts.filter((u) => end === finish(u)).length
      const rank = 1 + above + (ties - 1) / 2
      const row = {
        id: t.id,
        rank,
        kills: t.kills,
        ticks: t.death || tick,
        win: rank === 1 && !(balanced && t.forfeit),
      }
      if (!balanced) return { ...row, points: ts.length + (duel ? 0 : 1) - rank }
      row.forfeit = !!t.forfeit
      if (duel) return { ...row, points: row.forfeit ? 0 : 100 * (2 - rank) }

      // Average rank gives half credit for every opponent tied on survival.
      // A runtime failure already eliminates the tank. Don't erase prior performance.
      const placement = (60 * (ts.length - rank)) / (ts.length - 1)
      const combat = Math.min(2, t.kills) * 10
      const victory = row.win ? 20 : 0
      return { ...row, placement, combat, victory, points: placement + combat + victory }
    })
    .sort((a, b) => a.rank - b.rank)
}

// Public geometry only. Predict a projectile against a stationary hull, ignoring
// other vehicles and mines. Never mutate the authoritative game or its bullets.
export function dangerEstimator(walls) {
  const shadow = { grid: nearby(walls), tanks: [], job: { physics: 5 }, zone: true, mines: [], fx: [] }
  return (me, bullet) => {
    if (Math.hypot(me.x - bullet.x, me.y - bullet.y) > 112) return 0
    shadow.tanks[0] = me
    shadow.fx.length = 0
    const p = { ...bullet }
    for (let i = 1; i <= Math.min(24, p.ttl); i++) {
      const hit = fly(shadow, p)
      if (hit !== undefined) return hit ? (25 - i) / 24 : 0
    }
    return 0
  }
}
