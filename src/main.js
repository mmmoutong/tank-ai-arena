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
import { schedule, scheduleVersion, usesBalancedScoring, createGame, arenaRules, RULES } from './engine.js'
import { renderer } from './draw.js'
import { replay, restoreRecord } from './replay.js'
import { palette } from './demo.js'
import { exhibition as builtins } from './exhibition.js'
import { itemNames, itemColors } from './items.js'
import { installModels, maxEntrants } from './roster.js'
import * as db from './db.js'
import { replayHeader, replayData, fingerprint, parseRoster, bindRoster } from './archive.js'
import { RoundPool, arenaLimit } from './round-pool.js'
import { modelLimit, modelSizeLabel, macLabel } from './model-limits.js'
import modelSpec from '../docs/ONNX.md?raw'
import brief from '../docs/AI.md?raw'
import jsPrompt from '../docs/JS参赛提示词.txt?raw'
import onnxPrompt from '../docs/ONNX参赛提示词.txt?raw'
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
const playerName = (e) => (e.version === '示例' ? e.name : e.name + ' · ' + e.version)
const tag = (e, withVersion = true) =>
  `<span class="name" title="${esc(e.name)} · ${esc(e.version)}"><i class="dot" style="--color:${e.color}"></i>${esc(withVersion ? playerName(e) : e.name)}</span>`
const clock = (t) =>
  [Math.floor(t / 3600), Math.floor(t / 60) % 60].map((n) => String(n).padStart(2, '0')).join(':')
const date = (t) => new Date(t).toLocaleString('zh-CN', { hour12: false })
const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]
const maxMaps = 10000
const mkWorker = () => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
const modes = { watch: '实时混战', cup: '混战锦标赛', duel: '单挑循环赛', demo: '模拟混战' }
const navs = [
  ['watch', 'gamepad-2', '观战'],
  ['cup', 'trophy', '锦标赛'],
  ['duel', 'swords', '单挑'],
  ['bots', 'bot', '策略库'],
  ['history', 'history', '回放'],
]
let library = await db.bots(builtins),
  runs = await db.listRuns()
let S = null,
  view = '',
  draw,
  playing = null,
  speed = 1,
  names = true,
  shown,
  roundPage = 0,
  toastTimer,
  setupState
const model = (e) => e.kind === 'onnx'
const typeLabel = (e) => (model(e) ? 'ONNX' : 'JS')
const eligible = (e) => !isSample(e) && e.apiVersion === 4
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
  const current = view === 'setup-watch' ? 'watch' : ['replay', 'result'].includes(view) ? 'history' : view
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
    prepareBoard(S)
    if (S.fast && !S.finished) {
      S.fast = false
      control()
    }
    arena()
  } else if (view === 'bots') libraryPage()
  else if (view === 'history') historyPage()
  else if (['cup', 'duel', 'setup-watch'].includes(view)) {
    const mode = view === 'setup-watch' ? 'watch' : view
    const draft = setupState?.target === mode ? setupState.draft : null
    settings(mode, false, draft?.rosterList ?? library, draft)
  } else navigate('watch')
  fill()
}
window.addEventListener('hashchange', route)
function stop() {
  if (!S) return
  clearTimeout(S.next)
  S.pool?.stop()
  S = null
}
function demo() {
  const [job] = schedule('demo', builtins.length, 1, randomSeed(), 4, 5)
  S = {
    run: { entries: builtins, mode: 'demo', scheduleVersion, total: 1, seed: job.seed, done: 0 },
    jobs: [job],
    records: [],
    fast: false,
    demo: true,
  }
  startRound(0)
}
function launch(run, records = [], fast = run.mode !== 'watch', entrants = run.entries) {
  stop()
  const jobs = db.runJobs(run)
  S = { run, records, jobs, entrants, fast, paused: false }
  startRound(jobs.findIndex((_, i) => !records[i]))
  navigate(fast ? 'result/' + run.id : 'watch')
}
function fault(s, message) {
  clearTimeout(s.next)
  s.fault = message
  s.paused = true
  s.pool.stop()
  if (view === 'watch') {
    prepareBoard(s)
    arena()
  }
  if (view === 'result' && shown?.run.id === s.run.id) renderDetail()
  toast(message)
}
function prepareBoard(s) {
  if (s.walls) return
  const g = createGame(s.job)
  s.walls = g.walls
  s.frame ??= g
}
function startRound(index) {
  const s = S
  if (index < 0) {
    s.finished = true
    return
  }
  s.index = index
  s.job = s.jobs[index]
  s.walls = s.frame = null
  if (!s.fast) prepareBoard(s)
  s.fault = ''
  s.pool ??= new RoundPool({
    jobs: s.jobs,
    entries: s.entrants ?? s.run.entries,
    records: s.records,
    limit: arenaLimit(navigator, s.entrants ?? s.run.entries),
    createWorker: mkWorker,
    onFault: (message) => fault(s, message),
    onFrame: (frame) => {
      s.frame = frame
      if (view === 'watch') paint()
    },
    onEnd: (index, data) => finishRound(s, index, data),
  })
  s.pool.start(index, { fast: s.fast, paused: !!s.paused, speed })
}
async function finishRound(s, index, { record, finalFrame }) {
  s.frame = finalFrame
  try {
    if (!s.demo) await db.commit(s.run, index, record)
  } catch (e) {
    if (s === S) fault(s, '本地保存失败，请检查浏览器空间。' + e.message)
    return
  }
  s.records[index] = s.demo ? record : db.roundSummary(record)
  if (S !== s || s.fault) return
  let next = index + 1
  while (s.records[next]) next++
  s.finished = next >= s.jobs.length
  if (s.finished) {
    s.pool.stop()
    s.jobs.length = 0
  }
  if (view === 'watch' && !s.fast) paint(true)
  if (
    view === 'result' &&
    shown?.run.id === s.run.id &&
    (s.finished || !s.fast || Date.now() - (s.refreshed || 0) > Math.max(400, s.run.done / 100))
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
      if (S !== s || s.fault) return
      if (s.paused) {
        s.next = setTimeout(advance, 150)
        return
      }
      startRound(next)
      if (view === 'watch') arena()
    }
    if (s.fast) advance()
    else s.next = setTimeout(advance, 1800)
  }
}
function control() {
  if (!S || S.finished || S.fault) return
  S.pool.control({ paused: S.paused, speed, fast: S.fast })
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
function scoringText(mode, version = scheduleVersion) {
  if (version === 4)
    return (
      (mode === 'duel'
        ? '单挑独胜 100 分，负方 0 分。仅同一步双方出局时各得 50 分。'
        : '击杀每辆 10 分，最多 50 分。有效压制每次 5 分，最多 15 分。名次从 15 分递减至 0 分，并列平分对应名次分。独胜再加 20 分。') +
      '按场均分排名，同分并列。'
    )
  if (!usesBalancedScoring(version))
    return mode === 'duel' ? '旧版累计积分，胜 1 分、平 0.5 分、负 0 分。' : '旧版累计名次积分，击杀不加分。'
  const rule =
    mode === 'duel'
      ? '每对交手局数相同。胜 100 分，平 50 分，负 0 分。异常出局判负。'
      : '名次最高 60 分，并列取平均。每次击杀加 10 分，最多 20 分。独胜加 20 分。异常按当时出局计。'
  return rule + '按场均分排名，同分并列。'
}
function outcome(result, entries) {
  const first = result?.[0]
  if (first?.win) return tag(entries[first.id]) + ' 获胜'
  return result?.every((t) => t.forfeit) ? '全部异常出局' : '平局'
}
function standings(run, records) {
  return db.stats(
    run.entries,
    records.map((r) => r?.result),
    run.scheduleVersion ?? 1,
  )
}
function ranking(run, table, compact = false) {
  const version = run.scheduleVersion ?? 1
  const modern = usesBalancedScoring(version)
  const pressure = version === 4 && run.mode !== 'duel'
  const rows = table.map((e) => {
    const extra = compact
      ? ''
      : `
      <td>${e.played ? ((100 * e.wins) / e.played).toFixed(1) + '%' : '—'}</td>
      <td>${e.played ? (e.kills / e.played).toFixed(2) : '—'}</td>
      ${pressure ? '<td>' + (e.played ? (e.pressures / e.played).toFixed(2) : '—') + '</td>' : ''}
      <td>${e.played ? (e.ticks / 60 / e.played).toFixed(1) + ' 秒' : '—'}</td>
      ${modern ? `<td class="${e.forfeits ? 'danger' : ''}">${e.forfeits}</td>` : ''}`
    const points = modern ? (e.average?.toFixed(2) ?? '—') : e.points
    return `<tr><td>${e.rank ?? '—'}　${tag(e)}</td><td>${e.played}</td>${extra}<td class="lime"><b>${points}</b></td></tr>`
  })
  return `<div class="table"><table><thead><tr><th>排名 · 选手</th><th>场次</th>
    ${compact ? '' : '<th>胜率</th><th>场均击杀</th>' + (pressure ? '<th>场均压制</th>' : '') + '<th>平均生存</th>'}
    ${modern && !compact ? '<th>异常出局</th>' : ''}
    <th>${modern ? '场均分' : '累计积分'}</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`
}
function matrix(run, pairs) {
  return `<div class="panel"><h2>胜负矩阵</h2><p>从左往右读，每格为行方的胜 / 平 / 负场数。${run.scheduleVersion === 3 ? '双方均异常出局时，各记一负。' : ''}</p><div class="table"><table><thead><tr><th>策略</th>${run.entries.map((e) => `<th>${tag(e)}</th>`).join('')}</tr></thead><tbody>${pairs.map((row, i) => `<tr><td>${tag(run.entries[i])}</td>${row.map(([w, d, l]) => `<td class="${w > l ? 'win' : w < l ? 'lose' : ''}">${w + d + l ? [w, d, l].join(' / ') : '—'}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div>`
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
    <div class="broadcast"><div class="screen"><div class="stage"><canvas id="board" aria-label="坦克混战地图"></canvas><div id="finish" class="finish" hidden></div><div class="tray" id="tray" hidden></div></div>
    <div class="controls">
      <button class="primary play" id="play" data-act="toggle"></button>
      ${playing ? btn('back', '', 'rotate-ccw', 'flat icon', '', '回看 5 秒') : ''}
      <select id="speed" aria-label="播放速度">${[0.25, 0.5, 1, 2, 4, 8].map((n) => `<option ${n === speed ? 'selected' : ''} value="${n}">${n}×</option>`).join('')}</select>
      <span id="clock" class="clock"></span>
      <input id="seek" type="range" min="0" max="5400" value="0" aria-label="回放进度">
      ${playing ? btn('exitReplay', '返回', 'history', 'flat') : s.demo ? btn('next', '换一局', 'skip-forward', 'flat') : btn('results', '赛况', 'trophy', 'flat')}
      ${btn('full', '', 'maximize', 'flat icon', '', '全屏')}
    </div>
    <div class="feed"><div class="events" id="events"></div>${btn('events', '事件记录', 'activity', 'flat small')}</div></div><aside id="telemetry"></aside></div>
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
const seconds = (t) => (Math.max(0, t) / 60).toFixed(1) + 's'
function mvp(result, entries) {
  const top = Math.max(...result.map((t) => t.points))
  return (
    '<div class="mvp">积分第一　' +
    result
      .filter((t) => t.points === top)
      .map((t) => tag(entries[t.id]))
      .join(' · ') +
    '　<b class="lime">' +
    top.toFixed(2) +
    '</b></div>'
  )
}
function eventText(e, entries) {
  const id = (x) => '<b style="color:' + entries[x].color + '">' + esc(playerName(entries[x])) + '</b>'
  const item = itemNames[e.item],
    loc = ' (' + e.x + ', ' + e.y + ')'
  let text
  switch (e.type) {
    case 'zone':
      text = e.phase === 6 ? '全场闭圈' : '第 ' + e.phase + ' 次缩圈'
      break
    case 'preview':
      text = '预告 · ' + item + loc
      break
    case 'drop':
      text = '空投 · ' + item + ' 已落地' + loc
      break
    case 'pickup':
      text = id(e.by) + ' 拾取 ' + item
      break
    case 'use':
      text = id(e.by) + ' 使用 ' + item
      break
    case 'armed':
      text = id(e.by) + ' 的地雷被触发'
      break
    case 'blast':
      text = id(e.by) + ' 的地雷爆炸'
      break
    case 'pressure':
      text =
        id(e.by) +
        ' 压制 ' +
        id(e.target) +
        ' · 弹 #' +
        e.bullet +
        '<small>　原路线预计命中，目标变线 · ' +
        (e.tick - e.from) +
        ' 步</small>'
      break
    default:
      if (e.cause === 'outside') text = id(e.target) + ' 连续出圈 2 秒'
      else if (e.by === null) text = id(e.target) + ' 异常出局'
      else if (e.by === e.target) text = id(e.target) + (e.cause === 'mine' ? ' 触雷自毁' : ' 回头弹自毁')
      else
        text =
          id(e.by) +
          (e.cause === 'mine' ? ' 地雷击毁 ' : e.bounces ? ' 反弹 ' + e.bounces + ' 次击毁 ' : ' 击毁 ') +
          id(e.target)
  }
  return (
    '<small>' +
    clock(e.tick) +
    '.' +
    String(Math.floor(((e.tick % 60) * 100) / 60)).padStart(2, '0') +
    '</small>　' +
    text
  )
}
function telemetry(g, entries, duel, final) {
  const el = $('telemetry')
  const key = Math.floor(g.tick / 6) + '-' + g.events.length + '-' + (g.timeline?.length || 0)
  if (el.dataset.key === key && !final && !g.done && !playing?.paused) return
  el.dataset.key = key
  const zone = g.zone
  const windowText = !zone
    ? '经典规则'
    : g.tick < 60
      ? '开火解锁'
      : !zone.nextTick
        ? '全场闭圈'
        : zone.nextCells.length
          ? '下次缩圈'
          : '全场关闭'
  const time = !zone
    ? ''
    : g.tick < 60
      ? 60 - g.tick
      : zone.nextTick
        ? zone.nextTick - g.tick
        : arenaRules.limit - g.tick
  const supply = g.drop
    ? '<b style="color:' +
      itemColors[g.drop.type] +
      '">' +
      itemNames[g.drop.type] +
      '　' +
      seconds(g.drop.readyTick - g.tick) +
      '</b>'
    : g.pickups?.length
      ? g.pickups
          .map((p) => '<b style="color:' + itemColors[p.type] + '">' + itemNames[p.type] + '</b>')
          .join(' · ')
      : g.tick >= 3600
        ? '投放结束'
        : '下次空投　' + seconds(300 - (g.tick % 300))
  const rows = [...g.tanks]
    .sort((a, b) => b.alive - a.alive || b.kills - a.kills || b.pressures - a.pressures || a.id - b.id)
    .map((t) => {
      const status = !t.alive
        ? '出局'
        : t.outsideTicks
          ? '回圈 ' + seconds(120 - t.outsideTicks)
          : t.item
            ? itemNames[t.item]
            : t.superReady
              ? '超级待发'
              : t.rapidUntil > g.tick
                ? '极速 ' + seconds(t.rapidUntil - g.tick)
                : '●'.repeat(t.ammo)
      return (
        '<div ' +
        (t.collision
          ? 'title="上一步 · ' +
            ['倒车', '停车', '前进'][t.move + 1] +
            (t.collision.blockedByWall ? ' · 撞墙' : '') +
            (t.collision.blockedByTank ? ' · 车阻' : '') +
            ' · 连续受阻 ' +
            t.collision.stuckTicks +
            ' 步 · 最近 ' +
            t.collision.windowTicks +
            ' 步换向 ' +
            t.collision.directionChanges +
            ' 次 · 净位移 ' +
            t.collision.displacement.toFixed(1) +
            ' px" '
          : '') +
        'class="driver ' +
        (!t.alive ? 'out' : '') +
        '">' +
        tag(entries[t.id]) +
        '<small style="color:' +
        (t.outsideTicks ? 'var(--red)' : itemColors[t.item] || '') +
        '">' +
        status +
        '</small><strong>' +
        t.kills +
        (duel || !zone ? '' : ' <i>/</i> ' + t.pressures) +
        '</strong></div>'
      )
    })
    .join('')
  el.innerHTML =
    '<div class="phase"><div class="line"><b>' +
    windowText +
    '</b><strong>' +
    (zone ? seconds(time) : '') +
    '</strong></div>' +
    (zone
      ? '<div class="sectors">' +
        Array.from({ length: 6 }, (_, i) => '<i class="' + (i >= zone.phase ? 'safe' : '') + '"></i>').join(
          '',
        ) +
        '</div><div class="supply">' +
        supply +
        '</div>'
      : '') +
    '</div><div class="line board-title"><b>战况</b><small>击杀' +
    (duel || !zone ? '' : ' / 压制') +
    '</small></div><div class="drivers">' +
    rows +
    '</div>' +
    (zone
      ? '<div class="legend"><span>┄</span> 下一圈　<em>■</em> 圈外<br>反弹上限　普通 5 次 · 强化 10 次</div>'
      : '')
}
function paint(final = false) {
  const s = playing || S,
    g = s.frame,
    entries = s.run.entries
  draw(g, entries, s.walls, names, playing?.rec.timeline)
  $('alive').innerHTML =
    `<b class="lime">${g.tanks.filter((t) => t.alive).length}</b> <span class="dim">/ ${g.tanks.length} 存活</span>`
  const max = g.zone ? arenaRules.limit : RULES.limit
  const events = playing?.rec.timeline?.filter((e) => e.tick <= g.tick) || g.timeline || g.events
  telemetry(g, entries, s.job.duel, final)
  $('clock').textContent = clock(g.tick) + ' / ' + clock(playing ? s.rec.ticks : max)
  $('seek').max = playing ? s.rec.ticks : max
  $('seek').disabled = !playing && !s.records[s.index]
  $('seek').value = g.tick
  $('events').innerHTML = events.length
    ? events
        .slice(-2)
        .reverse()
        .map((e) => '<span>' + eventText(e, entries) + '</span>')
        .join('')
    : `<span class="dim">${s.demo ? builtins.length + ' 辆示例坦克 · 固定炮口 · 一击淘汰' : '等待首次击杀'}</span>`
  if (!g.done && !s.fault) $('finish').hidden = true
  const drawer = $('tray')
  if (!drawer.hidden && (final || Number(drawer.dataset.count) !== events.length))
    tray(drawer.dataset.type, true)
  if ((final || playing) && (g.done || s.fault) && $('finish').hidden) {
    const result = g.result || s.records[s.index]?.result
    $('finish').hidden = false
    $('finish').innerHTML = s.fault
      ? `<h2>本局中断</h2><p>${esc(s.fault)}</p>${btn('toggle', '重试', 'refresh-ccw')}`
      : `<h2>${outcome(result, entries)}</h2>
      ${g.zone && !s.job.duel ? mvp(result, entries) : ''}<p>${(g.tick / 60).toFixed(2)} 秒 · ${g.events.length} 辆出局</p>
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
  const events =
    playing?.rec.timeline?.filter((e) => e.tick <= s.frame.tick) || s.frame.timeline || s.frame.events
  t.dataset.count = events.length
  t.innerHTML =
    `<div class="line mb"><b>${type === 'rank' ? '排名 · 已结算局' : '事件记录'}</b>${btn('hide', '', 'x', 'flat icon', '', '收起')}</div>` +
    (type === 'rank'
      ? ranking(s.run, standings(s.run, s.records).table, true)
      : events
          .slice()
          .reverse()
          .map((e) => '<p>' + eventText(e, s.run.entries) + '</p>')
          .join('') || '<p>等待交战</p>')
  fill()
}
async function playRecord(run, records, index, at = 0, paused = false) {
  const rec = run.mode === 'demo' ? records[index] : await db.readRound(run.id, index)
  const get = replay(rec)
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
    if (S.records[S.index]) playRecord(S.run, S.records, S.index, Math.min(n, S.records[S.index].ticks), true)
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

function settings(mode, inModal = false, rosterList = library, draft = null) {
  const selected = rosterList.filter(eligible).slice(0, maxEntrants)
  const roster = rosterList
    .map(
      (e, i) =>
        `<label class="check"><input type="checkbox" name="pick" value="${i}" ${selected.includes(e) ? 'checked' : ''}>${tag(e, false)}<small class="push">${typeLabel(e)} · ${esc(e.version)}</small></label>`,
    )
    .join('')
  const content = `<div id="setup">
    <div class="modes">${['watch', 'cup', 'duel'].map((m) => btn('mode', modes[m], '', m === mode ? 'active' : '', m)).join('')}</div>
    <div class="settings">
      <label>${mode === 'duel' ? '每对交手局数' : '比赛局数'}<select id="maps"><option value="3">快速测试 · 3 局</option><option value="10">标准赛 · 10 局</option><option value="50">深度评测 · 50 局</option><option value="0">自定义</option></select></label>
      <label id="custom" hidden>自定义局数（1–10,000）<input type="number" id="mapcount" min="1" max="${maxMaps}" value="5"></label>
      <label>运行方式<select id="runmode"><option value="watch">实时观战</option><option value="fast" ${mode !== 'watch' ? 'selected' : ''}>快速模拟</option></select></label>
    </div>
    <div class="line mb"><h3>选择参赛选手 <span id="total" class="lime"></span></h3><div class="actions">${btn('clear', '清空', '', 'flat small')}${btn('all', '选正式', '', 'flat small')}${btn('examples', '选示例', '', 'small')}${btn('bots', '管理策略', 'bot', 'small')}</div></div>
    <p id="lineup"></p><div class="two">${roster || '<p>请先导入策略。</p>'}</div>
    <div class="sep"></div>
    <details class="rules"><summary>查看战斗规则 · v5</summary>
      <p>同时最先命中两车时两车一起出局。JS 每步 32 个检查计数，ONNX 每步最多 ${macLabel}。两者均按 60 Hz 决策。</p>
      <p>前 1 秒只能移动和转向。炮口随车头，一击淘汰。炮弹最多同时 5 发，普通弹反弹 5 次，强化弹 10 次，反弹后能击毁自己。</p>
      <p>每 5 秒空投一件，提前 2 秒预告。一次携带一件，自主使用。极速装填持续 4 秒，超级反弹强化下一发。地雷 1 秒后布防，敌车靠近后 0.6 秒爆炸，炮弹可引爆。</p>
      <p>15 秒起每 10 秒缩圈，65 秒全场关闭。连续在圈外 2 秒出局，回圈清零。黄虚线围出下一圈，红色斜纹为圈外。</p>
      <p>混战中，当炮弹预计会命中对方原路线，对方改变走位并脱离时，射手可得压制分。同一发弹只记一次，随后命中则取消压制。同一射手对同一目标间隔至少 1 秒。</p>
    </details>
    <p>每局随机生成地图、出生点和朝向。${scoringText(mode)}</p>
    <p id="largeRun" hidden>长赛事会占用较多本机空间。单个备份的导入上限为 150 MiB，建议分场进行。</p>
    <div class="line mt"><b id="estimate"></b>${btn('begin', '开始比赛', 'play', 'primary')}</div>
    ${S && !S.demo && !S.finished ? '<p class="danger">新比赛将暂停当前赛事。已完成的对局保留在回放页，可以稍后继续。</p>' : ''}
  </div>`
  if (inModal) openModal('新建比赛', content)
  else
    page(
      modes[mode],
      mode === 'watch'
        ? '实时观看混战，按场均分排名。'
        : mode === 'cup'
          ? '每局一张新地图，按场均分排名。'
          : '随机安排对阵顺序、地图、出生点和朝向，记录每对策略的胜负。',
      '',
      `<div class="panel">${content}</div>${runCards(runs.filter((r) => r.mode === mode).slice(0, 4))}`,
    )
  setupState = { mode, inModal, rosterList }
  if (draft) {
    $('setup')
      .querySelectorAll('[name=pick]')
      .forEach((c) => (c.checked = draft.list.includes(rosterList[+c.value])))
    $('maps').value = draft.maps
    $('mapcount').value = draft.count
    $('runmode').value = draft.runmode
  }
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
  const mode = setupState.mode
  const valid = n >= 2 && n <= maxEntrants && Number.isInteger(maps) && maps > 0 && maps <= maxMaps
  root.querySelector('#custom').hidden = root.querySelector('#maps').value !== '0'
  root.querySelector('#lineup').textContent = list.some(isSample)
    ? '已选择示例策略，成绩仅供演示。'
    : n < 2
      ? '正式比赛请先导入至少两名 JS 或 ONNX 选手。点击「选示例」可体验比赛。'
      : '已选正式策略 · 一击淘汰 · 固定炮口 · 15 秒开始缩圈'
  root.querySelector('#total').textContent = n + ' / ' + maxEntrants
  const total = mode === 'duel' ? ((n * (n - 1)) / 2) * maps : maps
  root.querySelector('#largeRun').hidden = !valid || total < 10000
  root.querySelector('#estimate').textContent = valid
    ? mode === 'duel'
      ? `每对 ${maps} 局　共 ${total} 局`
      : `共 ${maps} 局　${maps} 张随机地图`
    : `请选择 2–${maxEntrants} 份策略，局数须为 1–10,000 的整数`
  root.querySelector('[data-act=begin]').disabled = !valid
  return { valid, mode, maps, list, fast: root.querySelector('#runmode').value === 'fast' }
}
async function begin(el) {
  const { valid, mode, maps, list, fast } = estimate()
  if (!valid) return
  el.disabled = true
  try {
    for (const e of list) {
      if (model(e)) {
        if (!(await db.hasModel(e.hash))) throw Error('请补回模型 ' + e.name)
      } else if (!eligible(e) && !isSample(e)) await validate(e)
    }
  } catch (error) {
    el.disabled = false
    throw Error('参赛检查失败 · ' + error.message)
  }
  const used = new Set()
  const entries = list.map((e) => {
    const color = used.has(e.color) ? palette.find((c) => !used.has(c)) : e.color
    used.add(color)
    return { ...e, color }
  })
  if (!el.isConnected) return
  const run = db.newRun(mode, entries, maps, randomSeed())
  try {
    await db.putRun(run)
  } catch (e) {
    el.disabled = false
    throw e
  }
  runs.unshift(run)
  modal.close()
  launch(run, [], fast)
}
function mapLabel(run) {
  return run.scheduleVersion >= 2 ? run.total + ' 张随机地图' : run.maps + ' 张地图（旧赛制）'
}
function runCards(list) {
  return `<div class="history">${list
    .map(
      (r) => `<div class="item">
    <div><h3>${modes[r.mode]}　<small>${r.entries.some((e) => e.version === '示例') ? '含示例 · ' : ''}${r.entries.length} 名选手 · ${mapLabel(r)}</small></h3><small>${date(r.time)} · #${r.seed}</small></div>
    <div><b>${r.done} / ${r.total}</b> <span class="dim">局　${r.done === r.total ? '已完成' : S?.run === r && !S.paused && !S.fault ? '进行中' : r.imported ? '已导入' : '可续跑'}</span></div>
    <div class="actions">${btn('detail', '赛况与回放', 'chevron-right', '', r.id)}${btn('removeRun', '', 'trash-2', 'icon flat', r.id, '删除赛事')}</div>
    </div>`,
    )
    .join('')}</div>`
}
function historyPage() {
  page(
    '比赛与回放',
    '纯回放不含选手文件。续赛需本机具备对应版本。旧版备份可能含源码，请重新导出后再分享。',
    btn('importRun', '导入赛事', 'upload') + btn('setup', '新建比赛', 'plus', 'primary'),
    runs.length
      ? runCards(runs)
      : `<div class="panel empty"><h2>还没有比赛记录</h2><p>示例演示不写入历史。创建第一场比赛，赛后可以逐局回看。</p>${btn('setup', '新建比赛', 'play', 'primary')}</div>`,
  )
}
async function detail(run) {
  const records = S?.run === run ? S.records : await db.loadSummaries(run.id)
  if (getRoute() !== 'result/' + run.id) return
  const binding = run.imported
    ? await bindRoster(run.entries, library, db.hasModel)
    : { missing: [], bound: run.entries }
  if (getRoute() !== 'result/' + run.id) return
  shown = { run, records, ...binding }
  roundPage = 0
  renderDetail()
}
function renderDetail() {
  const { run: r, records } = shown,
    active = S?.run === r && !S.finished && !S.fault
  const scroll = window.scrollY
  const actions =
    btn('exportRun', '导出纯回放', 'download') +
    (shown.missing.length
      ? ''
      : (r.scheduleVersion === 4 ? btn('repeat', '原阵容再赛', 'refresh-ccw') : '') +
        (active
          ? btn('pauseBatch', S.paused ? '继续' : '暂停', S.paused ? 'play' : 'pause') +
            btn('switch', S.fast ? '实时观战' : '快速模拟', S.fast ? 'eye' : 'zap', 'primary')
          : r.done < r.total
            ? btn('resume', '继续比赛', 'play', 'primary')
            : ''))
  let status = r.done === r.total ? '赛事完成' : '已保存进度'
  if (active) {
    const parallel = Math.min(S.pool.limit, r.total - r.done)
    status = S.paused ? '已暂停' : S.fast ? '快速模拟中' : '实时比赛中'
    if (S.fast && !S.paused && parallel > 1) status += ' · 最多 ' + parallel + ' 局并行'
  }
  const { table, pairs } = standings(r, records)
  const stats = `<div class="panel">
    <div class="line"><b>${status}</b>
    <b>${r.done} / ${r.total} 局</b></div>
    ${shown.missing.length ? '<p class="danger">仅可观看 · 续赛或再赛需在策略库补回原文件：' + shown.missing.map((e) => esc(e.name) + ' ' + esc(e.version) + ' · ' + e.hash.slice(0, 10)).join('，') + '</p>' : ''}
    <div class="progress"><b style="width:${(r.done * 100) / r.total}%"></b></div>
    ${S?.run === r && S.fault ? `<p class="danger">${esc(S.fault)}</p>` : ''}
    <p>物理 v${r.physics ?? r.scheduleVersion ?? 1} · ${r.entries.filter(model).length} ONNX · ${r.entries.filter((e) => !model(e)).length} JS · ${r.entries.some((e) => e.id.startsWith('demo') || e.version === '示例') ? '含示例策略 · ' : ''}${r.entries.length} 名选手　·　${mapLabel(r)}　·　种子 ${r.seed}　·　${date(r.time)}</p>
    ${ranking(r, table)}</div>`
  page(
    modes[r.mode],
    scoringText(r.mode, r.scheduleVersion ?? 1),
    actions,
    stats + (r.mode === 'duel' ? matrix(r, pairs) : '') + '<div class="panel" id="rounds"></div>',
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
        ) => `<div class="round"><small>第 ${offset + j + 1} 局</small><span>${outcome(a.result, r.entries)}</span>
      ${r.mode === 'duel' ? `<small>${a.job.slots.map((k) => esc(playerName(r.entries[k]))).join(' vs ')}</small>` : ''}
      <small>${(a.ticks / 60).toFixed(2)} 秒　#${a.job.seed}</small>
      <div class="actions push">${btn('report', a.errorCount ? '异常 · ' + a.errorCount : '明细', '', a.errorCount ? 'small danger' : 'small', offset + j)}
      ${btn('playRound', '回放', 'play', 'small', offset + j)}</div></div>`,
      )
      .join('') +
    (n ? '' : '<p>正在等待第一局结束…</p>')
  $('rounds').querySelector('[data-act=prev]').disabled = roundPage === 0
  $('rounds').querySelector('[data-act=more]').disabled = roundPage >= count - 1
  fill()
}
async function report(i) {
  const r = shown.run
  const a = await db.readRound(r.id, i)
  const modern = a.job.version === 4 && !a.job.duel
  const breakdown = a.result[0].placement !== undefined
  const rows = a.result.map((t) => {
    const parts = breakdown
      ? `<br><small>${t.placement.toFixed(2)} + ${t.combat}${modern ? ' + ' + t.pressure : ''} + ${t.victory}</small>`
      : ''
    return `<tr><td>${tag(r.entries[t.id])}</td><td>${t.rank}</td>
      <td>${(t.ticks / 60).toFixed(2)} 秒</td><td>${t.kills}${modern ? ' / ' + t.pressures : ''}</td>
      <td><b class="${t.forfeit ? 'danger' : 'lime'}">${t.forfeit ? '异常出局 · ' : ''}${Number(t.points.toFixed(2))}</b>${parts}</td></tr>`
  })
  openModal(
    '第 ' + (i + 1) + ' 局 · 赛果',
    `<div class="row mb">${outcome(a.result, r.entries)}${modern ? mvp(a.result, r.entries) : ''}</div><div class="table"><table><thead><tr><th>策略</th><th>名次</th><th>存活</th><th>击杀${modern ? ' / 压制' : ''}</th>
      <th>积分${modern ? '<br>名次 + 击杀 + 压制 + 独胜' : breakdown ? '<br>名次 + 击杀 + 独胜' : ''}</th></tr></thead>
      <tbody>${rows.join('')}</tbody></table></div><h3 class="mt">关键事件 · 提前 2 秒回看</h3>${(a.timeline || a.events).map((e) => '<div class="line review"><span>' + eventText(e, r.entries) + '</span>' + btn('jump', '回看', 'play', 'flat small', [i, e.tick].join(',')) + '</div>').join('') || '<p>本局没有击杀</p>'}${a.errors.map((e) => `<p class="danger">${esc(r.entries[e.id].name)} · 第 ${e.tick} 步 · ${esc(e.message)}</p>`).join('')}`,
  )
}
async function restart(run) {
  if (S && !S.demo && S.run !== run && !S.finished && !confirm('暂停当前比赛并继续此赛事？')) return
  const records = shown?.run === run && !S?.fault ? shown.records : await db.loadSummaries(run.id)
  if (run.imported) {
    const { missing, bound } = await bindRoster(run.entries, library, db.hasModel)
    if (missing.length) throw Error('缺少原选手文件，无法继续比赛')
    return launch(run, records, true, bound)
  }
  launch(run, records, true)
}
function libraryPage() {
  page(
    '策略库',
    '本地选手 · 导入后自动试跑，支持不同版本同场参赛。',
    btn('brief', 'JS 参赛包', 'file-code', '', 'js') +
      btn('brief', 'ONNX 参赛包', 'bot', '', 'onnx') +
      btn('file', '导入选手', 'plus', 'primary'),
    `<div class="drop" id="drop" tabindex="0" role="button" data-act="file"><b>拖入 JS 策略或 ONNX 模型</b><br><small>JS · 15 万字符 / 12 MiB / 每步 32 计数　 ONNX · ${modelSizeLabel} / 每步 ${macLabel}</small></div>
    <div class="line mb"><h3>参赛选手　<small>${library.filter((e) => !isSample(e)).length} 份 · 含 ${library.filter(model).length} 个模型</small></h3><div class="actions">${btn('edit', '粘贴 JS', 'file-code', 'small')}${btn('spec', 'ONNX 规格', 'scan', 'small')}</div></div>
    <div class="cards">${library
      .map(
        (e, i) => `<div class="panel ${model(e) ? 'model-card' : ''}">
      <div class="row"><div class="bot-icon" style="color:${e.color}">${icon('bot')}</div>
      <div><h3>${esc(e.name)}</h3><small>${esc(e.version)}　·　${isSample(e) ? '示例策略' : eligible(e) ? typeLabel(e) + ' · 已试跑' : '旧版 · 需试跑'}</small></div></div>
      <div class="sep"></div><div class="actions">
        ${model(e) ? btn('modelInfo', '模型详情', 'scan', 'small', i) : btn('edit', '查看 / 新版本', 'file-code', 'small', i)}
        ${btn('exportBot', '', 'download', 'flat icon push', i, model(e) ? '导出 .onnx' : '导出 .js')}
        ${btn('removeBot', '', 'trash-2', 'flat icon', i, '删除策略')}</div></div>`,
      )
      .join('')}</div>
        <div class="row mt">${btn('restore', '补回演示策略', 'refresh-ccw', 'flat')}${btn('exportBots', '导出 JS 库', 'download', 'flat')}${btn('importBots', '导入 JS 库', 'upload', 'flat')}</div>`,
  )
  $('drop').ondragover = (e) => {
    e.preventDefault()
    e.currentTarget.classList.add('over')
  }
  $('drop').ondragleave = (e) => e.currentTarget.classList.remove('over')
  $('drop').ondrop = (e) => {
    e.preventDefault()
    e.currentTarget.classList.remove('over')
    readEntrant(e.dataTransfer.files[0]).catch(fail)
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
    if (f.files[0]) fn(f.files[0]).catch((e) => toast(e.message))
  }
  f.click()
}
async function readEntrant(f) {
  if (!f) return
  if (!/\.onnx$/i.test(f.name)) return readScript(f)
  if (f.size > modelLimit || !f.size) throw Error(`请选择不超过 ${modelSizeLabel} 的 ONNX 文件`)
  const bytes = new Uint8Array(await f.arrayBuffer())
  const hash = await fingerprint(bytes)
  const name = f.name.slice(0, -5).slice(0, 32)
  const color = palette[library.length % palette.length]
  let version = 1
  while (library.some((e) => e.name === name && e.version === version + '.0')) version++
  openModal(
    '导入 ONNX 模型',
    `
    <div class="fields"><label>选手名称<input id="botname" maxlength="32" value="${esc(name)}"></label>
    <label>版本<input id="version" maxlength="14" value="${version}.0"></label>
    <label>颜色<input type="color" id="color" value="${color}"></label></div>
    <div class="kit-card"><div><h3>ONNX · obs v1</h3><small>${(bytes.length / 1024).toFixed(1)} KiB · ${hash.slice(0, 16)}</small></div><b id="modelStatus">正在检查模型…</b></div>
    <p id="error"></p><div class="line mt"><small>仅在本机运行 · 单挑和十车混战</small><button class="primary" id="saveModel" disabled>保存选手</button></div>`,
  )
  const save = $('saveModel'),
    err = $('error'),
    status = $('modelStatus')
  try {
    const { type, ...info } = await validate({ kind: 'onnx', bytes, hash })
    if (!save.isConnected || !modal.open) return
    status.textContent = '试跑通过'
    err.textContent = modelText(info)
    save.disabled = false
    save.onclick = async () => {
      const e = {
        name: $('botname').value.trim(),
        version: $('version').value.trim(),
        color: $('color').value,
        id: crypto.randomUUID(),
        apiVersion: 4,
        kind: 'onnx',
        hash,
        info,
      }
      if (
        !e.name ||
        !e.version ||
        e.version === '示例' ||
        library.some((b) => b.name === e.name && b.version === e.version)
      )
        return toast('请填写名称并使用新的版本号')
      save.disabled = true
      try {
        const list = [e, ...library]
        await db.saveModel(list, hash, bytes)
        library = list
        if (save.isConnected) {
          modal.close()
          navigate('bots')
          toast('模型已保存')
        }
      } catch (error) {
        save.disabled = false
        fail(error)
      }
    }
  } catch (e) {
    status.textContent = '无法参赛'
    err.className = 'danger'
    err.textContent = e.message
  }
}
function modelText(info) {
  return `${info.macs.toLocaleString()} 次乘加 · ${info.calls} 次决策 · ${info.actions} 种动作 · 平均特征 ${info.features?.toFixed(3) ?? '—'} ms · 平均推理 ${info.inference?.toFixed(3) ?? '—'} ms · P95 ${info.p95.toFixed(2)} ms`
}
async function readScript(f) {
  if (!f || !f.name.toLowerCase().endsWith('.js') || f.size > 600000)
    return toast('请选择不超过 15 万字符的 .js 文件')
  editor(null, await f.text(), f.name.slice(0, -3))
}
function editor(i, code = '', name = '') {
  const old = i == null ? null : library[i]
  const color = old?.color || palette[library.length % palette.length]
  openModal(
    old ? '查看策略 · 另存为新版本' : '导入策略',
    `<div class="row">${btn('file', '选择 .js 文件', 'upload', 'small')}${btn('downloadKit', '下载 JS 参赛包', 'download', 'small flat', 'js')}${btn('copyBrief', '复制 JS 提示词', 'copy', 'small flat', 'js')}</div>
    <div class="fields"><label>模型型号<input id="botname" maxlength="32" placeholder="默认使用文件名" value="${esc(old?.name || name.slice(0, 32))}"></label>
    <label>版本<input id="version" maxlength="14" value="${esc(old?.version === '示例' ? '1.0' : old?.version || '1.0')}"></label>
    <label>颜色<input type="color" id="color" value="${color}"></label></div>
    <textarea rows="14" id="code" spellcheck="false" aria-label="策略代码" placeholder="粘贴包含 update(state) 的 JavaScript 代码…">${esc(old?.code || code)}</textarea>
    <p id="error" class="err"></p><div class="line mt"><small>限 15 万字符 · 每局重置 · 60 Hz</small>${btn('save', '试跑并保存', 'check', 'primary')}</div>`,
  )
}
async function validate(entry) {
  const w = mkWorker()
  try {
    return await new Promise((ok, bad) => {
      const timer = setTimeout(() => bad(Error('试跑超时，请简化策略')), 10000)
      w.onmessage = ({ data: d }) => {
        clearTimeout(timer)
        d.error ? bad(Error(d.error)) : ok(d)
      }
      w.onerror = (e) => {
        clearTimeout(timer)
        bad(Error(e.message || '无法启动隔离引擎'))
      }
      w.postMessage({ type: 'check', entries: [entry] })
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
  if (!e.name || !e.version || e.version === '示例' || !e.code.trim())
    return (err.textContent = '请填写名称、版本和策略代码')
  if (library.some((b) => b.name === e.name && b.version === e.version))
    return (err.textContent = '这个名称和版本已存在，请更换版本号以保留原版。')
  el.disabled = true
  err.textContent = '正在试跑开局、弹幕、回头弹、道具、缩圈和单挑…'
  try {
    const test = await validate(e)
    if (!el.isConnected || !modal.open) return
    e.apiVersion = 4
    const list = [e, ...library]
    await db.saveBots(list)
    library = list
    modal.close()
    libraryPage()
    toast(test.warning || '6 个场景通过 · 峰值 ' + test.peak + '/32 · 已保存')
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
      code.length > 150000 ||
      typeof color !== 'string' ||
      !/^#[a-f0-9]{6}$/i.test(color)
    )
      throw Error('策略数据格式不正确')
    return { id: crypto.randomUUID(), name, version, color, code }
  })
}
async function importBackup(file, kind) {
  if (file.size > 150 * 1024 * 1024) throw Error('备份文件过大')
  let data
  try {
    data = JSON.parse(await file.text())
  } catch {
    throw Error('无法读取文件，请确认是竞技场导出的 JSON 文件')
  }
  if (!data || typeof data !== 'object') throw Error('无效的竞技场文件')
  const pure = kind === 'run' && data.kind === 'replay' && data.version === 1
  const version = pure ? data.scheduleVersion : data.version
  const physics = pure ? data.physics : version
  if (
    (!pure && data.kind !== kind) ||
    !(kind === 'run' ? [1, 2, 3, 4] : [1]).includes(version) ||
    (physics !== version && !(version === 4 && physics === 5))
  )
    throw Error('文件类型或比赛版本不支持')
  const entries = pure ? parseRoster(data.entries, version) : safeEntries(data.entries)
  if (physics !== 5 && entries.some(model)) throw Error('旧版赛事不支持 ONNX')
  if (kind === 'bots') {
    const list = library.slice()
    for (const e of entries)
      if (!list.some((b) => b.name === e.name && b.version === e.version)) {
        await validate(e)
        e.apiVersion = 4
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
    maps > maxMaps ||
    entries.length < 2 ||
    entries.length > maxEntrants ||
    !Number.isInteger(seed) ||
    !Array.isArray(records)
  )
    throw Error('无效赛事')
  const r = db.newRun(mode, entries, maps, seed, version, physics),
    jobs = db.runJobs(r)
  if (records.length > jobs.length) throw Error('局数超出范围')
  r.imported = pure
  await db.importRounds(r, records, (v, i) => restoreRecord(jobs[i], v))
  runs.unshift(r)
  if (view === 'history') historyPage()
  toast('已从指令记录恢复赛事')
}
const kits = {
  js: {
    label: 'JS',
    file: 'tank-arena-v5-js.zip',
    prompt: jsPrompt.trim(),
    rules: brief,
    doc: 'AI.md',
    summary: '脚本接口、QuickJS 离线运行时、示例策略与实战检查工具',
    submit: '一个 .js 策略文件，最多 15 万字符',
    load: () => import('../output/v5/tank-arena-v5-js.zip?url&inline'),
  },
  onnx: {
    label: 'ONNX',
    file: 'tank-arena-v5-onnx.zip',
    prompt: onnxPrompt.trim(),
    rules: modelSpec,
    doc: 'ONNX.md',
    summary: '输入样例、36 种动作、示例模型与离线格式检查工具',
    submit: `一个内嵌权重的 .onnx 模型，最多 ${modelSizeLabel}`,
    load: () => import('../output/v5/tank-arena-v5-onnx.zip?url&inline'),
  },
}
function showBrief(kind) {
  const kit = kits[kind]
  openModal(
    kit.label + ' 参赛包 · v5',
    `
    <p>将 ZIP 和提示词一起发给模型。请对方提交${kit.submit}。</p>
    <div class="kit-card">
      <div><h3>${kit.file}</h3><small>${kit.summary}</small></div>
      ${btn('downloadKit', '下载 ZIP', 'download', 'primary', kind)}
    </div>
    <div class="line mt kit-heading"><h3>${kit.label} 参赛提示词</h3>
      <div class="actions">${btn('downloadPrompt', '下载 TXT', 'download', 'small flat', kind)}${btn('copyBrief', '复制提示词', 'copy', 'small', kind)}</div>
    </div>
    <textarea rows="8" readonly id="prompt" aria-label="${kit.label} 参赛提示词">${esc(kit.prompt)}</textarea>
    <details class="rules"><summary>查看完整规则与 ${kit.label} 接口</summary>
      <textarea rows="14" readonly aria-label="${kit.label} 规则与接口">${esc(kit.rules)}</textarea>
      <div class="actions mt">${btn('copyRules', '复制完整规则', 'copy', 'small', kind)}${btn('downloadBrief', '下载 ' + kit.doc, 'download', 'small', kind)}</div>
    </details>
  `,
  )
}
async function downloadKit(kind) {
  const kit = kits[kind]
  const { default: url } = await kit.load()
  const link = document.createElement('a')
  link.href = url
  link.download = kit.file
  link.click()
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
      if (['cup', 'duel', 'setup-watch'].includes(view)) {
        settings(view === 'setup-watch' ? 'watch' : view)
        window.scrollTo(0, 0)
      } else settings('watch', true)
      break
    case 'mode':
      if (v === setupState.mode) break
      const draft = {
        rosterList: setupState.rosterList,
        list: estimate().list,
        maps: $('maps').value,
        count: $('mapcount').value,
        runmode: v === 'watch' ? 'watch' : $('runmode').value,
      }
      if (setupState.inModal) settings(v, true, draft.rosterList, draft)
      else {
        Object.assign(setupState, { draft, target: v })
        navigate(v === 'watch' ? 'setup-watch' : v)
      }
      break
    case 'begin':
      await begin(el)
      break
    case 'clear':
    case 'examples':
    case 'all': {
      let count = 0
      $('setup')
        .querySelectorAll('[name=pick]')
        .forEach(
          (c, i) =>
            (c.checked =
              a !== 'clear' &&
              (a === 'examples' ? isSample : eligible)(setupState.rosterList[i]) &&
              count++ < maxEntrants),
        )
      estimate()
      break
    }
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
      await playRecord(S.run, S.records, S.index)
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
    case 'jump': {
      const [i, t] = v.split(',').map(Number)
      modal.close()
      await playRecord(shown.run, shown.records, i, Math.max(0, t - 120))
      break
    }
    case 'report':
      await report(+v)
      break
    case 'playRound':
      await playRecord(shown.run, shown.records, +v)
      break
    case 'resume':
      await restart(shown.run)
      break
    case 'repeat': {
      const r = shown.run
      if (shown.missing.length) throw Error('请先补回对应选手文件')
      settings(r.mode, true, [
        ...shown.bound,
        ...library.filter((e) => !r.entries.some((b) => b.id === e.id)),
      ])
      $('setup')
        .querySelectorAll('[name=pick]')
        .forEach((c, i) => (c.checked = i < r.entries.length))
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
      pickFile('.js,.onnx', readEntrant)
      break
    case 'modelInfo': {
      const e = library[+v]
      openModal(
        'ONNX 模型详情',
        `<h3>${esc(e.name)} · ${esc(e.version)}</h3><p>obs v1 · opset ${e.info.opset} · ${(e.info.bytes / 1024).toFixed(1)} KiB</p><p>${modelText(e.info)}</p><small style="overflow-wrap:anywhere">${e.hash}</small><div class="actions mt">${btn('file', '导入新版本', 'plus', 'primary')}${btn('exportBot', '导出模型', 'download', '', v)}</div>`,
      )
      break
    }
    case 'spec':
      openModal(
        'ONNX 参赛规格',
        '<textarea rows="18" readonly>' +
          esc(modelSpec) +
          '</textarea>' +
          btn('file', '选择选手文件', 'upload', 'primary mt') +
          btn('brief', 'ONNX 参赛包与提示词', 'clipboard', 'flat mt', 'onnx'),
      )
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
        await db.forgetBot(next, library[+v])
        library = next
        libraryPage()
      }
      break
    case 'restore':
      library = installModels(library, builtins)
      await db.saveBots(library)
      libraryPage()
      break
    case 'exportBot': {
      const e = library[+v]
      const data = model(e) ? await db.readModel(e.hash) : e.code
      if (!data) throw Error('此版本文件已缺失')
      download(e.name + '-' + e.version + (model(e) ? '.onnx' : '.js'), data)
      break
    }
    case 'exportBots':
      download(
        'strategies.arena.json',
        JSON.stringify({ version: 1, kind: 'bots', entries: library.filter((e) => !model(e)) }),
      )
      break
    case 'importBots':
    case 'importRun':
      pickFile('.json', (f) => importBackup(f, a === 'importBots' ? 'bots' : 'run'))
      break
    case 'exportRun': {
      const { run, records } = shown
      const end = records.length
      const header = JSON.stringify(await replayHeader(run))
      const parts = [header.slice(0, -1) + ',"records":[']
      let count = 0
      for await (const batch of db.recordBatches(run.id, end)) {
        const logs = batch.records.map(replayData)
        if (count) parts.push(',')
        parts.push(new Blob([JSON.stringify(logs).slice(1, -1)]))
        count += logs.length
      }
      if (count !== end) throw Error('赛事记录不完整，无法导出')
      download('arena-' + run.seed + '.arena.json', new Blob([...parts, ']}']))
      toast('已导出纯回放，不包含选手源码和模型')
      break
    }
    case 'brief':
      showBrief(v)
      break
    case 'downloadKit':
      await downloadKit(v)
      break
    case 'copyRules':
      await navigator.clipboard.writeText(kits[v].rules)
      toast('已复制完整规则')
      break
    case 'copyBrief':
      await navigator.clipboard.writeText(kits[v].prompt)
      toast('已复制 ' + kits[v].label + ' 提示词，请和对应 ZIP 一起发送')
      break
    case 'downloadPrompt':
      download(kits[v].label + '参赛提示词.txt', kits[v].prompt + '\n')
      break
    case 'downloadBrief':
      download(kits[v].doc, kits[v].rules)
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
