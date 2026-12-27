import { samples, palette } from './demo.js'

export const maxEntrants = 10
// The retired submissions are identified by original ID, version and source digest.
// Do the asynchronous digest work before opening the IndexedDB write transaction.
const retired = new Map([
  ['Deepseekv4.1falshmax', '3de8e3a7e432a466db886b45f4e0a84fa5763db2c265adbbe027ac7491bd676b'],
  ['minmax', '67ed53ec20e6426c7d32caa2a8eef79ec1ddede3ec4986ed2dbbe20663d0ac46'],
  ['Qwen4max', '723c2cfd2307d4a3799887acfa297bf8df885b1f5ad1de15b0ebb67f5b61896c'],
  ['氦基米xhigh', '49889d26590037ccec9244f764650a9e06261e11e48da180af7f2530a19ce070'],
  ['氖基米xhigh', '94db99b2166087ecd74897904f8d91300c5e2c7cfc75a4827f46f642b68e4e42'],
  ['Sonnet5.6max', 'dbd888334ba6ba94bdbb0a442ea84257e8dacaf1bed39216af9007cfeb439770'],
  ['Opus5.6max', '0a135f09d0cb984ff58c3178a42b07649dc056cc8aebd73afc0fed202e921848'],
  ['Grok4.7extrahigh500k', '4c7f3c64db1f0dd03c1e8afb5a11b5f877883384e1624d80cc9ce45cb0bffec4'],
  ['glm5.4-k3.2f', '18d3d3ef6fc94545ddc495df0b46d6703dc980d997813adb594ad412998b3d05'],
  ['GPT6.3Astrapersistent', '3744e7a054120685ea07ab7e12d7fb307ef0823deab84adcda708902bf222236'],
])

export async function retiredEntries(list) {
  const matches = new Set()
  for (const b of list) {
    if (b.id !== 'model:' + b.name || b.version !== '1.0' || !retired.has(b.name)) continue
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(b.code))
    const hex = Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('')
    if (hex === retired.get(b.name)) matches.add(b.code)
  }
  return matches
}

export function migrateRoster(list, retiredCode, demos) {
  const kept = list.filter(
    (b) =>
      !(
        b.id === 'model:' + b.name &&
        b.version === '1.0' &&
        retired.has(b.name) &&
        retiredCode.has(b.code)
      ) &&
      !samples.some(
        (s) => s.id === b.id && s.code === b.code && s.version === b.version && s.name === b.name,
      ),
  )
  return [
    ...kept,
    ...demos.filter(
      (d) => !kept.some((b) => b.id === d.id || (b.version === d.version && b.name === d.name)),
    ),
  ]
}

// Keep local edits, including a different submission under the same name and version.
export function installModels(list, models) {
  const remaining = [...list]
  const entries = models.map((model) => {
    const index = remaining.findIndex(
      (b) => b.id === model.id || (b.name === model.name && b.code === model.code),
    )
    if (index >= 0) return remaining.splice(index, 1)[0]
    let version = model.version
    for (let i = 1; remaining.some((b) => b.name === model.name && b.version === version); i++)
      version = model.version + '-' + i
    return { ...model, version }
  })
  return [...entries, ...remaining]
}

// Original benchmark lineup for npm run bench:astra.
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
  if (list.some((b) => b.id === entrant.id || (b.name === entrant.name && b.version === entrant.version)))
    return list
  if (demo === -1) return [entrant, ...list]
  return list.map((b, i) => (i === demo ? entrant : b))
}
