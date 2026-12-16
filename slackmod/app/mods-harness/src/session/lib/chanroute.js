// lane: session · 11-22 D14 channel route (주인 11-22 02:59 CXXXXXXXXXX 0000000000 «여기 보낸 메시지는 바로 자동 하위로 가야 하지 않나?» ·
// 11-21 DM 0000000000 «하위 세션 하나 당 채널 하나» · 회의 2026-11-20-channel-restructure-1122 ① D14 · 대장 L-FK-d14-channel-route-build-1122).
// PURE: no `$`, no I/O — index.js reads, sends, posts and writes the record line (the same record file as the Jev router).
//
// 봇 문안 (바꾸지 않음): «그 채널·프로젝트에 명시 배정된 내 하위가 정확히 하나이고 수신 가능하면, 기존 스레드 연결은 그대로 두고 새 최상위
// 글만 자동 전달한다. 여럿이면 지금 Jev 판정(문턱 그대로), 0개·배정 불일치·전달 미확인이면 메인이 처리한다.»
// One step IN FRONT of the Jev judge, after the filters it already has (owner · the bot's own session · no trigger · not short;
// a thread a child of mine owns never reaches here — dispatch took it). Only a new top-level post in a non-DM channel.
// mode off (default — loading this changes nothing) · shadow (counted + recorded, the Jev path runs as before) · on.
// 11-24 stage2 (주인 11-24 00:27 CXXXXXXXXXX 0000000000 «km 벤치 채널에서 주고받는 메시지는 모두 하위 세션으로 자동으로 가야죠» ·
// 내부 작업 기록): session.channel_route.replies === true also takes an owner's REPLY in a thread no live child
// of mine owns (dispatch still takes the ones it owns, before this step) through the same one/many/mismatch/none check.
// replies absent or anything but true = the top-level-only path, byte for byte.

import { routeCandidates, bodyChars, JEV_AUTO_DOWN } from './jevroute.js'

export const CHAN_MODES = Object.freeze(['off', 'shadow', 'on'])
export const CHAN_VIA = 'channel'
const CHAN_ID = /^[A-Z0-9]{2,32}$/      // Slack C…/G… ids · Discord numeric ids
const LABEL = (v) => typeof v === 'string' && v.trim() && v.trim().length <= 64 && !/[\r\n]/.test(v)

// session.channel_route → { mode, channels: { "<channel id>": "<project>" } }. A bad mode = off · a bad entry is dropped.
export function channelRouteConfig(raw) {
  const s = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const mode = CHAN_MODES.includes(s.mode) ? s.mode : 'off'
  const channels = {}
  const c = s.channels && typeof s.channels === 'object' && !Array.isArray(s.channels) ? s.channels : {}
  for (const [k, v] of Object.entries(c)) if (CHAN_ID.test(k) && LABEL(v)) channels[k] = v.trim()
  // 11-24 stage2: replies only on a real true («true» / 1 = off) · the key is added only then, so the off shape stays { mode, channels }
  return s.replies === true ? { mode, channels, replies: true } : { mode, channels }
}

// → { pass: true, why }  = not this rule's message: the Jev path runs exactly as before
//   { verdict: 'one', pick, n, bound }   one assigned ready child → send it, no judge
//   { verdict: 'many', n, bound }        two or more → the Jev path (its candidates and numbers as before)
//   { verdict: 'none', n: 0, bound }     a bound channel with no ready child here → the parent
//   { verdict: 'mismatch', n: 0, bound, ready, others } the channel is bound to a project none of its ready children has → the parent
// The filters run in this order; the first false one is named (cost 0). r3 (부모 가름 ② 11-22): only a channel named in
// cr.channels is counted at all — a channel not in the map, or one whose label the project list does not resolve (canon → null),
// is «unbound» → pass (the Jev path as before). `ready` = routeCandidates' filter (running + a session id, mine, not on this
// thread) narrowed to this channel; only children whose project is the bound project count —
// index.js passes canon (a label through the project list · core projectName, null when the list does not know it) and projectOf
// (a row's project: an attach line wins · core rowProject), so this file stays a leaf (no core import, like the other lib files).
const same = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null)
export function channelCheck({ cr, owner, me, trig, rows, head, body, minChars, canon, projectOf }) {
  const cn = typeof canon === 'function' ? canon : same
  const po = typeof projectOf === 'function' ? projectOf : (r) => same(r && r.project)
  if (!cr || cr.mode === 'off') return { pass: true, why: 'off' }
  if (!me || !me.id || me.role === 'child' || me.depth !== 0) return { pass: true, why: 'not-parent' }
  if (!owner) return { pass: true, why: 'not-owner' }
  if (trig) return { pass: true, why: 'trigger' }
  // 11-24 stage2: a reply passes here unless cr.replies is true (no ts = no route id → always pass)
  if (!head || !head.ts || (head.threadTs !== head.ts && !(cr.replies === true && head.threadTs))) return { pass: true, why: 'reply' }
  if (/^D/.test(String(head.chatId))) return { pass: true, why: 'dm' }
  // verify-1 #4: a Discord delivery has no thread_ts (core channelHead reads every message as its own thread) and numeric DM ids —
  // «top-level» and «DM» cannot be told there, so the channel route is Slack-only; Discord keeps the Jev path as before
  if (/discord/i.test(String(head.source || ''))) return { pass: true, why: 'discord' }
  if (bodyChars(body) < (Number.isInteger(minChars) ? minChars : 6)) return { pass: true, why: 'short' }
  const boundRaw = cr.channels && Object.prototype.hasOwnProperty.call(cr.channels, head.chatId) ? cr.channels[head.chatId] : null
  const bound = boundRaw ? cn(boundRaw) : null
  if (!bound) return { pass: true, why: 'unbound' }
  const ready = routeCandidates(rows, me.id, head).filter((r) => r.thread.channel === head.chatId)
  const assigned = ready.filter((r) => po(r) === bound)
  if (assigned.length === 1) return { verdict: 'one', pick: assigned[0], n: 1, bound }
  if (assigned.length >= 2) return { verdict: 'many', n: assigned.length, bound }
  if (ready.length) return { verdict: 'mismatch', n: 0, bound, ready: ready.length, others: ready.map((r) => ({ id: r.id, project: po(r) })) }
  return { verdict: 'none', n: 0, bound }
}

// ── the lines (one line each · Korean · no newline inside) ──
const one = (s) => String(s).replace(/[\r\n]+/g, ' ')
const nameOf = (x) => (x && (x.name || x.id)) || '?'
// the head stays «[routed message · Jev r…]»: the child contract and not_mine's description know that head — another head would
// read as «another session's data» there
export function channelChildText(text, routeId, head, parentId) {
  const kind = head.threadTs !== head.ts ? '답글' : '새 글'   // 11-24 stage2: a reply (replies on) says so · the head stays
  return `[routed message · Jev ${routeId}]\n` + one(`이 글은 네 스레드 밖(${head.chatId}/${head.threadTs})의 ${kind}이다 · 이 채널에 배정된 내 하위가 너 하나라 판정 없이 넘겼다(채널 넘김) · ` +
    `부모(${parentId})도 같은 글을 받았다 · 네 일이 아니면 not_mine 도구를 route="${routeId}", reason=<까닭 한 줄> 로 한 번 불러라(부모에게 돌아감) · ` +
    '네 일이면 네 일에 반영하고 평소처럼 이어 가라(답은 보고·부모를 거친다)') + `\n${String(text || '')}`
}
export function channelParentLine(child, project, routeId, posted) {
  return one(`[mods 채널 넘김 ${routeId}] 이 새 글을 이 채널에 배정된 하위 ${nameOf(child)}${project ? `(${project})` : ''}에게도 넘김(하위 하나 · Jev 판정 없음) — 네 몫이 없으면 그 하위 보고를 기다려. ` +
    `틀린 넘김이면 맞는 하위에 send_to_child 로 옮기며 route="${routeId}" 를 넣어(정확도 기록) · 어느 하위 일도 아니면 네가 답해.` +
    (posted && posted.ok ? '' : posted ? ` 스레드 줄을 못 올림(${posted.why}) — 답할 때 첫 줄에 «${posted.line}» 를 붙여.` : ''))
}
export function channelFailLine(child, why) {
  return one(`[mods 채널 넘김 실패] 이 채널에 배정된 하위 ${nameOf(child)} 에게 새 글 전달이 확인되지 않음: ${String(why || 'unknown').slice(0, 160)} — 네가 답하거나 하위 일이면 send_to_child 로 넘겨.`)
}
export function channelMismatchLine(chatId, bound, others) {
  const list = (others || []).slice(0, 4).map((x) => `${x.id}(${x.project || '없음'})`).join(' · ')
  return one(`[mods 채널 넘김 안 함] 이 채널(${chatId})은 프로젝트 ${bound} 에 묶였는데 여기 하위는 ${list} — 넘기지 않음(배정 불일치) · 네가 답하거나 맞는 하위에 send_to_child 로 넘겨.`)
}
export function channelAutoLine(prev, eff) {
  if (!prev || prev === eff.mode) return null
  if (eff.mode === 'shadow' && prev === 'on') return one(`[mods 채널 넘김 자동 내림] 지난 7일 채널 넘김 ${eff.n}건 중 되돌림·옮김 ${eff.bad}건(${JEV_AUTO_DOWN.max_bad}건 이상) → 이제 기록만(넘김 0 · Jev 길 그대로) · 틀린 넘김이 7일 창에서 ${JEV_AUTO_DOWN.max_bad}건 아래로 빠지면 다시 켜짐 · 아주 끄기 = 설정 session.channel_route.mode "off".`)
  if (eff.mode === 'on' && prev === 'shadow') return one(`[mods 채널 넘김 다시 켜짐] 지난 7일 틀린 채널 넘김 ${eff.bad}건(${JEV_AUTO_DOWN.max_bad}건 아래) → 채널 넘김 다시 켬.`)
  return null
}
