// lane: ui · owner: 봇 — pure ◈ 프로젝트별 봇 현황 (no `$`).
// 설계 메모 (추가 지시 20:15 · 봇 전달): under the tree, one line per project — the bots in it with their sessions'
// states, what is being worked on, and the counts of the project's consult boards. Boards = the session lane's (48번 ·
// src/session/REGISTRY.md «ui 갈래가 읽을 것»: registry row project · type · parent_id → the board note → core.js
// parseBoard · boardSummary); index.js reads them and hands the counts in, read only. «/mh 프로젝트» = under each
// project its sessions with their task, and the board's last 3 lines (설계 메모 상세 펼침).
import { stateOf, overOf, overAt, LOOK } from './tree.js'
import { segWidth, strWidth, modelShown, modelColor } from './text.js'
import { botShown, sessionShown } from './display.js'
import { threadLabel, threadChannelOk } from './agents.js'
import { threadKeyOf, projectName, labelOk, projectLabel, boardRoom, autoBoardRoom } from '../../session/core.js'
import { jobId, jobFromSession, sessionCrons } from './jobs.js'
import { nextRun } from './schedule.js'

// most telling first: who works, who waits, who rests, who is gone
const STATES = ['busy', 'waiting', 'idle', 'starting', 'stale', 'ended', 'failed']

function label(v) {
  return typeof v === 'string' && v.trim() ? v.replace(/\s+/g, ' ').trim() : null
}

// the bot as the screen shows it (ui.bot_display · 주인 10-18 18:21); grouping keys stay real
function botOf(e) {
  const b = label(e.bot)
  return b ? botShown(b) : sessionShown(label(e.name) || e.id, null)
}

// P4 (주인 10-19 01:48 · 봇 ③ 칸 이름):
// a row's project = its `current_project` (the session lane writes it on a bot's own session's row: the project it works on
// now — 정본 이름 or null) when that is a name, else its `project` as before. null or a registry without the field = as
// before (a bot's own session with no project stays under «프로젝트 없음»). Read only — the field is the session lane's.
export function rowProject(e) {
  return label(e && e.current_project) || (e ? e.project : null)
}
// a bot's own session (not a 하위): drawn «본» + its state in the project line, apart from the 하위 counts
const isMain = (e) => e.role !== 'child'

function oneLine(s) {
  return typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : ''
}

// rows (flatten order) → [{ project, sessions: [{ entry, state, seen }], bots: [{ bot, n: { busy: 1, … } }], work,
// parents }] — project = the registry label read through `projectOf` (10-18 주인:
// core.js projectLabel over config session.projects — the same function spawn_child uses; the files are not
// rewritten) · null = rows without one, kept last. work = the task of the session that is busiest and seen last.
// parents = the parent ids of the project's child rows (one board each).
// 10-19 H3 (봇 · 주인 15:39): attachOf(entry) → a project label attached after
// the fact (a record kept apart from the registry, which is never rewritten — its form comes from the session lane's
// bot-NNNNNN work; index.js attachOf is the one place that reads it) wins over the row's own `project`; null = the row's.
// 10-19 I3: a row's project as every part of the screen reads it (the project line, its open lines, «오늘 끝 N») — the
// after-the-fact attach first, then the row's own, through projectOf; null = none.
// 10-19 ①b: attachOf may answer UNBOUND = an unbind line for this session (project null) → «프로젝트 없음», as the
// session lane's rowProject reads it (core.js) — not the row's own project.
export const UNBOUND = Symbol('unbound')
export function projectKeyOf(e, projectOf, attachOf) {
  const a = typeof attachOf === 'function' ? attachOf(e) : null
  if (a === UNBOUND) return null
  const attached = label(a)
  const raw = attached || rowProject(e)   // ⑥ H3 after-the-fact attach > ⑤ P4 current_project > project
  return label(typeof projectOf === 'function' ? projectOf(raw) : raw)
}

// 10-19 ①b (봇 · 주인 20:47 — the H3 attachOf the session lane's
// G log was made for): `folded` = core.js foldBindings of session.binding_file (latest line per key wins). A session line
// for this row wins (project null = UNBOUND); else a child row with no project of its own takes its thread's line
// (bind.mjs thread … — the project follows the place of the work); a row that has its own project keeps it (an explicit
// spawn project is not overruled by a thread line). null = the log says nothing about this row.
export function boundProjectOf(e, folded) {
  if (!e || !folded || typeof folded !== 'object') return null
  const s = folded.sessions && typeof e.id === 'string' ? folded.sessions[e.id] : null
  if (s) return s.project === null ? UNBOUND : label(s.project)
  if (e.role !== 'child' || label(rowProject(e))) return null
  const t = e.thread
  if (!t || typeof t.channel !== 'string' || typeof t.ts !== 'string' || !folded.threads) return null
  const b = folded.threads[threadKeyOf(t.channel, t.ts)]
  return b ? label(b.project) : null
}

// 10-19 ①b′ (봇 21:1x): the threads a bot's OWN session heard
// (sources = [{ bot, threads: [{ ts, channel, text }] }] — index.js threadSources: this window's book for itself, another
// bot's live file while fresh; a 하위's are not read) that the binding log binds to a project → Map(project → [{ bot,
// channel, ts, text }]), newest first, THREAD_LINES_MAX per project. Read only (live threads + bindings, nothing
// written) · a thread with no line = nothing · a DM only when the config names it (threadChannelOk) · the bot's own row
// stays where it was (it holds many projects at once; a row hopping per message would only confuse).
export const THREAD_LINES_MAX = 5
export function boundThreads(sources, folded, names, projectOf) {
  const out = new Map()
  if (!folded || !folded.threads) return out
  const seen = new Set()
  for (const src of sources || []) {
    if (!src || !label(src.bot) || !Array.isArray(src.threads)) continue
    for (const t of src.threads) {
      if (!t || typeof t.ts !== 'string' || !threadChannelOk(t.channel, names)) continue
      const b = folded.threads[threadKeyOf(t.channel, t.ts)]
      const raw = b ? label(b.project) : null
      const p = raw ? label(typeof projectOf === 'function' ? projectOf(raw) : raw) : null
      const k = src.bot + ' ' + threadKeyOf(t.channel, t.ts)
      if (!p || seen.has(k)) continue
      seen.add(k)
      if (!out.has(p)) out.set(p, [])
      if (out.get(p).length < THREAD_LINES_MAX) out.get(p).push({ bot: src.bot, channel: t.channel, ts: t.ts, text: oneLine(t.text) })
    }
  }
  return out
}
// a project that has bound threads but no session row yet gets its (empty) group, before «프로젝트 없음»
export function withThreadGroups(groups, threads) {
  const have = new Set((groups || []).map((g) => g.project))
  const extra = [...((threads && threads.keys()) || [])].filter((p) => !have.has(p)).sort()
    .map((p) => ({ project: p, sessions: [], bots: [], work: null, parents: [] }))
  if (!extra.length) return groups
  const named = (groups || []).filter((g) => g.project !== null)
  return [...named, ...extra, ...(groups || []).filter((g) => g.project === null)]
}

export function projectGroups(rows, liveById, nowMs, staleMs, projectOf, attachOf) {
  const by = new Map()
  for (const row of rows || []) {
    const e = row.entry
    const p = projectKeyOf(e, projectOf, attachOf)
    if (!by.has(p)) by.set(p, { project: p, sessions: [] })
    const live = liveById ? liveById.get(e.id) : null
    const seen = live && Number.isFinite(live.last_seen) ? live.last_seen : Date.parse(e.updated_at || '') || 0
    by.get(p).sessions.push({ entry: e, state: stateOf(e, live, nowMs, staleMs), seen })
  }
  const rank = (s) => STATES.indexOf(s.state)
  const out = []
  for (const g of by.values()) {
    const bots = new Map()
    for (const s of g.sessions) {
      const b = botOf(s.entry)
      if (!bots.has(b)) bots.set(b, { n: {}, main: [] })
      const t = bots.get(b)
      if (isMain(s.entry)) t.main.push(s.state)
      else t.n[s.state] = (t.n[s.state] || 0) + 1
    }
    const withTask = g.sessions.filter((s) => oneLine(s.entry.task)).sort((a, b) => rank(a) - rank(b) || b.seen - a.seen)
    const parents = [...new Set(g.sessions.filter((s) => s.entry.role === 'child' && label(s.entry.parent_id)).map((s) => s.entry.parent_id))]
    out.push({ project: g.project, sessions: g.sessions, bots: [...bots].map(([bot, t]) => ({ bot, n: t.n, main: t.main })), work: withTask.length ? oneLine(withTask[0].entry.task) : null, parents })
  }
  const live = (g) => g.sessions.filter((s) => s.state === 'busy' || s.state === 'waiting').length
  return out.sort((a, b) => (a.project === null) - (b.project === null) || live(b) - live(a) || b.sessions.length - a.sessions.length ||
    String(a.project).localeCompare(String(b.project)))
}

// «bot(●1 ○2)» — the bot and how many of its 하위 sessions are in each state (glyph in its color); its own session first
// as «본●» (P4: «본» + that session's state glyph, no count) — «bot(본● ●1)».
function botSegs(b, withStates) {
  if (!withStates) return [{ text: b.bot }]
  // 10-20 R2: a bot that only heard a bound thread of this project (no session in it) — «bot(스레드 2)»
  if (Number.isFinite(b.threads)) return [{ text: b.bot + '(' }, { text: '스레드 ' + b.threads, color: 'sky' }, { text: ')' }]
  const segs = [{ text: b.bot + '(' }]
  const main = (b.main || []).slice().sort((x, y) => STATES.indexOf(x) - STATES.indexOf(y))
  main.forEach((s, i) => {
    const look = LOOK[s] || LOOK.idle
    segs.push(...(i ? [{ text: ' ' }] : []), { text: '본', color: 'bright', bold: true }, { text: look.glyph, color: look.color, dim: look.dim })
  })
  STATES.filter((s) => b.n[s]).forEach((s, i) => {
    const look = LOOK[s]
    segs.push(...(i || main.length ? [{ text: ' ' }] : []), { text: look.glyph + b.n[s], color: look.color, dim: look.dim })
  })
  segs.push({ text: ')' })
  return segs
}

// The board part: «결정 2 · 막힘 1 · 질문 3» (결정 cyan · 막힘 red bold when any · 질문 yellow while one is open), or why
// there is none — no board_root in config = «게시판 설정 없음» (no invented 0, 봇 결정) · no note yet = «게시판 없음».
// b = { status: 'unset' | 'none' | 'error' | 'ok', counts: { decisions, blocks, questions, open } }.
export function boardSegs(b) {
  if (!b || b.status === 'unset') return [{ text: '게시판 설정 없음', dim: true }]
  if (b.status === 'none') return [{ text: '게시판 없음', dim: true }]
  if (b.status === 'error') return [{ text: '게시판 읽기 실패', color: 'red' }]
  const c = b.counts || {}
  const n = (v) => (Number.isFinite(v) ? v : 0)
  return [{ text: '결정 ' + n(c.decisions), color: n(c.decisions) ? 'cyan' : 'sub' }, { text: ' · ' },
    { text: '막힘 ' + n(c.blocks), color: n(c.blocks) ? 'red' : 'sub', bold: n(c.blocks) > 0 }, { text: ' · ' },
    { text: '질문 ' + n(c.questions), color: n(c.open) ? 'yellow' : 'sub' }]
}

const SEP = () => ({ text: ' · ', dim: true })
function join(parts) {
  const out = []
  parts.filter((p) => p && p.length).forEach((p, i) => out.push(...(i ? [SEP()] : []), ...p))
  return out
}

// One project's line in `cols` cells, the spec's order kept (이름 · 봇 · 하는 일 · 게시판) and the least needed part
// given up first when it does not fit: the work, then the bots' states, then the bots' names (→ «N봇»). Never cut; a
// line that still does not fit wraps in the pane.
// 10-20 패널 ✕ (주인 DM 08:53): a named project's line ends in its own ✕ (PCLOSE_PRESS), set at the right edge — room
// for it is kept in every try, so it is never the part given up. The «프로젝트 없음» line has none (it is no project).
// 10-20 R2 (주인 12:27 · 봇 하위 세션): a project drawn only for its
// bound threads (withThreadGroups — no session in it) names the bots that heard them («bot(스레드 2)», `heard`) in the
// bots' place, so the line no longer reads as a dead name. R3(나): no board_root (board status 'unset') = no board part
// on the line — said once in the ◈ head instead («게시판 꺼짐»), not on every line.
function projectLine(g, board, cols, loose, open, heard) {
  const x = g.project === null ? null : [{ text: X_MARK, color: 'red', bold: true, press: PCLOSE_PRESS(g.project) }]
  const body = projectBody(g, board, x ? cols - segWidth(x) - 1 : cols, loose, open, heard)
  if (!x) return body
  return [...body, { text: ' '.repeat(Math.max(1, cols - segWidth(body) - segWidth(x))) }, ...x]
}
function projectBody(g, board, cols, loose, open, heard) {
  const mark = open ? '  ▾ ' : '  ▸ ' // 10-19 I1: ▾ while this project's lines are open
  const name = loose > 0 ? [{ text: mark, color: 'yellow' }, { text: '프로젝트 없는 세션 ' + loose + '개', color: 'yellow', bold: true }]
    : [{ text: mark, color: 'lavender' }, g.project === null ? { text: '프로젝트 없음', dim: true } : { text: shownProject(g.project), color: 'lavender', bold: true }] // 11-09 shown name (session.project_display)
  const boardPart = g.project === null || boardOff(board) ? null : boardSegs(board)
  const list = g.bots.length ? g.bots : (heard || [])
  const bots = (states) => list.flatMap((b, i) => [...(i ? [{ text: '·', dim: true }] : []), ...botSegs(b, states)])
  const work = g.work ? [{ text: g.work, color: 'sub' }] : null
  const tries = [
    [name, bots(true), work, boardPart],
    [name, bots(true), boardPart],
    [name, bots(false), boardPart],
    [name, list.length ? [{ text: list.length + '봇' }] : null, boardPart],
    [name, boardPart],
  ]
  for (const t of tries) {
    const segs = join(t)
    if (segWidth(segs) <= cols) return segs
  }
  return join(tries[tries.length - 1])
}

const KIND_INK = { 결정: 'cyan', 막힘: 'red', 질문: 'yellow', 답: 'green', 끝: 'dim' }

// ◈ block = { head, rows: [{ key, segs, indent?, project? }] } for paneLines. boards = Map(project → board) (see
// boardSegs; `last` = its newest board lines [{ at, by, kind, text }]). detail = «/mh 프로젝트» open.
// 10-19 H1: the 하위 sessions still going (not ended / failed — ① «끝나면 바로 빼기»'s rule) that belong to no project.
// A bot's own session (role parent) is not counted: many have no project of their own (config bot_projects), and 주인's
// word was «하위 세션들이 프로젝트로 잘 안 붙음».
export function unprojected(groups) {
  const g = (groups || []).find((x) => x.project === null)
  return g ? g.sessions.filter((s) => s.entry.role === 'child' && s.state !== 'ended' && s.state !== 'failed') : []
}

// 10-20 R3(나): a board that is off = no board_root in config (index.js boardOf → { status: 'unset' }) — only that; a
// board not handed in at all keeps boardSegs' own words
export function boardOff(b) {
  return Boolean(b && b.status === 'unset')
}

// 10-20 R2: Map(project → [{ bot (as shown), threads: n }]) — the bots that heard each project's bound threads
// (threads = boundThreads: Map(project → [{ bot, channel, ts, text }])), in first-heard order
export function heardBy(threads) {
  const out = new Map()
  if (!threads || typeof threads.forEach !== 'function') return out
  threads.forEach((ts, p) => {
    const by = new Map()
    for (const t of ts || []) if (t && label(t.bot)) by.set(botShown(t.bot), (by.get(botShown(t.bot)) || 0) + 1)
    out.set(p, [...by].map(([bot, n]) => ({ bot, threads: n })))
  })
  return out
}

// ── 10-19 I (주인 16:07) ──
// I1: each project line is its own press (PROJ_PRESS — the project's name in hex, so any label is a safe key without
// «@» or «:»; the no-project line = «-»), ▸ shut · ▾ open, kept for the session only (index.js S.projOpen, as every
// other fold). «◈» head / «/mh 프로젝트» still opens or shuts them all (detail).
// I2 open = ① one line of the bots in it, each with its going sessions and the ones ended today («bot 2 · 끝 1»)
// ② one line per going session: state glyph · bot · session · 모델/추론 (text.js modelShown · none «–») · since its
// start · its task's first line · the thread's channel tag (ui.slack_channels) · «상» = persistent (only close_child
// ends it). I3: the same rows and project key (projectKeyOf) as the project line · an ended session gets no line (①
// «끝나면 바로 빼기») — only the count «끝 N» of those ended today (a project's day at a glance, no rows to read).
// I4: a line never wider than the pane — the task is cut first («…»), then the thread tag, the 모델/추론, the time go.
export const PROJ_PRESS = (project) => 'mh-proj-' + hexOf(project === null ? '-' : project)
export function hexOf(s) {
  return Array.from(new TextEncoder().encode(String(s)), (b) => b.toString(16).padStart(2, '0')).join('')
}
export function unhex(h) {
  if (typeof h !== 'string' || !/^(?:[0-9a-f]{2})+$/.test(h)) return null
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(h.match(/../g), (x) => parseInt(x, 16)))
  } catch (err) {
    return null
  }
}
// the key S.projOpen holds for a group ('-' = the no-project line)
export const projKey = (project) => (project === null ? '-' : project)

// ── 10-20 패널 ✕ (주인 DM 08:53 · 봇
// 하위 세션): a named project's ✕ (its name in hex, as PROJ_PRESS) → its confirm line under it — «하위 세션 N개를 닫을까요?»
// with 닫기 (PCLOSE_OK) and 취소 (PCLOSE_NO). What the confirm holds and what a press does = index.js (S.projClose, as
// S.teamConfirm); the closing itself = the session lane (the registry's one writer · core.js panelCloseCheck). ──
export const X_MARK = '✕'
export const PCLOSE_PRESS = (project) => 'mh-pclose-' + hexOf(project)
export const PCLOSE_OK = (project) => 'mh-pclose-ok-' + hexOf(project)
export const PCLOSE_NO = 'mh-pclose-no'

// What ✕ on this group would do, from what the screen shows: kind 'close' = its going 하위 (role child · not ended /
// failed by registry or by state) — never a bot's own session, never the panel's own (`meId`) — ids in drawing order,
// keep = how many of them are 상주 (persistent) · 'hide' = no going session at all (any role) · 'none' = only sessions
// that are not closed from here (bots' own, the panel's own) · null = the «프로젝트 없음» group or none.
export function closePlan(g, meId) {
  if (!g || g.project === null) return null
  const live = g.sessions.filter(going)
  if (!live.length) return { kind: 'hide', ids: [], keep: 0, mains: 0 }
  const kids = live.filter((s) => s.entry.role === 'child' && !overOf(s.entry, null) && s.entry.id !== meId)
  const mains = live.filter((s) => isMain(s.entry)).length
  if (!kids.length) return { kind: 'none', ids: [], keep: 0, mains }
  return { kind: 'close', ids: kids.map((s) => s.entry.id), keep: kids.filter((s) => s.entry.persistent === true).length, mains }
}

// The groups drawn, with the projects taken off the list left out (hidden = core.js parseHidden of hidden-projects.json:
// { project: { at } }) — only while the project still has no going session and nothing newer than when it was taken
// off: no row started or updated after `at`, no bound thread (threads = boundThreads) begun after it. Anything new = drawn
// again (the way back, with nothing to undo). → { groups, hidden: how many were left out, ended }.
// 10-21 (주인 02:25): a project no longer in the configured list (taken out by
// mods_project_remove — table = the board's project list, session core.js projectName = null) with no going 하위 session is
// an ended project: left out too and counted on its own (`ended`). Only 하위 sessions count as work — a bot's own session
// stays alive and keeps the threads it heard, which is what kept these groups up. No list configured = nothing ends this
// way; a going 하위 in it = drawn; put back on the list = drawn again (the bindings and rows are left as they are).
// r2 (10-21 03:2x · the kit's 10-20 R2·R5 caught r1): «not in the list» alone is also a project NOT YET on it — a thread bound
// by hand (project) that a bot's own session heard is the very same shape, and R2 keeps it drawn. What tells a
// removed project apart: a 하위 row under it. spawn_child and attach refuse a name off the list (core.js projectName = null →
// «not in the project list»), so a 하위 row with the project = it WAS on the list. `ever` = childProjects(every registry entry
// — not only the drawn ones, an old 하위 ages out of the tree but its row stays) · no `ever` = nothing ends (old callers).
export function childProjects(entries, projectOf, attachOf) {
  return new Set(childTimes(entries, projectOf, attachOf).keys())
}
// 10-27: the same 하위 rows → Map(project → the newest time any of them was written: ended_at · updated_at · started_at).
// A Map has `has` too, so it stands for `ever` wherever childProjects did (index.js projView hands this one).
export function childTimes(entries, projectOf, attachOf) {
  const out = new Map()
  for (const e of entries || []) {
    if (!e || e.role !== 'child') continue   // a bot's own session is no proof — it carries whatever project it last worked on
    const p = projectKeyOf(e, projectOf, attachOf)
    if (p === null) continue
    const at = Math.max(0, ...[e.ended_at, e.updated_at, e.started_at].map((s) => Date.parse(s || '')).filter(Number.isFinite))
    out.set(p, Math.max(out.has(p) ? out.get(p) : 0, at))
  }
  return out
}
// 10-27 (② 주인 «끝나서 닫힌 창은 없애주세요» · 실측 10-27 14:43: 7 lines on ◈ — seven listed projects,
// all on the list, no session, only the threads their ended 하위 were
// spawned on, still heard by the bots' own sessions): the binding log → Map(project → the newest time a thread was bound to
// it: the later of the thread's ts and the line's `at`) — every bound thread, not only the ones a bot heard (boundThreads
// keeps THREAD_LINES_MAX per project, a new one could be cut).
export function newestBound(folded, projectOf) {
  const out = new Map()
  for (const r of Object.values((folded && folded.threads) || {})) {
    // r3 (verifier): a line written by spawn_child comes with its own 하위 row (childTimes covers it) — and a 하위 that failed
    // at once could leave its row seconds older than this line, keeping the project up for good. New work = any other line.
    if (r && r.how === 'spawn') continue
    const raw = r ? label(r.project) : null
    const p = raw ? label(typeof projectOf === 'function' ? projectOf(raw) : raw) : null
    if (!p) continue
    const at = Math.max(0, ...[Number(r.ts) * 1000, Date.parse(r.at || '')].filter(Number.isFinite))
    out.set(p, Math.max(out.has(p) ? out.get(p) : 0, at))
  }
  return out
}
// A project ended = it had a 하위 (ever — R2: never had one = a thread-only project not yet worked, drawn) and none is
// going. Off the list (10-21) = that is all. On the list (10-27) = only a line of bound threads alone (no session row
// drawn in it at all — a bot's own session or an ended 하위 still kept by ui.keep_ended_min keeps it, and ✕ is the way
// to take it off) and no thread bound to it after its last 하위 was written (newest = newestBound) — a new thread there =
// new work, drawn again; no `newest` (old callers) = on the list stays drawn, as before.
export function endedProject(g, table, ever, newest) {
  if (!g || g.project === null || !table || !table.names || !table.names.length) return false
  if (!ever || typeof ever.has !== 'function' || !ever.has(g.project)) return false   // never had a 하위 = never listed (R2)
  if (g.sessions.some((s) => s.entry.role === 'child' && going(s))) return false
  if (projectName(table, g.project) === null) return true
  if (g.sessions.length) return false
  if (!newest || typeof newest.get !== 'function' || typeof ever.get !== 'function') return false
  const last = ever.get(g.project)
  if (!Number.isFinite(last)) return false
  return !(newest.get(g.project) > last)
}
export function shownGroups(groups, hidden, threads, table, ever, newest) {
  let e = 0
  const kept = (groups || []).filter((g) => (endedProject(g, table, ever, newest) ? (e += 1, false) : true))
  const open = e ? kept : groups || []   // nothing ended = the same groups, untouched (callers compare by reference)
  if (!hidden || typeof hidden !== 'object') return { groups: open, hidden: 0, ended: e }
  let n = 0
  const out = open.filter((g) => {
    const rec = g.project === null ? null : hidden[g.project]
    if (!rec || !Number.isFinite(rec.at)) return true
    if (g.sessions.some(going)) return true
    const newer = (ms) => Number.isFinite(ms) && ms > rec.at
    if (g.sessions.some((s) => newer(Date.parse(s.entry.started_at || '')) || newer(Date.parse(s.entry.updated_at || '')))) return true
    const ts = threads && threads.get ? threads.get(g.project) || [] : []
    if (ts.some((t) => newer(Number(t.ts) * 1000))) return true
    n += 1
    return false
  })
  return { groups: out, hidden: n, ended: e }
}

// The confirm line under the project line: the question, 닫기, 취소 — fitted to cols (the explanation goes first, then
// the 상주 count; 닫기 · 취소 are never left out).
function confirmLine(c, cols) {
  const ok = [{ text: '[닫기]', color: 'red', bold: true, press: PCLOSE_OK(c.project) }, { text: ' ' }, { text: '[취소]', color: 'sub', press: PCLOSE_NO }]
  const lead = [{ text: '    ' }, { text: '↳ ', color: 'amber' }]
  const asks = c.kind === 'hide'
    ? [[{ text: '이 프로젝트를 목록에서 닫을까요?', color: 'amber', bold: true }, { text: ' 기록만 · 새 세션이 생기면 다시 보여요', color: 'sub' }],
      [{ text: '이 프로젝트를 목록에서 닫을까요?', color: 'amber', bold: true }],
      [{ text: '목록에서 닫기?', color: 'amber', bold: true }]]
    : [[{ text: `하위 세션 ${c.ids.length}개를 닫을까요?`, color: 'amber', bold: true }, ...(c.keep ? [{ text: ` 상주 ${c.keep}개 포함`, color: 'amber' }] : []), { text: ' · 본 세션은 그대로', color: 'sub' }],
      [{ text: `하위 세션 ${c.ids.length}개를 닫을까요?`, color: 'amber', bold: true }, ...(c.keep ? [{ text: ` 상주 ${c.keep}개 포함`, color: 'amber' }] : [])],
      [{ text: `하위 ${c.ids.length}개 닫기?`, color: 'amber', bold: true }, ...(c.keep ? [{ text: ` 상주 ${c.keep}`, color: 'amber' }] : [])]]
  for (const a of asks) {
    const segs = [...lead, ...a, { text: '  ' }, ...ok]
    if (segWidth(segs) <= cols) return segs
  }
  return [...lead, ...asks[asks.length - 1], { text: ' ' }, ...ok]
}

// «12분» · «3시간 5분» · «2일 4시간» since `fromMs`; null when unknown.
export function sinceText(fromMs, nowMs) {
  if (!Number.isFinite(fromMs) || !Number.isFinite(nowMs)) return null
  const m = Math.max(0, Math.floor((nowMs - fromMs) / 60000))
  if (m < 60) return m + '분'
  const h = Math.floor(m / 60)
  if (h < 24) return h + '시간' + (m % 60 ? ' ' + (m % 60) + '분' : '')
  const d = Math.floor(h / 24)
  return d + '일' + (h % 24 ? ' ' + (h % 24) + '시간' : '')
}

// entries (the whole registry) → Map(project key → Map(bot as shown → n)) of the sessions ended or failed today (the
// local day of nowMs) — read through projectKeyOf like every other part.
// 10-24 (A): `live` (optional Map id → live record) = ended by the one end rule (tree.js overOf), so a row its live file
// ended leaves the tree and is counted here alike.
export function endedToday(entries, nowMs, projectOf, attachOf, live) {
  const out = new Map()
  const day = new Date(nowMs).toDateString()
  for (const e of entries || []) {
    const lv = e && live && typeof live.get === 'function' ? live.get(e.id) || null : null
    if (!e || !overOf(e, lv)) continue
    const at = overAt(e, lv)
    if (!Number.isFinite(at) || new Date(at).toDateString() !== day) continue
    const k = projKey(projectKeyOf(e, projectOf, attachOf))
    if (!out.has(k)) out.set(k, new Map())
    const b = botOf(e)
    out.get(k).set(b, (out.get(k).get(b) || 0) + 1)
  }
  return out
}

// 11-13 (3번 그래프 · 끝난 세션 줄): the same filter as endedToday, per session — Map(project key → [{ id, bot, at }]),
// the latest end first (덧붙인 규칙 5 «최근 둘»).
export function endedIds(entries, nowMs, projectOf, attachOf, live) {
  const out = new Map()
  const day = new Date(nowMs).toDateString()
  for (const e of entries || []) {
    const lv = e && live && typeof live.get === 'function' ? live.get(e.id) || null : null
    if (!e || !overOf(e, lv)) continue
    const at = overAt(e, lv)
    if (!Number.isFinite(at) || new Date(at).toDateString() !== day) continue
    const k = projKey(projectKeyOf(e, projectOf, attachOf))
    if (!out.has(k)) out.set(k, [])
    out.get(k).push({ id: e.id, bot: botOf(e), at })
  }
  for (const list of out.values()) list.sort((a, b) => b.at - a.at)
  return out
}

// 11-13 (3번 그래프 · 세션 줄 꼬리): each writer's LAST board line of any kind — per file in file order, then over files the
// one with the later `at` (HH:MM:SS · same day — a board time has no date, the known limit). A 답 line has no «→» on the
// board; its `to` = the writer of the 질문 with the same q in that file (회신 ① «받는 쪽»). → Map(id → { at, kind, text, q, to })
export function lastBySession(entryLists) {
  const out = new Map()
  for (const entries of entryLists || []) {
    const asker = new Map()
    for (const e of entries || []) if (e && e.kind === '질문' && e.q != null) asker.set(e.q, e.by)
    const last = new Map()
    for (const e of entries || []) if (e && typeof e.by === 'string' && e.by) last.set(e.by, e)
    for (const [by, e] of last) {
      const to = e.kind === '답' ? asker.get(e.q) || null : typeof e.to === 'string' && e.to ? e.to : null
      const rec = { at: e.at, kind: e.kind, text: e.text, q: e.q == null ? null : e.q, to }
      const had = out.get(by)
      if (!had || String(rec.at) > String(had.at)) out.set(by, rec)
    }
  }
  return out
}

const going = (s) => s.state !== 'ended' && s.state !== 'failed'

// ① «    봇 · bot 2 · 끝 1 · jobs 1» — every bot with a session in the project (the helper bots too), going count, ended
// today when any; a bot with only ended sessions today = «bot 0 · 끝 2».
function botsLine(g, ended) {
  const done = ended || new Map()
  const names = [...new Set([...g.bots.map((b) => b.bot), ...done.keys()])]
  const items = names.map((b) => {
    const n = g.sessions.filter((s) => going(s) && botOf(s.entry) === b).length
    const e = done.get(b) || 0
    return [{ text: b, color: 'cyan' }, { text: ' ' + n, color: n ? 'text' : 'sub' }, ...(e ? [{ text: ' · 끝 ' + e, color: 'sub', dim: true }] : [])]
  })
  return [{ text: '    ' }, { text: '봇', color: 'sub' }, SEP(), ...items.flatMap((it, i) => [...(i ? [{ text: ' · ', color: 'dim' }] : []), ...it])]
}

function cutTo(text, cells) {
  if (strWidth(text) <= cells) return text
  let out = ''
  for (const ch of text) {
    if (strWidth(out + ch + '…') > cells) break
    out += ch
  }
  return out ? out + '…' : ''
}

// ② one going session's line, fitted to cols (I4).
function sessionLine(s, o, cols) {
  const e = s.entry
  const live = o.live ? o.live.get(e.id) : null
  const look = LOOK[s.state] || LOOK.idle
  const model = modelShown((live && live.model) || e.model)
  const effort = label((live && live.effort) || e.effort)
  const mText = model || effort ? (model || '–') + '/' + (effort || '–') : '–'
  const since = sinceText(Date.parse(e.started_at || ''), o.nowMs)
  const task = oneLine(String(e.task || '').split('\n')[0])
  const tl = e.role === 'child' ? threadLabel(e, o.heads, o.channels) : null
  // a bot's own session reads «● bot · 본» · a 하위 «● bot · bot-1(구현)» (its type as before) — 봇 10-19 (⑥ 통합):
  // «본» = the project line's «bot(본●)» and the legend's «본·하위 세션», in the 하위 name's place (2nd cell only)
  const bot = botOf(e)
  const who = sessionShown(label(e.name) || e.id, label(e.bot))
  const type = label(e.type)
  const tag = type ? '(' + type + ')' : ''
  const head = [{ text: '    ' }, { text: look.glyph, color: look.color, dim: look.dim }, { text: ' ' },
    { text: bot, color: 'cyan' }, SEP(), { text: (who === bot ? '본' : who) + tag }]
  const parts = {
    model: [SEP(), { text: mText, color: model ? modelColor(model) : 'sub' }],
    since: since ? [SEP(), { text: since, color: 'sub' }] : [],
    thread: tl ? [SEP(), { text: tl.name, color: 'sky' }] : [],
    keep: e.persistent === true ? [{ text: ' ' }, { text: '상', color: 'amber', bold: true }] : [],
  }
  const build = (with_, taskText) => [...head, ...(with_.model ? parts.model : []), ...(with_.since ? parts.since : []),
    ...(taskText ? [SEP(), { text: taskText, color: 'sub' }] : []), ...(with_.thread ? parts.thread : []), ...parts.keep]
  // the settings are what the open lines are for (주인): the task is cut to what is left (kept
  // while ≥ 6 cells of it fit), then the thread tag goes, then the task, and only then 모델/추론 and the time; the head
  // (glyph · bot · session) is never cut — a name wider than the pane wraps there
  const tries = [{ model: 1, since: 1, thread: 1, task: 1 }, { model: 1, since: 1, task: 1 }, { model: 1, since: 1 }, { model: 1 }, {}]
  for (const w of tries) {
    const bare = build(w, '')
    const room = cols - segWidth(bare) - 3 // « · » before the task
    if (w.task && task && room >= Math.min(6, strWidth(task))) return build(w, cutTo(task, room))
    if ((!w.task || !task) && segWidth(bare) <= cols) return bare
  }
  return build({}, '')
}

// ①b′ «    ↳ bot · 주인-DM · 머리글» — a bound thread of a bot's own session (a DM by its config name, a channel
// «#이름»), the head cut to what is left
function threadLine(t, channels, cols) {
  const nm = (channels && channels[t.channel]) || t.channel
  const head = [{ text: '    ' }, { text: '↳', color: 'sky' }, { text: ' ' }, { text: botShown(t.bot), color: 'cyan' }, SEP(),
    { text: /^D/.test(t.channel) ? nm : '#' + nm, color: 'sky' }]
  const room = cols - segWidth(head) - 3
  return t.text && room >= Math.min(6, strWidth(t.text)) ? [...head, SEP(), { text: cutTo(t.text, room), color: 'sub' }] : head
}

// K3: the session lane's mh.dispatch value (or a bare number) → a whole count 0…9999 — anything else (null · a string ·
// NaN · negative · a value with other fields only) is 0, so a bad value never reaches a line
export function dispatchFailedOf(v) {
  const n = typeof v === 'number' ? v : (v && typeof v === 'object' ? v.failed : NaN)
  return Number.isInteger(n) && n > 0 ? Math.min(n, 9999) : 0
}

export function projectLines(groups, boards, cols, detail, opts) {
  const o = opts || {}
  // `open` = the lines pressed; under «/mh 프로젝트» (detail = all open) a pressed line is the one shut — so a press always
  // turns that line over (verifier 10-19: with detail on a line's press changed nothing)
  const pressed = (g) => Boolean(o.open && o.open.has(projKey(g.project)))
  const isOpen = (g) => (detail ? !pressed(g) : pressed(g))
  const named = groups.filter((g) => g.project !== null).length
  // 10-20 R3(나): no board_root = one dim «게시판 꺼짐» in the head instead of «게시판 설정 없음» on every line
  const off = Boolean(boards) && groups.some((g) => g.project !== null && boardOff(boards.get(g.project)))
  const heard = heardBy(o.threads) // 10-20 R2
  // 10-20: the projects taken off the list are counted in the head, so none is gone without a word (o.hiddenN)
  const head = [{ text: '◈ ', color: 'lavender' }, { text: '프로젝트별 봇 현황', color: 'lavender', bold: true },
    { text: ' · ' + (groups.length ? named + '개' : '없음'), color: 'sub' },
    ...(o.hiddenN > 0 ? [{ text: ' · 내린 프로젝트 ' + o.hiddenN + '개', color: 'sub', dim: true }] : []),
    ...(o.endedN > 0 ? [{ text: ' · 끝난 프로젝트 ' + o.endedN + '개', color: 'sub', dim: true }] : []), // 10-21 shownGroups ended
    // K3 (주인 10-21 21:43 · 봇 19:39 권고): messages that fell to this session although a child was on the thread — only when > 0
    ...(dispatchFailedOf(o.dispatchFailedN) > 0 ? [{ text: ' · 하위로 못 간 글 ' + dispatchFailedOf(o.dispatchFailedN) + '회', color: 'yellow' }] : []),
    ...(off ? [{ text: ' · 게시판 꺼짐', dim: true }] : []),
    { text: detail ? ' · 접기=/mh 프로젝트' : ' · 상세=/mh 프로젝트', dim: true }]
  const rows = []
  // 10-19 H1 (주인 15:39 · 16:0x): while any going session has no project, the
  // «프로젝트 없음» line goes first and stands out — «▸ 프로젝트 없는 세션 N개» in yellow (N = going ones; ended not
  // counted) — no extra row; pressed (mh-proj, as every project line) it opens the detail with their bots and names. Only
  // ended ones (or none) = the dim «프로젝트 없음» line last, as before.
  const loose = unprojected(groups).length
  const order = loose ? [...groups.filter((g) => g.project === null), ...groups.filter((g) => g.project !== null)] : groups
  order.forEach((g, i) => {
    const board = boards ? boards.get(g.project) : null
    const key = 'proj-' + i
    const open = isOpen(g)
    rows.push({ key, project: g.project === null ? '-' : g.project, press: PROJ_PRESS(g.project), open,
      segs: projectLine(g, board, cols, g.project === null ? loose : 0, open, g.project === null ? null : heard.get(g.project)), indent: 6 })
    // 10-20 패널 ✕: while this project's ✕ waits for its confirm (o.confirm = index.js S.projClose), the question under it
    if (o.confirm && g.project !== null && o.confirm.project === g.project) rows.push({ key: key + '-x', indent: 8, segs: confirmLine(o.confirm, cols) })
    if (!open) return
    rows.push({ key: key + '-bots', indent: 8, segs: botsLine(g, o.ended ? o.ended.get(projKey(g.project)) : null) })
    g.sessions.filter(going).forEach((s, k) => {
      rows.push({ key: key + '-s' + k, indent: 8, segs: sessionLine(s, o, cols) })
    })
    // ①b′: the bound threads of bots' own sessions — one a going 하위 of this project already answers is not drawn twice
    const inKid = (t) => g.sessions.some((s) => going(s) && s.entry.thread && s.entry.thread.channel === t.channel && s.entry.thread.ts === t.ts)
    const tls = o.threads && g.project !== null ? (o.threads.get(g.project) || []).filter((t) => !inKid(t)) : []
    tls.forEach((t, k) => {
      rows.push({ key: key + '-t' + k, indent: 8, segs: threadLine(t, o.channels, cols) })
    })
    const last = board && Array.isArray(board.last) ? board.last.slice(-3) : []
    last.forEach((l, k) => {
      rows.push({ key: key + '-b' + k, indent: 8, segs: [{ text: '    ' }, { text: '[' + l.kind + ']', color: KIND_INK[l.kind] || 'text' },
        { text: ' ' + l.at + ' ', color: 'sub' }, { text: l.by }, SEP(), { text: oneLine(l.text) }] })
    })
  })
  return { head, rows }
}

// ── 11-09 «프로젝트 그래프» data layer (발주 PREP-DATA · 봇 시안 MOCKUPS 설계 메모 자료 정확도 · tools/gen.py 자료 모델) — pure,
// nothing drawn here (the head line · the open lines · STEPS wait for 주인's A/B answer). Shared by both drafts. ──

// A board writer (`by` = its registry id) is a session not over: it has a record (registry row or live file — a `by` with
// neither is not a session we can see, so its 막힘 never stays open) and the one end rule (tree.js overOf) says not over.
// stale (old last_seen) is NOT over: a standing 하위 waiting on a person is still blocked; a 막힘 is not tied to a process.
export function sessionLive(entry, live) {
  return Boolean(entry || live) && !overOf(entry || null, live || null)
}

// 열린 막힘 = per SESSION (11-09 round 2 · DRAW-SPEC 설계 메모: 봇 «세션 단위·마지막 글»).
// In ONE board file (parseBoard entries, file order — times are HH:MM:SS only and a board file is one per parent·project,
// never split by date, so «last» = latest in the file): a writer (`by` = its registry id) whose LAST status line — 결정 ·
// 막힘 · 끝 · 알림 — is a 막힘, and that is a session not over (isLive = sessionLive), is one blocked session. 질문 · 답
// change no state (skipped). No text filter, no time window. Another writer's line closes nothing.
// 12-01 주인 21:51 «해소된 건 자동으로 없어져야 하지 않아?» — 같은 세션이 막힘 뒤에 알림을 쓰면 닫힘(11-09 봇
// «알림으로 옛 막힘 안 닫음» 철회 · 아직 막혔으면 그 세션이 막힘을 다시 적는다 · 바꾸기 전 사본 = 내부 작업 폴더).
// → [{ by, at, text }] (that session's last 막힘), in file order of those lines.
// (replaces round 1's line-level openBlocks — nothing reads that any more.)
const STATUS_KINDS = new Set(['결정', '막힘', '끝', '알림'])
export function blockedSessions(entries, isLive) {
  const last = new Map() // by → { e, i }: its latest status line
  const list = Array.isArray(entries) ? entries : []
  list.forEach((e, i) => {
    if (!e || typeof e.by !== 'string' || !e.by) return
    if (!STATUS_KINDS.has(e.kind)) return
    last.set(e.by, { e, i })
  })
  return [...last.values()]
    .filter(({ e }) => e.kind === '막힘' && isLive(e.by))
    .sort((a, b) => a.i - b.i)
    // 11-13: «막힘 → <상대>» = `on` — only when the line names one, so an old line's open block keeps its old shape { by, at, text }
    .map(({ e }) => ({ by: e.by, at: e.at, text: e.text, ...(typeof e.to === 'string' && e.to ? { on: e.to } : {}) }))
}

// 11-13 (프로젝트 전체 그래프 3번 · 가름 1 · 안 1): 타 프로젝트 걸림 = an open 막힘 whose `on` points at another project —
// `on` = a listed project name (opts.listed(name) → key | null) or a session id whose registry row's project (projectKeyOf)
// is another one. The same project (its own name, or one of its sessions) is a «막힘 상대», not a link. A partner that left
// the registry / an unknown name = no link (we cannot say where it points). byProject = Map(project → { openList }) as
// refreshBoards makes it (blockedAcross — open = the session's last status line is 막힘 and it is not over).
// → [{ from, to, by, on, at, text }] in byProject order, then openList order.
export function crossLinks(byProject, rows, opts) {
  const o = opts || {}
  const byId = new Map()
  for (const e of rows || []) if (e && typeof e.id === 'string') byId.set(e.id, e)
  const out = []
  for (const [from, b] of byProject || []) {
    for (const x of (b && Array.isArray(b.openList) ? b.openList : [])) {
      if (!x || typeof x.on !== 'string' || !x.on) continue
      const row = byId.get(x.on)
      const to = row ? projectKeyOf(row, o.projectOf, o.attachOf) : typeof o.listed === 'function' ? o.listed(x.on) : null
      if (!to || to === UNBOUND || to === from) continue
      out.push({ from, to, by: x.by, on: x.on, at: x.at, text: x.text })
    }
  }
  return out
}

// A project's blocked sessions over all its board files (one per parent): each file judged on its own, then the union by
// session id — blocked in any one file = blocked, counted once (the first file's line is kept). → [{ by, at, text }].
export function blockedAcross(entryLists, isLive) {
  const out = []
  const seen = new Set()
  for (const entries of entryLists || []) {
    for (const x of blockedSessions(entries, isLive)) {
      if (seen.has(x.by)) continue
      seen.add(x.by)
      out.push(x)
    }
  }
  return out
}

// 펼침 판단 (DRAW-SPEC 설계 메모 저절로 펼침): the session ids that came into the blocked set since the last read. prevIds null /
// undefined = the first read = the baseline, nothing new (no opening the moment the board comes up). A session that was
// unblocked and is blocked again is new again. What opens with it is the caller's (S.cronOpen · the web board's own state).
export function newlyBlocked(prevIds, nowIds) {
  if (prevIds === null || prevIds === undefined) return []
  const prev = new Set(prevIds)
  return [...new Set(nowIds || [])].filter((id) => !prev.has(id))
}

// The room a project's board notes live in — the session lane's order (session/index.js resolveBoard): the dated meeting
// room (core.js boardRoom) first, else its auto board <board_root>/_boards/<name> (core.js autoBoardRoom — listed names
// only) → { room, auto } or null. have = the dated rooms that exist (a Set / array of names, or a function name → bool) —
// asked for the dated rooms only. No new path rule here.
export function boardRoomOf(project, cfg, have) {
  if (!cfg) return null
  const exists = typeof have === 'function' ? have : (n) => Boolean(have && (have instanceof Set ? have.has(n) : Array.isArray(have) && have.includes(n)))
  const room = boardRoom(project, cfg, exists)
  if (room) return { room, auto: false }
  const auto = autoBoardRoom(project, cfg)
  return auto ? { room: auto, auto: true } : null
}

// An auto board is read only when no place on its way (core.js autoBoardPlaces) is a link. links = the set of places
// found to be links; anything else (null = no answer) = not proven = refused (the session lane's linkFree rule).
export function placesLinkFree(places, links) {
  if (!(links instanceof Set)) return false
  return (places || []).every((p) => !links.has(p))
}

// 루프 3등급 — the project a session wake-up belongs to, from its session's registry row: its own `project` (a label) =
// exact · else, a bot's own session (not a 하위) with a current_project = est (the main session works on many projects;
// current_project is only its latest) · else outside. launchd / crontab jobs have no session and get no grade.
export function loopGrade(entry, projectOf) {
  const name = (v) => (labelOk(v) ? label(typeof projectOf === 'function' ? projectOf(v) : v) : null)
  const own = entry ? name(entry.project) : null
  if (own) return { project: own, grade: 'exact' }
  const cur = entry && entry.role !== 'child' ? name(entry.current_project) : null
  if (cur) return { project: cur, grade: 'est' }
  return { project: null, grade: 'outside' }
}

// The session wake-ups (r2 C) with their 루프 3등급, from arguments only — index.js sessionJobs draws through it, and the web
// board (no S.crons · S.groups) hands it the registry rows + live files. entries / lives = arrays or Maps (values used).
// opts = { now, staleMs, table (the configured project table · projectLabel), me: { registryId, bot, crons } | null }:
//   me.crons (this session's own list, from memory) come first and stand for it — its own live file is not read;
//   another session's wake-ups count while it is not over (tree.js overOf — registry or live file) and its live file is
//   fresh (last_seen within staleMs) and names a bot. → [{ sessionId, bot, project, grade, next, job }] — job =
//   jobs.js jobFromSession (what buildGroups gets) · next = schedule.js nextRun (= the S.groups row's next).
// (replaces round 1's gradedLoops, which read S.groups + S.loopGrades — nothing called it, and the web has neither.)
export function sessionLoops(entries, lives, opts) {
  const o = opts || {}
  const vals = (x) => (x instanceof Map ? [...x.values()] : Array.isArray(x) ? x : [])
  const byId = new Map()
  for (const e of vals(entries)) if (e && typeof e.id === 'string') byId.set(e.id, e)
  const projectOf = (p) => projectLabel(o.table || null, p)
  const out = []
  const add = (job, id) => {
    const g = loopGrade(byId.get(id) || null, projectOf)
    out.push({ sessionId: id, bot: job.bot, project: g.project, grade: g.grade, next: job.disabled ? null : nextRun(job, o.now), job })
  }
  const me = o.me || null
  if (me && me.registryId && me.bot) for (const c of me.crons || []) add(jobFromSession(c, me.bot, me.registryId), me.registryId)
  for (const r of vals(lives)) {
    if (!r || (me && r.id === me.registryId) || !Array.isArray(r.crons) || !r.crons.length) continue
    if (overOf(byId.get(r.id) || null, r)) continue
    if (!Number.isFinite(r.last_seen) || o.now - r.last_seen > o.staleMs) continue
    if (typeof r.bot !== 'string' || !r.bot) continue
    for (const c of sessionCrons(r.crons)) add(jobFromSession(c, r.bot, r.id), r.id)
  }
  return out
}

const LIVE_BUSY = new Set(['busy', 'waiting'])
const sooner = (a, b) => (a === null ? b : b === null ? a : Math.min(a, b))
const liveN = (n) => n.sessions.busy + n.sessions.idle

// One node per project (A·B 공통 · gen.py P(name, n, busy, loops, est, next, others, block)):
//   { project, parents: [bot], sessions: { busy, idle, stale }, loops: { exact, est, next }, openBlocks, blockNames: [by],
//     blocks: [{ at, by, text }], otherBots: [bot] }
// + outside: { loops, byBot: { bot: n }, next } (wake-ups with no project) + blocked: [project] (open 막힘 > 0, node order).
// A node = a project of a 하위 not over, or of a bot's own session (its current_project — projectKeyOf, the ◈ line's
// rule), or of a board with an open 막힘 (a project whose sessions all went stale must not vanish while it is blocked), or
// of an exact/est loop. sessions = 하위 only (busy = busy·waiting · idle = idle·starting · stale apart, not live).
// parents = the bots of its 하위 (most 하위 first, then name); none → the bots of the open 막힘 writers' rows, then of its
// own sessions. otherBots = bots whose own session is on it and that are not a parent.
// rows = registry rows · lives = Map(id → live record) · boards = Map(project → { counts: { openBlocks = blocked
// sessions }, openList }) · loops = sessionLoops (its { project, grade, bot, next } are read) · opts = { nowMs, staleMs,
// projectOf, attachOf }.
export function graphData(rows, lives, boards, loops, opts) {
  const o = opts || {}
  const byId = new Map()
  for (const e of rows || []) if (e && typeof e.id === 'string') byId.set(e.id, e)
  const nodes = new Map()
  const node = (p) => {
    if (!nodes.has(p)) nodes.set(p, { project: p, kids: new Map(), mains: new Set(), sessions: { busy: 0, idle: 0, stale: 0 }, loops: { exact: 0, est: 0, next: null }, openBlocks: 0, blocks: [] })
    return nodes.get(p)
  }
  for (const e of byId.values()) {
    const live = lives ? lives.get(e.id) || null : null
    const st = stateOf(e, live, o.nowMs, o.staleMs)
    if (st === 'ended' || st === 'failed') continue
    const p = projectKeyOf(e, o.projectOf, o.attachOf)
    if (!p) continue
    const n = node(p)
    const bot = label(e.bot)
    if (e.role !== 'child') { if (bot) n.mains.add(bot); continue }
    if (LIVE_BUSY.has(st)) n.sessions.busy++
    else if (st === 'stale') n.sessions.stale++
    else n.sessions.idle++
    if (bot) n.kids.set(bot, (n.kids.get(bot) || 0) + 1)
  }
  for (const [p, b] of boards || []) {
    const k = b && b.counts && Number.isFinite(b.counts.openBlocks) ? b.counts.openBlocks : 0
    if (!label(p) || k <= 0) continue
    const n = node(p)
    n.openBlocks = k
    n.blocks = Array.isArray(b.openList) ? b.openList.map((x) => ({ at: x.at, by: x.by, text: x.text })) : []
  }
  const outside = { loops: 0, byBot: {}, next: null }
  for (const l of loops || []) {
    if (!l) continue
    const next = Number.isFinite(l.next) ? l.next : null
    if ((l.grade === 'exact' || l.grade === 'est') && label(l.project)) {
      const n = node(l.project)
      n.loops[l.grade]++
      n.loops.next = sooner(n.loops.next, next)
      continue
    }
    outside.loops++
    const bot = label(l.bot) || '-'
    outside.byBot[bot] = (outside.byBot[bot] || 0) + 1
    outside.next = sooner(outside.next, next)
  }
  const out = []
  for (const n of nodes.values()) {
    let parents = [...n.kids].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([bot]) => bot)
    if (!parents.length) parents = [...new Set(n.blocks.map((x) => label((byId.get(x.by) || {}).bot)).filter(Boolean))]
    if (!parents.length) parents = [...n.mains].sort()
    out.push({ project: n.project, parents, sessions: n.sessions, loops: n.loops, openBlocks: n.openBlocks, blockNames: [...new Set(n.blocks.map((x) => x.by))],
      blocks: n.blocks, otherBots: [...n.mains].filter((b) => !parents.includes(b)).sort() })
  }
  out.sort((a, b) => (b.openBlocks > 0) - (a.openBlocks > 0) || liveN(b) - liveN(a) || a.project.localeCompare(b.project))
  return { nodes: out, outside, blocked: out.filter((n) => n.openBlocks > 0).map((n) => n.project) }
}

// MOCKUPS 설계 메모 묶음 차례: a node sits under its first parent bot (null = none); groups = open 막힘 first → more live
// sessions → bot name (none last), so when the pane runs short of lines and cuts from the bottom the blocks stay.
// Inside a group: open 막힘 first → more live sessions → project name.
// 11-09 웹 시안 (design-NNNNNN-2 · 메인 덧붙임 2): botOf (optional · session id → its registry row's bot) — a node with a
// blocked session sits under the stem of the bot that wrote its first blocked session (n.blocks, file order) when that bot
// is one of its parents (a shared project with equal 하위 counts must not hang one bot's red line under another bot);
// otherwise, or without botOf, under parents[0] as before.
export function graphGroups(nodes, botOf) {
  const by = new Map()
  for (const n of nodes || []) {
    const parents = n.parents || []
    const first = typeof botOf === 'function' && n.openBlocks > 0 && n.blocks && n.blocks.length ? label(botOf(n.blocks[0].by)) : null
    const bot = first && parents.includes(first) ? first : parents.length ? parents[0] : null
    if (!by.has(bot)) by.set(bot, [])
    by.get(bot).push(n)
  }
  const order = (a, b) => (b.openBlocks > 0) - (a.openBlocks > 0) || liveN(b) - liveN(a) || a.project.localeCompare(b.project)
  const groups = [...by].map(([bot, projects]) => ({ bot, projects: projects.slice().sort(order) }))
  const blocked = (g) => g.projects.some((n) => n.openBlocks > 0)
  const sum = (g) => g.projects.reduce((a, n) => a + liveN(n), 0)
  return groups.sort((a, b) => blocked(b) - blocked(a) || sum(b) - sum(a) || (a.bot === null) - (b.bot === null) || String(a.bot).localeCompare(String(b.bot)))
}

// 11-09 /mh 칸 «이 세션 프로젝트 그래프만» (주인 14:53 «해당 세션에 해당하는 프로젝트 그래프만» · 봇 시안
// MOCKUPS-PANE-SESSION 설계 메모 설계 메모 · 봇 A단계): the project graph as ONE session sees it — its own and its family's share.
// family = this session (selfId) + every registry row under it by parent_id (하위 · 손자 … · the walk goes through an ended
// row to a live one under it · a seen set ends a cycle or a self-parent row).
// A node = this session's own project (projectKeyOf: attach > current_project > project · this session is never judged
// — it is drawing, /clear can leave its row «ended») + the project of a family session that is live (busy · waiting =
// busy · idle · starting = idle — stale, ended and failed are not counted) + the project of an open 막힘 a family session
// wrote (a stale 하위 that is blocked keeps its node). Per node, this session's share: own (본) · busy / idle (family
// sessions there, this one not counted) · loops.exact / loops.est (sessionLoops of family sessions on it, by grade) · mine
// (━: one of its open 막힘 is the family's). And the whole project, as graphData has it: openBlocks (■막힘 N · per
// session) · others (bots of its live sessions — 하위 and own — but this session's bot; the bot of the first open 막힘
// first) · by (that bot when the 막힘 is not the family's · else null).
// Order: blocked by the family → blocked by others → own project → more family sessions → name — the SHOWN name
// (opts.nameOf · default the key · 시안 K⑦ sorts 가 < 나 < 다) compared by code point like the mockup's generator.
// rows · lives (Map) · boards · loops (sessionLoops) · opts = graphData's (nowMs, staleMs, projectOf, attachOf).
// → { root: { id, bot, child }, nodes, blocked (nodes with 막힘), blockedIds (open-막힘 sessions on these nodes — 펼침) }
const LIVE_IDLE = new Set(['idle', 'starting'])
export function sessionGraph(rows, lives, boards, loops, selfId, opts) {
  const o = opts || {}
  const liveMap = lives instanceof Map ? lives : new Map()
  const byId = new Map()
  for (const e of rows || []) if (e && typeof e.id === 'string' && e.id && !byId.has(e.id)) byId.set(e.id, e)
  const self = typeof selfId === 'string' && selfId ? selfId : null
  const selfRow = self ? byId.get(self) || null : null
  const kids = new Map()
  for (const e of byId.values()) {
    const p = typeof e.parent_id === 'string' && e.parent_id ? e.parent_id : null
    if (!p || p === e.id) continue
    if (!kids.has(p)) kids.set(p, [])
    kids.get(p).push(e)
  }
  const family = new Set(self ? [self] : [])
  const queue = self ? [...(kids.get(self) || [])] : []
  while (queue.length) {
    const e = queue.shift()
    if (family.has(e.id)) continue
    family.add(e.id)
    queue.push(...(kids.get(e.id) || []))
  }
  const own = selfRow ? projectKeyOf(selfRow, o.projectOf, o.attachOf) : null
  const whole = new Map(graphData(rows, liveMap, boards, loops, o).nodes.map((n) => [n.project, n]))
  const share = new Map()
  const touch = (p) => {
    if (!share.has(p)) share.set(p, { busy: 0, idle: 0, exact: 0, est: 0 })
    return share.get(p)
  }
  if (own) touch(own)
  for (const id of family) {
    if (id === self) continue
    const e = byId.get(id)
    const st = stateOf(e, liveMap.get(id) || null, o.nowMs, o.staleMs)
    const busy = LIVE_BUSY.has(st)
    if (!busy && !LIVE_IDLE.has(st)) continue
    const p = projectKeyOf(e, o.projectOf, o.attachOf)
    if (!p) continue
    if (busy) touch(p).busy++
    else touch(p).idle++
  }
  for (const [p, n] of whole) if (n.blocks.some((b) => family.has(b.by))) touch(p)
  for (const l of loops || []) {
    if (!l || !family.has(l.sessionId) || !share.has(l.project)) continue
    if (l.grade === 'exact') share.get(l.project).exact++
    else if (l.grade === 'est') share.get(l.project).est++
  }
  const myBot = selfRow ? label(selfRow.bot) : null
  const botOfId = (id) => label((byId.get(id) || {}).bot)
  const nodes = [...share].map(([p, m]) => {
    const w = whole.get(p) || null
    const blocks = w ? w.blocks : []
    const mine = blocks.some((b) => family.has(b.by))
    const by = !mine && blocks.length ? botOfId(blocks[0].by) : null
    const all = w ? [...new Set([...w.parents, ...w.otherBots])].filter((b) => b && b !== myBot) : []
    const others = by ? [...all.filter((b) => b === by), ...all.filter((b) => b !== by)] : all
    return { project: p, own: p === own, busy: m.busy, idle: m.idle, loops: { exact: m.exact, est: m.est }, openBlocks: w ? w.openBlocks : 0, mine, by, others }
  })
  const rank = (n) => (n.openBlocks > 0 && n.mine ? 0 : n.openBlocks > 0 ? 1 : 2)
  const nameOf = typeof o.nameOf === 'function' ? o.nameOf : (p) => p
  const byName = (x, y) => {
    const p = String(nameOf(x.project))
    const q = String(nameOf(y.project))
    return p < q ? -1 : p > q ? 1 : 0
  }
  nodes.sort((a, b) => rank(a) - rank(b) || b.own - a.own || b.busy + b.idle - (a.busy + a.idle) || byName(a, b))
  const blockedIds = [...new Set(nodes.flatMap((n) => (whole.get(n.project) || { blocks: [] }).blocks.map((b) => b.by)))]
  return { root: { id: self, bot: myBot, child: Boolean(selfRow && selfRow.role === 'child') }, nodes, blocked: nodes.filter((n) => n.openBlocks > 0).length, blockedIds }
}

// 11-09 덧붙임 (주인 15:13: a project seemed missing from the screen — it was there, under
// its listed key): the name the screen shows for a project key. cfg = the config (MODS_HARNESS_CONFIG as parsed):
// session.project_display = { "<listed name>": "<shown name>" }, next to session.projects (one table for the terminal and
// the web board). Exact key only (callers hold the listed name — core.js projectLabel already mapped aliases) · an own key
// of the table, never an object built-in · a shown name is a label (labelOk: 1–64 chars, no line break / control char),
// trimmed · anything else — not listed, no table, a bad name, a key that is not a non-empty string — = the key as given.
// Grouping, press ids and board paths keep the key; only the drawn text changes (like ui.bot_display · display.js).
export function projectShown(key, cfg) {
  if (typeof key !== 'string' || !key) return key
  const s = cfg && typeof cfg === 'object' ? cfg.session : null
  const t = s && typeof s === 'object' ? s.project_display : null
  if (!t || typeof t !== 'object' || Array.isArray(t) || !Object.prototype.hasOwnProperty.call(t, key)) return key
  const name = t[key]
  return labelOk(name) ? name.trim() : key
}

// ── 11-09 /mh 칸 «이 세션 프로젝트 그래프» — 11-13 그래프 3번 일 10: 칸의 그리기(graphHead · graphRows · graphLegend · graphItems ·
// graphNode · G_LEGEND · graphRootName)는 fullgraph.js 로 바뀌어 내림 · 남은 것 = 이름 표 · 누름 · 칸이 닫힌 동안의 띠 한 줄(graphBand) ──

// The table the screen reads for shown names (config session.project_display) — index.js sets it once per settings load,
// like display.js setBotDisplay; the web board calls projectShown with its own config. 터미널 = the shown name alone (설계 메모 ①).
let displayCfg = null
export function setProjectDisplay(cfg) {
  displayCfg = cfg && typeof cfg === 'object' ? cfg : null
}
export function shownProject(key) {
  return projectShown(key, displayCfg)
}

// The old ◷ 예약 head's press and key r fold the graph now (시안 설계 메모) — the pane's graph head (fullgraph.js fullHead) carries it.
export const GRAPH_PRESS = 'mh-cron'
const gseg = (text, more) => ({ text, ...(more || {}) })
const gred = (text) => gseg(text, { color: 'red', bold: true })
const nameFn = (opts) => (opts && typeof opts.nameOf === 'function' ? opts.nameOf : shownProject)

// The band's line in the old «◷ 예약 N개» place, while the pane is closed (시안 설계 메모 · ⓕ): «┬ 이 세션 그래프 N곳 · ■막힘 이름
// (1곳) | ■막힘 N곳 | 막힘 없음 · ◈ 이름 …» (the unblocked ones) — pieces at « · » for text.js foldSegments (whole pieces
// off the end, « +N»). 0곳 = null (no line in the band). One blocked node's piece carries `short` «■막힘 1곳» (설계 메모 ② for the
// band · 11-09 real data: a long «■막힘 <shown name>» was folded off whole at 44 cells) — band.js folds with it when the
// name would cost the 막힘 its place (설계 메모 «막힘 조각은 짧게 고정»).
export function graphBand(g, opts) {
  const name = nameFn(opts)
  const nodes = g && Array.isArray(g.nodes) ? g.nodes : []
  if (!nodes.length) return null
  const blocked = nodes.filter((n) => n.openBlocks > 0)
  const segs = [gseg('┬ ', { color: 'lavender', bold: true }), gseg('이 세션 그래프 ' + nodes.length + '곳'), gseg(' · ')]
  segs.push(blocked.length === 1 ? { ...gred('■막힘 ' + name(blocked[0].project)), short: '■막힘 1곳' } : blocked.length ? gred('■막힘 ' + blocked.length + '곳') : gseg('막힘 없음', { color: 'sub' }))
  for (const n of nodes) if (!(n.openBlocks > 0)) segs.push(gseg(' · '), gseg('◈ ', { color: 'lavender' }), gseg(name(n.project), { color: 'lavender' }))
  return segs
}
