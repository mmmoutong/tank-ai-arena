// World coordinates and time in this module are pixels and simulation ticks.
export const zoneRules = {
  firstShrink: 900,
  shrinkInterval: 600,
  closeTick: 3900,
  outsideLimit: 120,
  minSpawnDistance: 150,
  minSightDistance: 480,
  minSpawnSteps: 5,
  fireFrom: 60,
}
export const cellOf = (t) => Math.floor(t.x / 60) + Math.floor(t.y / 60) * 16
export const center = (cell) => ({ x: (cell % 16) * 60 + 30, y: Math.floor(cell / 16) * 60 + 30 })
export const distance2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2

// Clip the segment to each wall's expanded bounding box. Conservative at end caps.
export function clearPath(a, b, walls, pad = 3) {
  const dx = b.x - a.x,
    dy = b.y - a.y
  for (const [x, y, u, v] of walls) {
    if (
      Math.max(a.x, b.x) < x - pad ||
      Math.min(a.x, b.x) > u + pad ||
      Math.max(a.y, b.y) < y - pad ||
      Math.min(a.y, b.y) > v + pad
    )
      continue
    if (!dx || !dy) return false
    const x1 = (x - pad - a.x) / dx,
      x2 = (u + pad - a.x) / dx
    const y1 = (y - pad - a.y) / dy,
      y2 = (v + pad - a.y) / dy
    if (
      Math.max(0, Math.min(x1, x2), Math.min(y1, y2)) <= Math.min(1, Math.max(x1, x2), Math.max(y1, y2))
    )
      return false
  }
  return true
}

export function graph(walls) {
  const edges = Array.from({ length: 144 }, (_, i) =>
    [i - 16, i + 1, i + 16, i - 1].filter((j) => j >= 0 && j < 144 && Math.abs((i % 16) - (j % 16)) <= 1),
  )
  for (const [x, y, u] of walls) {
    if (x % 60 || y % 60) continue
    const a = x / 60 + (y / 60) * 16,
      b = a - (x === u ? 1 : 16)
    edges[a] = edges[a].filter((k) => k !== b)
    edges[b] = edges[b].filter((k) => k !== a)
  }
  return edges
}
export function routes(edges, start) {
  const queue = [start],
    dist = new Int16Array(144).fill(-1)
  dist[start] = 0
  for (let i = 0; i < queue.length; i++) {
    const p = queue[i]
    for (const k of edges[p])
      if (dist[k] < 0) {
        dist[k] = dist[p] + 1
        queue.push(k)
      }
  }
  return { queue, dist }
}

export function chooseSpawns(cells, walls, count, random) {
  const spawn = [],
    edges = graph(walls),
    paths = []
  for (const p of cells) {
    if (paths.some((d) => d[cellOf(p)] < zoneRules.minSpawnSteps)) continue
    if (
      spawn.some(
        (t) =>
          distance2(t, p) < zoneRules.minSpawnDistance ** 2 ||
          (distance2(t, p) < zoneRules.minSightDistance ** 2 && clearPath(t, p, walls, 6)),
      )
    )
      continue
    paths.push(routes(edges, cellOf(p)).dist)
    spawn.push({ ...p, angle: (random() * 2 - 1) * Math.PI })
    if (spawn.length === count) return spawn
  }
  return null
}

export function buildZones(walls, random) {
  const edges = graph(walls)
  // A BFS prefix is connected. Retain a path back to the next phase of at
  // most seven cell transitions (~7 s including right-angle turns) per shrink.
  let best = Infinity,
    chosen
  for (let id = 0; id < 144; id++) {
    if (edges[id].length < 2) continue
    const path = routes(edges, id)
    const radius = path.dist[path.queue.at(-1)]
    const cost = radius + random() * 4 - edges[id].length * 0.5
    if (cost < best) {
      best = cost
      chosen = path
    }
  }
  const { queue, dist } = chosen
  const sizes = [144, 108, 79, 50, 29, 14]
  for (let i = 1; i < sizes.length; i++) {
    const minDepth = dist[queue[sizes[i - 1] - 1]] - 7
    while (sizes[i] < sizes[i - 1] && dist[queue[sizes[i]]] <= minDepth) sizes[i]++
  }
  const stages = sizes.map((size) => queue.slice(0, size).sort((a, b) => a - b))
  stages.push([])
  return { edges, stages }
}

export function stageAt(tick) {
  return tick < 900 ? 0 : Math.min(6, 1 + Math.floor((tick - 900) / 600))
}

export function updateZone(g) {
  const phase = stageAt(g.tick)
  if (g.zone?.phase === phase) return
  const cells = g.stages[phase]
  g.zone = {
    phase,
    cells,
    nextCells: g.stages[phase + 1] ?? [],
    nextTick: phase === 6 ? null : 900 + phase * 600,
  }
  g.safe = new Set(cells)
  if (phase) g.timeline.push({ type: 'zone', tick: g.tick, phase })
}

export function outside(g, t) {
  const i = cellOf(t)
  if (g.safe.has(i)) return false
  // On a shared edge, either adjacent safe cell counts.
  if (t.x % 60 === 0 && g.safe.has(i - 1)) return false
  if (t.y % 60 === 0 && g.safe.has(i - 16)) return false
  return !(t.x % 60 === 0 && t.y % 60 === 0 && g.safe.has(i - 17))
}
