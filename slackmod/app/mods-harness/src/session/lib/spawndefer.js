// lane: session · owner: 봇 — 11-19 하위 띄우기 미루기 시험 (내부 작업 기록 · 봇 11-19
// 가름): a bot that is due for its fresh restart (때 됨) and asks for a NEW child is refused with one line instead — the
// owner's work and children already running are untouched. Off unless config session.fresh.spawn_defer names this bot and the
// time now is inside its from…until window (≤ 72 h): past `until` it is off by itself, no revert needed.
// Pure rules here; index.js reads the facts (fresh tick's due mark · this turn's owner origin · the thread's last owner
// message) and writes one line per spawn ask to <state_dir>/fresh/spawn-defer.log while the window is open.
// Never deferred (= the spawn goes on as before): a 하위's own spawn (depth ≥ 1) · the plugin's own respawn of a child
// (noOrigin) · not due, or the due mark is older than DUE_FRESH_MS · a turn the owner's message started · the owner's
// pending hand-off · a thread the owner wrote in within owner_window_h · a reason that starts «주인 지시:» / «owner
// directive:» · anything about the owner that cannot be read (owner ids not set · threads file unreadable) — unsure = pass.
// 11-20: no node:crypto — a mods hooks module may import only relative files and "claude-code" (the loader refused the whole module) · pure-JS SHA-256 below
const SHA_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]
const sha256Hex = (str) => {
  const msg = new TextEncoder().encode(str)
  const bitLen = msg.length * 8
  const padded = new Uint8Array(((msg.length + 9 + 63) >> 6) << 6)
  padded.set(msg)
  padded[msg.length] = 0x80
  const dv = new DataView(padded.buffer)
  dv.setUint32(padded.length - 8, Math.floor(bitLen / 0x100000000))
  dv.setUint32(padded.length - 4, bitLen >>> 0)
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]
  const W = new Array(64)
  const rotr = (x, n) => ((x >>> n) | (x << (32 - n))) >>> 0
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) W[i] = dv.getUint32(off + i * 4)
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3)
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10)
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0
    }
    let [a, b, c, d, e, f, g, h] = H
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
      const ch = (e & f) ^ (~e & g)
      const t1 = (h + S1 + ch + SHA_K[i] + W[i]) >>> 0
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const t2 = (S0 + maj) >>> 0
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0
  }
  return H.map((x) => x.toString(16).padStart(8, '0')).join('')
}
export const SPAWN_DEFER_LOG = 'spawn-defer.log'
export const SPAWN_DEFER_MAX_SPAN_MS = 72 * 3600000     // a longer window is a typo, never a long trial → off
export const SPAWN_DEFER_DUE_FRESH_MS = 3 * 60000       // the minute tick saw «due» this recently (a stopped tick = not due)
export const OWNER_WINDOW_H_DEFAULT = 48
export const DECLARE_RE = /^\s*(주인\s*지시|owner\s+directive)\s*[:：]/i
export const SPAWN_DEFER_WHY = Object.freeze(['not_due', 'owner_turn', 'owner_handoff', 'owner_thread', 'declared', 'owner_unknown', 'owner_unread', 'due'])
const ISO_RE = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,3})?)?(Z|[+-]\d\d:\d\d)$/
const BOT_RE = /^[A-Za-z0-9_-]{1,40}$/
const OFF = Object.freeze({ on: false, bots: [], fromMs: NaN, untilMs: NaN, ownerWindowMs: OWNER_WINDOW_H_DEFAULT * 3600000 })

const isoMs = (v) => (typeof v === 'string' && ISO_RE.test(v) ? Date.parse(v) : NaN)
// raw = the whole config file object → { on, bots, fromMs, untilMs, ownerWindowMs } (anything malformed = off)
export function spawnDeferConfig(raw) {
  const s = raw && typeof raw === 'object' && raw.session && typeof raw.session === 'object' && raw.session.fresh && typeof raw.session.fresh === 'object' ? raw.session.fresh.spawn_defer : null
  if (!s || typeof s !== 'object' || Array.isArray(s)) return OFF
  const bots = Array.isArray(s.bots) ? s.bots.filter((b) => typeof b === 'string' && BOT_RE.test(b)).slice(0, 8) : []
  const fromMs = isoMs(s.from)
  const untilMs = isoMs(s.until)
  const wh = Number(s.owner_window_h)
  const ownerWindowMs = (Number.isFinite(wh) && wh >= 1 && wh <= 168 ? wh : OWNER_WINDOW_H_DEFAULT) * 3600000
  const on = bots.length > 0 && Number.isFinite(fromMs) && Number.isFinite(untilMs) && untilMs > fromMs && untilMs - fromMs <= SPAWN_DEFER_MAX_SPAN_MS
  return on ? { on, bots, fromMs, untilMs, ownerWindowMs } : OFF
}

// s = { bot, depth, noOrigin, freshOn, nowMs, dueSince, dueSeenAt, ownerKnown, ownerTurn, ownerHandoff, ownerThreadAt, threadsUnread, reason }
// → { act: 'off' } (the trial does not apply: no line, no change) | { act: 'pass', why } | { act: 'defer', why: 'due' }
export function spawnDeferVerdict(s, c) {
  if (!c || !c.on || !s) return { act: 'off' }
  if (!c.bots.includes(s.bot)) return { act: 'off' }
  if (s.depth !== 0 || s.noOrigin === true || s.freshOn !== true) return { act: 'off' }
  if (!Number.isFinite(s.nowMs) || s.nowMs < c.fromMs || s.nowMs >= c.untilMs) return { act: 'off' }
  const due = Number.isFinite(s.dueSince) && Number.isFinite(s.dueSeenAt) && s.nowMs - s.dueSeenAt >= 0 && s.nowMs - s.dueSeenAt <= SPAWN_DEFER_DUE_FRESH_MS
  if (!due) return { act: 'pass', why: 'not_due' }
  if (s.ownerKnown !== true) return { act: 'pass', why: 'owner_unknown' }
  if (s.ownerTurn === true) return { act: 'pass', why: 'owner_turn' }
  if (s.ownerHandoff === true) return { act: 'pass', why: 'owner_handoff' }
  if (s.threadsUnread === true) return { act: 'pass', why: 'owner_unread' }
  if (Number.isFinite(s.ownerThreadAt) && s.nowMs - s.ownerThreadAt <= c.ownerWindowMs) return { act: 'pass', why: 'owner_thread' }
  if (typeof s.reason === 'string' && DECLARE_RE.test(s.reason)) return { act: 'pass', why: 'declared' }
  return { act: 'defer', why: 'due' }
}

const clip = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, n)
const iso = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString() : null)
const threadOf = (ch, ts) => (/^[A-Z0-9]{2,20}$/.test(String(ch || '')) && /^\d{9,11}(\.\d{1,8})?$/.test(String(ts || '')) ? `${ch}/${ts}` : 'invalid')
// 덧 1 (봇 가름 2 답 11-19 20:2x): the task text's sha256 first 16 hex — a record only (the count's groups stay (thread, due_since)),
// so the trial can later be recounted by «same work» too. A non-string task = null.
export const taskSha16 = (task) => (typeof task === 'string' ? sha256Hex(task).slice(0, 16) : null)
// one JSON line · codes, counts, ids and the bot's name only (no task text — its length and its fingerprint)
export function spawnDeferLine({ at, bot, act, why, dueSince, dueReasons, channel, threadTs, taskChars, task }) {
  const reasons = Array.isArray(dueReasons) ? dueReasons.slice(0, 8).map((r) => clip(r, 60)) : []
  return JSON.stringify({ at: iso(at), bot: clip(bot, 64), decision: act === 'defer' ? 'deferred' : 'pass', why: SPAWN_DEFER_WHY.includes(why) ? why : 'unknown',
    due_since: iso(dueSince), due_reasons: reasons, thread: threadOf(channel, threadTs), task_chars: Number.isFinite(taskChars) ? taskChars : null,
    task_sha16: taskSha16(task) }) + '\n'
}

const kst = (ms) => { const d = new Date(ms + 9 * 3600000); const p = (n) => String(n).padStart(2, '0'); return `${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} KST` }
// the refusal the bot reads (one paragraph · the way back is in it)
export function spawnDeferText(dueSince, reasons, untilMs) {
  const why = Array.isArray(reasons) && reasons.length ? reasons.map((r) => clip(r, 60)).join(' · ') : '때 됨'
  return `spawn_child deferred (시험 · 새로 켜기 차례): 이 봇은 ${kst(dueSince)}부터 새로 켜기 차례(${why})라 새 하위 세션을 지금 띄우지 않습니다. ` +
    '이 일을 인계 메모(결과·대장)에 한 줄 적고 새로 켠 뒤 띄울 것. 지금 하는 일은 마무리해 쉬어 주세요(봇 11-19 가름 1). ' +
    `주인 지시에서 나온 일이면 reason 맨 앞에 «주인 지시: <출처 한 줄>» 을 적어 다시 부르면 그대로 띄웁니다. (이 시험은 ${kst(untilMs)}에 저절로 꺼집니다)`
}
