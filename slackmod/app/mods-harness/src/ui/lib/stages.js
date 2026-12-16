// stages.js — 회의방 01 «의존 그래프»(mermaid) → 단계 목록 · 방 닫힘 판정 · 방 제목 (11-13 계획 «프로젝트 전체 그래프 3번» 일 1)
// 순수 함수만(파일·망 손 0) · 다른 모듈을 부르지 않는다 — 칸(index.js)과 웹 현황판 어디서나 부를 수 있게.
// 해석 규칙 = 웹 현황판 tools/web-board/jobs.mjs 의 parseRoomSpec(EMO · NODE · EDGE · SCRUB · pyStrip · LINE_MAX) · closedOf ·
// outcomeClosed · shortTitle · autoTitle · pickRooms 를 글자 그대로 옮긴 것(11-17 에 도는 웹 판 0ee71293f798 기준 · 규칙은 안 고침 —
// 봇 가름 7 «판정은 한 곳 · 웹 규칙 그대로»). 웹 짝 화면 때 웹 쪽이 이 파일을 부르는 얇은 겉이 된다(계획 «웹 짝» ㉠).

export function shortShown(row, width, typeCount) {
  if (!row || typeof width !== 'function') return null
  const short = row.short_name
  if (typeof short === 'string' && short.trim() && width(short) <= 6) return short
  const type = row.type
  return typeof type === 'string' && type.trim() && typeCount === 1 && width(type) <= 6 ? type : null
}

export const ROOM_RX = /^(\d{4})-(\d{2})-(\d{2})-[A-Za-z0-9가-힣._-]+$/
export function pickRooms(names, nowMs, days = 31, max = 40) {
  const kst = new Date(nowMs + 9 * 3600e3)
  const cutMs = Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate()) - days * 86400e3
  const ok = names.filter((n) => { const m = ROOM_RX.exec(n); return m && Date.UTC(+m[1], +m[2] - 1, +m[3]) >= cutMs }).sort()
  return ok.slice(Math.max(0, ok.length - max))
}
export function roomProjectId(context) {
  const lines = String(context || '').replace(/\r\n/g, '\n').split('\n')
  if (lines[0] !== '---') return null
  const end = lines.indexOf('---', 1)
  if (end < 0) return null
  for (const line of lines.slice(1, end)) {
    const m = /^project_id:\s*(\S+)\s*$/.exec(line)
    if (m) return m[1]
  }
  return null
}
export function graphMarkMs(spec) {
  const m = /<!--\s*graph-updated:\s*(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})\b[^>]*-->/.exec(String(spec || ''))
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 9, +m[5]) : null
}
export function currentRoom(cands) {
  const list = (cands || []).slice().sort((a, b) =>
    Number(a.closed) - Number(b.closed) || Number(b.pinned) - Number(a.pinned) ||
    (b.markMs || 0) - (a.markMs || 0) || String(b.room).localeCompare(String(a.room)))
  return list.length ? { room: list[0].room, others: list.slice(1).filter((x) => !x.closed) } : null
}

// Board timestamps have no date; compare their HH:MM:SS strings and break ties by path.
const boardStages = (b) => b && Array.isArray(b.stages) ? b.stages : []
const boardLatest = (b) => boardStages(b).reduce((a, s) => String(s.at || '') > a ? String(s.at || '') : a, '')
export function pickStageBoard(boards, win, self) {
  const list = Array.isArray(boards) ? boards : []
  const owner = win === 'child' ? self && self.parent_id : self && self.id
  const own = list.find((b) => b && b.parentId === owner)
  if (own || win === 'child') return own || null
  return list.filter((b) => boardStages(b).length).slice().sort((a, b) =>
    boardLatest(b).localeCompare(boardLatest(a)) || String(b.path || '').localeCompare(String(a.path || '')))[0] || null
}
export function boardStageOf(boards, id) {
  const matches = (Array.isArray(boards) ? boards : []).flatMap((b) =>
    boardStages(b).filter((s) => s.owner === id).map((s) => ({ s, path: b.path || '' })))
  matches.sort((a, b) => String(b.s.at || '').localeCompare(String(a.s.at || '')) || String(b.path).localeCompare(String(a.path)))
  if (!matches.length) return null
  const { status, text, start, end } = matches[0].s
  return { status, text, start, end }
}

// ── 01-spec 의존 그래프 → 단계 (jobs.mjs 13~60 그대로) ──
// Python re 의 \w·\b 는 유니코드(한글도 낱말 글자)라 JS 에선 \p{L}\p{N}_ 로 맞춤
const W = '[\\p{L}\\p{N}_]'
const B0 = `(?:(?<=${W})(?!${W})|(?<!${W})(?=${W}))`, B1 = B0
const EMO = [['🔴', 'placeholder'], ['✅', 'done'], ['🔄', 'doing'], ['⏳', 'waiting'], ['❌', 'blocked'], ['❓', 'owner'], ['🏁', 'goal'], ['⚠️', 'warn'], ['⚠', 'warn']]
const NODE = /([A-Za-z0-9_]+)\s*(?:\[\s*"([^"]*)"\s*\]|\(\s*"([^"]*)"\s*\)|\{\s*"([^"]*)"\s*\})/g
const EDGE = /([A-Za-z0-9_]+)(?:\s*\[[^\]]*\]|\s*\([^)]*\)|\s*\{[^}]*\})?\s*-+>\s*(?:\|[^|]*\|\s*)?([A-Za-z0-9_]+)/g
// 볼트 안 좌표 흔적(파일명·하위 번호·메시지 번호·해시)은 화면에 안 보이게 지움
const SCRUB = [
  new RegExp(`${B0}[\\p{L}\\p{N}_.-]+\\.(md|html|json|py|mjs|png)${B1}`, 'gu'),
  /하위\s*[a-z]*-?\p{Nd}{5,}(-\p{Nd}+)?/gu,
  new RegExp(`${B0}1\\p{Nd}{9}(\\.\\p{Nd}+)?${B1}`, 'gu'),
  new RegExp(`${B0}[0-9a-f]{7,40}${B1}`, 'gu'),
]
const PY_WS = '\\s\\x1c-\\x1f\\x85'
const pyStrip = (t) => t.replace(new RegExp(`^[${PY_WS}]+|[${PY_WS}]+$`, 'gu'), '')
export const LINE_MAX = 4000
const PY_LINES = /\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]/
function status(label) {
  for (const [e, s] of EMO) if (label.startsWith(e)) return [s, pyStrip(label.slice(e.length))]
  return ['unknown', label]
}
function scrub(t) {
  for (const r of SCRUB) t = t.replace(r, '')
  t = t.replace(/\(\s*[·,]?\s*\)/gu, '').replace(/\s{2,}/gu, ' ')
  return t.replace(/^[ ·]+|[ ·]+$/g, '')
}
// text = 01-spec.md 전문 → { title, nodes: [{ id, status, label }], edges: [[from, to]] } | null («의존 그래프» 없음 · 울타리 안 닫힘)
export function parseStages(text) {
  const s = String(text || '').replace(/\r\n?/g, '\n')
  const i = s.indexOf('의존 그래프')
  if (i < 0) return null
  const m = /```mermaid\s*\n([\s\S]*?)```/.exec(s.slice(i))
  if (!m) return null
  const nodes = new Map(), edges = []
  for (const line of m[1].split(PY_LINES)) {
    if (line.length > LINE_MAX) continue // 4천자 넘는 한 줄 = 건너뜀(EDGE 정규식이 길이 제곱)
    for (const nm of line.matchAll(NODE)) {
      const lab = [nm[2], nm[3], nm[4]].find((g) => g !== undefined)
      const [st, txt] = status(pyStrip(lab))
      nodes.set(nm[1], { id: nm[1], status: st, label: scrub(txt) })
    }
    for (const em of line.matchAll(EDGE)) edges.push([em[1], em[2]])
  }
  const t = /^#\s+(.+)$/m.exec(s)
  return { title: t ? scrub(t[1]) : '', nodes: [...nodes.values()], edges }
}

// ── 띠 셈 (덧글 5절 · 회신 «덧붙인 규칙» 7) ──
// 띠 차례 = 끝남 ◆ → 내 결정 ◉ → 진행 ◐ → 막힘 ■ → 경고 ▲ → 대기 ◇ → 목표 ★ · 자리표시 · 모르는 상태 = 대기로 셈
export const STAGE_ORDER = ['done', 'owner', 'doing', 'blocked', 'warn', 'waiting', 'goal']
export function bandStatus(st) {
  return STAGE_ORDER.includes(st) ? st : 'waiting'
}
export function stageCounts(nodes) {
  const c = { done: 0, owner: 0, doing: 0, blocked: 0, warn: 0, waiting: 0, goal: 0, total: 0 }
  for (const n of nodes || []) {
    if (!n) continue
    c[bandStatus(n.status)]++
    c.total++
  }
  return c
}

// 목표 마디 = 처음 나오는 goal · 앞 단계 = 목표로 들어오는 화살표 수(겹친 선도 그대로 셈 — 봇 대본 akm() 과 같음) · 그 가운데 끝남
export function goalPrev(graph) {
  const nodes = graph && Array.isArray(graph.nodes) ? graph.nodes : []
  const goal = nodes.find((n) => n && n.status === 'goal') || null
  if (!goal) return { goal: null, prev: 0, prevDone: 0 }
  const done = new Set(nodes.filter((n) => n && n.status === 'done').map((n) => n.id))
  const before = (graph.edges || []).filter((e) => Array.isArray(e) && e[1] === goal.id).map((e) => e[0])
  return { goal, prev: before.length, prevDone: before.filter((id) => done.has(id)).length }
}

// ── 담당 봇 · 단계 글 (계획 0-6 · 회신 ④) ──
// bots = [{ key, names: [string] }] — 라벨 안에서 가장 앞에 나오는 이름의 봇 key · 없으면 null
export function stageOwner(label, bots) {
  const t = String(label || '')
  let best = null
  for (const b of bots || []) {
    for (const nm of (b && b.names) || []) {
      if (typeof nm !== 'string' || !nm) continue
      const i = t.indexOf(nm)
      if (i >= 0 && (!best || i < best.i)) best = { i, key: b.key }
    }
  }
  return best ? best.key : null
}
const GLYPHS = /(?:✅|🔄|⏳|❌|❓|🏁|⚠|🔴)️?/gu
// 단계 글 = 상태 그림 글자를 떼고 · 봇 이름이 든 괄호를 통째로 떼고 · 맨 앞 «봇 이름 + 빈칸»을 떼고 · 남은 끝 괄호 «(글)» 은
// « · 글» 로 · 빈칸은 하나로 (봇 대본 mock3.py stage_text 와 같은 차례). names = 뗄 봇 이름들(부르는 쪽 = 칸이 아는 봇 이름 전부).
export function stageText(label, names) {
  const ns = (names || []).filter((x) => typeof x === 'string' && x)
  let t = String(label || '').replace(GLYPHS, '')
  t = t.replace(/\(([^()]*)\)/g, (all, inner) => (ns.some((b) => inner.includes(b)) ? '' : all))
  for (const b of ns) if (t.startsWith(b + ' ')) t = t.slice(b.length + 1)
  t = t.replace(/\s*\(([^()]*)\)\s*$/, ' · $1')
  return t.replace(/\s+/g, ' ').trim()
}

// ── 방 닫힘 판정 (jobs.mjs 159~191 그대로 · 가름 7) ──
// 닫힘 = ① 02 상태 칸이 정확히 «회의 종료»·«goal_met» ② 02 글이 «…방 종결 —» 선언 ③ 03 머리의 «종결»(틀 문구 아님) ·
// 02 에서 마지막 닫힘 줄 뒤에 상태 «재개» 줄이 있으면 다시 열림.
const P_ROW = /^\[[^\]]*\]\s*[^|]*\|\s*([^|]*?)\s*\|(.*)$/
const TERM_STATUS = new Set(['회의 종료', 'goal_met'])
const REOPEN_STATUS = new Set(['재개'])
const CLOSE_DECL = /방\s*종결(?:\s*기록)?\s*—/
const CLOSE_WORD = /종결(?!\s*(?:시|전|조건|대기|예정|아님|뒤|후|여부|회고|게이트|절차))/
export function outcomeClosed(outcome) {
  const ls = String(outcome || '').replace(/\r\n?/g, '\n').split('\n')
  const head = []
  const h1 = ls.find((l) => /^#\s/.test(l)), h2 = ls.find((l) => /^##\s/.test(l))
  if (h1) head.push(h1)
  if (h2) head.push(h2)
  for (const l of ls.filter((x) => x.trim()).slice(0, 12)) if (/^(?:>\s*)?(?:\*\*)?(?:상태|종결)/.test(l.trim())) head.push(l)
  return head.some((l) => CLOSE_WORD.test(l))
}
export function roomClosed({ progress, outcome } = {}) {
  let lastClose = -1, by = null, lastReopen = -1
  String(progress || '').replace(/\r\n?/g, '\n').split('\n').forEach((ln, i) => {
    const m = P_ROW.exec(ln)
    if (!m) return
    const st = m[1].trim()
    if (TERM_STATUS.has(st)) { lastClose = i; by = 'progress-status' } else if (REOPEN_STATUS.has(st)) lastReopen = i
    else if (CLOSE_DECL.test(m[2])) { lastClose = i; by = 'progress-line' }
  })
  if (lastClose >= 0 && lastReopen < lastClose) return { closed: true, by }
  if (lastReopen >= 0) return { closed: false, by: null }
  return outcomeClosed(outcome) ? { closed: true, by: 'outcome-head' } : { closed: false, by: null }
}

// ── 방 제목 (jobs.mjs 196~241 autoTitle 그대로) ── 00-context «## 목표» 첫 줄 → 육하원칙 «무엇을» 칸 → 01 제목 줄 → null
const TITLE_MAX = 40
const plainMd = (s) => String(s).replace(/^\s*(?:[-*+]|\d+\.)\s+/, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|__|`|\[\[|\]\]/g, '').replace(/\s+/g, ' ').trim()
const unknownCell = (s) => !s || /^(?:모름|-|—|없음|미정|\?)$/.test(s)
function shortTitle(raw) {
  let t = plainMd(raw)
  for (const sep of [' — ', ': ', '：', ' - ']) { const i = t.indexOf(sep); if (i >= 6) t = t.slice(0, i) }
  let prev
  do { prev = t; t = t.replace(/\s*\([^()]*\)/g, '') } while (t !== prev)
  t = t.replace(/\s+/g, ' ').trim()
  if ([...t].length > TITLE_MAX) {
    const cs = [...t].slice(0, TITLE_MAX).join('')
    const cut = Math.max(cs.lastIndexOf(' '), cs.lastIndexOf('·'))
    t = (cut >= 12 ? cs.slice(0, cut) : cs).replace(/[\s·,]+$/, '') + '…'
  }
  return t || null
}
export function roomTitle({ context, spec } = {}) {
  const c = String(context || '').replace(/\r\n?/g, '\n').split('\n')
  const gi = c.findIndex((l) => /^##\s*목표\s*$/.test(l.trim()))
  if (gi >= 0) {
    const first = c.slice(gi + 1).find((l) => l.trim())
    if (first && !/^#/.test(first.trim()) && !unknownCell(plainMd(first))) return shortTitle(first)
  }
  const hi = c.findIndex((l) => /^\|\s*누가\s*\|\s*무엇을\s*\|/.test(l.trim()))
  if (hi >= 0) {
    const row = c.slice(hi + 1).find((l) => /^\|/.test(l.trim()) && !/^\|[\s|:-]+\|?$/.test(l.trim()))
    const what = row ? (row.split('|')[2] || '').trim() : ''
    if (!unknownCell(what)) return shortTitle(what)
  }
  const h = /^#\s+(.+)$/m.exec(String(spec || ''))
  if (h) {
    const t = h[1].replace(/^\s*\d{2}-spec\s*—\s*/, '').replace(/^\s*\d{4}-\d{2}-\d{2}\s+/, '')
    const s = shortTitle(t)
    if (s && /[가-힣]/.test(s) && !/[a-z0-9]+-[a-z0-9]+/.test(s)) return s
  }
  return null
}
