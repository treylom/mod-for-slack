// fullgraph.js — 오른쪽 칸 «프로젝트 전체 그래프» 3번 «합친 것» (주인 11-13 15:38 «3번, 예» · 계획 PLAN-full-graph-3-1113 일 4~7)
// 정본 = 봇 mockups.json design 3 (12장 · tools/mock3.py 가 규칙으로 뽑음 · 손 글 0) + ANSWERS-3번-정본 + bot-NOTE 9절.
// 이 파일 = ① fullGraph: 칸이 읽은 값(등록부 · 살아 있음 · 게시판 · 루프 · 방 단계)을 그림 한 장의 자료 꼴로(순수) ② 그리기(일 5~7).
// 자료 꼴의 칸 이름과 뜻은 봇 대본의 «장면»과 같게 둔다 — 그리기가 대본(sess_body · child_w · main_w …)을 그대로 옮긴 것이라서.
import { stateOf, treeTier } from './tree.js'
import { strWidth } from './text.js'
import { stageCounts, stageOwner, stageText, goalPrev, bandStatus } from './stages.js'
import { G } from './glyphs.js'
import { sessionGraph, crossLinks, endedIds, projectKeyOf } from './project.js'

const BUSY = new Set(['busy', 'waiting'])
const IDLE = new Set(['idle', 'starting'])
const hm = (at) => (typeof at === 'string' && /^\d{2}:\d{2}/.test(at) ? at.slice(0, 5) : '')
// 막힘 글 «question cap reached between A and B (6/6)» = 칸에서는 «질문 한도 6/6 다 씀» (계획 일 5 · 정본 그림 글)
export function blockText(t) {
  const m = /^question cap reached between \S+ and \S+ \((\d+\/\d+)\)/.exec(String(t || ''))
  return m ? `질문 한도 ${m[1]} 다 씀` : String(t || '')
}
// 세션 id 를 칸에 쓰는 꼴 = «<봇>-» 뒤 (bot-NNNNNN-2 → 482319-2 · 그림 id 칸) · 봇 앞머리가 없으면 그대로
export function idTail(id, bot) {
  const s = String(id || '')
  return bot && s.startsWith(bot + '-') ? s.slice(bot.length + 1) : s
}

// input = { rows, lives: Map(id → live), boards: Map(project → { openList, lastBy }), loops (project.js sessionLoops), stages:
//   Map(project → { room, title, nodes, edges, closed }), selfId, opts }
// opts = { nowMs, staleMs, projectOf, attachOf, nameOf (프로젝트 키 → 보이는 이름), botShown (봇 키 → 보이는 이름),
//   bots: [{ key, names }] (단계 담당 봇 뽑기), listed (이름 → 목록 프로젝트 키 | null — 걸림의 on),
//   shortOf? (id → 짧은 이름) · stageOf? (id → { status, text, start, end }) · stagesOf? (project → { nodes }) · workOf? (project → 일 이름)
//   — 단계 셋은 게시판 기록(일 2); shortOf 는 일 4 에서 배선 }
// → { win: 'child' | 'main', self: { id, bot }, projects: [P] } (P 의 칸 = 아래 project())
export function fullGraph(input) {
  const x = input || {}
  const o = x.opts || {}
  const lives = x.lives instanceof Map ? x.lives : new Map()
  const rows = (x.rows || []).filter((e) => e && typeof e.id === 'string' && e.id)
  const byId = new Map(rows.map((e) => [e.id, e]))
  const selfRow = byId.get(x.selfId) || null
  if (!selfRow) return { win: 'child', self: { id: x.selfId || null, bot: null }, projects: [] }
  const myBot = typeof selfRow.bot === 'string' ? selfRow.bot : null
  const win = selfRow.role === 'child' ? 'child' : 'main'
  const keyOf = (e) => projectKeyOf(e, o.projectOf, o.attachOf)
  let keys
  if (win === 'child') {
    const k = keyOf(selfRow)
    keys = k ? [k] : []
  } else {
    keys = sessionGraph(rows, lives, x.boards, x.loops, x.selfId, o).nodes.map((n) => n.project)
  }
  const boards = x.boards instanceof Map ? x.boards : new Map()
  const links = crossLinks(boards, rows, o)
  const ended = endedIds(rows, o.nowMs, o.projectOf, o.attachOf, lives)
  const ctx = { x, o, lives, byId, selfRow, myBot, win, keyOf, boards, links, ended }
  return { win, self: { id: selfRow.id, bot: myBot }, projects: keys.map((k) => project(ctx, k)) }
}

const shownBot = (o, b) => (typeof o.botShown === 'function' ? o.botShown(b) || b : b)

function project(c, key) {
  const { x, o, lives, byId, selfRow, myBot, win, keyOf, boards, links, ended } = c
  const board = boards.get(key) || {}
  const lastBy = board.lastBy instanceof Map ? board.lastBy : new Map()
  // 세션 = 이 프로젝트의 하위(일하는 중 · 쉼 · 시작 중 — 응답 없음 · 끝남 빼고) + 하위 창이면 이 창(늘)
  const sessions = []
  for (const e of byId.values()) {
    if (keyOf(e) !== key) continue
    const me = win === 'child' && e.id === selfRow.id
    if (e.role !== 'child' && !me) continue
    const st = stateOf(e, lives.get(e.id) || null, o.nowMs, o.staleMs)
    if (!me && !BUSY.has(st) && !IDLE.has(st)) continue
    const l = lastBy.get(e.id) || null
    sessions.push({
      id: e.id, tail: idTail(e.id, e.bot), bot: e.bot || null, me,
      short: typeof o.shortOf === 'function' ? o.shortOf(e.id) || null : null,
      dot: BUSY.has(st) ? '●' : '○', starting: st === 'starting',
      stage: typeof o.stageOf === 'function' ? o.stageOf(e.id) || null : null,
      last: l ? { kind: l.kind, at: hm(l.at), text: l.kind === '막힘' ? blockText(l.text) : l.text, q: l.q == null ? null : 'q-' + l.q, to: l.to || null } : null,
    })
  }
  // 차례 (덧글 1절 · 회신 덧붙인 규칙 4 · 대본 sess_order) = 이 창 → 막힘 걸린 세션(마지막 기록이 막힘) → 일하는 중 ● → 쉼 ○ ·
  // 같은 묶음 안은 마지막 기록이 최근인 것 먼저 (게시판 시각 HH:MM · 날짜 없음 — 알려진 한계)
  const rank = (s) => (s.me ? 0 : s.last && s.last.kind === '막힘' ? 1 : s.dot === '●' ? 2 : 3)
  const atOf = (s) => (s.last && s.last.at ? s.last.at : '00:00')
  sessions.sort((a, b) => rank(a) - rank(b) || (atOf(a) < atOf(b) ? 1 : atOf(a) > atOf(b) ? -1 : 0))
  const busy = sessions.filter((s) => s.dot === '●').length
  const idle = sessions.length - busy
  const blocks = (Array.isArray(board.openList) ? board.openList : []).map((b) => ({ by: b.by, on: b.on || null, at: hm(b.at), text: blockText(b.text) }))
  // 끝난 세션 (오늘 · 늦게 끝난 둘)
  const endList = ended.get(key) || []
  const endedM = { n: endList.length, recent: endList.slice(0, 2).map((e) => ({ id: idTail(e.id, e.bot), bot: e.bot, botName: shownBot(o, e.bot) })) }
  // 루프 = 이 프로젝트의 세션 예약(정확 + 추정) · 다음 = 가장 이른 다음 시각 · 추정 = 그 가운데 추정 등급
  let n = 0, est = 0, next = null
  for (const l of x.loops || []) {
    if (!l || l.project !== key || (l.grade !== 'exact' && l.grade !== 'est')) continue
    n++
    if (l.grade === 'est') est++
    if (Number.isFinite(l.next)) next = next === null ? l.next : Math.min(next, l.next)
  }
  // 타 프로젝트 걸림 (회신 ② · 가름 1): 이쪽이 기다림 = 이 프로젝트의 열린 막힘이 그쪽을 가리킴 · 그쪽이 기다림 = 그쪽 막힘이 이쪽을 ·
  // 서로 = 두 방향 다 → 한 줄 ↕
  const out = links.filter((l) => l.from === key)
  const inn = links.filter((l) => l.to === key)
  const cross = []
  for (const other of [...new Set([...out, ...inn].map((l) => (l.from === key ? l.to : l.from)))]) {
    const mine = out.filter((l) => l.to === other)
    const theirs = inn.filter((l) => l.from === other)
    const late = (ls) => ls.slice().sort((a, b) => String(b.at).localeCompare(String(a.at)))[0]
    const name = typeof o.nameOf === 'function' ? o.nameOf(other) : other
    if (mine.length && theirs.length) {
      const a = late([...mine, ...theirs])
      cross.push({ project: name, key: other, dir: 'both', who: null, text: '', at: hm(a.at) })
    } else if (mine.length) {
      const a = late(mine)
      cross.push({ project: name, key: other, dir: 'mine', who: a.by, text: blockText(a.text), at: hm(a.at) })
    } else {
      const a = late(theirs)
      cross.push({ project: name, key: other, dir: 'theirs', who: byId.has(a.on) ? a.on : null, text: blockText(a.text), at: hm(a.at) })
    }
  }
  // 단계: 하위 창은 게시판 단계 먼저; 메인 창과 게시판이 빈 하위 창은 방 먼저.
  const room = x.stages instanceof Map ? x.stages.get(key) || null : null
  const names = [...new Set((o.bots || []).flatMap((b) => (b && b.names) || []))]
  const toStage = (nd) => ({ id: nd.id, status: bandStatus(nd.status), text: stageText(nd.label, names), owner: stageOwner(nd.label, o.bots) })
  const others = room && Array.isArray(room.others) ? room.others : []
  const otherRooms = others.length ? { n: others.length, done: others.reduce((n, r) => n + r.done, 0), total: others.reduce((n, r) => n + r.total, 0) } : null
  const P = { key, name: typeof o.nameOf === 'function' ? o.nameOf(key) : key, work: null, stages: null, closedRoom: null, bots: null, goal: null,
    room: null, otherRooms, sessions, busy, idle, blocks, ended: endedM, loops: { n, est, next }, cross }
  const sf = typeof o.stagesOf === 'function' ? o.stagesOf(key) : null
  const hasBoard = sf && Array.isArray(sf.nodes) && sf.nodes.length > 0
  if (win === 'child' && hasBoard) {
    P.stages = sf.nodes.map((nd) => ({ id: nd.id || null, status: bandStatus(nd.status), text: String(nd.text || ''), owner: null }))
    P.work = typeof o.workOf === 'function' ? o.workOf(key) || null : null
  } else if (room && room.closed) {
    const ss = (room.nodes || []).map(toStage)
    P.closedRoom = { title: room.title || '', stages: ss }
  } else if (room) {
    const ss = (room.nodes || []).map(toStage)
    P.stages = ss
    P.work = room.title || null
    // 봇 줄 (회신 ④ W): 안 끝난 단계(끝남 · 목표 뺌)를 맡은 봇마다 한 줄 · 이 창의 봇 먼저 · 나머지는 01 에서 처음 나온 차례 ·
    // 담당이 안 읽히는 안 끝난 단계 = 맨 끝 «담당 없음» 한 줄(계획 0-6)
    const open = ss.filter((s) => s.status !== 'done' && s.status !== 'goal')
    const rowsB = []
    for (const s of open) {
      const k = s.owner || null
      let r = rowsB.find((b) => b.key === k)
      if (!r) { r = { key: k, bot: k ? shownBot(o, k) : '담당 없음', me: Boolean(k) && k === myBot, stages: [] }; rowsB.push(r) }
      r.stages.push({ status: s.status, text: s.text })
    }
    rowsB.sort((a, b) => (b.me - a.me) || ((a.key === null) - (b.key === null)))
    P.bots = rowsB
    const gp = goalPrev({ nodes: room.nodes || [], edges: room.edges || [] })
    P.goal = gp.goal ? { text: stageText(gp.goal.label, names), prev: gp.prev, prevDone: gp.prevDone } : null
    // 메인 창 요약 (덧붙인 규칙 11): 이 창 봇이 맡은 첫 안 끝난 단계 · 그 밖 진행 · 대기
    const mineS = open.find((s) => s.owner && s.owner === myBot) || null
    const cnt = stageCounts(room.nodes || [])
    P.room = { title: room.title || '', mine: mineS ? { status: mineS.status, text: mineS.text } : null,
      doingElse: cnt.doing - (mineS && mineS.status === 'doing' ? 1 : 0), waiting: cnt.waiting }
  } else {
    if (hasBoard) P.stages = sf.nodes.map((nd) => ({ id: nd.id || null, status: bandStatus(nd.status), text: String(nd.text || ''), owner: null }))
    P.work = typeof o.workOf === 'function' ? o.workOf(key) || null : null
  }
  return P
}

// ── 그리기 (일 5 · 6 · 7) — 봇 tools/mock3.py 의 child_w · child_s · main_w · sess_body · block_line · loop_line · cross_line ·
// s_chunk · band_fit 를 그대로 옮김(같은 입력 = 같은 글자 · 폭 = text.js strWidth = 대본의 sw). 줄은 먼저 글로 짓고 색은 뒤에 칠한다(paint).
// 머리 줄은 칸(paneLines)이 «r: » 세 칸을 앞에 그리므로 폭 셈에 3 을 넣는다.
export const FULL_FIRST = 3
const gOf = (st) => G(bandStatus(st)) || G('waiting')   // 기호 = glyphs.js G() (기본 · 글자 판 · ui.graph_glyphs)
const ORDER = ['done', 'owner', 'doing', 'blocked', 'warn', 'waiting', 'goal']
const sw = (s) => strWidth(s)
const pad = (s, n) => s + ' '.repeat(Math.max(0, n - sw(s)))

// 낱말 경계(빈칸 · «·»)에서 뒤부터 잘라 avail 칸 안으로 · «…» 없음 · 못 자르면 빈 글 (대본 cut_words)
export function cutWords(t, avail) {
  t = String(t == null ? '' : t).trim()
  while (t && sw(t) > avail) {
    const i = Math.max(t.lastIndexOf(' '), t.lastIndexOf('·'))
    if (i <= 0) return ''
    t = t.slice(0, i).replace(/[ ·]+$/, '')
  }
  return t
}
// 그 밖 어떤 줄도 칸을 넘지 않게 — 마지막 받침(그림 12장에서는 안 닿음: 대조 시험이 같은 글자를 요구)
function fitLine(t, cols) {
  if (sw(t) <= cols) return t
  let s = [...t]
  while (s.length && sw(s.join('')) > cols) s.pop()
  return s.join('')
}
const band = (stages) => [...stages].sort((a, b) => ORDER.indexOf(bandStatus(a.status)) - ORDER.indexOf(bandStatus(b.status))).map((s) => gOf(s.status)).join('')
// 띠가 넘치면 ◆ → ◇ → ◐ 차례로 «기호×N» 묶기 · ■ 는 안 묶음
function bandFit(b, avail) {
  for (const k of ['done', 'waiting', 'doing']) {
    if (sw(b) <= avail) break
    const gl = G(k)
    const n = b.split(gl).length - 1
    if (n > 1) b = b.replace(gl.repeat(n), `${gl}×${n}`)
  }
  return b
}
function bandTail(stages, wide) {
  const n = stages.filter((s) => s.status === 'done').length
  const t = `끝남 ${n}/${stages.length}`
  if (!wide) return t
  const doing = stages.filter((s) => s.status === 'doing')
  const wait = stages.filter((s) => s.status === 'waiting').length
  return doing.length === 1 ? `${t} · 지금 ${doing[0].text}` : `${t} · 진행 ${doing.length} · 대기 ${wait}`
}
const nameOf = (s) => (s.me ? '이 창' : s.short || '')
const who = (s) => (s.me ? '이 창' : s.short || s.tail)
const dispId = (id, ss, bot) => { const s = ss.find((x) => x.id === id); return s ? who(s) : idTail(id, bot) }
const hhmm = (ms) => { const d = new Date(ms); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') }

// 세션 줄 몸통 = [기호, 글, 시각] (회신 ① · 대본 sess_body)
function sessBody(s, ss, bot) {
  const last = s.last
  const st = s.stage
  let tail = null
  if (last && ['질문', '답', '막힘'].includes(last.kind) && (!st || !st.start || last.at >= st.start)) {
    const arrow = last.to ? ' → ' + dispId(last.to, ss, bot) : ''
    tail = last.kind === '질문' ? `${last.q}${arrow}` : last.kind === '답' ? `답 ${last.q}${arrow}` : last.text
  }
  if (st) {
    const gl = last && last.kind === '막힘' && tail ? G('blocked') : gOf(st.status)
    const text = st.text + (tail ? ' · ' + tail : '')
    const at = tail ? last.at : st.status === 'doing' && st.start ? st.start + '~' : st.status === 'done' && st.end ? st.end : ''
    return [gl, text, at]
  }
  if (last) return [last.kind === '막힘' ? G('blocked') : '·', tail ? tail : last.kind, last.at]
  return ['·', '', '']
}
function sessLine(s, wide, ss, bot, tier) {
  const [gl, body, at] = sessBody(s, ss, bot)
  const left = tier === 'M' ? '  ' + pad(who(s), 8) + ' ' + s.dot + ' ' + gl + ' '
    : '  ' + pad(nameOf(s), 6) + '  ' + pad(s.tail, 8) + ' ' + s.dot + ' ' + gl + ' '
  const room = wide - 6 - 1 - sw(left)
  let text = body
  if (sw(text) > room && text.includes(' → ')) text = text.slice(0, text.lastIndexOf(' → '))   // « → 받는 쪽» 먼저 뺌
  if (sw(text) > room) text = cutWords(text, room)
  const line = left + text
  return at ? pad(line, wide - 6) + at : line
}
function blockLine(b, ss, indent, wide, bot) {
  const a = ss.find((x) => x.id === b.by)
  const on = b.on ? ss.find((x) => x.id === b.on) : null
  const an = a ? who(a) : idTail(b.by, bot)
  const pair = on ? `${an}·${who(on)} 사이 ` : `${an} · `
  const head = `${indent}${G('blocked')} ${pair}`
  const tail = ` · ${b.at}`
  return head + cutWords(b.text, wide - sw(head) - sw(tail)) + tail
}
function endedLine(e, bot) {
  const two = e.recent.slice(0, 2).map((x) => (x.bot !== bot ? x.botName + ' ' : '') + x.id)
  const rest = e.n - two.length
  return `  오늘 끝난 세션 ${e.n}` + two.map((t) => ' · ' + t).join('') + (rest > 0 ? ` 외 ${rest}` : '')
}
function crossLine(c, ss, wide, bot) {
  if (c.dir === 'both') return `    ${c.project} · ${G('both') ? G('both') + ' ' : ''}서로 기다림`
  const s = c.who ? ss.find((x) => x.id === c.who) : null
  const name = s ? who(s) : c.who ? idTail(c.who, bot) : null
  const head = `    ${c.project} · ` + (c.dir === 'mine' ? '이쪽이 기다림' : '그쪽이 기다림') + (name ? ` · ${name}` : '')
  const text = cutWords(c.text || '', wide - sw(head) - 3)
  return head + (text ? ` · ${text}` : '')
}
const XRANK = { both: 0, mine: 1, theirs: 2 }
function loopLines(loops, crossIn, tier, ss, wide, bot) {
  const L = G('loop') ? G('loop') + ' ' : ''
  const nxt = (loops.next != null && Number.isFinite(loops.next) ? ' · 다음 ' + hhmm(loops.next) : '') + (loops.est ? ' · 추정 ' + loops.est : '')
  const cross = [...(crossIn || [])].sort((a, b) => XRANK[a.dir] - XRANK[b.dir] || (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
  if (tier === 'S') return [cross.length ? ` ${L}루프 ${loops.n} · 타 프로젝트 ${cross.length}` : ` ${L}루프 ${loops.n} · 타 프로젝트 자료 없음`]
  if (!cross.length) return [`  ${L}루프 ${loops.n}${nxt} · 타 프로젝트와 걸림: 자료 없음`]
  return [`  ${L}루프 ${loops.n}${nxt} · 타 프로젝트 ${cross.length}`, ...cross.slice(0, 3).map((c) => crossLine(c, ss, wide, bot)),
    ...(cross.length > 3 ? [`    외 ${cross.length - 3}`] : [])]
}
// S 칸 봇 덩이 (회신 ④ S · 대본 s_chunk)
function sChunk(row, avail, lead) {
  const st = row.stages
  const ld = lead == null ? row.bot + ' ' : lead
  for (let keep = st.length; keep >= 1; keep--) {
    const more = keep < st.length ? ` 외 ${st.length - keep}` : ''
    const head = ld + st.slice(0, keep - 1).map((x) => `${gOf(x.status)} ${x.text} · `).join('')
    const last = st[keep - 1]
    const whole = head + `${gOf(last.status)} ${last.text}` + more
    if (sw(whole) <= avail) return whole
    const short = cutWords(last.text, avail - sw(head) - 2 - sw(more))
    if (short) return head + `${gOf(last.status)} ${short}` + more
  }
  return cutWords(ld + `${gOf(st[0].status)} 외 ${st.length}`, avail)
}
function closedLine(P, wide, indent, withTitle) {
  const tail = ' · ' + bandTail(P.closedRoom.stages, false)
  const head = indent + '닫힌 방'
  const title = withTitle ? cutWords(P.closedRoom.title, wide - sw(head) - 3 - sw(tail)) : ''
  return head + (title ? ` · ${title}` : '') + tail
}

// 머리 (회신 덧붙인 규칙 8 · 덧글 9절 · S = 일 이름 + 끝남)
function childHead(P, cols, open, tier) {
  const blk = P.blocks.length ? `${G('blocked')}막힘 ${P.blocks.length}` : '막힘 없음'
  const arrow = open ? ' ▾' : ' ▸'
  if (tier === 'S' || tier === 'XS') {
    const tail = (P.stages ? ` · ${bandTail(P.stages, false)}` : ` · ${blk}`) + arrow
    const avail = cols - 3 - sw('┬ ') - sw(tail)
    return '┬ ' + (cutWords(P.work || P.name, avail) || cutWords(P.name, avail)) + tail
  }
  const head = `┬ ${P.name}`
  const tail = ` · ${blk}${arrow}`
  if (P.work) {
    const w = cutWords(P.work, cols - 3 - sw(head) - sw(' › ') - sw(tail))
    if (w) return head + ' › ' + w + tail
  }
  return head + tail
}
function mainHead(model, cols, open) {
  const ps = model.projects
  // 0곳 (봇 11-17 답 · 3번 정본에 0곳 장면이 없어 받은 글): 모든 폭에 한 글 · 화살표 · 누름 · «r: » · 꼬리 없음 · 머리 아래 0줄
  if (!ps.length) return '┬ 걸린 프로젝트 없음'
  const blocked = ps.filter((p) => p.blocks.length)
  const arrow = open ? ' ▾' : ' ▸'
  let blk = !blocked.length ? '막힘 없음' : blocked.length === 1 ? `${G('blocked')}막힘 ${blocked[0].name}` : `${G('blocked')}막힘 ${blocked.length}곳`
  // 하나면 (봇 11-17 답 A): 이름 꼴을 먼저 재고 «r: » 넣은 머리가 칸 폭을 넘을 때만 «■막힘 1곳» · 폭 단계로 안 가름 · 이름 안 자름
  if (blocked.length === 1 && 3 + sw(`┬ 프로젝트 ${ps.length}곳 · ${blk}${arrow}`) > cols) blk = `${G('blocked')}막힘 1곳`
  // 30칸 이하 (봇 r4 눈 검수 11-18 ⑥): 짧은 꼴(31칸)이 안 들어가면 «프로젝트 » 낱말부터 → 그래도 안 되면 «N곳 · » 을 뺀다 ·
  // 막힘 조각 · 화살표는 늘 남김 · 낱말 중간 자르기 0. 16칸 꼴도 안 들어가는 폭은 정본 글이 없어 묻는 중 — 그땐 fullHead 받침이 자름.
  const forms = [`┬ 프로젝트 ${ps.length}곳 · ${blk}${arrow}`, `┬ ${ps.length}곳 · ${blk}${arrow}`, `┬ ${blk}${arrow}`]
  return forms.find((f) => 3 + sw(f) <= cols) || forms[2]
}

// 하위 창 줄들 — W · M (대본 child_w) → [{ k, t }] (k = 접기 · 색 칠하기에 쓰는 줄 종류)
function childWide(P, cols, tier, bot) {
  const R = []
  if (P.closedRoom) R.push({ k: 'closed', t: closedLine(P, cols, '  ', true) })
  else if (P.stages) {
    const t = bandTail(P.stages, tier === 'W')
    R.push({ k: 'band', t: '  ' + bandFit(band(P.stages), cols - 2 - 2 - sw(t)) + '  ' + t })
  } else R.push({ k: 'band', t: '  단계 목록 없음' })
  const ss = P.sessions
  for (const b of P.blocks) R.push({ k: 'block', t: blockLine(b, ss, '  ', cols, bot) })
  if (P.bots && P.bots.length) {
    for (const row of P.bots) {
      const left = '  ' + pad(row.me ? '이 창' : '', 5) + '  ' + pad(row.bot, 6) + '  '
      R.push({ k: row.me ? 'me' : 'bot', t: left + sChunk(row, cols - sw(left), '') })
    }
    if (P.goal) R.push({ k: 'goal', t: `  ${G('goal')} ${P.goal.text} ← 앞 단계 ${P.goal.prev} 중 ${P.goal.prevDone} 끝남` })
  } else {
    for (const s of ss) R.push({ k: s.me ? 'me' : s.last && s.last.kind === '막힘' ? 'blocked' : s.dot === '●' ? 'busy' : 'idle', t: sessLine(s, cols, ss, bot, tier) })
    if (P.ended && P.ended.n > 0) R.push({ k: 'ended', t: endedLine(P.ended, bot) })
  }
  loopLines(P.loops, P.cross, 'W', ss, cols, bot).forEach((t, i) => R.push({ k: i ? 'loopsub' : 'loop', t }))
  return R
}
// 하위 창 줄들 — S (대본 child_s) · XS (덧글 3절: 머리 + 띠 + 막힘 줄 + 안내 한 줄)
function childNarrow(P, cols, tier, bot) {
  const R = []
  if (P.closedRoom) R.push({ k: 'closed', t: closedLine(P, cols, ' ', false) })
  else if (P.stages) R.push({ k: 'band', t: ' ' + bandFit(band(P.stages), cols - 1) })
  else R.push({ k: 'band', t: ' 단계 목록 없음' })
  const ss = P.sessions
  for (const b of P.blocks) R.push({ k: 'block', t: blockLine(b, ss, ' ', cols, bot) })
  if (tier === 'XS') { R.push({ k: 'hint', t: ' 칸을 키우면 세션 줄이 보임' }); return R }
  const W = cols - 1
  const pack = (chunks) => {
    let cur = null
    for (const c of chunks) {
      if (c.me) { if (cur) R.push({ k: 'bot', t: ' ' + cur }); R.push({ k: 'me', t: ' ' + c.t }); cur = null }
      else if (cur && sw(cur + ' · ' + c.t) <= W) cur = cur + ' · ' + c.t
      else { if (cur) R.push({ k: 'bot', t: ' ' + cur }); cur = c.t }
    }
    if (cur) R.push({ k: 'bot', t: ' ' + cur })
  }
  if (P.bots && P.bots.length) {
    pack(P.bots.map((row) => { const tail = row.me ? ' ← 이 창' : ''; return { me: row.me, t: sChunk(row, W - sw(tail)) + tail } }))
  } else {
    // 세션 덩이 = «<누구> <기호> <글>» (id · 시각 · ●○ 뺌 · 덧글 3절 S)
    pack(ss.map((s) => {
      const [gl, body] = sessBody(s, ss, bot)
      const head = `${who(s)} ${gl}`
      const text = cutWords(body, W - sw(head) - 1)
      return { me: s.me, t: cutWords(head + (text ? ' ' + text : ''), W) || head }
    }))
  }
  loopLines(P.loops, P.cross, 'S', ss, cols, bot).forEach((t) => R.push({ k: 'loop', t }))
  return R
}
// 메인 창 (대본 main_w · 덧글 9절 끝 줄 «열린 막힘이 있으면 펼침»)
function mainRows(model, cols, bot) {
  const R = []
  const tier = treeTier(cols)
  for (const P of model.projects) {
    const g = []
    const dots = [P.busy ? `●${P.busy}` : '', P.idle ? `○${P.idle}` : ''].filter(Boolean).join(' ')
    const word = P.closedRoom ? '닫힌 방' : !P.stages ? '단계 없음' : null
    if (word && P.blocks.length) {
      g.push({ k: 'proj', t: `  ▾ ${P.name} · ${word}  ${G('blocked')}${P.blocks.length}` + (dots ? `  ${dots}` : '') })
      for (const b of P.blocks) g.push({ k: 'block', t: blockLine(b, P.sessions, '    ', cols, bot) })
    } else if (word) {
      g.push({ k: 'proj', t: `  ▸ ${P.name} · ${word}` + (dots ? ` · ${dots}` : '') })
    } else {
      const done = P.stages.filter((s) => s.status === 'done').length
      const tail = `  끝남 ${done}/${P.stages.length}` + (P.blocks.length ? `  ${G('blocked')}${P.blocks.length}` : '') + '  ' + dots
      const b = bandFit(band(P.stages), cols - sw(`  ▾ ${P.name} `) - sw(tail))
      g.push({ k: 'proj', t: `  ▾ ${P.name} ${b}${tail}` })
      for (const x of P.blocks) g.push({ k: 'block', t: blockLine(x, P.sessions, '    ', cols, bot) })
      if (P.room) {
        const right = P.room.mine ? ` · 이 창 하위 ${gOf(P.room.mine.status)} ${P.room.mine.text}` : ''
        g.push({ k: 'sum', t: '    방 ' + cutWords(P.room.title, cols - 4 - sw('방 ') - sw(right)) + right })
        g.push({ k: 'sum', t: `    그 밖 진행 ${P.room.doingElse} · 대기 ${P.room.waiting}` })
      } else if (P.sessions.length) {
        const parts = []
        let used = 4
        const order = P.sessions
        for (let i = 0; i < order.length; i++) {
          const [gl, body] = sessBody(order[i], [], bot)
          const piece = `${who(order[i])} ${gl} ${body.split(' · ')[0]}`
          const rest = order.length - i - 1
          const need = sw(piece) + (parts.length ? 3 : 0) + (rest ? sw(` · 외 ${rest}`) : 0)
          if (used + need > cols) { parts.push(`외 ${order.length - i}`); break }
          parts.push(piece)
          used += sw(piece) + (parts.length > 1 ? 3 : 0)
        }
        g.push({ k: 'sum', t: '    ' + parts.join(' · ') })
      }
    }
    R.push(g)
  }
  // ◷ = 올린 프로젝트들의 합 (루프 · 다음 · 추정) · 걸림 = 프로젝트마다의 걸림(같은 상대 한 번)
  const loops = { n: 0, est: 0, next: null }
  const cross = []
  const seen = new Set()
  for (const P of model.projects) {
    loops.n += P.loops.n
    loops.est += P.loops.est
    if (P.loops.next != null) loops.next = loops.next === null ? P.loops.next : Math.min(loops.next, P.loops.next)
    for (const c of P.cross) if (!seen.has(c.key || c.project)) { seen.add(c.key || c.project); cross.push(c) }
  }
  const all = model.projects.flatMap((P) => P.sessions)
  const lp = loopLines(loops, cross, tier === 'S' || tier === 'XS' ? 'S' : 'W', all, cols, bot).map((t, i) => ({ k: i ? 'loopsub' : 'loop', t }))
  return { groups: R, loop: lp }
}

// 세로 접기 (덧글 2절): 끝난 세션 줄 → 쉼 줄 «+ 쉼 N» → 일하는 중 줄 «+ 외 N» → ◷ 짧은 꼴 — 머리 · 띠 · 막힘 줄 · 이 창 줄은 끝까지 ·
// 그 셋도 안 들어가면 띠만
function foldChild(R, give, P) {
  if (R.length <= give) return R
  let rows = R.filter((r) => r.k !== 'ended')
  const foldKind = (rows, kind, word) => {
    const n = rows.filter((r) => r.k === kind).length
    if (!n) return rows
    const i = rows.findIndex((r) => r.k === kind)
    const out = rows.filter((r) => r.k !== kind)
    out.splice(i, 0, { k: kind + '-fold', t: `  + ${word} ${n}` })
    return out
  }
  if (rows.length > give) rows = foldKind(rows, 'idle', '쉼')
  if (rows.length > give) rows = foldKind(foldKind(rows, 'busy', '외'), 'bot', '외')
  if (rows.length > give) rows = rows.filter((r) => r.k !== 'goal')
  if (rows.length > give && rows.some((r) => r.k === 'loopsub')) {
    const L = G('loop') ? G('loop') + ' ' : ''
    const head = rows.findIndex((r) => r.k === 'loop')
    rows = rows.filter((r) => r.k !== 'loopsub')
    rows[head] = { k: 'loop', t: `  ${L}루프 ${P.loops.n} · 타 프로젝트 ${P.cross.length}` }
  }
  for (const k of ['idle-fold', 'busy-fold', 'bot-fold', 'loop', 'blocked']) if (rows.length > give) rows = rows.filter((r) => r.k !== k)
  if (rows.length > give) rows = rows.slice(0, 1)
  return rows.slice(0, Math.max(0, give))
}
// 메인 «+ 외 N곳» (봇 11-17 답 B): W · M = 꼬리 « (칸을 키우면 보임)» · S · XS = 꼬리 없음 · 들여쓰기 = 바로 위 프로젝트 줄과 같은 칸 · 흐림
function foldMain(m, give, tier) {
  const flat = () => [...m.groups.flat(), ...m.loop]
  if (flat().length <= give) return flat()
  m.loop = m.loop.slice(0, 1)
  if (flat().length > give) m.loop = []
  if (flat().length > give) m.groups = m.groups.map((g) => g.filter((r) => r.k !== 'sum'))
  if (flat().length > give) {
    let keep = m.groups.length
    while (keep > 1 && m.groups.slice(0, keep).flat().length + 1 > give) keep--
    const more = m.groups.length - keep
    m.groups = m.groups.slice(0, keep)
    if (more) {
      const above = m.groups[m.groups.length - 1].find((r) => r.k === 'proj')
      const ind = above ? /^ */.exec(above.t)[0] : '  '
      const tail = tier === 'W' || tier === 'M' ? ' (칸을 키우면 보임)' : ''
      m.groups.push([{ k: 'more', t: `${ind}+ 외 ${more}곳${tail}` }])
    }
  }
  return flat().slice(0, Math.max(0, give))
}

// 색 (덧글 7절): ◆ 파랑 · ◐ 초록 굵게 · ◇ 회색 · ★ 흰(r5 굵기 뺌) · ■ 빨강 굵게 · «이 창» 청록 굵게 · ◷ 주황 굵게 · ● 초록 · ○ 회색 ·
// 머리 연보라 굵게 · 닫힌 방 줄 = 줄 전체 회색(대기 ◇ 색) · 시각 = sub · ▲ 경고 = 노랑(11-17 r3: 시안 «웹과 같게» 표 «▲ 노랑 #f5c84a» — 전엔 주황)
// 값 (봇 11-17 답 D · 칸 열쇠 안에서 표 값에 맞춤 · 11-18 r4): ◇ 대기 = dim #8a8a8a(전 sub #bcbcbc) · ★ 목표 = text #e4e4e4(전 bright #ffffff) ·
// ◉ 내 결정 = dividerSoft #d7875f(표 #d98b70 의 256색 · 같은 값 열쇠 · 전 amber #ffaf5f = 루프 ◷ 와 같은 주황) · 굵기는 그대로
// 굵기 (봇 r4 눈 검수 11-18 ③): 굵게 = 지금 눈이 가야 하는 상태(◐ ■ ▲ ◷ ◉)뿐 → ★ 목표(띠 끝 고정 표지 · 범례 «★목표») = 보통
const WAIT_INK = { color: 'dim' }   // 대기 ◇ 의 색 = 닫힌 방 줄 · 메인 «닫힌 방» · «단계 없음» 의 회색(덧글 9절)
const INK = { '◆': { color: 'blue' }, '◐': { color: 'green', bold: true }, '◇': WAIT_INK, '★': { color: 'text' },
  '■': { color: 'red', bold: true }, '◉': { color: 'dividerSoft', bold: true }, '▲': { color: 'yellow', bold: true }, '◷': { color: 'amber', bold: true },
  '●': { color: 'green' }, '○': { color: 'sub' }, '↕': { color: 'amber' }, '이 창': { color: 'cyan', bold: true } }
const PAINT = /(이 창|[◆◐◇★◉▲■◷●○↕]|\d{2}:\d{2}~?$)/
const inked = (t) => t.split(PAINT).filter((x) => x).map((x) => (INK[x] ? { text: x, ...INK[x] } : /^\d{2}:\d{2}~?$/.test(x) ? { text: x, color: 'sub' } : { text: x }))
// 메인 프로젝트 줄의 «닫힌 방» · «단계 없음» = 회색(대기 ◇ 색 · 덧글 9절 «‹닫힌 방› 회색» · 끝 줄 «‹닫힌 방›·‹단계 없음› 회색» — 11-17 r3 전엔 안 칠함)
const WORD = /(닫힌 방|단계 없음)/
function paint(r) {
  if (r.k === 'closed') return [{ text: r.t, color: WAIT_INK.color }]
  if (r.k === 'hint' || r.k === 'more' || /-fold$/.test(r.k)) return [{ text: r.t, dim: true }]
  if (r.k === 'proj') return r.t.split(WORD).filter((x) => x).flatMap((x) => (WORD.test(x) ? [{ text: x, color: WAIT_INK.color }] : inked(x)))
  return inked(r.t)
}
function paintHead(t) {
  return t.split(/(┬ |[■X]막힘 .+?(?= [▾▸]$)|막힘 없음|걸린 프로젝트 없음| [▾▸]$)/).filter((x) => x).map((x) =>
    x === '┬ ' ? { text: x, color: 'lavender', bold: true } : /^[■X]막힘 /.test(x) ? { text: x, color: 'red', bold: true }
      : x === '막힘 없음' || x === '걸린 프로젝트 없음' ? { text: x, color: 'sub' } : /^ [▾▸]$/.test(x) ? { text: x, color: 'lavender' } : { text: x, color: 'lavender', bold: true })
}

// model = fullGraph(…) · cols = 칸 폭 · open = 펼침(▾) / 접힘(▸) → 머리 segs («r: » 는 칸이 그림)
// 칸이 넘기는 g 가 이 꼴이 아니면(옛 꼴 { nodes } · 빈 것 · null · projects 가 배열 아님) = 0곳 — 옛 graphHead 처럼 넘어지지 않음 (일 10)
const projectsOf = (model) => (model && Array.isArray(model.projects) ? model.projects : [])
export function fullHead(model, cols, open, opts) {
  void opts
  const ps = projectsOf(model)
  const t = ps.length && model.win !== 'main' ? childHead(ps[0], cols, open, treeTier(cols)) : mainHead({ projects: ps }, cols, open)
  // 0곳 = 칸이 «r: » 를 안 그림(band.js 마디 0 → 누름 없음) → 세 칸 떼지 않고 cols 그대로 (봇 11-18 r5 눈 검수 물음 2)
  return paintHead(fitLine(t, ps.length ? cols - 3 : cols))
}
// give = 머리 밑에 쓸 줄 수(Infinity = 전부) → [segs] (범례 빼고 — 범례는 fullLegend)
export function fullRows(model, cols, give, opts) {
  void opts
  if (!projectsOf(model).length) return []
  const gv = Number.isFinite(give) ? Math.max(0, Math.floor(give)) : Infinity
  if (gv <= 0) return []
  const bot = model.self ? model.self.bot : null
  const tier = treeTier(cols)
  let rows
  if (model.win === 'main') rows = foldMain(mainRows(model, cols, bot), gv, tier)
  else {
    const P = model.projects[0]
    rows = foldChild(tier === 'W' || tier === 'M' ? childWide(P, cols, tier, bot) : childNarrow(P, cols, tier, bot), gv, P)
  }
  return rows.map((r) => paint({ k: r.k, t: fitLine(r.t, cols) }))
}
// 범례 줄 (봇 가름 11-17): W 차례 = ◆끝남 ◐진행 ◇대기 ■막힘 [◉내 결정] [▲경고] ★목표 · ●일하는 중 ○쉼 — 대괄호 칸은 그려지는 띠(하위 창 =
// 그 프로젝트 · 메인 창 = 띠를 그리는 프로젝트들 — 닫힌 방 · 단계 없음은 띠가 없음)에 그 상태 단계가 하나라도 있을 때만 · 한 줄이 칸을 넘을
// 때만 두 줄(«… ★목표» / «●일하는 중 ○쉼») · M = 넷 + 같은 조건(★목표 없음 · 한 줄) · S · XS = 없음([]) · 줄 글자를 붙이거나 줄이지 않음.
export function fullLegendLines(model, cols) {
  const tier = treeTier(cols)
  if (tier === 'S' || tier === 'XS') return []
  const st = projectsOf(model).filter((P) => P && Array.isArray(P.stages) && !P.closedRoom).flatMap((P) => P.stages)
  const has = (k) => st.some((s) => s && bandStatus(s.status) === k)
  const four = `  ${G('done')}끝남 ${G('doing')}진행 ${G('waiting')}대기 ${G('blocked')}막힘` +
    (has('owner') ? ` ${G('owner')}내 결정` : '') + (has('warn') ? ` ${G('warn')}경고` : '')
  if (tier === 'M') return [paint({ k: 'legend', t: fitLine(four, cols) })]
  const head = `${four} ${G('goal')}목표`
  const tail = '●일하는 중 ○쉼'
  if (sw(`${head} · ${tail}`) <= cols) return [paint({ k: 'legend', t: `${head} · ${tail}` })]
  return [paint({ k: 'legend', t: fitLine(head, cols) }), paint({ k: 'legend', t: fitLine('  ' + tail, cols) })]
}
// 범례 한 줄 — ◉ · ▲ 없는 판(그림이 없는 자리 · 옛 부르는 꼴) · S · XS = null
export function fullLegend(cols) {
  return fullLegendLines(null, cols)[0] || null
}
