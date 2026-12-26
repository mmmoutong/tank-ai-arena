import { samples, palette } from './demo.js'

export function roster(code) {
  const astra = { name: '6.3astra', version: '1.0', id: 'astra-1', color: palette[0], code }
  return [astra, ...samples.slice(1)]
}

// Only replace an unchanged demo. Keep local submissions and prior events intact.
export function installEntrant(list, entrant) {
  const old = samples[0]
  const demo = list.findIndex(
    (b) => b.id === old.id && b.name === old.name && b.version === old.version && b.code === old.code,
  )
  if (
    list.some((b) => b.id === entrant.id || (b.name === entrant.name && b.version === entrant.version))
  )
    return list
  if (demo === -1) return [entrant, ...list]
  return list.map((b, i) => (i === demo ? entrant : b))
}
