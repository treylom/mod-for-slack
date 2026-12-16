// lane: memory · 하위 넘기기 판정 기록 1걸음(기록만) — 주인 10-24 «하위 세션에 넘기는 거 정도는 jev(혹은 laya)가 해도 되지 않을까요?»
// (내부 작업 기록 · 봇 bot-NNNNNN). Pure functions only; index.js wires them to prompt.submit.
// The owner's new post (or the first post of a thread this session has not seen) in a bot's own session where spawn_child
// exists → ONE event file in the inbox. Nothing is judged here and the prompt is never changed or held: a launchd job
// woken by the inbox folder (vault .claude/scripts/judge_pair_handoff.py once) asks Jev and Laya and writes the
// judge-pair.v1 line. Off unless memory.handoff_judge.enabled === true.
import { channelMessages, isOwnerMsg } from './recall.js'

export const EVENT_SCHEMA = 'handoff-event.v1'
export const HANDOFF_DEFAULTS = Object.freeze({ inbox: '~/.claude/state/judge-pair/handoff-inbox', minChars: 6, maxChars: 20000 })
const MOMENTS = new Set(['new-post', 'new-thread'])
const BOT_RE = /^[a-z][a-z0-9_-]{1,31}$/
const TS_RE = /^\d{9,11}\.\d{6}$/
const CH_RE = /^[A-Z0-9]{6,24}$/

// raw = the whole config · home = $HOME. → { enabled, inbox, minChars, maxChars } (inbox absolute or the lane stays off)
export function handoffSettings(raw, home = '') {
  const m = raw && typeof raw === 'object' && raw.memory && typeof raw.memory === 'object' ? raw.memory : {}
  const h = m.handoff_judge && typeof m.handoff_judge === 'object' ? m.handoff_judge : {}
  let inbox = typeof h.inbox === 'string' && h.inbox ? h.inbox : HANDOFF_DEFAULTS.inbox
  if (home && inbox.startsWith('~/')) inbox = home + inbox.slice(1)
  inbox = inbox.replace(/\/+$/, '')
  const num = (v, d, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : d)
  return {
    enabled: h.enabled === true && inbox.startsWith('/'),
    inbox,
    minChars: num(h.min_chars, HANDOFF_DEFAULTS.minChars, 1, 200),
    maxChars: num(h.max_chars, HANDOFF_DEFAULTS.maxChars, 200, 100000),
  }
}

// The text the owner wrote: mentions and inner tags out, spaces collapsed (the worker gets this, not the wrapper).
export function bareText(body) {
  return String(body || '').replace(/<@[A-Za-z0-9]+(?:\|[^>]*)?>/g, ' ').replace(/<[^>\n]{1,200}>/g, ' ').replace(/[ \t]+/g, ' ').trim()
}

// moment = newTaskMoment(...).moment (this hook's own seen set) · owners = memory.recall.owner_ids ·
// ctx = { bot, sessionId, atMs }. → { event } or { skip: '<why>' } — every refusal has a name (debug line).
export function handoffEvent(text, moment, owners, ctx, settings = HANDOFF_DEFAULTS) {
  if (!moment) return { skip: 'no-moment' }
  if (!MOMENTS.has(moment.why)) return { skip: 'moment:' + moment.why }
  if (!ctx || !BOT_RE.test(String(ctx.bot || ''))) return { skip: 'bot' }
  const keys = new Set(moment.keys || [])
  const msgs = channelMessages(text).filter(m => keys.has(m.key))
  const m = msgs[msgs.length - 1]
  if (!m) return { skip: 'no-message' }
  if (!isOwnerMsg(m, owners)) return { skip: 'not-owner' }
  if (!CH_RE.test(m.channel || '') || !TS_RE.test(m.ts || '')) return { skip: 'not-slack' }
  const body = bareText(m.body)
  if (body.length < (settings.minChars || HANDOFF_DEFAULTS.minChars)) return { skip: 'short' }
  const root = m.threadTs || m.ts
  return {
    event: {
      v: EVENT_SCHEMA,
      event_id: `${ctx.bot}:${m.channel}:${m.ts}`,
      bot: ctx.bot,
      why: moment.why,
      channel: m.channel,
      ts: m.ts,
      thread_ts: m.threadTs || '',
      thread_root: `${m.channel}/${root}`,
      user_id: m.userId || m.user || '',
      text: body.slice(0, settings.maxChars || HANDOFF_DEFAULTS.maxChars),
      at_ms: Number(ctx.atMs) || 0,
      session_id: String(ctx.sessionId || ''),
    },
  }
}

// One file per (bot, post): the same post delivered twice overwrites the same name (the worker also skips a recorded id).
export function eventFileName(ev) {
  return String(ev.event_id).replace(/[^A-Za-z0-9._-]/g, '_') + '.json'
}
