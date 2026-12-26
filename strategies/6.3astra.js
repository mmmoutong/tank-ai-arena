// 6.3astra · 坦克竞技场 60 Hz，单文件策略
// 只使用局内快照。内部时间以物理步计，速度以像素/步计。
const { cos, sin, atan2, abs, sqrt, min, max, round, floor, PI } = Math
const clip = (x, a, b) => (x < a ? a : x > b ? b : x)
const wrap = (a) => a - 2 * PI * round(a / (2 * PI))
const sq = (x, y) => x * x + y * y
const cell = (x, y) => clip(floor(x / 60), 0, 15) + 16 * clip(floor(y / 60), 0, 8)
const bearing = (x, y) => atan2(y, x)
const idle = () => ({ move: 0, turn: 0, fire: false })
let graph, near, wide, paths, shots, track, stuck, escape, lastMove, bank, targetId
let anchor
let turnStep, forward, reverse, speed, body, contact, selfId, hz, bulletSpeed, quiet, flankUntil
function init({ walls, rules: r, id }) {
  selfId = id
  hz = r.hz
  bulletSpeed = r.bulletSpeed
  quiet = 0
  anchor = null
  flankUntil = 0
  turnStep = r.turn / r.hz
  forward = r.speed / r.hz
  reverse = r.reverse / r.hz
  speed = r.bulletSpeed / r.hz
  body = r.radius + r.wallRadius
  contact = r.radius + r.bulletRadius
  paths = []
  shots = new Map()
  track = new Map()
  stuck = 0
  escape = 0
  lastMove = 0
  bank = null
  targetId = -1
  near = Array.from({ length: 144 }, () => [])
  wide = near.map(() => [])
  graph = near.map((_, k) =>
    [k - 16, k - 1, k + 1, k + 16].filter((t) => t >= 0 && t < 144 && abs((t % 16) - (k % 16)) < 2),
  )
  for (const [a, b, c, d] of walls) {
    if (a % 60 === 0 && b % 60 === 0) {
      const i = cell(a, b),
        j = i - (a === c ? 1 : 16)
      graph[i] = graph[i].filter((k) => k !== j)
      graph[j] = graph[j].filter((k) => k !== i)
    }
    const line = { a, b, c, d }
    for (let y = max(0, floor((b - 54) / 60)); y <= min(8, floor((d + 54) / 60)); y++)
      for (let x = max(0, floor((a - 54) / 60)); x <= min(15, floor((c + 54) / 60)); x++) {
        const i = x + y * 16
        wide[i].push(line)
        if (x * 60 <= c + 18 && x * 60 >= a - 78 && y * 60 <= d + 18 && y * 60 >= b - 78)
          near[i].push(line)
      }
  }
}
// 只在目标换格时需要另一张距离表。用距离引导绕墙、卡住时回格心。
function distances(to) {
  if (paths[to]) return paths[to]
  const d = new Int16Array(144).fill(500),
    q = [to]
  d[to] = 0
  for (let i = 0; i < q.length; i++) {
    const k = q[i]
    for (const j of graph[k])
      if (d[j] === 500) {
        d[j] = d[k] + 1
        q.push(j)
      }
  }
  return (paths[to] = d)
}
function slide(p, dx, dy) {
  let x = p.x + dx,
    y = p.y + dy
  const list = near[cell(x, y)]
  for (let i = 0; i < list.length; i++) {
    const w = list[i],
      ax = x - clip(x, w.a, w.c),
      ay = y - clip(y, w.b, w.d),
      h = ax * ax + ay * ay
    if (h < body * body && h > 0) {
      const f = body / sqrt(h) - 1
      x += f * ax
      y += f * ay
    }
  }
  p.x = x
  p.y = y
}
// 线段侧面和两个圆帽分别求最早接触距离。每次仅查射线前方一个小区间。
function wallHit(x, y, u, v, limit) {
  for (let offset = 0; offset < limit; offset += 46) {
    const list = wide[cell(x + offset * u, y + offset * v)]
    let t = min(limit, offset + 46) + 1e-7,
      nx = 0,
      ny = 0
    for (let i = 0; i < list.length; i++) {
      const w = list[i],
        { a, b, c, d } = w
      if (u > 0 ? x - 6 > c || x + u * t < a - 6 : x + 6 < a || x + u * t > c + 6) continue
      if (v > 0 ? y - 6 > d || y + v * t < b - 6 : y + 6 < b || y + v * t > d + 6) continue
      if (a === c && u) {
        const s = u > 0 ? -1 : 1,
          k = (a - x + s * 6) / u,
          h = y + k * v
        if (k >= offset - 1e-7 && k <= t + 1e-8 && h >= b && h <= d) {
          if (ny && abs(t - k) < 1e-8) {
            nx = -u
            ny = -v
          } else {
            t = k
            nx = s
            ny = 0
          }
        }
      } else if (b === d && v) {
        const s = v > 0 ? -1 : 1,
          k = (b - y + s * 6) / v,
          h = x + k * u
        if (k >= offset - 1e-7 && k <= t + 1e-8 && h >= a && h <= c) {
          if (nx && abs(t - k) < 1e-8) {
            nx = -u
            ny = -v
          } else {
            t = k
            nx = 0
            ny = s
          }
        }
      }
      for (let j = 0; j < 2; j++) {
        const rx = (j ? c : a) - x,
          ry = (j ? d : b) - y,
          cross = rx * v - ry * u
        if (abs(cross) > 6) continue
        const t0 = rx * u + ry * v - sqrt(36 - cross * cross)
        if (t0 >= offset - 1e-7 && t0 < t - 1e-8) {
          t = t0
          nx = (u * t - rx) / 6
          ny = (v * t - ry) / 6
        }
      }
    }
    if (nx || ny) return { t: max(0, t), nx, ny }
  }
  return null
}
function trace(x, y, u, v, len, maxBounce) {
  const segments = []
  let start = 0
  for (let b = 0; b <= maxBounce && len > 0; b++) {
    const hit = wallHit(x, y, u, v, len)
    const l = hit ? min(hit.t, len) : len
    segments.push({ x, y, u, v, start, l })
    if (!hit) break
    x += l * u
    y += l * v
    const f = 2 * (u * hit.nx + v * hit.ny)
    u -= hit.nx * f
    v -= hit.ny * f
    len -= l
    start += l
  }
  return segments
}
function miss(s, x, y) {
  const a = x - s.x,
    b = y - s.y,
    k = clip(a * s.u + b * s.v, 0, s.l)
  return sq(a - s.u * k, b - s.v * k)
}
function clear(x, y, a, b) {
  const dx = a - x,
    dy = b - y,
    h = sqrt(dx * dx + dy * dy)
  return h < 1 || !wallHit(x, y, dx / h, dy / h, h)
}
// 在弹道实际改变时重新预测。按 3 步一个区间保存威胁线段，覆盖拐角。
function threats(m, bullets, tick) {
  const bins = Array.from({ length: 12 }, () => [])
  let count = 0
  if (!(tick % 120)) shots.clear()
  for (const p of bullets) {
    if (sq(p.x - m.x, p.y - m.y) > 235 * 235) continue
    let c = shots.get(p.id)
    if (!c || tick - c.tick > 16 || c.b !== p.bounces) {
      c = { tick, b: p.bounces, path: trace(p.x, p.y, p.vx / bulletSpeed, p.vy / bulletSpeed, 216, 8) }
      shots.set(p.id, c)
    }
    const elapsed = (tick - c.tick) * speed
    for (let k = 0; k < c.path.length; k++) {
      if (!k && p.owner === selfId && !p.bounces) continue
      const s = c.path[k],
        start = (s.start - elapsed) / speed,
        end = min(p.ttl, 36, start + s.l / speed)
      if (end <= 0 || start >= 36 || miss(s, m.x, m.y) > (21 + forward * end) ** 2) continue
      for (let j = max(0, floor(start / 3)); 3 * j < end; j++) {
        const t0 = max(j * 3, start),
          t1 = min((j + 1) * 3, end)
        const x = s.x + (t0 - start) * speed * s.u,
          y = s.y + (t0 - start) * speed * s.v
        if (sq(m.x - x, m.y - y) > (34 + forward * t1) ** 2) continue
        bins[j].push({
          x,
          y,
          dx: (t1 - t0) * speed * s.u,
          dy: (t1 - t0) * speed * s.v,
          f: (t0 - j * 3) / 3,
          h: (t1 - t0) / 3,
        })
        count++
      }
    }
  }
  return count ? bins : null
}
function observe(t, tick, m) {
  const prev = track.get(t.id),
    x = t.x,
    y = t.y
  const dx = t.vx / hz,
    dy = t.vy / hz
  const speed2 = sq(dx, dy)
  const a = prev ? clip(wrap(t.angle - prev.angle), -0.06, 0.06) : 0
  const stable = prev && sq(dx - prev.dx, dy - prev.dy) < 0.05 ? min(30, prev.stable + 1) : 0
  const e = {
    x,
    y,
    angle: t.angle,
    id: t.id,
    dx,
    dy,
    stable,
    omega: a,
    ready: prev ? prev.ready : 0,
    range: sqrt(sq(x - m.x, y - m.y)),
    moving: speed2 > 0.05,
  }
  track.set(t.id, e)
  return e
}
// 一段匀速前馈加转向，墙体约束预测位置。远期逐步减小外推权重。
function predict(e, time) {
  const p = { x: e.x, y: e.y }
  let dt = min(time, 32) * (e.stable >= 5 ? 0.92 : 0.71),
    a = 0
  while (dt > 0 && e.moving) {
    const h = min(dt, 4)
    a += e.omega * h * 0.58
    const cs = cos(a),
      sn = sin(a)
    slide(p, (cs * e.dx - sn * e.dy) * h, (sn * e.dx + cs * e.dy) * h)
    dt -= h
  }
  return p
}
function lead(m, e) {
  let p = predict(e, max(0, (e.range - 9) / speed))
  p = predict(e, max(0, (sqrt(sq(p.x - m.x, p.y - m.y)) - 9) / speed))
  return p
}
// 按角度离散步长试射，既找反射击中，也排除危险的回头弹。
function testShot(m, a, enemies, maxLen, bounces) {
  const u = cos(a),
    v = sin(a)
  const rays = trace(m.x + 9 * u, m.y + 9 * v, u, v, maxLen, bounces)
  let value = 0,
    first = Infinity,
    back = Infinity
  for (let j = 0; j < rays.length; j++) {
    const s = rays[j]
    if (j && miss(s, m.x, m.y) < 22 * 22) back = min(back, s.start + sqrt(sq(m.x - s.x, m.y - s.y)))
    for (const e of enemies) {
      if (e.range > maxLen + 60) continue
      const k = clip((e.x - s.x) * s.u + (e.y - s.y) * s.v, 0, s.l)
      const t = (s.start + k) / speed
      if (t > first + 6 || miss(s, e.x, e.y) > (17 + min(60, 2 * t)) ** 2) continue
      const p = predict(e, t + 1)
      const h = sqrt(miss(s, p.x, p.y))
      const q = sqrt(miss(s, e.x, e.y))
      const d = min(h, q + min(14, t * 0.6))
      if (d < contact - 0.3) {
        const score = 125 - d * 3.0 - t * 0.82 - j * 5 - (e.moving && t > 28 ? 12 : 0)
        if (score > value) {
          value = score
          first = t
        }
      }
    }
  }
  if (back < 140 && back < first * speed + 37) return -500
  if (back < 230 && first > 15) value -= 40
  return value
}
function aim(m, e, enemies, tick) {
  const p = lead(m, e),
    straight = bearing(e.x - m.x, e.y - m.y)
  let angle = bearing(p.x - m.x, p.y - m.y)
  if (!clear(m.x, m.y, p.x, p.y)) angle = straight
  if (e.visible && e.range < 340) {
    bank = null
    return angle
  }
  // 每隔几步扫描离散的可达炮口方向，短期保留同一瞄准方案。
  if (bank && (bank.until < tick || bank.id !== e.id)) bank = null
  if (e.range < 290 && tick % 5 === 0 && m.ammo > 1 && m.cooldown <= 13) {
    let best = bank ? bank.value - 9 : 54
    const k = round(wrap(straight - m.angle) / turnStep)
    for (let i = -14; i <= 14; i += 2) {
      const a = m.angle + (k + i + (tick % 2)) * turnStep
      const cost = testShot(m, a, enemies, 300, 3) - abs(wrap(a - m.angle)) * 12
      if (cost > best) {
        bank = { a, id: e.id, until: tick + 11, value: cost }
        best = cost
      }
    }
  }
  if (bank) return bank.a
  return e.visible ? angle : null
}
function plan(m, e, enemies, tick) {
  const loc = cell(m.x, m.y),
    goal = cell(e.x, e.y)
  const fireAngle = tick < flankUntil ? null : aim(m, e, enemies, tick)
  let move = 0,
    a = fireAngle
  if (a != null) {
    const head = abs(wrap(e.angle - bearing(m.x - e.x, m.y - e.y)))
    if (e.range < 86 || (head < 0.52 && e.range < 320)) move = -1
    else if (head > 1.1 && e.range > 220 && tick > 360) move = 1
    if (!e.visible) move = 0
    if (e.visible && abs(wrap(a - m.angle)) > 1.05) move = 0
  } else {
    const dist = distances(goal)
    let next = loc
    for (const c of graph[loc]) if (dist[c] < dist[next]) next = c
    let x = (next % 16) * 60 + 30,
      y = floor(next / 16) * 60 + 30
    if (next === loc) {
      x = e.x
      y = e.y
    }
    if (escape > 0) {
      x = (loc % 16) * 60 + 30
      y = floor(loc / 16) * 60 + 30
      escape--
    }
    a = bearing(x - m.x, y - m.y)
    move = abs(wrap(a - m.angle)) < 1.12 ? 1 : 0
    if (e.range < 116 && dist[loc] <= 2 && m.cooldown > 8) move = -1
    // 先占住能看到出口的拐角，敌车接近时预瞄，转向期间不冲进走廊。
    if (!escape && tick < 420 && e.range > 95 && tick >= flankUntil) {
      let exit = next
      for (let i = 0; i < 2; i++) {
        const j = graph[exit].find((k) => dist[k] < dist[exit])
        if (j === undefined || !clear(m.x, m.y, (j % 16) * 60 + 30, floor(j / 16) * 60 + 30)) break
        exit = j
      }
      a = bearing((exit % 16) * 60 + 30 - m.x, floor(exit / 16) * 60 + 30 - m.y)
      move = 0
    }
  }
  const delta = wrap(a - m.angle),
    turn = abs(delta) < turnStep * 0.5 ? 0 : Math.sign(delta)
  return { move, turn }
}
// 短时滚动规划。模拟前进、制动、倒车和不同转向弧，比较最近弹道间距。
// 先保命，再比较空隙、对手枪口和自己的瞄准时间。
function avoid(m, plan, bins, enemies, tick) {
  if (!bins) return plan
  let best = -1e10,
    pick = plan
  for (const move of [1, 0, -1]) {
    const v = move === 1 ? forward : move === -1 ? -reverse : 0
    for (const turn of [0, -1, 1]) {
      if (!move && turn !== plan.turn) continue
      const p = { x: m.x, y: m.y }
      let a = m.angle,
        score =
          (move === plan.move ? 13 : 0) + (turn === plan.turn ? 9 : 0) + (move === lastMove ? 2 : 0)
      let close = 2000
      for (let j = 0; j < 12; j++) {
        const x = p.x,
          y = p.y
        if (v) {
          const step = j < 6 ? turn * turnStep : 0
          slide(p, 3 * v * cos(a + 2 * step), 3 * v * sin(a + 2 * step))
          a += 3 * step
        }
        const vx = p.x - x,
          vy = p.y - y
        for (const h of bins[j]) {
          const dx = h.x - x - vx * h.f,
            dy = h.y - y - vy * h.f
          const ux = h.dx - vx * h.h,
            uy = h.dy - vy * h.h
          const f = clip(-(dx * ux + dy * uy) / (sq(ux, uy) + 1e-9), 0, 1)
          const d = sq(dx + f * ux, dy + f * uy)
          if (d < 17.7 ** 2) {
            score -= 2000 - 110 * j
            break
          }
          close = min(close, d + j * 15)
        }
        if (score < best - 55 || score < -100) break
        if (j === 4)
          for (const e of enemies)
            if (e.visible && e.range < 115 && e.ready <= tick + 12) {
              const r = abs(wrap(bearing(p.x - e.x, p.y - e.y) - e.angle))
              if (r < 0.24) score -= 10
            }
      }
      score += min(42, (sqrt(close) - 18) * 3.4)
      if (score > best) {
        best = score
        pick = { move, turn }
      }
    }
  }
  return pick
}
function update({ tick, me: m, tanks, bullets }) {
  const enemies = tanks.filter((t) => t.alive && t.id !== m.id).map((t) => observe(t, tick, m))
  if (!enemies.length) return idle()
  for (const b of bullets) {
    const e = track.get(b.owner)
    if (e && b.ttl >= 582) e.ready = max(e.ready, tick + b.ttl - 582)
  }
  for (const e of enemies) {
    e.visible = e.range < 410 && clear(m.x, m.y, e.x, e.y)
    e.cost = e.range - (e.visible ? 145 : 0) - (e.id === targetId ? 16 : 0)
  }
  enemies.sort((a, b) => a.cost - b.cost)
  const target = enemies[0]
  // 长时间原地僵持时主动换位，避免始终对准一个射不穿的墙角。
  if (
    target.id !== targetId ||
    target.moving ||
    !anchor ||
    sq(m.x - anchor.x, m.y - anchor.y) > 14 ** 2
  ) {
    quiet = 0
    anchor = { x: m.x, y: m.y }
  } else quiet++
  if (target.id !== targetId || target.moving) flankUntil = 0
  if (quiet >= 50) {
    flankUntil = tick + 36
    quiet = 0
    bank = null
  }
  targetId = target.id
  if (lastMove && sq(m.vx, m.vy) < 1) stuck++
  else stuck = 0
  if (stuck >= 6) {
    escape = 15
    stuck = 0
  }
  const plan0 = plan(m, target, enemies, tick)
  const { move, turn } = avoid(m, plan0, threats(m, bullets, tick), enemies, tick)
  let fire = false
  if (m.cooldown <= 1 && m.ammo > 0 && target.range < 360) {
    const a = m.angle + turn * turnStep,
      v = move === 1 ? forward : move === -1 ? -reverse : 0
    const muzzle = { x: m.x, y: m.y }
    slide(muzzle, v * cos(a), v * sin(a))
    const value = testShot(muzzle, a, enemies, 380, 4)
    fire = value >= (m.ammo < 2 ? 74 : 46)
  }
  if (fire) {
    quiet = 0
    flankUntil = 0
  }
  lastMove = move
  return { move, turn, fire }
}
