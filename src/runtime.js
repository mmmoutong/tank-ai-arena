import variant from '@jitl/quickjs-singlefile-cjs-release-sync'
import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core'
import { arenaRules, RULES, createGame, snapshot, step } from './engine.js'
let loaded
export const loadVM = () => (loaded ??= newQuickJSWASMModuleFromVariant(variant))
export const VERSION = 1

// The only values crossing from a contestant into the host are primitives.
// Cache the adapter before evaluating contestant code, in a separate scope.
const adapter = `(function(){
  const parse=JSON.parse, int=Number.isInteger, floor=Math.floor, mul=Math.imul
  const err=e=>{try{return (''+e).slice(0,200)}catch{return "策略异常"}}
  return (bot,config)=>{
    const state=parse(config), modern=state.version===4, id=state.id
    let seed=state.seed^state.id*99991
    Math.random=()=>{seed=(mul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
    try{if(typeof bot.update!=="function")return "缺少 update 函数"
      if(bot.init)bot.init(state)
    }catch(e){return err(e)}
    return (data,cd,ammo)=>{
      try{
        if(cd===-1){if(bot.onEnd)bot.onEnd(parse(data));return 4}
        const s=parse(data)
        s.me=s.tanks.find(t=>t.id===id)
        s.me.cooldown=cd;s.me.ammo=ammo
        const action=bot.update(s), {move,turn,fire}=action
        const use=modern && action.useItem
        if(modern && typeof use!=="boolean")return "v4 要求 useItem 为布尔值，请更新策略接口"
        if(!int(move)||move< -1||move>1||!int(turn)||turn< -1||turn>1||typeof fire!=="boolean")
          return "指令格式错误，需要 move、turn 和 fire"
        return move+1+(turn+1)*3+(fire?9:0)+(use?18:0)
      }catch(e){return err(e)}
    }
  }
})()`
// Preserve the legacy adapter byte-for-byte for QuickJS interrupt accounting.
const currentAdapter = adapter
  .replace('(data,cd,ammo)', '(data,cd,ammo,contact)')
  .replace(
    'const action=bot.update(s)',
    's.me.collision=contact?parse(contact):null;const action=bot.update(s)',
  )
export class Bot {
  constructor(mod, source, config) {
    this.current = config.physicsVersion === 5
    this.modern = config.version === 4
    this.vm = mod.newContext()
    const vm = this.vm
    vm.runtime.setMemoryLimit((this.current ? 12 : 8) * 1024 * 1024)
    vm.runtime.setMaxStackSize(256 * 1024)
    vm.runtime.setInterruptHandler(() => --this.budget <= 0)
    this.budget = this.current ? 128 : 100
    try {
      if (typeof source !== 'string' || source.length > (this.current ? 150000 : 100000))
        throw Error(this.current ? '策略文件请控制在 15 万字符以内' : '策略文件请控制在 10 万字符以内')
      const factory = this.take(vm.evalCode(this.current ? currentAdapter : adapter))
      try {
        // Seed top-level randomness too. No host objects are installed in this VM.
        const seed = (config.seed ^ (config.id * 99991)) >>> 0
        const code =
          'delete globalThis.Date; delete globalThis.SharedArrayBuffer; Math.random=(()=>{let s=' +
          seed +
          ';return ()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296}})();' +
          '(()=>{"use strict";\n' +
          source +
          '\n;return {init:typeof init==="function"?init:null,update:typeof update==="function"?update:null,onEnd:typeof onEnd==="function"?onEnd:null}})()'
        const bot = this.take(vm.evalCode(code, 'strategy.js'))
        const info = vm.newString(JSON.stringify(config))
        try {
          const handle = this.take(vm.callFunction(factory, vm.undefined, bot, info))
          if (vm.typeof(handle) !== 'function') {
            const msg = vm.getString(handle)
            handle.dispose()
            throw Error(msg)
          }
          this.fn = handle
        } finally {
          bot.dispose()
          info.dispose()
        }
      } finally {
        factory.dispose()
      }
    } catch (e) {
      this.close()
      throw e
    }
  }
  take(result) {
    if (result.error) {
      const h = result.error
      let msg = this.budget <= 0 ? '超过计算额度' : '策略异常或内存超限'
      // Avoid invoking arbitrary toString/getters from inside the host.
      if (!this.fn && this.budget > 0) {
        const fmt = this.vm.evalCode('e=>{try{return (""+e).slice(0,160)}catch{return "编译失败"}}')
        if (fmt.value) {
          const val = this.vm.callFunction(fmt.value, this.vm.undefined, h)
          if (val.value) {
            if (this.vm.typeof(val.value) === 'string') msg = this.vm.getString(val.value)
            val.value.dispose()
          }
          val.error?.dispose()
          fmt.value.dispose()
        } else fmt.error.dispose()
      }
      h.dispose()
      throw Error(msg)
    }
    return result.value
  }
  call(data, cd, ammo, collision) {
    const vm = this.vm
    this.budget = this.current ? 32 : this.modern ? 24 : 12
    const args = [vm.newString(data), vm.newNumber(cd), vm.newNumber(ammo)]
    if (this.current && collision) args.push(vm.newString(JSON.stringify(collision)))
    try {
      const h = this.take(vm.callFunction(this.fn, vm.undefined, ...args))
      try {
        if (vm.typeof(h) !== 'number')
          throw Error(vm.typeof(h) === 'string' ? vm.getString(h).slice(0, 200) : '返回值无效')
        const n = vm.getNumber(h)
        if (!Number.isInteger(n) || n < 0 || n > (this.modern ? 35 : 17)) throw Error('非法指令')
        return n
      } finally {
        h.dispose()
      }
    } finally {
      args.forEach((a) => a.dispose())
    }
  }
  close() {
    this.fn?.dispose()
    this.vm.dispose()
  }
}
export function config(g, t) {
  if (g.zone)
    return {
      version: 4,
      ...(g.job.physics === 5 ? { physicsVersion: 5 } : {}),
      mode: g.job.mode,
      id: t.id,
      seed: g.job.seed,
      rules: arenaRules,
      walls: g.walls,
    }
  return { id: t.id, seed: g.job.seed, rules: RULES, walls: g.walls }
}
export function createEntrant(mod, entry, cfg, models) {
  if (entry.kind === 'onnx') {
    const model = models?.get(entry.hash)
    if (!model || cfg.physicsVersion !== 5) throw Error('未加载对应版本的 ONNX 模型')
    return model.player(cfg)
  }
  if (entry.kind && entry.kind !== 'js') throw Error('不支持的选手类型')
  return new Bot(mod, entry.code, cfg)
}
export class Match {
  constructor(mod, job, entries, validate = false, models) {
    this.g = createGame(job)
    this.errors = []
    this.fail = job.slots.map(() => 0)
    this.log = new Uint8Array(RULES.limit * job.slots.length)
    this.bots = []
    try {
      for (const t of this.g.tanks) {
        try {
          this.bots.push(createEntrant(mod, entries[t.id], config(this.g, t), models))
        } catch (e) {
          if (validate || entries[t.id].kind === 'onnx') throw e
          this.bots.push(null)
          this.errors.push({ tick: 0, id: t.id, message: e.message })
        }
      }
    } catch (e) {
      this.close()
      throw e
    }
  }
  advance() {
    const g = this.g,
      n = this.bots.length
    const state = snapshot(g)
    const data = JSON.stringify(state)
    let pending
    const bytes = this.log.subarray(g.tick * n, (g.tick + 1) * n)
    for (let i = 0; i < n; i++) {
      const t = g.tanks[i],
        b = this.bots[i]
      if (!t.alive) {
        bytes[i] = 4
        continue
      }
      if (!b) {
        bytes[i] = 255
        continue
      }
      const fail = (e) => {
        bytes[i] = ++this.fail[i] >= 3 ? 255 : 4
        if (this.errors.length < 96)
          this.errors.push({ tick: g.tick, id: t.id, message: String(e.message).slice(0, 200) })
      }
      try {
        if (b.decide) {
          pending ??= []
          pending.push(
            b.decide(state, t.collision).then((action) => {
              bytes[i] = action
              this.fail[i] = 0
            }, fail),
          )
        } else {
          bytes[i] = b.call(data, t.cooldown, t.ammo, t.collision)
          this.fail[i] = 0
        }
      } catch (e) {
        fail(e)
      }
    }
    if (pending) return Promise.all(pending).then(() => this.settle(bytes))
    this.settle(bytes)
  }
  settle(bytes) {
    const g = this.g
    step(g, bytes)
    if (g.done)
      for (const bot of this.bots) {
        try {
          bot?.call?.(JSON.stringify(g.result), -1, 0)
        } catch {
          /* A post-game callback cannot affect scoring. */
        }
      }
  }
  record() {
    const g = this.g
    return {
      version: g.zone ? 2 : VERSION,
      ...(g.zone ? { timeline: g.timeline } : {}),
      job: g.job,
      ticks: g.tick,
      result: g.result,
      events: g.events,
      errors: this.errors,
      log: this.log.slice(0, g.tick * this.bots.length),
    }
  }
  close() {
    this.bots.forEach((b) => b?.close())
    this.bots = []
  }
}
