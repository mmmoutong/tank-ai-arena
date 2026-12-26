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
    c.lineCap = 'square'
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
function tank(c, t, color) {
  c.save()
  c.translate(t.x, t.y)
  c.rotate(t.angle)
  const halo = c.createRadialGradient(0, 0, 5, 0, 0, 25)
  halo.addColorStop(0, color + '35')
  halo.addColorStop(1, color + '00')
  disc(c, 0, 0, 25, halo)
  box(c, -12, -11, 24, 23, 3, '#060e19')
  for (const y of [-10, 6]) {
    box(c, -11, y, 22, 4, 1, color)
    for (let j = -9; j < 11; j += 4) box(c, j, y, 1.5, 4, 0, '#0a1725aa')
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
}
export function renderer(canvas) {
  canvas.width = 1920
  canvas.height = 1080
  const c = canvas.getContext('2d')
  c.scale(2, 2)
  let base, prev
  return (g, entries, walls, names = true) => {
    if (!g) return
    if (walls !== prev) {
      base = battlefield(walls)
      prev = walls
    }
    c.drawImage(base, 0, 0, 960, 540)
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
    for (const t of g.tanks) if (t.alive) tank(c, t, entries[t.id].color)
    for (const p of g.bullets) {
      const color = entries[p.owner].color
      const x = p.x - p.vx * 0.048,
        y = p.y - p.vy * 0.048,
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
    if (!names) return
    c.font = 'bold 11.5px ' + font
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    const occupied = []
    for (const t of g.tanks)
      if (t.alive) {
        const e = entries[t.id],
          txt = e.name,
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
