// lane: session · 11-01 (내부 작업 기록 · 주인 11-01 14:02 DM «봇들을 일정 주기마다 새로 키는 걸
// 시스템화(하위 세션 포함) · Slackmod 수정사항으로» · bot-NNNNNN): a bot's own session starts itself over — a NEW conversation
// in the same pane — when it is due AND at rest. Pure rules here; index.js does the reads and the one tmux call, and
// fresh-restart.sh (run by the tmux server, so it outlives this process) does the steps the 11-01 13:43 restart took by
// hand (relaunch1.sh A: /exit → the checked pid alone TERM'd if it stays → the empty zsh HUP'd → the pane's own start
// command run again = a new session id, since every launcher makes one).
//
// Due (any one): (가) older than max_age_h · (나) context fill ≥ context_pct, or an automatic compaction happened in this
// session · (다) this process's resident memory ≥ rss_mb. A figure that could not be read never makes it due.
// Rest (all): no turn running · no subagent running · the last turn ended quiet_min ago (drain: 2 min) · none of its
// children busy (live record) · nobody typed at a screen showing it within viewer_idle_s.
// Drain (ⓒ): due for drain_after_min without one rest → one plugin prompt asks it to take no new work and leave a
// hand-off note; from then the quiet wait is DRAIN_QUIET_MIN.
// Order between bots (≥ gap_s): one lock folder in state_dir, taken before the restart and given back by the helper
// gap_s after it finished; a lock older than LOCK_STALE_MS is a dead holder's.

export const FRESH_DEFAULTS = Object.freeze({
  on: false,              // the card turns it on (local config) — off in code
  max_age_h: 24,
  context_pct: 70,
  rss_mb: 1500,
  quiet_min: 10,
  drain_after_min: 120,
  gap_s: 30,
  viewer_idle_s: 600,
  exit_wait_s: 30,
  marker_fresh_min: 15,   // a marker older than this at the new session's start is not ours to read
  mode: {},               // { "<bot>": "respawn" | "loop" } — loop = the pane's own start loop runs it again (bot)
  // 11-07 (주인 DM 07:19 «하위 세션 포함해서 재시작 한 번씩 · 당장 돌아가고 있지 않다면»): a 하위 that is due (max_age_h)
  // and at rest is started over by its PARENT — hand-off note asked → close → the same thread and task spawned again.
  // true / "respawn" = that · "notice" = r1 (one line to the parent, nothing done) · false = nothing
  children: 'respawn',
  child_note_wait_min: 30, // no note this long after the ask (and the child quiet) → started over anyway, pointed at its record
  // 11-13 (내부 작업 기록): the bots whose own session is told (one plugin prompt) when ANOTHER
  // bot's restart runs late or FAILs — the helper leaves <state_dir>/fresh/notice.d/*.txt; [] = nobody (the files stay)
  notify: [],
})
export const DRAIN_QUIET_MIN = 2
export const LOCK_STALE_MS = 10 * 60 * 1000
const MODES = new Set(['respawn', 'loop'])

const num = (v, d, lo) => (v != null && v !== '' && Number.isFinite(Number(v)) && Number(v) >= lo ? Number(v) : d)
export function freshConfig(raw) {
  const f = raw && typeof raw === 'object' && raw.session && typeof raw.session === 'object' && raw.session.fresh && typeof raw.session.fresh === 'object' ? raw.session.fresh : {}
  const c = { ...FRESH_DEFAULTS }
  c.on = f.on === true
  for (const k of ['max_age_h', 'context_pct', 'rss_mb', 'quiet_min', 'drain_after_min', 'gap_s', 'viewer_idle_s', 'exit_wait_s', 'marker_fresh_min', 'child_note_wait_min']) c[k] = num(f[k], FRESH_DEFAULTS[k], 0)
  c.mode = {}
  if (f.mode && typeof f.mode === 'object') for (const [b, m] of Object.entries(f.mode)) if (MODES.has(m)) c.mode[b] = m
  // r4 Q4 (bot r3 ③): context_argv is gone — the key is never read into the config, whatever it holds; only THAT it
  // is there is kept (one fixed status line at the start · no value copied)
  c.argv_ignored = Object.prototype.hasOwnProperty.call(f, 'context_argv')
  // 11-07: true (every live config written 11-01~11-04 says true) and "respawn" = the parent starts it over · "notice" = r1 ·
  // false = off · anything else = the default
  c.children = f.children === false ? false : f.children === 'notice' ? 'notice' : 'respawn'
  c.notify = Array.isArray(f.notify) ? f.notify.filter((b) => typeof b === 'string' && NOTIFY_BOT.test(b)).slice(0, 8) : []
  return c
}

// ── 11-13 새로 켜기 늦음·실패 알림 (lib/fresh-restart.sh note · 내부 작업 기록) ──
// The helper is a shell job of the tmux server: it can only leave a file. One per event in <state_dir>/fresh/notice.d,
// named <epoch s>-<pane number>-<helper pid>-<late|fail|ok>.txt, holding at/kind/why/pane/pid lines. A file is no
// authority (another process of the same user can write one): nothing free-form is read — the name and the lines must agree
// and match these shapes, and the words told are built here.
const NOTIFY_BOT = /^[A-Za-z0-9_-]{1,40}$/
export const NOTICE_NAME = /^(\d{9,11})-(\d{1,7})-(\d{1,8})-(late|fail|ok)\.txt$/
export const NOTICE_MAX_AGE_MS = 24 * 3600000
export const NOTICE_TELL_MAX = 3
const NOTICE_WHY = new Set(['term', 'ready', 'lock', 'start', 'late'])
export function parseNotice(name, text) {
  const m = NOTICE_NAME.exec(String(name || ''))
  if (!m) return null
  const kv = {}
  for (const ln of String(text || '').split('\n').slice(0, 12)) { const i = ln.indexOf('='); if (i > 0) kv[ln.slice(0, i)] = ln.slice(i + 1) }
  if (kv.kind !== m[4] || kv.pane !== `%${m[2]}` || kv.at !== m[1] || !/^\d{1,8}$/.test(kv.pid || '') || !NOTICE_WHY.has(kv.why)) return null
  return { name: m[0], at: Number(m[1]) * 1000, kind: m[4], why: kv.why, pane: kv.pane, pid: Number(kv.pid), run: `${m[2]}-${m[3]}` }
}
// which of the notices this session tells itself now · told = { file name: ms } it already dealt with
//   tell: a FAIL · a LATE not yet resolved · the OK that closes a LATE this session was told of
//   mark (dealt with, nothing said): older than a day · about this session's own pane (whoever reads this is up) · a LATE
//     whose OK is already there · an OK for a LATE never told here
// At most NOTICE_TELL_MAX a minute (the rest wait for the next one).
export function noticePlan(notices, told, o) {
  const t = told && typeof told === 'object' ? told : {}
  const all = (Array.isArray(notices) ? notices : []).filter((n) => n && typeof n.name === 'string').sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  const okRuns = new Set(all.filter((n) => n.kind === 'ok').map((n) => n.run))
  const toldLate = new Set(all.filter((n) => n.kind === 'late' && t[n.name] && t[n.name].said === true).map((n) => n.run))
  const tell = []; const mark = []
  for (const n of all) {
    if (t[n.name]) continue
    if (!(o.nowMs - n.at >= 0 && o.nowMs - n.at <= NOTICE_MAX_AGE_MS) || n.pane === o.ownPane) { mark.push(n.name); continue }
    if (n.kind === 'late' && okRuns.has(n.run)) { mark.push(n.name); continue }
    if (n.kind === 'ok' && !toldLate.has(n.run)) { mark.push(n.name); continue }
    if (tell.length < NOTICE_TELL_MAX) tell.push(n)
  }
  return { tell, mark }
}
// the bot a notice is about: the restart marker (state_dir/fresh/<id>.json or its .used copy) naming that pane and pid
export function noticeWho(n, markers) {
  for (const m of Array.isArray(markers) ? markers : []) {
    if (m && typeof m === 'object' && m.pane === n.pane && Number(m.pid) === n.pid) {
      const b = typeof m.bot === 'string' && NOTIFY_BOT.test(m.bot) ? m.bot : typeof m.id === 'string' && NOTIFY_BOT.test(m.id) ? m.id : null
      if (b) return b
    }
  }
  return null
}
const NOTICE_WHY_KO = { term: '끄기 신호(TERM)를 보냈는데도 프로세스가 끝나지 않음', ready: '다시 띄운 뒤 준비 화면이 보이지 않음', lock: '늦게 끝났는데 새로 켜기 자물쇠를 못 잡음', start: '칸이 다시 뜨지 않았거나 프로그램이 올라오지 않음', late: '늦게 끝남' }
export function noticeText(n, who, logPath) {
  const at = `칸 ${n.pane}${who ? `(${who})` : ''}`
  const log = `기록 = ${logPath} 의 «fresh ${n.pane}» 줄`
  if (n.kind === 'fail') return `[fresh] 새로 켜기 실패 — ${at} · ${NOTICE_WHY_KO[n.why]}. 그 봇이 꺼져 있을 수 있습니다: 그 칸을 확인하고, 꺼져 있으면 그 봇의 표준 켜기 함수로 켜 주세요(강제 종료는 하지 않았음). ${log}`
  if (n.kind === 'late') return n.why === 'ready'
    ? `[fresh] 새로 켜기 늦어짐 — ${at} · ${NOTICE_WHY_KO.ready}(확인 화면 Enter 는 한 번 보냄). 도우미가 키 입력 없이 더 지켜보는 중 — 그 칸 화면을 한 번 봐 주세요. 준비 화면이 뜨면 «늦게 됨» 글이, 끝내 안 뜨면 «실패» 글이 한 번 더 옵니다. ${log}`
    : `[fresh] 새로 켜기 늦어짐 — ${at} · ${NOTICE_WHY_KO.term}. 도우미가 강제 종료 없이 계속 지켜보다, 끝나면 스스로 다시 켭니다 — 지금 손댈 것 없음. 끝내 안 끝나면 «실패» 글이 한 번 더 옵니다. ${log}`
  return `[fresh] 앞서 알린 ${at} 새로 켜기 = 늦게 됨(다시 켜져 준비 화면 확인). 할 일 없음. ${log}`
}

// m = { ageMs, contextPct, compacted, rssMb } — each may be null/undefined (unread) → { due, reasons: ['켠 지 25시간', …] }
export function freshDue(m, c) {
  const reasons = []
  if (c.max_age_h > 0 && Number.isFinite(m.ageMs) && m.ageMs >= c.max_age_h * 3600000) reasons.push(`켠 지 ${Math.floor(m.ageMs / 3600000)}시간`)
  if (c.context_pct > 0 && Number.isFinite(m.contextPct) && m.contextPct >= c.context_pct) reasons.push(`문맥 ${Math.round(m.contextPct)}%`)
  if (m.compacted === true) reasons.push('자동 요약 한 번 지남')
  if (c.rss_mb > 0 && Number.isFinite(m.rssMb) && m.rssMb >= c.rss_mb) reasons.push(`메모리 ${Math.round(m.rssMb)}MB`)
  return { due: reasons.length > 0, reasons }
}

// s = { turnBusy, agentsRunning, lastTurnEndMs, nowMs, childBusy, viewerActiveS, drained } → { rest, why }
// Anything unread = not at rest (never restart on no evidence).
export function restVerdict(s, c) {
  if (s.turnBusy !== false) return { rest: false, why: s.turnBusy ? 'turn running' : 'turn state unread' }
  if (s.agentsRunning !== 0) return { rest: false, why: s.agentsRunning == null ? 'subagents unread' : `${s.agentsRunning} subagent(s) running` }
  if (s.childBusy == null) return { rest: false, why: 'children unread' }
  if (s.childBusy > 0) return { rest: false, why: `${s.childBusy} child(ren) busy` }
  const quiet = (s.drained ? DRAIN_QUIET_MIN : c.quiet_min) * 60000
  if (!Number.isFinite(s.lastTurnEndMs)) return { rest: false, why: 'no turn end seen yet' }
  if (s.nowMs - s.lastTurnEndMs < quiet) return { rest: false, why: 'quiet wait' }
  if (s.viewerActiveS == null) return { rest: false, why: 'screen unread' }
  if (s.viewerActiveS < c.viewer_idle_s) return { rest: false, why: 'someone at the screen' }
  return { rest: true, why: 'rest' }
}
// 11-19 F-19 (rest.log why_all · 내부 작업 기록): EVERY condition of restVerdict that holds the rest
// back, in restVerdict's order and words — empty = at rest · [0] = restVerdict's why (restlog-allreasons-1119.test.mjs keeps
// the two in step). restVerdict itself is untouched. «no turn end seen yet» is listed only once the turn is idle: while the
// turn runs (or is unread) there is no end to measure the quiet from — that is the turn, already listed first.
export function restReasons(s, c) {
  const out = []
  if (s.turnBusy !== false) out.push(s.turnBusy ? 'turn running' : 'turn state unread')
  if (s.agentsRunning !== 0) out.push(s.agentsRunning == null ? 'subagents unread' : `${s.agentsRunning} subagent(s) running`)
  if (s.childBusy == null) out.push('children unread')
  else if (s.childBusy > 0) out.push(`${s.childBusy} child(ren) busy`)
  const quiet = (s.drained ? DRAIN_QUIET_MIN : c.quiet_min) * 60000
  if (!Number.isFinite(s.lastTurnEndMs)) { if (s.turnBusy === false) out.push('no turn end seen yet') }
  else if (s.nowMs - s.lastTurnEndMs < quiet) out.push('quiet wait')
  if (s.viewerActiveS == null) out.push('screen unread')
  else if (s.viewerActiveS < c.viewer_idle_s) out.push('someone at the screen')
  return out
}

// due since dueSinceMs with no rest → drain once
export function drainDue(dueSinceMs, nowMs, drained, c) {
  return !drained && c.drain_after_min > 0 && Number.isFinite(dueSinceMs) && nowMs - dueSinceMs >= c.drain_after_min * 60000
}
export const DRAIN_TEXT = '[fresh] 새로 켜기 차례입니다 — 지금 하는 일을 마치면 새 일은 받지 말고, 이어 할 것을 인계 메모(결과·대장)에 적은 뒤 쉬어 주세요. 쉬면 새 대화로 다시 켜지고 첫 턴에 열린 일 목록이 들어옵니다.'

// the lock folder's mtime → free · stale (a dead holder's: ours to take) · held
export function lockState(lockMtimeMs, nowMs) {
  if (!Number.isFinite(lockMtimeMs)) return 'free'
  return nowMs - lockMtimeMs > LOCK_STALE_MS ? 'stale' : 'held'
}

// how the helper starts the bot again: the config's mode, else from the pane's own start command — a launcher or a shell
// wrapper (… exec zsh) = respawn; empty or a bare shell = no restart (never guessed)
export function restartMode(bot, paneStart, c) {
  if (c.mode[bot]) return c.mode[bot]
  const s = String(paneStart || '').trim()
  if (!s || /^-?(zsh|bash|sh)$/.test(s)) return null
  return 'respawn'
}

// the marker the old session leaves for the new one
export function markerOf(p) {
  return { at: p.at, bot: p.bot, id: p.id, old_uuid: p.uuid, reasons: p.reasons, pane: p.pane, pid: p.pid }
}
// at the new session's start: is this marker ours to act on? prevUuid = the session this one follows (its registry row's
// session_uuid before this start overwrote it): a marker another session left (a refused/failed helper) is not this restart's
export function markerOk(m, uuidNow, nowMs, c, prevUuid) {
  return Boolean(m && typeof m === 'object' && Number.isFinite(m.at) && nowMs - m.at >= 0 && nowMs - m.at <= c.marker_fresh_min * 60000 &&
    typeof m.old_uuid === 'string' && m.old_uuid !== uuidNow && m.old_uuid === prevUuid)
}
// r4 D2 (bot r4 design review Q2 · 봇 11-02 K1): a restarted session gets NO plugin turn — the marker another
// process could have written grants nothing but this fixed status line (UI only, never model input) with one count.
export const ARGV_IGNORED = 'fresh: session.fresh.context_argv 는 r4 에서 없앤 칸이라 무시합니다'
export function restartStatusText(nCrons) {
  const n = Number.isSafeInteger(nCrons) && nCrons >= 0 ? nCrons : 0
  return `fresh: 새 대화로 다시 켜짐 · 첫 인계 턴 없음 · 옛 프로세스의 예약 ${n}개는 함께 사라짐(필요한 것은 다시 걸기)`
}
// a persistent 하위 that is due and at rest: one line to its parent (it cannot start itself over — one-shot secret env, contract)
export function childFreshNotice(shown, reasons, resultPath) {
  return `[child ${shown}] 새로 켜기 차례(${reasons.join(' · ')}) · 지금 쉼 — 상주 하위는 스스로 다시 켜지 못해요: 인계 메모를 결과 파일(${resultPath || '-'})에 받은 뒤 close_child 하고 같은 스레드로 다시 spawn_child 하면 새 대화로 이어집니다.`
}

// ── 11-07 하위 새로 켜기 (주인 DM 07:19 «하위 세션 포함해서 재시작 한 번씩 진행하도록 · 당장 돌아가고 있지 않다면»).
// A 하위 cannot start itself over (one-shot secret env · preset session id · contract), so its PARENT does it, one step per
// sweep minute: ask → (the child writes its hand-off note and rests) → restart = close it (and its own idle 하위) → spawn the
// same thread and the same task again with the note's path. «Running» = anything but the live record's idle (busy · waiting
// on a person's answer · unread) — such a child, or one whose own 하위 is running, is never touched.
// st = this child's round on disk ({ phase: 'asked', at } · anything else, e.g. the r1 notice's number = no round).
// 'stopped' (review B2): a start-over that could not go ahead was told to the parent once — never asked or told again for
// this child id (a new id = a new child)
export function childRound(st) {
  if (st && typeof st === 'object' && (st.phase === 'asked' || st.phase === 'stopped') && Number.isFinite(st.at)) return { phase: st.phase, at: st.at }
  return { phase: null }
}
// r2 (부모 08:3x 가름 «백그라운드 일 보호»): «idle» alone is not a rest — a 하위 whose turn ended while its own subagents work
// (the live record's `agents`, the same three words as the ui lane's WORKING · ui/lib/agents.js:55 — 주인 10-25 «서브에이전트가
// 돌고 있어도 해당 세션은 돌고 있는 것») or a background shell job still runs under its claude (bg = how many Bash-tool shells
// «…/.claude/shell-snapshots/snapshot-…» its claude pid has · null = unread = not a rest · undefined = not looked at)
export const AGENT_WORKING = Object.freeze(['pending', 'running', 'waiting'])
export const agentsWorkingIn = (lv) => Array.isArray(lv && lv.agents) && lv.agents.some((a) => a && !a.teammate && AGENT_WORKING.includes(a.status))
// 11-08 (봇 제보 · 봇): the end rules' close (① report · ② idle — core childEndVerdict) waits the same way while the
// child still works: its own subagents (live `agents`) or a Bash-tool shell under its claude (bg > 0). bot-NNNNNN-3 was
// closed «auto-after-report» 13.5 min into a background mutation run (its turn had ended «waiting for lanes»; the job's
// output then read «[killed]»). bg null (no window · pane not claude · pgrep error) does NOT hold — a child with no window
// has nothing left to protect, and holding on «unread» would leave a dead row running forever (the old behaviour stays).
// Bounds (verifier 11-08 r1): the subagent signal counts only from a fresh live record (its own id · last beat within
// HOLD_LIVE_FRESH_MS — a stuck ui lane would freeze «running»), and no hold outlasts maxHoldMs past the rule's deadline
// (a dev server / `tail -f` shell never ends — before this fix such a child was closed, so it is closed again then).
// → null = close as decided · a short reason = not this minute. bg undefined = not read yet (the caller reads it only when
// nothing else holds — endCloseNeedsBg).
export const HOLD_LIVE_FRESH_MS = 3 * 60000
// no deadline or no positive cap = no hold (verifier r1: an unbounded hold must not be reachable from another caller)
const holdable = (v, nowMs, maxHoldMs) => Boolean(v && v.action === 'close' && (v.rule === 'report' || v.rule === 'idle') &&
  Number.isFinite(v.deadline) && maxHoldMs > 0 && nowMs - v.deadline < maxHoldMs)
const freshAgents = (lv, id, nowMs) => Boolean(lv && lv.id === id && Number.isFinite(lv.last_seen) && nowMs - lv.last_seen <= HOLD_LIVE_FRESH_MS && agentsWorkingIn(lv))
export function endCloseHold(verdict, live, bg, id, nowMs, maxHoldMs) {
  if (!holdable(verdict, nowMs, maxHoldMs)) return null
  if (freshAgents(live, id, nowMs)) return 'subagents working'
  if (bg > 0) return `${bg} background shell(s)`
  return null
}
// the shell count is worth three process calls only for a close that could still be held and nothing else holds yet
export const endCloseNeedsBg = (verdict, live, id, nowMs, maxHoldMs) => holdable(verdict, nowMs, maxHoldMs) && !freshAgents(live, id, nowMs)
export const endHoldLine = (shown, reason, mins) =>
  `[child ${shown}] its end rule says close, but it still works (${reason}) — left open; closed once that ends, at the latest in ${mins} min.`
const idleOf = (lv, id, bg) => Boolean(lv && lv.id === id && lv.activity === 'idle' && Number.isFinite(lv.since) && !agentsWorkingIn(lv) && bg !== null && !(bg > 0))
// k = { row, live, nowMs, state, kids: [{ row, live, bg }] (its own open 하위), noteMs (the note file's mtime or null), bg,
//       activeMs (the latest activity the end rules see: its transcript's mtime — review F5: often later than live.since) }
// → { act: 'none' | 'notice' | 'ask' | 'restart' | 'abort', why, reasons?, note? }
export function childFreshStep(k, c) {
  const none = (why) => ({ act: 'none', why })
  if (!c || !c.on || c.children === false) return none('off')
  const row = k.row || {}
  if (row.handoff && typeof row.handoff === 'object') return none('handed-off thread (its own end rule)')
  // review F5: a non-standing 하위 that already reported is the end rule's (auto-after-report) — never started over
  if (row.persistent !== true && row.last_report_at) return none('reported (its end rule closes it)')
  const started = Date.parse(row.started_at)
  const d = freshDue({ ageMs: Number.isFinite(started) ? k.nowMs - started : null }, c)
  if (!d.due) return none('not due')
  const lv = k.live
  if (!lv || lv.id !== row.id || typeof lv.activity !== 'string') return none('child unread')
  const st = childRound(k.state)
  if (st.phase === 'stopped') return none('stopped (told the parent once)')
  const quiet = c.quiet_min * 60000
  if (c.children === 'notice') {
    const noticed = k.state !== undefined && k.state !== null
    return !noticed && idleOf(lv, row.id, k.bg) && k.nowMs - lv.since >= quiet ? { act: 'notice', why: 'notice', reasons: d.reasons } : none('notice mode')
  }
  for (const x of k.kids || []) {
    const id = x && x.row && x.row.id
    if (!idleOf(x.live, id, x.bg)) return none(`own 하위 ${id || '?'} running or unread`)
    if (k.nowMs - x.live.since < quiet) return none(`own 하위 ${id} quiet wait`)
  }
  if (st.phase === null) {
    if (!idleOf(lv, row.id, k.bg)) return none('running')
    const last = Math.max(lv.since, Number.isFinite(k.activeMs) ? k.activeMs : -Infinity)
    if (k.nowMs - last < quiet) return none('quiet wait')
    return { act: 'ask', why: 'due and at rest', reasons: d.reasons }
  }
  // asked: the child is expected to take one turn (the note) and rest again
  const wait = c.child_note_wait_min * 60000
  if (!idleOf(lv, row.id, k.bg)) return k.nowMs - st.at > 2 * wait ? { act: 'abort', why: 'kept running long after the ask' } : none('running (note turn?)')
  const note = Number.isFinite(k.noteMs) && k.noteMs >= st.at
  if (note && lv.since >= st.at && k.nowMs - lv.since >= DRAIN_QUIET_MIN * 60000) return { act: 'restart', why: 'note written, at rest', reasons: d.reasons, note: true }
  if (!note && k.nowMs - st.at >= wait && k.nowMs - lv.since >= quiet) return { act: 'restart', why: 'no note after the wait, at rest', reasons: d.reasons, note: false }
  return none('waiting for the note')
}
export function childNoteAsk(notePath) {
  return `[fresh] 하루가 지나 이 하위는 곧 새 대화로 다시 켜집니다(쉬는 동안 부모가 자동으로 · 주인 11-07). 하던 일이 끝났으면 새 일은 받지 말고, 이어 받을 세션을 위한 인계 메모를 ${notePath} 에 써 주세요 — 지금까지 한 것 · 남은 일 · 열린 하위와 그 결과 파일 · 먼저 읽을 파일. 쓰고 나면 쉬면 됩니다(report_to_parent 는 부르지 마세요: 같은 스레드·같은 과제로 새 하위가 이어 받습니다).`
}
export const RESPAWN_TAG = '\n\n[이어 하기 · fresh]'
// the task the new 하위 gets: the original task FIRST (the registry/board preview = its first 200 characters), then the
// hand-off pointers. A task that already carries a hand-off tail (a second start-over) keeps only its original part.
export function respawnTask(origTask, p) {
  const base = String(origTask || '').split(RESPAWN_TAG)[0].trimEnd()
  const kids = (p.kids || []).map((x) => `${x.id}(${String(x.task || '').replace(/\s+/g, ' ').slice(0, 60)} · 결과 ${x.result || '-'})`)
  return `${base}${RESPAWN_TAG} 이 과제는 하위 ${p.oldShown} 가 하던 일이다 — ${(p.reasons || []).join(' · ')}라 쉬는 사이 부모가 새 대화로 다시 열었다(주인 11-07 «하위 세션 포함 재시작»). ` +
    `먼저 읽을 것: ${p.note ? `인계 메모 ${p.notePath}` : `인계 메모 없음(요청 뒤 ${p.waitMin}분) → 옛 결과 파일과 옛 대화 기록 끝부분`} · 옛 결과 파일 ${p.resultPath || '-'} · 옛 대화 기록 session ${p.oldUuid || '-'}` +
    `${kids.length ? ` · 함께 닫힌 그 하위: ${kids.join(' / ')} — 이어 할 일이면 spawn_child 로 다시 연다` : ''}. 옛 하위가 이미 report_to_parent 를 했다면 결과 파일을 이어 쓰고 끝에 한 번 더 보고한다.`
}
// the original task out of a child's contract file (core contractText: «Task: …» up to the blank line before «Rules:»)
// review F6: the task may itself hold «\n\nRules:\n» — the contract's own block is the LAST one with its fixed first rule
export function contractTask(text) {
  const t = String(text || '')
  const a = t.indexOf('\nTask: ')
  const b = t.lastIndexOf('\n\nRules:\n- Stay on this one thread')
  if (a < 0 || b < a) return null
  const task = t.slice(a + 7, b)
  return task.trim() ? task : null
}
// kids = [{ id, persistent }] closed with it (review F7: named, a standing one marked — the new 하위 is told to reopen what it needs)
export function childRestartLine(oldShown, newId, note, kids) {
  const k = (kids || []).map((x) => `${x.id}${x.persistent ? '(상주)' : ''}`)
  return `[child ${oldShown}] 새로 켜기: 하루가 지나 쉬는 사이 닫고 같은 스레드·같은 과제로 다시 열었습니다 → ${newId} (인계 메모 ${note ? '있음' : '없음'}${k.length ? ` · 함께 닫은 그 하위: ${k.join(', ')} — 새 하위 과제에 이름·결과 파일이 들어 있고, 다시 열지는 새 하위가 정함` : ''}) · 열기 명령까지 성공 — 켜졌는지는 list_children 으로 확인`
}
// r2 FIX-2: one of its own 하위 did not close (its window lives on the same thread) — the new 하위 is NOT opened (as F4)
export function kidCloseTrouble(results) {
  return (results || []).filter((r) => r && (r.why || r.err || !r.killed)).map((r) => `${r.id}: ${r.why || r.err || `창 안 닫힘(${r.stderr || 'tmux'})`}`)
}
export function childRestartFailLine(oldShown, why, spawnLine) {
  return `[child ${oldShown}] 새로 켜기 실패: ${why} — 옛 하위는 닫혔습니다. 같은 일을 이으려면 이렇게 다시 여세요: ${spawnLine}`
}

// «<pid> <ppid> <rss KB> <lstart…>» of the engine process (the parent of the sh this lane runs) → { pid, rssMb, lstart } or null
export function parseSelf(out) {
  const m = String(out || '').trim().match(/^(\d+)\s+(\d+)\s+(.+?)\s*$/)
  return m ? { pid: Number(m[1]), rssMb: Number(m[2]) / 1024, lstart: m[3].trim() } : null
}
// list-clients «<client session>\t<its group>\t<activity>» lines · the pane's «<session>\t<group>» → the activity lines of the
// clients that show this pane's session: the same session, or a session in the same (non-empty) group — the ui lane's
// view sessions share the bot session's group
export function viewerActivityOf(clientsOut, placeOut) {
  const [name, group] = String(placeOut || '').trim().split('\t')
  if (!name) return ''
  const out = []
  for (const l of String(clientsOut || '').split('\n')) {
    const [s, g, a] = l.split('\t')
    if (!s || a === undefined) continue
    if (s === name || (group && g === group)) out.push(a.trim())
  }
  return out.join('\n')
}
// the newest keyboard/focus activity (unix s) among the clients showing this session → seconds since, or null
export function viewerIdleS(clientActivityOut, nowS) {
  const t = String(clientActivityOut || '').split('\n').map((x) => Number(x.trim())).filter((v) => Number.isFinite(v) && v > 0)
  if (!t.length) return Number.POSITIVE_INFINITY      // no client attached = nobody at a screen
  return Math.max(0, nowS - Math.max(...t))
}
