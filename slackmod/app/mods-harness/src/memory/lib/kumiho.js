// Memory lane, pure helpers for Kumiho (the cloud memory MCP) — no $.
// 주인 10-24 14:17 = 공식 꼴로 다시 열기: the bot writes one short line itself when a decision is settled,
// and the «call it less» lines are rewritten. Official pattern (server instructions · reflect/engage tool text · the
// kumiho-plugins SKILL, saved 10-19 in 내부 작업 폴더):
//   engage once when earlier context could matter — near the start of work, a new task, a reference back — and skip it
//   when the visible conversation already answers · reflect as soon as a decision / preference / fact / correction is
//   settled, never on routine turns · brief typed captures in your own words, an absolute date in the title, an existing
//   space_hint, engage's source_krefs · never transcripts, never secrets.
// Here: the settings block (memory.kumiho), the write check on a write call's arguments, the one-line reminders.
// Kumiho is NOT in the automatic recall (recall.js DEFAULTS: 4.6 s + 6.1 s connect, and engage 8–17 s today) — the
// model's own engage at the same moments is the official direct-MCP pattern; the reminder line asks for it.
// Who may write: the bot's own session only. A 하위 never writes Kumiho (K2 — the config child deny lists every
// Kumiho write tool, and the lane refuses them again). The engine deny list (settings) still decides what is callable
// at all; this check only narrows.

import { redact, isTurnDump, newTaskMoment, channelMessages, isOwnerMsg } from './recall.js'

// The server's write tools (tools/list annotations readOnlyHint=false, 18 tools, 10-19 raw/server-tools.json).
export const KUMIHO_WRITE = Object.freeze(['kumiho_memory_store', 'kumiho_memory_reflect', 'kumiho_memory_consolidate',
  'kumiho_create_space', 'kumiho_deprecate_item', 'kumiho_chat_clear', 'kumiho_memory_space_profile', 'kumiho_memory_decompose'])
// Any server name (a plugin-hosted copy is mcp__plugin_<p>_<s>__…): the tool part is what counts.
export const KUMIHO_WRITE_TOOL = new RegExp('^mcp__.+?__(' + KUMIHO_WRITE.join('|') + ')$')
export function kumihoToolOf(name) { const m = /^mcp__.+?__(kumiho_[a-z_]+)$/.exec(String(name || '')); return m ? m[1] : '' }

export const KUMIHO_TYPES = Object.freeze(['decision', 'preference', 'fact', 'correction'])
// Fields a reflect from a bot turn never needs: another user / context, or the bulk-import path (봇 시험 거르기 r2).
const FIELDS_NOT_ALLOWED = ['user_id', 'context', 'idempotency_prefix']
export const KUMIHO_DEFAULTS = Object.freeze({
  maxCaptures: 3, maxTitleChars: 120, maxContentChars: 300, maxContentLines: 3, maxResponseChars: 400, maxSpaceChars: 80,
  perDay: 20,
})
// The «when to call» keys made upfront (not deferred) while memory.kumiho.enabled — the model sees the line without a
// ToolSearch first. A key only applies where the tool exists (reflect only once the engine deny lets it through).
export const KUMIHO_UPFRONT = Object.freeze(['kumiho/kumiho_memory_engage', 'kumiho/kumiho_memory_reflect'])

function int(v, d, lo, hi) { return Number.isInteger(v) && v >= lo && v <= hi ? v : d }

// memory.kumiho: enabled (describe lines · upfront · reminder) — off unless true. The write check runs whenever the lane
// runs, enabled or not (it only refuses). blockTerms = extra words never to send (e.g. a client's people), inline or one
// per line in blockTermsFile (absolute; «#» = comment).
export function kumihoSettings(raw, home = '') {
  const m = raw && typeof raw === 'object' && raw.memory && typeof raw.memory === 'object' ? raw.memory : {}
  const k = m.kumiho && typeof m.kumiho === 'object' && !Array.isArray(m.kumiho) ? m.kumiho : {}
  const expand = p => (home && p.startsWith('~/') ? home + p.slice(1) : p)
  const file = typeof k.blockTermsFile === 'string' ? expand(k.blockTermsFile.trim()) : ''
  const D = KUMIHO_DEFAULTS
  return {
    enabled: k.enabled === true,
    upfront: k.upfront !== false,
    nudge: k.nudge !== false,
    maxCaptures: int(k.maxCaptures, D.maxCaptures, 1, 5),
    maxTitleChars: int(k.maxTitleChars, D.maxTitleChars, 40, 200),
    maxContentChars: int(k.maxContentChars, D.maxContentChars, 80, 1000),
    maxContentLines: int(k.maxContentLines, D.maxContentLines, 1, 10),
    maxResponseChars: int(k.maxResponseChars, D.maxResponseChars, 80, 1000),
    maxSpaceChars: int(k.maxSpaceChars, D.maxSpaceChars, 20, 200),
    perDay: int(k.perDay, D.perDay, 0, 200),
    blockTerms: termList(k.blockTerms),
    blockTermsFile: file.startsWith('/') ? file : '',
  }
}
export function termList(v) {
  const src = Array.isArray(v) ? v : typeof v === 'string' ? v.split('\n') : []
  const out = []
  for (const x of src) {
    if (typeof x !== 'string') continue
    const t = x.normalize('NFKC').trim()
    if (t.length < 2 || t.startsWith('#') || out.includes(t)) continue
    out.push(t)
  }
  return out
}

// ── the content checks ────────────────────────────────────────────────────────────────────────────────────────────
// Secrets: the recall masking table (recall.js SECRETS — tokens, keys, JWT, «password: …») plus what a short line
// could still carry. Personal data of a person (고객 개인정보): e-mail, phone, 주민번호, card, account. A company or
// project name is not personal data and passes (주인 10-19 시험 결정); a name
// that must not go goes in blockTerms.
const EXTRA_SECRET = [
  ['url_credential', /[a-z][a-z0-9+.-]{1,15}:\/\/[^\s/:@]*:[^\s/@]{3,}@/i],
  ['url_query_secret', /[?&](?:api[_-]?key|access[_-]?token|token|secret|password|passwd|pwd|sig|signature)=[^\s&]{6,}/i],
  // a label and a value: with a separator (: = 은/는 …) any 6+ value · with none, only a value carrying a digit or a sign
  // («password manager» is a phrase, «password hunter22» is not — 재검 F4)
  ['password_label', /(?:비밀\s*번호|패스워드|비번|(?<![A-Za-z])(?:password|passwd|passphrase|pwd)(?![a-z]))\s*(?:(?:은|는|이|가|:|=|：)\s*[A-Za-z0-9!@#$%^&*_+=/.~-]{6,}|(?=[A-Za-z]*[0-9!@#$%^&*_+=/.~-])[A-Za-z0-9!@#$%^&*_+=/.~-]{6,})/i],
  // a code carries a digit («백업 코드 GitHub 에 둠» is not a code — 재검 F4)
  ['auth_code', /(?:인증|복구|백업|확인|OTP|MFA|2FA)\s*(?:코드|번호|code)\s*(?:은|는|:|=|：)?\s*(?=[A-Za-z-]*\d)[A-Za-z0-9-]{4,}/i],
]
const PII = [
  ['email', /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/],
  ['phone', /(?<![\d.])(?:\+?82[- .]?1[016789]|01[016789])[- .]?\d{3,4}[- .]?\d{4}(?![\d.])/],
  ['rrn', /(?<!\d)\d{6}[- ]?[1-4]\d{6}(?!\d)/],
  ['account', /(?:계좌|account)[^\n\d]{0,12}\d{2,6}[- ]\d{2,6}[- ]\d{2,8}/i],
]
const CARD_RUN = /(?<![\d.])(?:\d[ -]?){12,18}\d(?![\d.])/g
function luhn(d) { let s = 0; let alt = false; for (let i = d.length - 1; i >= 0; i--) { let n = d.charCodeAt(i) - 48; if (alt) { n *= 2; if (n > 9) n -= 9 } s += n; alt = !alt } return s % 10 === 0 }
function cardHit(t) {
  for (const m of t.matchAll(CARD_RUN)) { const d = m[0].replace(/[ -]/g, ''); if (d.length >= 13 && d.length <= 19 && /^[2-6]/.test(d) && luhn(d)) return true }
  return false
}

// ── 11-17 긴급: shapes the table let through (봇 r2 판정서 범위 밖 1순위 · 봇-565289-5 · 독립 검증 2바퀴) ────────
// 한국어 암호 · client_secret / aws_secret_access_key / any «…secret… name» · URL-encoded credentials · CLI password flags ·
// 한국어 토큰 / API 키. The table above stays as it was (this only adds — never weaker than before).
// How: a secret LABEL (password words · key/token words · an identifier ending in a secret word) opens a window of the next
// 48 characters, and every ASCII word in that window is asked «does this look like a secret value?» — so particles, words in
// between, arrows, quotes, brackets and a value on the next line are all read. A label alone is not a secret: «토큰 2배
// 규칙» · «암호는 1Password 금고에 둠» · «토큰은 claude-sonnet-4-5-20250929 기준» pass.
// A value looks secret when it is 8+ characters, not a known harmless shape (URL · model id · size · algorithm or encoding
// name · ledger row id · short commit · path · file name · date-time), not code or a variable ($X · os.environ[…]), and
// has an unbroken letter+digit run of 8+, or three of lower / upper / digit / sign (sign = other than - _ . /), or the
// XXXX-XXXX-XXXX key shape. Password labels also read a quoted phrase («Fake word 9»).
const PW_LABEL = '비밀\\s*번호|패스워드|비번|암호(?!화)|(?<![A-Za-z])(?:password|passwd|passphrase|pwd|pw)(?![A-Za-z])'
const KEY_LABEL = '토큰|시크릿|비밀\\s*키|암호화\\s*키|(?:api|에이피아이)\\s*키|액세스\\s*키|인증\\s*키|접속\\s*키|앱\\s*키|개인\\s*키|비공개\\s*키|' +
  '(?:openai|anthropic|claude|gemini|제미나이|구글|google|aws|slack|슬랙|github|깃허브|notion|노션|discord|디스코드|stripe|firebase|supabase|vercel|cloudflare|텔레그램|telegram)\\s*(?:api\\s*)?(?:키|key|토큰|token)|' +
  '(?<![A-Za-z])(?:secret|api|access|private)\\s+key(?![A-Za-z])|(?<![A-Za-z_])tokens?(?![A-Za-z])'
// an identifier that ends in a secret word: client_secret · AWS_SECRET_ACCESS_KEY · SecretAccessKey · db-password · refresh_token
// («max_tokens» · «password_policy» are not: the word must end the name, optionally + _id / _key / _value)
const SECRET_WORD = '(?:secret(?:[_.-]?access)?(?:[_.-]?key)?|passw(?:or)?d|pwd|api[_.-]?key|access[_.-]?key|private[_.-]?key|(?:access|refresh|session|auth|bearer|oauth|id|bot|api)[_.-]?token|credentials?)'
// the part before the word: up to 24 letters/digits glued on («clientsecret» · «dbpassword») — bounded, so a long run of
// name characters costs linear time (an unbounded lazy prefix took 5 s on 20,000 characters); after _ . - the word itself
// starts the match («client_secret» · «AWS_SECRET_ACCESS_KEY»)
const NAME_LABEL = `(?<![A-Za-z0-9])[A-Za-z0-9]{0,24}?${SECRET_WORD}(?:[_.-]?(?:id|key|value))?(?![A-Za-z0-9_])`
const LABELS = [['password_label', new RegExp(PW_LABEL, 'gi')], ['key_label', new RegExp(KEY_LABEL, 'gi')], ['secret_name', new RegExp(NAME_LABEL, 'gi')]]
const WINDOW = 48
const BENIGN = [
  /^[a-z][a-z0-9+.-]*:\/\//i,                                                     // a URL (credentials in it = url_credential)
  /^(?:claude|gpt|gemini|o\d|llama|qwen|mistral|sonnet|opus|haiku|grok|deepseek)[\w.:-]*$/i,   // a model id
  /^\d+x\d+$/i,                                                                   // a size
  /^(?:sha\d|md5|aes|rsa|ecdsa|ed25519|pbkdf|bcrypt|scrypt|argon|base\d|utf|yuv|h26\d|ipv\d|x86|arm64|tls|ssl|1password)/i,
  /^L-[A-Z]+-[\w-]+$/,                                                            // a ledger row id
  /^[0-9a-f]{7,12}$/,                                                             // a short commit
  /^(?:[~.]{0,2}\/|[\w.-]*\/)[\w./-]*\.[A-Za-z]{1,5}$/, /^[\w.-]+\.(?:md|txt|json|jsonl|ya?ml|js|mjs|cjs|ts|py|sh|toml|env|log|csv|tsv|html)$/i,
  /^\d{4}-\d\d-\d\d(?:[T ]\d\d:\d\d.*)?$/,                                        // a date / date-time
]
const EDGE_HEAD = /^[=:：→>|(\[{"'`«“‘「『<\\*–—-]+/
const EDGE_TAIL = /[)\]}"'`»”’」』>.,;:!?\\]+$/
function secretLike(raw, minRun = 8) {
  const p = String(raw || '').replace(EDGE_HEAD, '').replace(EDGE_TAIL, '')
  if (p.length < 8 || p.startsWith('$') || /[(\[{<]/.test(p) || BENIGN.some(re => re.test(p))) return false
  if (p.split(/[^A-Za-z0-9]+/).some(r => r.length >= minRun && /[A-Za-z]/.test(r) && /\d/.test(r))) return true
  if ([/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9\-_./]/].filter(re => re.test(p)).length >= 3) return true
  const g = p.split('-')
  return g.length >= 3 && g.every(x => /^[A-Z0-9]{4,6}$/.test(x) && /\d/.test(x))
}
const QUOTED = /(["'`«“‘「『])([^"'`»”’」』\n]{8,64})(?:["'`»”’」』])/g
function windowHit(win, pw, minRun) {
  for (const m of win.matchAll(/[\x21-\x7e]+/g)) for (const piece of m[0].split(',')) if (secretLike(piece, minRun)) return true
  if (pw) for (const m of win.matchAll(QUOTED)) if ([/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9\s\-_./]/].filter(re => re.test(m[2])).length >= 3) return true
  return false
}
// The window ends at the next item: «·» / «•», a sentence end, a line break — except a value on the very next line after a
// label that ends its own line («client_secret: |» + «  value»). (실데이터 재생: «토큰 측정 … · <다른 항목 이름>» 헛 막힘)
function windowAt(t, end) {
  const w = t.slice(end, end + WINDOW)
  const lead = /^(?:[^\S\n]|[:=|>-])*\n/.exec(w)
  const from = lead ? lead[0].length : 0
  return w.slice(0, from) + w.slice(from).split(/[·•\n]|[.。!?](?:\s|$)/)[0]
}
// a key / token word is weaker than a password word or a secret name: its letter+digit run must be 10+, not 8+
function labelHit(t) {
  for (const [code, re] of LABELS) for (const m of t.matchAll(re)) if (windowHit(windowAt(t, m.index + m[0].length), code === 'password_label', code === 'key_label' ? 10 : 8)) return code
  return ''
}
// command-line passwords: mysql-family glued -p (a spaced -p asks for it · -P is the port) · sshpass -p · zip/unzip -P ·
// 7z -p (glued) · openssl pass:… · a --…secret/password/token… flag. A $VARIABLE is not a value.
const CLI = [
  ['cli_p', /\b(?:mysql\w*|MYSQL\w*|mariadb|MARIADB)\b[^\n]*?\s-p(?:(["'])(.+?)\1|(?![$\s])(\S{4,}))/g],
  ['cli_p', /\bsshpass\b[^\n]*?\s-p\s*(?:(["'])(.+?)\1|(?![$\s])(\S{4,}))/g],
  ['cli_p', /\b(?:zip|unzip)\b[^\n]*?\s-P\s*(?:(["'])(.+?)\1|(?![$\s-])(\S{4,}))/g],
  ['cli_p', /\b7za?\b[^\n]*?\s-p(?:(["'])(.+?)\1|(?![$\s])(\S{4,}))/g],
  ['cli_p', /(?<![\w-])pass:(?![$\s])(\S{4,})/g],
  ['cli_flag', /(?<![\w-])--[a-z0-9-]*(?:secret|password|passwd|token|api-?key|access-?key)(?:=|\s+)["'`]?(?![$<{])([A-Za-z0-9._~+/=!@#$%^&*:-]{6,})/gi],
  ['basic_auth', /\bBasic\s+(?=[A-Za-z0-9+/]*[A-Z])(?=[A-Za-z0-9+/]*[a-z])(?=[A-Za-z0-9+/]*[0-9+/=])[A-Za-z0-9+/]{12,}={0,2}/g],
]
function shapedHit(t) {
  for (const [code, re] of CLI) { re.lastIndex = 0; if (re.test(t)) return code }
  return labelHit(t)
}
// The text and its decodings, up to six rounds: URL %XX (%253A → %3A → :), HTML numeric entities (&#64;), backslash-u
// escapes — a broken escape never throws, only valid runs are decoded. Plus a «skeleton» of each: invisible characters
// (Default_Ignorable: zero-width · soft hyphen · fillers · tag block) taken out and Cyrillic / Greek look-alikes read as Latin.
// → [text, …] (NFKC each, duplicates dropped).
const BSL = String.fromCharCode(92)
const U_ESC = new RegExp(BSL + BSL + 'u([0-9a-fA-F]{4})', 'g')
function decodeRun(m) {
  try { return decodeURIComponent(m) } catch (err) { return m.replace(/%([0-9A-Fa-f]{2})/g, (_, h) => (parseInt(h, 16) < 0x80 ? String.fromCharCode(parseInt(h, 16)) : '%' + h)) }
}
function decodeOnce(s) {
  return s.replace(/(?:%[0-9A-Fa-f]{2})+/g, decodeRun)
    .replace(/&#(\d{1,6});/g, (m, d) => (Number(d) < 0x110000 ? String.fromCodePoint(Number(d)) : m))
    .replace(/&#x([0-9a-fA-F]{1,6});/g, (m, h) => (parseInt(h, 16) < 0x110000 ? String.fromCodePoint(parseInt(h, 16)) : m))
    .replace(U_ESC, (_, h) => String.fromCharCode(parseInt(h, 16))).normalize('NFKC')
}
const LOOK = { 'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'у': 'y', 'х': 'x', 'і': 'i', 'ј': 'j', 'ѕ': 's', 'ԁ': 'd', 'ӏ': 'l',
  'А': 'A', 'В': 'B', 'Е': 'E', 'К': 'K', 'М': 'M', 'Н': 'H', 'О': 'O', 'Р': 'P', 'С': 'C', 'Т': 'T', 'Х': 'X',
  'α': 'a', 'ε': 'e', 'ο': 'o', 'ρ': 'p', 'τ': 't', 'ν': 'v', 'Α': 'A', 'Ε': 'E', 'Ο': 'O', 'Ρ': 'P', 'Τ': 'T' }
const LOOK_RE = new RegExp('[' + Object.keys(LOOK).join('') + ']', 'g')
function skeleton(s) { return s.replace(/\p{Default_Ignorable_Code_Point}/gu, '').replace(LOOK_RE, c => LOOK[c]) }
export function decodings(t) {
  const out = [t]
  let cur = t
  for (let i = 0; i < 6; i++) {
    const next = decodeOnce(cur)
    if (next === cur) break
    out.push(next); cur = next
  }
  for (const s of [...out]) { const k = skeleton(s); if (!out.includes(k)) out.push(k) }
  return out
}

function secretOne(t) {
  if (redact(t) !== t) return 'secret'
  for (const [code, re] of EXTRA_SECRET) if (re.test(t)) return 'secret:' + code
  const s = shapedHit(t)
  return s ? 'secret:' + s : ''
}
// The secret table alone — also what an id field (session_id · source_krefs · revises) is held to (재검 F3).
// A hit found only after decoding carries «@decoded».
export function secretVerdict(text) {
  const t = String(text == null ? '' : text).normalize('NFKC')
  if (!t) return ''
  const all = decodings(t)
  for (let i = 0; i < all.length; i++) { const v = secretOne(all[i]); if (v) return i ? v + '@decoded' : v }
  return ''
}
function restOne(t, terms) {
  // the number checks read the text with its dates taken out — «계좌 정리 2026-10-24» is a date, not an account (재검 F4)
  const nd = t.replace(ANY_DATE_G, ' ')
  for (const [code, re] of PII) if (re.test(nd)) return 'personal:' + code
  if (cardHit(nd)) return 'personal:card'
  if (isTurnDump(t) || /\[(?:답변|사용자)\]/.test(t) || /^(?:Human|User|Assistant):/m.test(t)) return 'transcript'
  const low = t.toLowerCase()
  for (const w of terms) if (low.includes(w.toLowerCase())) return 'blocked-term'
  return ''
}
// → '' (clean) or a reason code. Not the text itself — the code goes to the log and the refusal.
export function textVerdict(text, terms = []) {
  const t = String(text == null ? '' : text).normalize('NFKC')
  if (!t) return ''
  const sv = secretVerdict(t)
  if (sv) return sv
  const all = decodings(t)
  for (let i = 0; i < all.length; i++) { const v = restOne(all[i], terms); if (v) return i ? v + '@decoded' : v }
  return ''
}

// Every string inside a value, with whether it sits in an id the server handed out: the top-level session_id, anything
// under the top-level source_krefs, a capture's revises. Only those exact places are ids — a key named «session_id»
// anywhere else is ordinary text (재검 F3).
function leaves(v, path, out) {
  if (typeof v === 'string') out.push([isIdPath(path), v])
  else if (Array.isArray(v)) v.forEach((x, i) => leaves(x, [...path, i], out))
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) leaves(x, [...path, k], out)
  return out
}
function isIdPath(p) {
  if (p[0] === 'session_id') return p.length === 1
  if (p[0] === 'source_krefs') return true
  return p[0] === 'captures' && typeof p[1] === 'number' && p[2] === 'revises' && p.length <= 4
}
// An absolute date in a title. The official examples carry «Oct 24, 2026» · «on Mar 27» as well as ISO (재검 F5):
// ISO / dotted / slashed with a 20xx year · 2026년 10월 24일 · 10월 24일 · Oct 24(, 2026) · 24 Oct(ober)( 2026).
const MON = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?'
const DATE_SRC = [
  '(?<!\\d)20\\d{2}[-./](?:0?[1-9]|1[0-2])[-./](?:0?[1-9]|[12]\\d|3[01])(?!\\d)',
  '(?:20\\d{2}\\s*년\\s*)?(?:0?[1-9]|1[0-2])\\s*월\\s*(?:0?[1-9]|[12]\\d|3[01])\\s*일',
  `(?<![a-z])${MON}\\s+(?:0?[1-9]|[12]\\d|3[01])(?!\\d)(?:(?:st|nd|rd|th))?(?:,?\\s+20\\d{2})?`,
  `(?<!\\d)(?:0?[1-9]|[12]\\d|3[01])\\s+${MON}(?![a-z])(?:,?\\s+20\\d{2})?`,
].join('|')
const DATE = new RegExp(DATE_SRC, 'i')
const ANY_DATE_G = new RegExp(DATE_SRC, 'gi')
function lines(s) { return String(s).split(/\r?\n/).filter(x => x.trim()).length }

// The reflect arguments (server tools/list 10-19: 9 fields) out of a tool.call event — the engine puts a tool's input on
// the event itself (ui lane sigOf reads e.command / e.skill); an «input» object is read too in case a version nests it.
export const REFLECT_FIELDS = Object.freeze(['session_id', 'response', 'captures', 'source_krefs', 'space_path', 'discover_edges',
  'idempotency_prefix', 'user_id', 'context'])
// The engine's own keys on a tool.call event (ToolCallReserved · AgentLoop · ToolRequestMeta) — never sent to the tool.
const ENGINE_KEYS = Object.freeze(['tool', 'tool_use_id', 'consent', 'agentId', 'requestMeta'])
// Every argument the call carries, not only the known fields (재검 F1·F3: an extra «input» object or an unknown field
// went out unchecked) — the leaves check reads all of it. A nested «input» object is merged in only when the call has no
// top-level response (a version that nests the arguments); otherwise it stays one more argument whose text is checked.
export function reflectArgs(e) {
  const src = e && typeof e === 'object' ? e : {}
  const own = Object.prototype.hasOwnProperty
  const out = {}
  for (const [k, v] of Object.entries(src)) if (!ENGINE_KEYS.includes(k)) out[k] = v
  const inner = src.input
  if (!own.call(src, 'response') && inner && typeof inner === 'object' && !Array.isArray(inner)) {
    delete out.input
    for (const [k, v] of Object.entries(inner)) if (!own.call(out, k)) out[k] = v
  }
  return out
}

// The reflect check. args = reflectArgs(event).
// → { code, why } — code '' = pass. why = the refusal the model reads: what to fix, never the matched text.
export function reflectVerdict(args, k, terms = [], usedToday = 0) {
  const a = args && typeof args === 'object' ? args : {}
  const bad = (code, fix) => ({ code, why: refusal(code, fix) })
  for (const f of FIELDS_NOT_ALLOWED) if (f in a && a[f] !== undefined) return bad('field:' + f, `칸 «${f}» 는 봇 쓰기에 쓰지 않습니다 — 빼고 다시`)
  // a model that calls reflect before its schema is loaded sends captures as a JSON string (10-19 실물 2건 · replay):
  // read it as the list it encodes and check that; the call itself goes on unchanged (the server judges the shape).
  let caps = a.captures === undefined ? [] : a.captures
  if (typeof caps === 'string') { try { caps = JSON.parse(caps) } catch (err) { return bad('captures', 'captures 는 목록이어야 합니다') } }
  if (!Array.isArray(caps)) return bad('captures', 'captures 는 목록이어야 합니다')
  if (caps.length > k.maxCaptures) return bad('captures:many', `한 번에 ${k.maxCaptures}개까지 — 정해진 결정·선호·사실·교정만 고르세요`)
  if (caps.length && usedToday + caps.length > k.perDay) return bad('per-day',`오늘 이 세션 구미호 쓰기 ${usedToday}건 = 상한 ${k.perDay} — 일상 턴은 쓰지 않습니다(결과 파일·대장에 남기세요)`)
  // response is the server's one required field — missing = the arguments are not where this check reads them (or the
  // call is malformed): refused, so a shape change never turns the check into «nothing to look at = pass».
  const resp = a.response
  if (typeof resp !== 'string' || !resp.trim()) return bad('response', 'response(답의 요지 한두 문장)는 꼭 넣어야 합니다')
  if (resp.length > k.maxResponseChars || lines(resp) > 3) return bad('response:long', `response = 답의 요지 한두 문장(${k.maxResponseChars}자 안) — 답 원문을 붙이지 마세요`)
  const top = a.space_path
  if (top !== undefined && (typeof top !== 'string' || top.length > k.maxSpaceChars)) return bad('space', 'space_path 는 짧은 공간 이름 하나')
  for (const c of caps) {
    if (!c || typeof c !== 'object' || Array.isArray(c)) return bad('capture', '각 capture 는 {type, title, content, space_hint} 칸을 가진 항목')
    if (!KUMIHO_TYPES.includes(c.type)) return bad('type', `type = ${KUMIHO_TYPES.join(' | ')} 중 하나(결정·선호·사실·교정만 남깁니다)`)
    if (typeof c.title !== 'string' || !c.title.trim() || c.title.length > k.maxTitleChars) return bad('title', `제목 = 짧게(${k.maxTitleChars}자 안)`)
    if (!DATE.test(c.title)) return bad('title:date', '제목에 절대 날짜를 넣으세요(예: «주간 보고 금요일로 정함 2026-10-24»)')
    if (typeof c.content !== 'string' || !c.content.trim()) return bad('content', 'content = 자기 말로 한두 문장')
    if (c.content.length > k.maxContentChars || lines(c.content) > k.maxContentLines) return bad('content:long', `content = 자기 말로 한두 문장(${k.maxContentChars}자 · ${k.maxContentLines}줄 안) — 대화 원문·파일 통째 ❌`)
    const hint = typeof c.space_hint === 'string' && c.space_hint.trim() ? c.space_hint : top
    if (typeof hint !== 'string' || !hint.trim()) return bad('space:none', 'space_hint 를 넣으세요 — engage 결과 kref 의 공간 이름을 그대로, 맞는 게 없으면 decisions · preferences · facts · corrections')
    if (hint.length > k.maxSpaceChars) return bad('space', 'space_hint 는 짧은 공간 이름 하나')
  }
  // every string of every argument (known or not): ids are opaque, so only the secret table runs on them (a token pasted
  // as an id still goes); everything else gets the full check
  for (const [isId, text] of leaves({ ...a, captures: caps }, [], [])) {
    // an id's own hex run (a kref's item hash) is what ids are made of — taken out; a token shape (xoxb-, sk-, ghp_ …) stays
    const v = isId ? secretVerdict(String(text).replace(/[0-9a-f]{16,}/gi, '')) : textVerdict(text, terms)
    if (v) return bad(v, v.startsWith('personal') ? '사람의 연락처·주민번호·카드·계좌는 남기지 않습니다 — 빼고 다시' : v.startsWith('transcript') ? '대화 원문은 남기지 않습니다 — 자기 말로 한 줄' : v.startsWith('blocked-term') ? '설정의 막는 낱말이 들어 있습니다 — 빼고 다시' : '비밀·토큰·키 모양 글이 있습니다 — 빼고 다시(같은 글로 재시도 ❌)')
  }
  // 11-17 2바퀴: a label in one field and its value in the next (title «…토큰 교체 …» + content «새 값 …») — every non-id string
  // joined, the secret table only
  const joined = leaves({ ...a, captures: caps }, [], []).filter(([isId]) => !isId).map(([, t]) => String(t)).join(' ')
  const jv = secretVerdict(joined)
  if (jv) return bad(jv, '비밀·토큰·키 모양 글이 있습니다(이름과 값이 다른 칸에 나뉘어 있어도) — 빼고 다시(같은 글로 재시도 ❌)')
  return { code: '', why: '', captures: caps.length }
}
export function refusal(code, fix) { return `구미호 쓰기 거절(${code}): ${fix}. 규칙 = 결정·선호·사실·교정이 정해진 순간 한 줄 · 제목에 날짜 · 자기 말로 · 비밀·토큰·고객사 사람 이름·연락처 ❌.` }

// The other write tools: the bot's write path is reflect alone (store = the low-level path the 10-08~18 md dumps took).
export function otherWriteLine(tool) { return refusal('tool', `${tool} 는 봇이 쓰지 않습니다 — 봇의 구미호 쓰기는 kumiho_memory_reflect 하나`) }
// A 하위 never writes Kumiho (K2): the lesson goes to the result file and the parent saves it after its re-check.
export const CHILD_KUMIHO_LINE = '구미호 쓰기 거절(하위 세션): 하위는 구미호에 쓰지 않습니다 — 결과 파일 «## 교훈(부모가 기억으로 옮김)» 칸에 적으면 부모가 재검 뒤 남깁니다.'

// A reflect answered «session_required» wrote nothing (the server's first-call handshake) — not counted.
export function sessionRequired(result) {
  try { return /session_required/.test(typeof result === 'string' ? result : JSON.stringify(result)) } catch (err) { return false }
}
// session_id = the server's, never invented (reflect tool text «Never reuse an ID from another conversation or invent
// one»). Isolated run p1b 10-24: sonnet made one up from the Slack thread («slack-<channel>-<ts>») — two bots in one
// thread would then share one server buffer. The ids a session_required answer hands out are kept per conversation;
// an id the server never gave is refused. The real answer's exact shape was not seen (no live handshake on record) —
// when a session_required answer carries no readable id, this rule stands down for the conversation (never blocks the
// real retry). → the ids found (string[]).
export function issuedSessionIds(result) {
  let t = ''
  try { t = typeof result === 'string' ? result : JSON.stringify(result) } catch (err) { return [] }
  const out = []
  for (const m of String(t).matchAll(/session_id\\*"\s*:\s*\\*"([A-Za-z0-9_.:@\/+=-]{1,512}?)\\*"/g)) if (!out.includes(m[1])) out.push(m[1])
  return out
}
// → '' or the refusal code. issued = Set of server ids this conversation · unknown = a handshake answer had no readable id.
export function sessionIdVerdict(id, issued, unknown) {
  if (id === undefined || id === null || id === '') return ''
  if (typeof id !== 'string') return 'session_id'
  if (unknown || (issued && issued.has(id))) return ''
  return 'session_id'
}
export const SESSION_ID_FIX = 'session_id 는 서버가 준 값만 씁니다(지어내기 ❌) — 이 대화에서 아직 못 받았으면 session_id 를 빼고 부르세요, 서버가 새 id 를 줍니다'

// KST calendar day of a ms clock (the per-day cap resets at KST midnight).
export function kstDay(ms) { return Number.isFinite(ms) && ms > 0 ? new Date(ms + 9 * 3600000).toISOString().slice(0, 10) : '' }

// A reflect from a subagent loop (e.agentId — engine ToolCallInput AgentLoop) is not the bot's own conversation.
// memory.kumiho.enabled is the write switch too (30 s settings cache): off = no reflect, so turning it off stops the
// writes as fast as the reminder and the descriptions — the settings-file deny is the second, restart-time wall.
export const KUMIHO_OFF_LINE = '구미호 쓰기 거절(꺼짐): 이 봇의 구미호 쓰기가 설정에서 꺼져 있습니다 — 정해진 결정은 결과 파일·대장에 남기세요.'
export const SUBAGENT_KUMIHO_LINE ='구미호 쓰기 거절(서브에이전트): 구미호 쓰기는 봇 본 대화가 합니다 — 정해진 결정은 결과로 돌려주세요.'

// ── the reminder line ─────────────────────────────────────────────────────────────────────────────────────────────
// The moment for the reminder (recall.js newTaskMoment over the reminder's own seen set) + whose message it is.
// ownerMsg = the moment's message is the owner's (memory.recall.owner_ids) · ownerTurn = no moment, and the prompt is
// exactly one owner message (a reply in a seen thread — where 주인 usually settles things). Pure: the caller marks keys.
export function kumihoMoment(text, seen, fresh, owners = []) {
  const got = newTaskMoment(text, seen, fresh, owners)
  const msgs = channelMessages(text)
  let ownerMsg = false
  if (got.moment) {
    const m = msgs.filter(x => x.body === got.moment.body).pop()
    ownerMsg = Boolean(m && isOwnerMsg(m, owners))
  }
  const ownerTurn = !got.moment && msgs.length === 1 && isOwnerMsg(msgs[0], owners)
  return { moment: got.moment, keys: got.keys, ownerMsg, ownerTurn }
}
// names = this session's tool names. moment = recall.js newTaskMoment's moment (or null). ownerTurn = a single owner
// message in a seen thread. engage named only where it exists; the reflect clause only where reflect exists (the engine
// deny decides) and only for the owner's own message (official: when the USER settles something).
export function kumihoLine(names, moment, ownerMsg, ownerTurn) {
  const engage = (names || []).find(n => /^mcp__.+?__kumiho_memory_engage$/.test(String(n))) || ''
  const reflect = (names || []).find(n => /^mcp__.+?__kumiho_memory_reflect$/.test(String(n))) || ''
  const rClause = reflect ? ` 주인이 이 글로 기억해 달라고 하거나 결정·선호·사실·교정을 정하면 답 끝에 ${reflect} 로 한 줄(제목에 날짜 · 자기 말로 · 비밀·고객사 사람 이름·연락처 ❌) — 아니면 쓰지 않음.` : ''
  if (moment && engage) {
    const head = moment.why === 'owner-past-ref' ? '지난 일을 묻는 글 — 이 대화와 위 기억 블록에 답이 없으면' : '지난 결정·선호가 이 일의 답을 바꿀 수 있으면'
    return `[mods 구미호] ${head} 답 전에 ${engage} 1회(지금 글에서 뽑은 짧은 질의 · 비밀 ❌) — 이 대화나 위 기억 블록에 근거가 이미 보이면 건너뜀.${ownerMsg ? rClause : ''}`
  }
  if (!moment && ownerTurn && reflect) return `[mods 구미호]${rClause}`
  return ''
}
