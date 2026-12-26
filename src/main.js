import './style.css'
import {
  createIcons,
  Swords,
  History,
  Trophy,
  Bot,
  Gamepad2,
  Clipboard,
  Crosshair,
  Play,
  Pause,
  Maximize,
  RotateCcw,
  Settings2,
  ChevronRight,
  Plus,
  ListOrdered,
  Eye,
  FastForward,
  FileCode,
  X,
  Copy,
  Download,
  Upload,
  Check,
  Trash2,
  Pencil,
  Scan,
  Zap,
  SkipForward,
  Activity,
  Radio,
  RefreshCcw,
} from 'lucide'
import { schedule, createGame } from './engine.js'
import { renderer } from './draw.js'
import { replay } from './replay.js'
import { samples, palette } from './demo.js'
import { roster } from './roster.js'
import astraSource from '../strategies/6.3astra.js?raw'
import * as db from './db.js'
import brief from '../docs/AI.md?raw'
const icons = {
  Swords,
  History,
  Trophy,
  Bot,
  Gamepad2,
  Clipboard,
  Crosshair,
  Play,
  Pause,
  Maximize,
  RotateCcw,
  Settings2,
  ChevronRight,
  Plus,
  ListOrdered,
  Eye,
  FastForward,
  FileCode,
  X,
  Copy,
  Download,
  Upload,
  Check,
  Trash2,
  Pencil,
  Scan,
  Zap,
  SkipForward,
  Activity,
  Radio,
  RefreshCcw,
}
const $ = (id) => document.getElementById(id),
  app = $('app'),
  modal = $('modal')
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const icon = (i) => (i ? `<i data-lucide="${i}"></i>` : '')
const btn = (act, label, i = '', cls = '', v = '', title = label) =>
  `<button type="button" data-act="${act}" data-v="${esc(v)}" class="${cls}" title="${esc(title)}" aria-label="${esc(title)}">${icon(i)}${label ? `<span>${esc(label)}</span>` : ''}</button>`
const fill = () => createIcons({ icons })
const tag = (e) =>
  `<span class="name" title="${esc(e.name)} · ${esc(e.version)}"><i class="dot" style="--color:${e.color}"></i>${esc(e.name)}</span>`
const clock = (t) =>
  [Math.floor(t / 3600), Math.floor(t / 60) % 60].map((n) => String(n).padStart(2, '0')).join(':')
const date = (t) => new Date(t).toLocaleString('zh-CN', { hour12: false })
const randomSeed = () => Math.floor(Math.random() * 900000) + 100000
const mkWorker = () => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
const modes = { watch: '实时混战', cup: '混战锦标赛', duel: '单挑循环赛', demo: '模拟混战' }
const navs = [
  ['watch', 'gamepad-2', '观战'],
  ['cup', 'trophy', '锦标赛'],
  ['duel', 'swords', '单挑'],
  ['bots', 'bot', '策略库'],
  ['history', 'history', '回放'],
]
const builtins = roster(astraSource)
let library = await db.bots(builtins),
  runs = await db.listRuns()
let demoSeed = 6825,
  S = null,
  view = '',
  draw,
  playing = null,
  speed = 1,
  names = true,
  shown,
  roundPage = 0,
  toastTimer,
  setupState
const isSample = (e) => e.version === '示例' || e.id.startsWith('demo')
const getRoute = () => location.hash.slice(1) || 'watch'
function toast(msg) {
  clearTimeout(toastTimer)
  const t = $('toast')
  ;(modal.open ? modal : document.body).append(t)
  t.textContent = msg
  toastTimer = setTimeout(() => (t.textContent = ''), 3500)
}
function fail(e) {
  console.error(e)
  toast(e.message || String(e))
}
window.addEventListener('unhandledrejection', (e) => fail(e.reason))
function openModal(title, content) {
  document.body.append($('toast'))
  modal.innerHTML = `<div class="line head"><h2>${title}</h2>${btn('close', '', 'x', 'flat icon', '', '关闭')}</div>${content}`
  if (!modal.open) modal.showModal()
  fill()
}
modal.addEventListener('close', () => {
  document.body.append($('toast'))
  if (!modal.open) modal.innerHTML = ''
  if (S?.demo && S.finished && view === 'watch') {
    stop()
    demo()
    arena()
  }
})
function page(title, sub, actions, content) {
  app.innerHTML = `<section class="page"><div class="line title"><div><h1>${title}</h1><p>${sub}</p></div><div class="actions">${actions}</div></div>${content}</section>`
  fill()
}
function navigate(where) {
  if (getRoute() === where) route()
  else location.hash = where
}
function route() {
  window.scrollTo(0, 0)
  if (modal.open) modal.close()
  const [tab, id] = getRoute().split('/')
  view = tab
  if (view !== 'replay') playing = null
  if (S?.demo && view !== 'watch') stop()
  const current = ['replay', 'result'].includes(view) ? 'history' : view
  $('nav').innerHTML = navs
    .map(([k, i, t]) => `<a href="#${k}" class="${k === current ? 'active' : ''}">${icon(i)}${t}</a>`)
    .join('')
  if (view === 'result') {
    const r = runs.find((r) => r.id === id)
    if (!r) return navigate('history')
    detail(r)
  } else if (view === 'replay') {
    if (!playing) return navigate('history')
    arena()
  } else if (view === 'watch') {
    if (!S) demo()
    if (S.fast && !S.finished) {
      S.fast = false
      control()
    }
    arena()
  } else if (view === 'bots') libraryPage()
  else if (view === 'history') historyPage()
  else if (['cup', 'duel'].includes(view)) settings(view)
  else navigate('watch')
  fill()
}
window.addEventListener('hashchange', route)
function stop() {
  if (!S) return
  clearTimeout(S.next)
  clearTimeout(S.watchdog)
  S.worker?.terminate()
  S = null
}
function demo() {
  const job = { slots: builtins.map((_, i) => i), seed: demoSeed++, duel: false, map: 0 }
  S = {
    run: { entries: builtins, mode: 'demo', total: 1, seed: job.seed, done: 0 },
    jobs: [job],
    records: [],
    fast: false,
    demo: true,
  }
  startRound(0)
}
function launch(run, records = [], fast = run.mode !== 'watch') {
  stop()
  const jobs = schedule(run.mode, run.entries.length, run.maps, run.seed)
  S = { run, records, jobs, fast, paused: false }
  startRound(jobs.findIndex((_, i) => !records[i]))
  navigate(fast ? 'result/' + run.id : 'watch')
}
function guard(s) {
  clearTimeout(s.watchdog)
  if (s.paused || s.finished || s.fault) return
  s.watchdog = setTimeout(() => {
    if (s !== S) return
    if (document.hidden) return guard(s)
    fault(s, '计算线程长时间未响应，已停止本局。已完成的比赛已保留。')
  }, 15000)
}
function fault(s, message) {
  clearTimeout(s.watchdog)
  s.fault = message
  s.paused = true
  s.worker?.terminate()
  if (view === 'watch') arena()
  if (view === 'result' && shown?.run.id === s.run.id) renderDetail()
  toast(message)
}
function startRound(index) {
  const s = S
  if (index < 0) {
    s.finished = true
    return
  }
  s.index = index
  s.job = s.jobs[index]
  const g = createGame(s.job)
  s.walls = g.walls
  s.frame = g
  s.fault = ''
  s.inBreak = false
  if (!s.worker) s.worker = mkWorker()
  const w = s.worker
  w.onerror = (e) => {
    if (S === s) fault(s, e.message || '比赛引擎加载失败')
  }
  w.onmessage = async ({ data: d }) => {
    if (s !== S) return
    if (d.type === 'fault') {
      fault(s, d.error)
      return
    }
    if (d.type === 'frame') {
      s.frame = d.frame
      if (view === 'watch') paint()
    }
    if (d.type === 'pulse') s.frame.tick = d.tick
    if (d.type !== 'end') {
      guard(s)
      return
    }
    clearTimeout(s.watchdog)
    s.inBreak = true
    const rec = d.record
    s.records[index] = rec
    if (!s.frame.done) s.frame = d.finalFrame
    try {
      if (!s.demo) await db.commit(s.run, index, rec)
    } catch (e) {
      delete s.records[index]
      fault(s, '本地保存失败，请检查浏览器空间。' + e.message)
      return
    }
    if (S !== s) return
    const next = s.jobs.findIndex((_, i) => !s.records[i])
    s.finished = next < 0
    if (s.finished) {
      s.worker.terminate()
      s.worker = null
    }
    if (view === 'watch') paint(true)
    if (
      view === 'result' &&
      shown?.run.id === s.run.id &&
      (s.finished || !s.fast || Date.now() - (s.refreshed || 0) > 400)
    ) {
      renderDetail()
      s.refreshed = Date.now()
    }
    if (view === 'history' && s.finished) historyPage()
    if (s.demo) {
      s.next = setTimeout(() => {
        if (s === S && view === 'watch' && !modal.open) {
          stop()
          demo()
          arena()
        }
      }, 2600)
    } else if (!s.finished) {
      const advance = () => {
        if (S !== s) return
        if (s.paused) {
          s.next = setTimeout(advance, 150)
          return
        }
        startRound(next)
        if (view === 'watch') arena()
      }
      s.next = setTimeout(advance, s.fast ? 0 : 1800)
    }
  }
  w.postMessage({ type: 'run', entries: s.run.entries, job: s.job, fast: s.fast, speed })
  guard(s)
}
function control() {
  if (!S || S.finished || S.fault) return
  if (!S.inBreak) S.worker.postMessage({ type: 'control', paused: S.paused, speed, fast: S.fast })
  guard(S)
  if (view === 'watch') syncControls()
  if (view === 'result' && shown?.run === S.run) renderDetail()
}
function toggle() {
  if (playing) {
    playing.paused = !playing.paused
    playing.last = performance.now()
    syncControls()
    return
  }
  if (!S) return
  if (S.fault) {
    if (S.demo) {
      stop()
      demo()
      arena()
    } else restart(S.run)
    return
  }
  if (S.finished) {
    if (S.demo) {
      stop()
      demo()
      arena()
    } else navigate('result/' + S.run.id)
    return
  }
  S.paused = !S.paused
  control()
}
function ranking(run, records, compact = false) {
  const { table } = db.stats(
    run.entries,
    records.map((r) => r?.result),
  )
  return `<div class="table"><table><thead><tr><th>排名 · 策略</th><th>场次</th>${compact ? '' : '<th>胜率</th><th>场均击杀</th><th>平均生存</th>'}<th>积分</th></tr></thead><tbody>${table.map((e) => `<tr><td>${table.findIndex((q) => q.points === e.points) + 1}　${tag(e)}</td><td>${e.played}</td>${compact ? '' : `<td>${e.played ? ((100 * e.wins) / e.played).toFixed(1) + '%' : '—'}</td><td>${e.played ? (e.kills / e.played).toFixed(2) : '—'}</td><td>${e.played ? (e.ticks / 60 / e.played).toFixed(1) + ' 秒' : '—'}</td>`}<td class="lime"><b>${e.points}</b></td></tr>`).join('')}</tbody></table></div>`
}
function matrix(run, records) {
  const { pairs } = db.stats(
    run.entries,
    records.map((r) => r?.result),
  )
  return `<div class="panel"><h2>胜负矩阵</h2><p>从左往右读，每格为行方的胜 / 平 / 负场数</p><div class="table"><table><thead><tr><th>策略</th>${run.entries.map((e) => `<th>${tag(e)}</th>`).join('')}</tr></thead><tbody>${pairs.map((row, i) => `<tr><td>${tag(run.entries[i])}</td>${row.map(([w, d, l]) => `<td class="${w > l ? 'win' : w < l ? 'lose' : ''}">${w + d + l ? [w, d, l].join(' / ') : '—'}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div>`
}

function arena() {
  const s = playing || S,
    { run, job } = s
  const preserveFull =
    document.fullscreenElement === document.getElementById('arena') && document.fullscreenElement
  const markup = `<section class="arena" id="arena">
    <div class="line hud">
      <div class="row"><span class="badge"><i class="light"></i>${playing ? '回放' : s.demo ? '演示' : run.entries.some(isSample) ? '含示例' : '实况'}</span>
        <strong>${modes[run.mode]}</strong>${s.demo ? '' : `<span class="dim">${s.index + 1} / ${run.total}</span>`}
        <span class="divider compact"></span><span class="dim compact">地图 #${job.seed}</span></div>
      <div class="row"><span id="alive"></span><span class="divider"></span>${btn('names', '', 'scan', 'flat icon compact', '', '切换名牌')}${btn('rank', '排名', 'list-ordered', 'flat small')}</div>
    </div>
    <div class="stage"><canvas id="board" aria-label="坦克混战地图"></canvas><div id="finish" class="finish" hidden></div><div class="tray" id="tray" hidden></div></div>
    <div class="controls">
      <button class="primary play" id="play" data-act="toggle"></button>
      ${playing ? btn('back', '', 'rotate-ccw', 'flat icon', '', '回看 5 秒') : ''}
      <select id="speed" aria-label="播放速度">${[0.25, 0.5, 1, 2, 4, 8].map((n) => `<option ${n === speed ? 'selected' : ''} value="${n}">${n}×</option>`).join('')}</select>
      <span id="clock" class="clock"></span>
      <input id="seek" type="range" min="0" max="5400" value="0" aria-label="回放进度">
      ${playing ? btn('exitReplay', '返回', 'history', 'flat') : s.demo ? btn('next', '换一局', 'skip-forward', 'flat') : btn('results', '赛况', 'trophy', 'flat')}
      ${btn('full', '', 'maximize', 'flat icon', '', '全屏')}
    </div>
    <div class="feed"><div class="events" id="events"></div>${btn('events', '击杀记录', 'activity', 'flat small')}</div>
  </section>`
  if (preserveFull) {
    const el = document.createElement('template')
    el.innerHTML = markup
    preserveFull.replaceChildren(...el.content.firstElementChild.childNodes)
  } else app.innerHTML = markup
  draw = renderer($('board'))
  $('speed').onchange = (e) => {
    speed = +e.target.value
    if (!playing) control()
  }
  $('seek').oninput = (e) => seekTo(+e.target.value)
  syncControls()
  paint(true)
}
function syncControls() {
  const s = playing || S
  if (!s || !$('play')) return
  const play = s.paused || s.finished || s.fault
  $('play').innerHTML = icon(play ? 'play' : 'pause')
  $('play').title = s.fault ? '重试' : s.finished ? '查看结果' : play ? '播放' : '暂停'
  $('play').setAttribute('aria-label', $('play').title)
  fill()
}
function eventText(e, entries) {
  const id = (x) => `<b style="color:${entries[x].color}">${esc(entries[x].name)}</b>`
  return `<small>${clock(e.tick)}</small>　${e.by === null ? id(e.target) + ' 异常出局' : e.by === e.target ? id(e.target) + ' 被自己的炮弹击毁' : id(e.by) + (e.bounces ? ' 反弹击毁 ' : ' 击毁 ') + id(e.target)}`
}
function paint(final = false) {
  const s = playing || S,
    g = s.frame,
    entries = s.run.entries
  draw(g, entries, s.walls, names)
  $('alive').innerHTML =
    `<b class="lime">${g.tanks.filter((t) => t.alive).length}</b> <span class="dim">/ ${g.tanks.length} 存活</span>`
  $('clock').textContent = clock(g.tick) + ' / ' + clock(playing ? s.rec.ticks : 5400)
  $('seek').max = playing ? s.rec.ticks : 5400
  $('seek').disabled = !playing && !s.records[s.index]
  $('seek').value = g.tick
  $('events').innerHTML = g.events.length
    ? g.events
        .slice(-2)
        .reverse()
        .map((e) => '<span>' + eventText(e, entries) + '</span>')
        .join('')
    : `<span class="dim">${s.demo ? '6.3astra 参赛版 · 其余 7 份为示例' : '等待首次击杀'}</span>`
  if (!g.done && !s.fault) $('finish').hidden = true
  const drawer = $('tray')
  if (!drawer.hidden && (final || Number(drawer.dataset.count) !== g.events.length))
    tray(drawer.dataset.type, true)
  if ((final || playing) && (g.done || s.fault) && $('finish').hidden) {
    const r = g.result?.[0] || s.records[s.index]?.result[0]
    $('finish').hidden = false
    $('finish').innerHTML = s.fault
      ? `<h2>本局中断</h2><p>${esc(s.fault)}</p>${btn('toggle', '重试', 'refresh-ccw')}`
      : `<h2>${r?.win ? tag(entries[r.id]) + ' 获胜' : '平局'}</h2>
      <p>${(g.tick / 60).toFixed(2)} 秒 · ${g.events.length} 辆出局</p>
      <div class="row">${playing ? btn('again', '重新播放', 'rotate-ccw', 'primary') : s.demo ? btn('next', '下一局', 'skip-forward', 'primary') : btn('results', '查看赛况', 'trophy', 'primary')}
      ${!playing && s.records[s.index] ? btn('instant', '回放', 'history') : ''}</div>`
    syncControls()
  }
}
function tray(type, refresh = false) {
  const t = $('tray'),
    s = playing || S
  if (!refresh) t.hidden = !t.hidden && t.dataset.type === type
  t.dataset.type = type
  t.dataset.count = s.frame.events.length
  t.innerHTML =
    `<div class="line mb"><b>${type === 'rank' ? '累计积分 · 已结算局' : '击杀记录'}</b>${btn('hide', '', 'x', 'flat icon', '', '收起')}</div>` +
    (type === 'rank'
      ? ranking(s.run, s.records, true)
      : s.frame.events.map((e) => '<p>' + eventText(e, s.run.entries) + '</p>').join('') ||
        '<p>暂无击杀</p>')
  fill()
}
function playRecord(run, records, index, at = 0, paused = false) {
  const rec = records[index],
    get = replay(rec)
  const frame = get(at)
  playing = {
    run,
    records,
    index,
    job: rec.job,
    rec,
    get,
    frame,
    walls: frame.walls,
    paused,
    last: performance.now(),
    pos: at,
  }
  navigate('replay')
}
function seekTo(n) {
  if (!playing) {
    if (S.records[S.index])
      playRecord(S.run, S.records, S.index, Math.min(n, S.records[S.index].ticks), true)
    return
  }
  const s = playing
  s.pos = Math.max(0, Math.min(s.rec.ticks, n))
  s.frame = s.get(s.pos)
  s.paused = true
  syncControls()
  paint()
}
function animation(now) {
  if (playing && view === 'replay' && !playing.paused) {
    const s = playing
    if (s.pos >= s.rec.ticks) s.pos = 0
    s.pos += Math.min(100, Math.max(0, now - s.last)) * 0.06 * speed
    s.last = now
    s.frame = s.get(s.pos)
    if (s.frame.done) s.paused = true
    paint()
  }
  requestAnimationFrame(animation)
}
requestAnimationFrame(animation)

function settings(mode, inModal = false, rosterList = library) {
  const roster = rosterList
    .map(
      (e, i) =>
        `<label class="check"><input type="checkbox" name="pick" value="${i}" ${i < 8 ? 'checked' : ''}>${tag(e)}<small class="push">${esc(e.version)}</small></label>`,
    )
    .join('')
  const content = `<div id="setup">
    <div class="modes">${['watch', 'cup', 'duel'].map((m) => btn('mode', modes[m], '', m === mode ? 'active' : '', m)).join('')}</div>
    <div class="settings">
      <label>赛程规模<select id="maps"><option value="3">快速测试 · 3 张图</option><option value="10">标准赛 · 10 张图</option><option value="50">深度评测 · 50 张图</option><option value="0">自定义</option></select></label>
      <label id="custom" hidden>地图张数<input type="number" id="mapcount" min="1" max="100" value="5"></label>
      <label>首张地图种子<input type="number" id="seed" min="0" max="4294967295" value="${randomSeed()}"></label>
      <label>运行方式<select id="runmode"><option value="watch">实时观战</option><option value="fast" ${mode !== 'watch' ? 'selected' : ''}>快速模拟</option></select></label>
    </div>
    <div class="line mb"><h3>选择参赛策略 <span id="total" class="lime"></span></h3><div class="actions">${btn('clear', '清空', '', 'flat small')}${btn('all', '选前 8 个', '', 'flat small')}${btn('bots', '管理策略', 'bot', 'small')}</div></div>
    <div class="two">${roster || '<p>请先导入策略。</p>'}</div>
    <div class="sep"></div>
    <p>${mode === 'duel' ? '两两配对，每张地图交换出生点打两局。胜 1 分、平 0.5 分、负 0 分。' : '每张地图轮换所有出生点，按最终名次积分，并列平分所占名次的分数。'}</p>
    <div class="line mt"><b id="estimate"></b>${btn('begin', '开始比赛', 'play', 'primary')}</div>
    ${S && !S.demo && !S.finished ? '<p class="danger">新比赛将暂停当前赛事。已完成的对局保留在回放页，可以稍后继续。</p>' : ''}
  </div>`
  if (inModal) openModal('新建比赛', content)
  else
    page(
      modes[mode],
      mode === 'cup'
        ? '在相同地图上轮换出生点，比较策略的长期表现。'
        : '让每对策略交换起点，查看彼此的胜负记录。',
      '',
      `<div class="panel">${content}</div>${runCards(runs.filter((r) => r.mode === mode).slice(0, 4))}`,
    )
  setupState = { mode, inModal, rosterList }
  $('setup').oninput = estimate
  estimate()
}
function estimate() {
  const root = $('setup')
  const list = Array.from(root.querySelectorAll('input[name=pick]:checked')).map(
    (el) => setupState.rosterList[+el.value],
  )
  const n = list.length,
    maps = +root.querySelector('#maps').value || +root.querySelector('#mapcount').value
  const seed = root.querySelector('#seed').valueAsNumber,
    mode = setupState.mode
  const valid =
    n >= 2 &&
    n <= 8 &&
    Number.isInteger(maps) &&
    maps > 0 &&
    maps <= 100 &&
    Number.isInteger(seed) &&
    seed >= 0 &&
    seed < 4294967296
  root.querySelector('#custom').hidden = root.querySelector('#maps').value !== '0'
  root.querySelector('#total').textContent = n + ' / 8'
  root.querySelector('#estimate').textContent = valid
    ? `${maps} 张地图　共 ${(mode === 'duel' ? n * (n - 1) : n) * maps} 局`
    : '请选 2–8 份策略，检查种子和地图数量'
  root.querySelector('[data-act=begin]').disabled = !valid
  return { valid, mode, maps, seed, list, fast: root.querySelector('#runmode').value === 'fast' }
}
async function begin(el) {
  const { valid, mode, maps, seed, list, fast } = estimate()
  if (!valid) return
  el.disabled = true
  const used = new Set()
  const entries = list.map((e) => {
    const color = used.has(e.color) ? palette.find((c) => !used.has(c)) : e.color
    used.add(color)
    return { ...e, color }
  })
  const run = db.newRun(mode, entries, maps, seed)
  await db.putRun(run)
  runs.unshift(run)
  modal.close()
  launch(run, [], fast)
}
function runCards(list) {
  return `<div class="history">${list
    .map(
      (r) => `<div class="item">
    <div><h3>${modes[r.mode]}　<small>${r.entries.some((e) => e.version === '示例') ? '含示例 · ' : ''}${r.entries.length} 个策略 · ${r.maps} 张地图</small></h3><small>${date(r.time)} · #${r.seed}</small></div>
    <div><b>${r.done} / ${r.total}</b> <span class="dim">局　${r.done === r.total ? '已完成' : S?.run === r && !S.paused && !S.fault ? '进行中' : '可续跑'}</span></div>
    <div class="actions">${btn('detail', '赛况与回放', 'chevron-right', '', r.id)}${btn('removeRun', '', 'trash-2', 'icon flat', r.id, '删除赛事')}</div>
    </div>`,
    )
    .join('')}</div>`
}
function historyPage() {
  page(
    '比赛与回放',
    '本机保存已完成的对局。未结束的赛事可从下一局继续。',
    btn('importRun', '导入赛事', 'upload') + btn('setup', '新建比赛', 'plus', 'primary'),
    runs.length
      ? runCards(runs)
      : `<div class="panel empty"><h2>还没有比赛记录</h2><p>示例演示不写入历史。创建第一场比赛，赛后可以逐局回看。</p>${btn('setup', '新建比赛', 'play', 'primary')}</div>`,
  )
}
async function detail(run) {
  const records = S?.run === run ? S.records : await db.loadRecords(run.id)
  if (getRoute() !== 'result/' + run.id) return
  shown = { run, records }
  roundPage = 0
  renderDetail()
}
function renderDetail() {
  const { run: r, records } = shown,
    active = S?.run === r && !S.finished && !S.fault
  const scroll = window.scrollY
  const actions =
    btn('exportRun', '导出赛事', 'download') +
    btn('repeat', '同场复赛', 'refresh-ccw') +
    (active
      ? btn('pauseBatch', S.paused ? '继续' : '暂停', S.paused ? 'play' : 'pause') +
        btn('switch', S.fast ? '实时观战' : '快速模拟', S.fast ? 'eye' : 'zap', 'primary')
      : r.done < r.total
        ? btn('resume', '继续比赛', 'play', 'primary')
        : '')
  const stats = `<div class="panel">
    <div class="line"><b>${r.done === r.total ? '赛事完成' : active ? (S.paused ? '已暂停' : S.fast ? '快速模拟中' : '实时比赛中') : '已保存进度'}</b>
    <b>${r.done} / ${r.total} 局</b></div>
    <div class="progress"><b style="width:${(r.done * 100) / r.total}%"></b></div>
    ${S?.run === r && S.fault ? `<p class="danger">${esc(S.fault)}</p>` : ''}
    <p>${r.entries.some((e) => e.id.startsWith('demo') || e.version === '示例') ? '含示例策略 · ' : ''}${r.entries.length} 个策略　·　${r.maps} 张地图　·　种子 ${r.seed}　·　${date(r.time)}</p>
    ${ranking(r, records)}</div>`
  page(
    modes[r.mode],
    r.mode === 'duel' ? '单挑按胜平负计分，平局双方各得半分。' : '名次积分相加，击杀数单独统计。',
    actions,
    stats + (r.mode === 'duel' ? matrix(r, records) : '') + '<div class="panel" id="rounds"></div>',
  )
  renderRounds()
  window.scrollTo(0, scroll)
}
function renderRounds() {
  const { run: r, records } = shown
  const n = records.length,
    count = Math.max(1, Math.ceil(n / 16))
  roundPage = Math.max(0, Math.min(count - 1, roundPage))
  const offset = roundPage * 16
  $('rounds').innerHTML =
    `<div class="line mb"><h2>逐局回放</h2><div class="actions">${btn('prev', '上一页', '', 'small')}${roundPage + 1} / ${count}${btn('more', '下一页', '', 'small')}</div></div>` +
    records
      .slice(offset, offset + 16)
      .map(
        (
          a,
          j,
        ) => `<div class="round"><small>第 ${offset + j + 1} 局</small><span>${a.result[0]?.win ? tag(r.entries[a.result[0].id]) + ' 获胜' : '平局'}</span>
      ${r.mode === 'duel' ? `<small>${a.job.slots.map((k) => esc(r.entries[k].name)).join(' vs ')}</small>` : ''}
      <small>${(a.ticks / 60).toFixed(2)} 秒　#${a.job.seed}</small>
      <div class="actions push">${btn('report', a.errors.length ? '异常 · ' + a.errors.length : '明细', '', a.errors.length ? 'small danger' : 'small', offset + j)}
      ${btn('playRound', '回放', 'play', 'small', offset + j)}</div></div>`,
      )
      .join('') +
    (n ? '' : '<p>正在等待第一局结束…</p>')
  $('rounds').querySelector('[data-act=prev]').disabled = roundPage === 0
  $('rounds').querySelector('[data-act=more]').disabled = roundPage >= count - 1
  fill()
}
function report(i) {
  const { run: r, records } = shown,
    a = records[i]
  openModal(
    '第 ' + (i + 1) + ' 局 · 赛果',
    `<div class="table"><table><thead><tr><th>策略</th><th>名次</th><th>存活</th><th>击杀</th><th>积分</th></tr></thead><tbody>${a.result.map((t) => `<tr><td>${tag(r.entries[t.id])}</td><td>${t.rank}</td><td>${(t.ticks / 60).toFixed(2)} 秒</td><td>${t.kills}</td><td>${t.points}</td></tr>`).join('')}</tbody></table></div><h3 class="mt">击杀记录</h3>${a.events.map((e) => '<p>' + eventText(e, r.entries) + '</p>').join('') || '<p>本局没有击杀</p>'}${a.errors.map((e) => `<p class="danger">${esc(r.entries[e.id].name)} · 第 ${e.tick} 步 · ${esc(e.message)}</p>`).join('')}`,
  )
}
async function restart(run) {
  if (S && !S.demo && S.run !== run && !S.finished && !confirm('暂停当前比赛并继续此赛事？')) return
  const records = await db.loadRecords(run.id)
  launch(run, records, true)
}
function libraryPage() {
  page(
    '策略库',
    '6.3astra 使用独立编写的参赛策略。标注「示例」的策略来自同一套巡逻算法，型号仅作演示。',
    btn('brief', '编程说明', 'clipboard') + btn('edit', '导入策略', 'plus', 'primary'),
    `<div class="drop" id="drop" tabindex="0" role="button" data-act="file">拖入 .js 文件，或点击选择文件</div>
    <div class="cards">${library
      .map(
        (e, i) => `<div class="panel">
      <div class="row"><div class="bot-icon" style="color:${e.color}">${icon('bot')}</div>
      <div><h3>${esc(e.name)}</h3><small>${esc(e.version)}　·　${isSample(e) ? '示例策略' : e.id === builtins[0].id ? '参赛策略' : '本地策略'}</small></div></div>
      <div class="sep"></div><div class="actions">
        ${btn('edit', '查看 / 新版本', 'file-code', 'small', i)}
        ${btn('exportBot', '', 'download', 'flat icon push', i, '导出 .js')}
        ${btn('removeBot', '', 'trash-2', 'flat icon', i, '删除策略')}</div></div>`,
      )
      .join('')}</div>
        <div class="row mt">${btn('restore', '补回内置策略', 'refresh-ccw', 'flat')}${btn('exportBots', '导出策略库', 'download', 'flat')}${btn('importBots', '导入策略库', 'upload', 'flat')}</div>`,
  )
  $('drop').ondragover = (e) => {
    e.preventDefault()
    e.currentTarget.classList.add('over')
  }
  $('drop').ondragleave = (e) => e.currentTarget.classList.remove('over')
  $('drop').ondrop = (e) => {
    e.preventDefault()
    e.currentTarget.classList.remove('over')
    readScript(e.dataTransfer.files[0])
  }
  $('drop').onkeydown = (e) => {
    if (e.key === 'Enter') e.currentTarget.click()
  }
}
function download(name, data) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
function pickFile(accept, fn) {
  const f = document.createElement('input')
  f.type = 'file'
  f.accept = accept
  f.onchange = () => {
    if (f.files[0]) fn(f.files[0])
  }
  f.click()
}
async function readScript(f) {
  if (!f || !f.name.toLowerCase().endsWith('.js') || f.size > 400000)
    return toast('请选择不超过 10 万字符的 .js 文件')
  editor(null, await f.text(), f.name.slice(0, -3))
}
function editor(i, code = '', name = '') {
  const old = i == null ? null : library[i]
  const color = old?.color || palette[library.length % 8]
  openModal(
    old ? '查看策略 · 另存为新版本' : '导入策略',
    `<div class="row">${btn('file', '选择 .js 文件', 'upload', 'small')}${btn('copyBrief', '复制编程提示词', 'copy', 'small flat')}</div>
    <div class="fields"><label>模型型号<input id="botname" maxlength="32" placeholder="如 6.3astra、Sonnet5.5" value="${esc(old?.name || name.slice(0, 32))}"></label>
    <label>版本<input id="version" maxlength="14" value="${esc(old?.version === '示例' ? '1.0' : old?.version || '1.0')}"></label>
    <label>颜色<input type="color" id="color" value="${color}"></label></div>
    <textarea rows="14" id="code" spellcheck="false" aria-label="策略代码" placeholder="粘贴包含 update(state) 的 JavaScript 代码…">${esc(old?.code || code)}</textarea>
    <p id="error" class="err"></p><div class="line mt"><small>限 10 万字符 · 每局重置 · 60 Hz</small>${btn('save', '试跑并保存', 'check', 'primary')}</div>`,
  )
}
async function validate(entry) {
  const w = mkWorker()
  try {
    await new Promise((ok, bad) => {
      const timer = setTimeout(() => bad(Error('试跑超时，请简化策略')), 10000)
      w.onmessage = ({ data: d }) => {
        clearTimeout(timer)
        d.error ? bad(Error(d.error)) : ok()
      }
      w.onerror = (e) => {
        clearTimeout(timer)
        bad(Error(e.message || '无法启动隔离引擎'))
      }
      w.postMessage({ type: 'check', job: { slots: [0, 1], seed: 9305 }, entries: [entry, samples[0]] })
    })
  } finally {
    w.terminate()
  }
}
async function save(el) {
  const e = {
    id: crypto.randomUUID(),
    name: $('botname').value.trim(),
    color: $('color').value,
    version: $('version').value.trim(),
    code: $('code').value,
  }
  const err = $('error')
  if (!e.name || !e.version || !e.code.trim()) return (err.textContent = '请填写名称、版本和策略代码')
  if (library.some((b) => b.name === e.name && b.version === e.version))
    return (err.textContent = '这个名称和版本已存在，请更换版本号以保留原版。')
  el.disabled = true
  err.textContent = '试跑中…'
  try {
    await validate(e)
    if (!el.isConnected || !modal.open) return
    const list = [e, ...library]
    await db.saveBots(list)
    library = list
    modal.close()
    libraryPage()
    toast('已通过试跑并保存')
  } catch (ex) {
    err.textContent = '试跑失败 · ' + ex.message
  } finally {
    el.disabled = false
  }
}

function safeEntries(items) {
  if (!Array.isArray(items) || !items.length || items.length > 256) throw Error('策略数量无效')
  return items.map(({ name, version, color, code }) => {
    if (
      typeof name !== 'string' ||
      !name ||
      name.length > 32 ||
      typeof version !== 'string' ||
      !version ||
      version.length > 14 ||
      typeof code !== 'string' ||
      code.length > 100000 ||
      typeof color !== 'string' ||
      !/^#[a-f0-9]{6}$/i.test(color)
    )
      throw Error('策略数据格式不正确')
    return { id: crypto.randomUUID(), name, version, color, code }
  })
}
async function importBackup(file, kind) {
  if (file.size > 150 * 1024 * 1024) throw Error('备份文件过大')
  const data = JSON.parse(await file.text())
  if (data.kind !== kind || data.version !== 1) throw Error('请使用对应的本平台备份文件')
  const entries = safeEntries(data.entries)
  if (kind === 'bots') {
    const list = library.slice()
    for (const e of entries)
      if (!list.some((b) => b.name === e.name && b.version === e.version)) {
        await validate(e)
        list.push(e)
      }
    await db.saveBots(list)
    library = list
    libraryPage()
    toast('策略已导入，已跳过同名同版本')
    return
  }
  const { maps, mode, seed, records } = data
  if (
    typeof mode !== 'string' ||
    !Object.hasOwn(modes, mode) ||
    mode === 'demo' ||
    !Number.isInteger(maps) ||
    maps < 1 ||
    maps > 100 ||
    entries.length < 2 ||
    entries.length > 8 ||
    !Number.isInteger(seed) ||
    !Array.isArray(records)
  )
    throw Error('无效赛事')
  const r = db.newRun(mode, entries, maps, seed),
    jobs = schedule(mode, entries.length, maps, seed)
  if (records.length > jobs.length) throw Error('局数超出范围')
  const safe = records.map((v, i) => {
    if (typeof v.log !== 'string' || v.log.length > 57600) throw Error('回放记录过长')
    const log = Uint8Array.from(atob(v.log), (c) => c.charCodeAt(0))
    const job = jobs[i],
      ticks = log.length / job.slots.length
    if (!Number.isInteger(ticks) || ticks < 1 || ticks > 5400 || log.some((n) => n > 17 && n !== 255))
      throw Error('回放指令无效')
    const errors = (Array.isArray(v.errors) ? v.errors : [])
      .slice(0, 96)
      .filter(
        (e) =>
          e && Number.isInteger(e.tick) && job.slots.includes(e.id) && typeof e.message === 'string',
      )
      .map((e) => ({ id: e.id, tick: e.tick, message: e.message.slice(0, 200) }))
    const rec = { version: 1, job, ticks, log, errors },
      g = replay(rec)(ticks)
    if (!g.done || g.tick !== ticks) throw Error('不完整的回放')
    return { ...rec, result: g.result, events: g.events }
  })
  await db.putRun(r)
  for (let i = 0; i < safe.length; i++) await db.commit(r, i, safe[i])
  runs.unshift(r)
  historyPage()
  toast('已从指令记录恢复赛事')
}
function showBrief() {
  openModal(
    'AI 编程说明',
    `<p>将同一份说明发给每个模型，导入它们返回的单文件策略。</p><textarea rows="18" readonly id="prompt">${esc(brief)}</textarea><div class="actions mt">${btn('copyBrief', '复制完整提示词', 'copy', 'primary')}${btn('downloadBrief', '下载说明', 'download')}</div>`,
  )
}
async function action(el) {
  const a = el.dataset.act,
    v = el.dataset.v
  switch (a) {
    case 'close':
      modal.close()
      break
    case 'setup':
      if (document.fullscreenElement) await document.exitFullscreen()
      if (['cup', 'duel'].includes(view)) {
        settings(view)
        window.scrollTo(0, 0)
      } else settings('watch', true)
      break
    case 'mode':
      if (!setupState.inModal && v !== 'watch') navigate(v)
      else settings(v, setupState.inModal, setupState.rosterList)
      break
    case 'begin':
      await begin(el)
      break
    case 'clear':
    case 'all':
      $('setup')
        .querySelectorAll('[name=pick]')
        .forEach((c, i) => (c.checked = a === 'all' && i < 8))
      estimate()
      break
    case 'toggle':
      toggle()
      break
    case 'names':
      names = !names
      paint()
      break
    case 'next':
      stop()
      demo()
      arena()
      break
    case 'full':
      if (document.fullscreenElement) await document.exitFullscreen()
      else await $('arena').requestFullscreen()
      break
    case 'rank':
    case 'events':
      tray(a)
      break
    case 'hide':
      $('tray').hidden = true
      break
    case 'results':
      if (document.fullscreenElement) await document.exitFullscreen()
      navigate('result/' + S.run.id)
      break
    case 'back': {
      if (playing) {
        seekTo(Math.max(0, playing.frame.tick - 300))
        break
      }
      if (!S.records[S.index]) {
        toast('本局结束后可回看完整记录')
        break
      }
      seekTo(Math.max(0, S.frame.tick - 300))
      break
    }
    case 'instant':
      playRecord(S.run, S.records, S.index)
      break
    case 'exitReplay':
      navigate(playing.run.mode === 'demo' ? 'watch' : 'result/' + playing.run.id)
      break
    case 'again':
      seekTo(0)
      toggle()
      break
    case 'pauseBatch':
      toggle()
      break
    case 'switch':
      S.fast = !S.fast
      S.paused = false
      control()
      if (!S.fast) navigate('watch')
      break
    case 'detail':
      navigate('result/' + v)
      break
    case 'prev':
      roundPage--
      renderRounds()
      break
    case 'more':
      roundPage++
      renderRounds()
      break
    case 'report':
      report(+v)
      break
    case 'playRound':
      playRecord(shown.run, shown.records, +v)
      break
    case 'resume':
      await restart(shown.run)
      break
    case 'repeat': {
      const r = shown.run
      settings(r.mode, true, [
        ...r.entries,
        ...library.filter((e) => !r.entries.some((b) => b.id === e.id)),
      ])
      $('setup')
        .querySelectorAll('[name=pick]')
        .forEach((c, i) => (c.checked = i < r.entries.length))
      $('seed').value = r.seed
      $('mapcount').value = r.maps
      $('maps').value = [3, 10, 50].includes(r.maps) ? r.maps : 0
      estimate()
      break
    }
    case 'removeRun':
      if (confirm('删除这场赛事的成绩和所有回放？')) {
        if (S?.run.id === v) stop()
        await db.removeRun(v)
        runs = runs.filter((r) => r.id !== v)
        route()
      }
      break
    case 'bots':
      modal.close()
      navigate('bots')
      break
    case 'file':
      pickFile('.js', readScript)
      break
    case 'edit':
      editor(v === '' ? null : +v)
      break
    case 'save':
      await save(el)
      break
    case 'removeBot':
      if (confirm('从策略库删除此版本？已有比赛仍保留对应快照。')) {
        const next = library.filter((_, i) => i !== +v)
        await db.saveBots(next)
        library = next
        libraryPage()
      }
      break
    case 'restore':
      library = [
        ...library,
        ...builtins.filter(
          (e) => !library.some((b) => b.id === e.id || (b.name === e.name && b.version === e.version)),
        ),
      ]
      await db.saveBots(library)
      libraryPage()
      break
    case 'exportBot': {
      const e = library[+v]
      download(e.name + '-' + e.version + '.js', e.code)
      break
    }
    case 'exportBots':
      download('strategies.arena.json', JSON.stringify({ version: 1, kind: 'bots', entries: library }))
      break
    case 'importBots':
    case 'importRun':
      pickFile('.json', (f) => importBackup(f, a === 'importBots' ? 'bots' : 'run'))
      break
    case 'exportRun': {
      const { run, records } = shown
      const logs = records.map((r) => ({ log: btoa(String.fromCharCode(...r.log)), errors: r.errors }))
      download(
        'arena-' + run.seed + '.arena.json',
        JSON.stringify({
          kind: 'run',
          version: 1,
          entries: run.entries,
          maps: run.maps,
          mode: run.mode,
          seed: run.seed,
          records: logs,
        }),
      )
      toast('已导出，文件包含参赛策略源码')
      break
    }
    case 'brief':
      showBrief()
      break
    case 'copyBrief':
      await navigator.clipboard.writeText(brief)
      toast('已复制 AI 编程提示词')
      break
    case 'downloadBrief':
      download('AI.md', brief)
      break
  }
}
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]')
  if (el) action(el).catch(fail)
})
document.addEventListener('keydown', (e) => {
  if (
    e.code === 'Space' &&
    !e.repeat &&
    !modal.open &&
    ['watch', 'replay'].includes(view) &&
    !e.target.closest('input,select,textarea,button')
  ) {
    e.preventDefault()
    toggle()
  }
})
route()
