// Export by allowlist: never spread a live roster item or a contestant error.
export async function fingerprint(content) {
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, '0')).join('')
}
export async function replayHeader(run) {
  const v = run.scheduleVersion ?? 1
  const entries = await Promise.all(
    run.entries.map(async (e) => ({
      name: e.name,
      version: e.version,
      color: e.color,
      kind: e.kind === 'onnx' ? 'onnx' : 'js',
      api: e.kind === 'onnx' ? 1 : v === 4 ? 4 : 1,
      hash: typeof e.code === 'string' ? await fingerprint(e.code) : e.hash,
    })),
  )
  return {
    kind: 'replay',
    version: 1,
    scheduleVersion: v,
    physics: run.physics ?? v,
    entries,
    mode: run.mode,
    seed: run.seed,
    maps: run.maps,
  }
}
export function replayData(record) {
  return {
    log: btoa(String.fromCharCode(...record.log)),
    errors: record.errors.map(({ tick, id }) => ({ tick, id, message: '选手异常' })),
  }
}
export function parseRoster(entries, scheduleVersion = 4) {
  if (!Array.isArray(entries) || entries.length < 2 || entries.length > 10) throw Error('选手数量无效')
  return entries.map(({ name, version, color, kind, hash, api }) => {
    if (
      typeof name !== 'string' ||
      !name ||
      name.length > 32 ||
      typeof version !== 'string' ||
      !version ||
      version.length > 14 ||
      typeof color !== 'string' ||
      !/^#[a-f0-9]{6}$/i.test(color) ||
      !['js', 'onnx'].includes(kind) ||
      api !== (kind === 'onnx' ? 1 : scheduleVersion === 4 ? 4 : 1) ||
      typeof hash !== 'string' ||
      !/^[0-9a-f]{64}$/.test(hash)
    )
      throw Error('回放选手信息无效')
    return { id: crypto.randomUUID(), name, version, color, kind, hash, api }
  })
}
export async function bindRoster(entries, library, hasModel) {
  const byHash = new Map()
  for (const e of library) {
    if (e.kind !== 'onnx') byHash.set(await fingerprint(e.code), e)
  }
  const missing = [],
    bound = []
  for (const e of entries) {
    if (e.kind === 'onnx') {
      if (!(await hasModel(e.hash))) missing.push(e)
      const local = library.find((b) => b.kind === 'onnx' && b.hash === e.hash)
      bound.push({ ...e, apiVersion: 4, info: local?.info })
    } else if (typeof e.code === 'string') bound.push(e)
    else {
      const local = byHash.get(e.hash)
      if (!local) missing.push(e)
      else bound.push({ ...e, code: local.code, apiVersion: local.apiVersion })
    }
  }
  return { missing, bound }
}
