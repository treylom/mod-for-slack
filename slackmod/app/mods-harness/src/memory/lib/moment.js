// Memory lane, pure helpers (no $) for the «행동 순간 관문» — 안 D (내부 작업 폴더
// 설계 메모 · 주인 11-01 09:47 7번 «가» = 추천안 · 봇 한 봇 · 48시간 · «주인께 답하기 직전» 포함).
// Three actions: ① a 하위 dispatch (spawn_child · Agent) ② a Slack reply to the channel the owner's last message came from
// ③ a Bash run of the owner-facing presend check. Before each, if this turn has called no memory read tool, the action is
// stopped ONCE per (moment, thread key) with a one-line «what to recall and why»; the bot picks the query itself.
// Scope: memory.moments.enabled + MODS_HARNESS_BOT in memory.moments.bots + now < memory.moments.until (an ISO time with an
// offset). A missing or unreadable until = off (the 48 h device fails closed). Everything else fails OPEN: no memory read
// tool in this session → pass; the key is marked on the deny, so the second try passes whether or not the recall worked.

import { channelMessages, isOwnerMsg } from './recall.js'

export const MOMENT_NAMES = Object.freeze(['dispatch', 'owner_reply', 'owner_send'])
// the memory read tools a turn can call (the plugin's own auto-recall uses $.mcp.call, not tool.call — it never counts)
export const MEMORY_READ = /^mcp__hindsight(-shared)?__recall$|^mcp__.+?__kumiho_memory_(engage|recall|retrieve)$/
const DISPATCH = /(^|__)spawn_child$|^Agent$/
const REPLY = /^mcp__slack-channel__reply$/
const PRESEND = /owner_presend/
// the one tool.call matcher of the gate: the three actions + the memory reads it counts
export const GATE_TOOLS = /(^|__)spawn_child$|^Agent$|^mcp__slack-channel__reply$|^Bash$|^mcp__hindsight(-shared)?__recall$|^mcp__.+?__kumiho_memory_(engage|recall|retrieve)$/
const ISO_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})$/
// a typo must not make the trial permanent: an until further than this from now = off
export const MAX_WINDOW_MS = 72 * 3600 * 1000

export function isMemoryRead(tool) { return MEMORY_READ.test(String(tool || '')) }

// config.memory.moments → settings. Missing or malformed = off.
export function momentSettings(raw) {
  const m = raw && raw.memory && typeof raw.memory === 'object' && raw.memory.moments && typeof raw.memory.moments === 'object' ? raw.memory.moments : {}
  const until = typeof m.until === 'string' && ISO_WITH_OFFSET.test(m.until.trim()) ? Date.parse(m.until.trim()) : NaN
  return {
    enabled: m.enabled === true,
    bots: Array.isArray(m.bots) ? m.bots.filter(x => typeof x === 'string' && /^[A-Za-z0-9_-]{2,64}$/.test(x)) : [],
    untilMs: Number.isFinite(until) ? until : 0,
    dispatch: m.dispatch !== false,
    owner_reply: m.owner_reply !== false,
    owner_send: m.owner_send !== false,
  }
}

// '' = the gate runs for this bot now · else the reason it is off (one debug word)
export function gateOff(ms, bot, nowMs) {
  if (!ms || !ms.enabled) return 'off:disabled'
  if (!bot || !ms.bots.includes(bot)) return 'off:bot'
  if (!ms.untilMs) return 'off:no-until'
  if (!Number.isFinite(nowMs) || nowMs <= 0) return 'off:clock'
  if (nowMs >= ms.untilMs) return 'off:expired'
  if (ms.untilMs - nowMs > MAX_WINDOW_MS) return 'off:until-too-far'
  return ''
}

// The turn a prompt opens: its last channel message (key · channel · owner?) and a zero memory-read count.
export function turnOf(text, owners, n = 0) {
  const msgs = channelMessages(text)
  const last = msgs.length ? msgs[msgs.length - 1] : null
  return { n, key: last ? last.key : '', channel: last ? last.channel : '', owner: Boolean(last && isOwnerMsg(last, owners)), recalls: 0 }
}

// → { name, key } | null — which moment this tool call is (a subagent loop's call is never one)
export function momentOf(tool, e, turn, ms) {
  const t = String(tool || '')
  if (e && e.agentId) return null
  const k = name => name + '|' + (turn && turn.key ? turn.key : 'turn:' + ((turn && turn.n) || 0))
  if (DISPATCH.test(t)) return ms.dispatch ? { name: 'dispatch', key: k('dispatch') } : null
  if (REPLY.test(t)) {
    if (!ms.owner_reply || !turn || !turn.owner || !turn.channel) return null
    return String((e && e.chat_id) || '') === turn.channel ? { name: 'owner_reply', key: k('owner_reply') } : null
  }
  if (t === 'Bash' && PRESEND.test(String((e && e.command) || ''))) return ms.owner_send ? { name: 'owner_send', key: k('owner_send') } : null
  return null
}

// → { decision: 'deny' | 'pass', why } — the caller marks mom.key seen on a deny
export function gateVerdict(mom, turn, seen, hasReadTool) {
  if (turn && turn.recalls > 0) return { decision: 'pass', why: 'recalled' }
  if (!hasReadTool) return { decision: 'pass', why: 'no-tool' }
  if (seen && seen.has(mom.key)) return { decision: 'pass', why: 'second' }
  return { decision: 'deny', why: 'first' }
}

// The one line the bot sees on a deny. names = this session's tool names (only tools that exist are named).
export function gateLine(name, names) {
  const find = re => (names || []).find(n => re.test(String(n))) || ''
  const hs = find(/^mcp__hindsight__recall$/)
  const hss = find(/^mcp__hindsight-shared__recall$/)
  const engage = find(/^mcp__.+?__kumiho_memory_engage$/)
  const krecall = find(/^mcp__.+?__kumiho_memory_recall$/)
  const lessons = [hs, hss].filter(Boolean).join('·') || engage
  const decisions = engage || lessons
  const prefs = krecall || engage || lessons
  const tail = ' 이 대화에 근거가 이미 보이면 기억 도구 1회 뒤 그대로 진행해도 됩니다 · 같은 대화 두 번째부터는 멈추지 않습니다.'
  if (name === 'dispatch') return `[mods 기억 관문] 하위 발주 직전인데 이번 턴 기억 도구가 0회입니다 — 이 일의 낱말로 ${lessons} 를 1회 불러 지난 교훈을 보고, 맞는 교훈 한 줄을 발주문에 넣은 뒤 다시 발주하세요.${tail}`
  if (name === 'owner_reply') return `[mods 기억 관문] 주인께 답하기 직전인데 이번 턴 기억 도구가 0회입니다 — 이 대화·이 일의 지난 결정·정정을 ${decisions} 로 1회(지금 글에서 뽑은 짧은 질의 · 비밀 ❌) 찾은 뒤 다시 보내세요.${tail}`
  return `[mods 기억 관문] 주인행 산출 발신 검사 직전인데 이번 턴 기억 도구가 0회입니다 — 주인 선호·정정(문서 꼴·쓰지 말라신 낱말)을 ${prefs} 로 1회 찾고 산출에 맞춘 뒤 다시 검사하세요.${tail}`
}
