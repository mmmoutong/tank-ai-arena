import { itemColors } from './items.js'
// Rendering is a read-only projection of a fixed simulation step.
const font = '-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif'
function box(c, x, y, w, h, r, color) {
  c.beginPath()
  c.roundRect(x, y, w, h, r)
  c.fillStyle = color
  c.fill()
}
function disc(c, x, y, r, color) {
  c.fillStyle = color
  c.beginPath()
  c.arc(x, y, r, 0, Math.PI * 2)
  c.fill()
}
function battlefield(walls) {
  const el = document.createElement('canvas')
  el.width = 1920
  el.height = 1080
  const c = el.getContext('2d')
  c.scale(2, 2)
  const grad = c.createRadialGradient(480, 222, 10, 480, 270, 590)
  grad.addColorStop(0, '#182637')
  grad.addColorStop(1, '#101b29')
  c.fillStyle = grad
  c.fillRect(0, 0, 960, 540)
  for (let x = 0; x <= 960; x += 15)
    for (let y = 0; y <= 540; y += 15) {
      c.fillStyle = x % 60 || y % 60 ? '#ffffff14' : '#adc6db54'
      c.fillRect(x - 0.6, y - 0.6, 1.25, 1.25)
    }
  function lines(dy, width, color) {
    c.lineWidth = width
    c.strokeStyle = color
    c.lineCap = 'round'
    c.beginPath()
    for (const [x, y, u, v] of walls) {
      c.moveTo(x, y + dy)
      c.lineTo(u, v + dy)
    }
    c.stroke()
  }
  lines(2, 7, '#080f19')
  lines(1.5, 6, '#36485f')
  lines(-0.4, 6, '#859ab2')
  lines(0.3, 5, '#61768f')
  return el
}
const symbols = { rapid: '»', super: '⤴', mine: '✹' }
function ring(c, x, y, r, color, width = 1.5) {
  c.beginPath()
  c.arc(x, y, r, 0, Math.PI * 2)
  c.strokeStyle = color
  c.lineWidth = width
  c.stroke()
}
function label(c, t, x, y, color, size = 12) {
  c.fillStyle = color
  c.font = 'bold ' + size + 'px ' + font
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillText(t, x, y)
}
function boundary(c, cells, color, dashed) {
  const safe = new Set(cells)
  c.lineWidth = dashed ? 2 : 3
  c.strokeStyle = color
  c.setLineDash(dashed ? [6, 5] : [])
  c.beginPath()
  for (const id of cells) {
    const x = (id % 16) * 60,
      y = Math.floor(id / 16) * 60
    function edge(a, b, u, v) {
      c.moveTo(a, b)
      c.lineTo(u, v)
    }
    if (y && !safe.has(id - 16)) edge(x, y, x + 60, y)
    if (y < 480 && !safe.has(id + 16)) edge(x, y + 60, x + 60, y + 60)
    if (x && !safe.has(id - 1)) edge(x, y, x, y + 60)
    if (x < 900 && !safe.has(id + 1)) edge(x + 60, y, x + 60, y + 60)
  }
  c.stroke()
  c.setLineDash([])
}
function field(c, g) {
  c.save()
  const z = g.zone,
    pulse = Math.sin(g.tick * 0.14)
  const safe = new Set(z.cells)
  for (let id = 0; id < 144; id++) {
    if (safe.has(id)) continue
    const x = (id % 16) * 60,
      y = Math.floor(id / 16) * 60
    c.fillStyle = '#d8394b33'
    c.fillRect(x, y, 60, 60)
    c.strokeStyle = '#ff897427'
    c.lineWidth = 1
    c.beginPath()
    for (let k = 15; k <= 60; k += 15) {
      c.moveTo(x, y + k)
      c.lineTo(x + k, y)
      c.moveTo(x + 60 - k, y + 60)
      c.lineTo(x + 60, y + 60 - k)
    }
    c.stroke()
  }
  if (z.nextCells.length) {
    const next = new Set(z.nextCells)
    c.fillStyle = '#ecae3810'
    for (const id of safe) if (!next.has(id)) c.fillRect((id % 16) * 60, Math.floor(id / 16) * 60, 60, 60)
  }
  boundary(c, z.cells, '#ff8569', false)
  boundary(c, z.nextCells, z.nextTick - g.tick < 180 ? '#ffe379' : '#f8d8789e', true)
  for (const p of g.pickups.concat(g.drop ? [g.drop] : [])) {
    const { x, y, type } = p,
      color = itemColors[type]
    if (p === g.drop) {
      c.setLineDash([5, 4])
      ring(c, x, y, 21 + 2 * pulse, color)
      c.setLineDash([])
      box(c, x - 25, y - 11, 50, 22, 6, '#091623ef')
      label(c, symbols[type] + ' ' + ((p.readyTick - g.tick) / 60).toFixed(1) + 's', x, y, color)
    } else {
      c.save()
      c.translate(x, y)
      c.rotate(Math.PI / 4)
      box(c, -11, -11, 22, 22, 4, color)
      box(c, -9, -9, 18, 18, 3, '#101b29')
      c.restore()
      label(c, symbols[type], x, y, color, 17)
      ring(c, x, y, 18 + pulse, color + '80', 1)
    }
  }
  for (const m of g.mines) {
    const lit = m.explodeTick !== null,
      active = g.tick >= m.armTick
    const color = lit ? '#ff5545' : active ? '#ff996d' : '#bcc7db'
    if (lit) disc(c, m.x, m.y, 36, '#ff453835')
    c.setLineDash([3, 4])
    ring(c, m.x, m.y, lit ? 36 : 26, color + 'aa', 1)
    c.setLineDash([])
    disc(c, m.x, m.y, 8, '#060c13')
    ring(c, m.x, m.y, 8, color)
    label(c, '✹', m.x, m.y, lit && g.tick % 8 < 4 ? '#fff' : color, 15)
    if (lit) label(c, ((m.explodeTick - g.tick) / 60).toFixed(1), m.x, m.y + 15, 'white')
  }
  for (const e of g.timeline)
    if (e.type === 'blast' && g.tick - e.tick < 22) {
      const t = (g.tick - e.tick) / 22
      c.globalAlpha = 1 - t
      disc(c, e.x, e.y, 36, '#ff8e4c80')
      ring(c, e.x, e.y, 36 * Math.sqrt(t), '#ffcc90', 3)
    }
  for (const e of g.fx) {
    const t = g.tick - e.tick
    c.globalAlpha = 1 - t / 10
    for (let i = 0; i < 6; i++)
      disc(
        c,
        e.x + Math.cos(i * 5 + t * 0.07) * t * 1.5,
        e.y + Math.sin(i * 5 + t * 0.07) * t * 1.5,
        1.2,
        e.super ? '#deabff' : '#ffda87',
      )
  }
  c.restore()
}
function tank(c, t, color, tick, walls) {
  c.save()
  c.translate(t.x, t.y)
  c.rotate(t.angle)
  const halo = c.createRadialGradient(0, 0, 5, 0, 0, 25)
  halo.addColorStop(0, color + '35')
  halo.addColorStop(1, color + '00')
  disc(c, 0, 0, 25, halo)

  if (t.rapidUntil > tick || t.superReady)
    ring(c, 0, 0, 16, t.superReady ? itemColors.super : itemColors.rapid)
  // Clip the barrel and hull at the actual wall surface. The muzzle
  // flash is cosmetic and must not suggest that a shot crossed the wall.
  let radius = 27
  for (const [a, b, u, v] of walls) {
    const dx = t.x - Math.max(a, Math.min(u, t.x)),
      dy = t.y - Math.max(b, Math.min(v, t.y))
    if (dx * dx + dy * dy < 900) radius = Math.min(radius, Math.hypot(dx, dy) - 3)
  }
  if (radius < 27) {
    c.beginPath()
    c.arc(0, 0, Math.max(0, radius), 0, Math.PI * 2)
    c.clip()
  }
  if (tick - t.lastShot < 4) disc(c, 21, 0, 5 - (tick - t.lastShot), '#fff8be')
  box(c, -12, -11, 24, 23, 3, '#060e19')
  for (const y of [-10, 6]) {
    box(c, -11, y, 22, 4, 1, color)
    for (let j = -9; j < 11; j += 4) box(c, j + (t.move || 0) * (tick % 4) * 0.6, y, 1.5, 4, 0, '#0a1725aa')
  }
  box(c, -10, -6, 19, 12, 2, color)
  box(c, -10, -6, 19, 12, 2, '#15223966')
  box(c, -9, -4, 3, 8, 0.6, '#07121b')
  box(c, 2, -3.4, 16, 6.8, 1, '#091421')
  box(c, 2, -2, 16, 4, 1, color)
  box(c, 15, -2.8, 4, 5.6, 0.8, color)
  disc(c, 0, 0, 7, '#0b1520')
  disc(c, 0, 0, 5.8, color)
  disc(c, -1, -1, 3.2, '#ffffff38')
  c.restore()
  if (t.item) {
    disc(c, t.x - 13, t.y + 10, 7, itemColors[t.item])
    label(c, symbols[t.item], t.x - 13, t.y + 10, '#0a1321', 13)
  }
  if (t.outsideTicks) {
    ring(c, t.x, t.y, 17, '#ff624d', 2)
    box(c, t.x - 15, t.y - 8, 30, 16, 4, '#951d19')
    label(c, ((120 - t.outsideTicks) / 60).toFixed(1), t.x, t.y, '#fff')
  }
}
export function renderer(canvas) {
  canvas.width = 1920
  canvas.height = 1080
  const c = canvas.getContext('2d')
  c.scale(2, 2)
  let base, prev
  return (g, entries, walls, names = true, recorded) => {
    if (!g) return
    if (walls !== prev) {
      base = battlefield(walls)
      prev = walls
    }
    c.drawImage(base, 0, 0, 960, 540)
    if (g.zone) field(c, g)
    for (const event of g.events) {
      const age = g.tick - event.tick
      if (age > 180) continue
      const { x, y } = event,
        color = entries[event.target].color
      c.save()
      c.globalAlpha = Math.max(0, 1 - age / 180)
      disc(c, x, y, 12, '#03091260')
      disc(c, x, y, 7, '#02060999')
      if (age < 32) {
        c.globalAlpha = 1 - age / 32
        const d = Math.sqrt(age + 1) * 5
        c.strokeStyle = color
        c.lineWidth = 1.5
        c.beginPath()
        c.arc(x, y, d, 0, Math.PI * 2)
        c.stroke()
        disc(c, x, y, Math.max(0, 12 - age), '#fff7ca')
        for (let j = 0; j < 18; j++) {
          const r = d * (0.5 + (j % 5) * 0.25)
          disc(c, x + r * Math.sin(j * 13), y + r * Math.cos(j * 13), 1.6, j % 2 ? color : '#ffc269')
        }
      }
      c.restore()
    }
    for (const t of g.tanks) if (t.alive) tank(c, t, entries[t.id].color, g.tick, walls)
    for (const p of g.bullets) {
      const color = entries[p.owner].color
      if (p.super) ring(c, p.x, p.y, 5.5, itemColors.super, 1.8)
      // Do not extrapolate the outgoing segment backwards through the wall.
      const bounce = g.fx?.findLast(
        (e) =>
          (e.bullet === undefined ? e.owner === p.owner : e.bullet === p.id) &&
          e.tick >= g.tick - 3 &&
          Math.hypot(e.x - p.x, e.y - p.y) <= 12,
      )
      const length = bounce ? Math.min(0.048, Math.hypot(bounce.x - p.x, bounce.y - p.y) / 240) : 0.048
      const x = p.x - p.vx * length,
        y = p.y - p.vy * length,
        trail = c.createLinearGradient(x, y, p.x, p.y)
      trail.addColorStop(0, color + '00')
      trail.addColorStop(1, color)
      c.strokeStyle = trail
      c.lineWidth = 4
      c.beginPath()
      c.moveTo(x, y)
      c.lineTo(p.x, p.y)
      c.stroke()
      c.shadowBlur = 12
      c.shadowColor = color
      disc(c, p.x, p.y, 3.2, color)
      c.shadowBlur = 0
      disc(c, p.x, p.y, 1.35, '#fff')
    }
    // Reveal the predicted contact only in a replay, where the claim is settled.
    if (recorded)
      for (const e of recorded)
        if (e.type === 'pressure' && g.tick >= e.from && g.tick < e.tick + 26) {
          c.save()
          c.setLineDash([3, 3])
          ring(c, e.expected.x, e.expected.y, 13, '#ffe59f', 1.6)
          c.setLineDash([])
          label(c, g.tick < e.tick ? '预判' : '压制', e.expected.x, e.expected.y - 20, '#fff0b5')
          c.restore()
        }
    if (!names) return
    c.font = 'bold 11.5px ' + font
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    const occupied = []
    for (const t of g.tanks)
      if (t.alive) {
        const e = entries[t.id],
          txt = entries.some((other) => other !== e && other.name === e.name)
            ? e.name + ' · ' + e.version
            : e.name,
          w = Math.min(190, c.measureText(txt).width) + 10
        let x = Math.max(w / 2 + 6, Math.min(954 - w / 2, t.x)),
          y = t.y
        for (const dy of [-24, 24, -40, 40]) {
          const k = t.y + dy
          if (k < 13 || k > 527) continue
          y = k
          if (
            !occupied.some((o) => Math.abs(k - o.y) < 17 && Math.abs(x - o.x) < (w + o.w) / 2) &&
            !g.tanks.some(
              (o) => o.alive && o !== t && Math.abs(o.y - k) < 19 && Math.abs(o.x - x) < w / 2 + 9,
            )
          )
            break
        }
        occupied.push({ x, y, w })
        box(c, x - w / 2, y - 8, w, 16, 4, '#07111de6')
        c.fillStyle = e.color
        c.fillText(txt, x, y + 0.7, 190)
      }
  }
}
