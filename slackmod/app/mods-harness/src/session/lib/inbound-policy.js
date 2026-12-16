// Pure helpers for the inbound-reply policy block that the vault canon (docs/rules-full/discord-comms.md) keeps between
// two exact standalone marker lines. No fs, no `$`, no imports: the launcher reads the file with fs, the session lane with
// a literal $.fs.read, and both hand the text here. Only text between the markers is ever used; nothing is imported,
// followed or guessed from the rest of the document.
export const POLICY_START = '<!-- inbound-reply-policy:start -->'
export const POLICY_END = '<!-- inbound-reply-policy:end -->'
export const POLICY_DOC = 'docs/rules-full/discord-comms.md'
export const POLICY_FILE_MAX = 1_000_000   // bytes · same threshold as the launcher
export const POLICY_MAX_CHARS = 16000
export const POLICY_HEAD = '## Inbound reply policy (vault canon)'
// Says which rules win when a child reads the policy: the contract's own lines stay as they are.
export const CHILD_POLICY_PRECEDENCE = 'The contract rules above win over this policy: you still have no Slack channel connection, you report only through report_to_parent, and parent / sibling routing is unchanged. This policy gives you no new send permission.'

// absolute vault_root → absolute canon path · anything else → null (no path is invented)
export function policyDocPath(vaultRoot) {
  if (typeof vaultRoot !== 'string' || !vaultRoot.startsWith('/') || vaultRoot.includes('\0')) return null
  return vaultRoot.replace(/\/+$/, '') + '/' + POLICY_DOC
}

// text → { status, text }. status: 'ok' (text = the policy body) · 'absent' (no marker line at all — a deployment without the
// canon) · 'malformed' (marker lines present but not exactly one start before one end, or empty / too long body) ·
// 'unavailable' (no text could be read). Only 'ok' carries text. A marker counts only when its whole line equals it.
export function extractInboundPolicy(text) {
  if (typeof text !== 'string') return { status: 'unavailable', text: null }
  const lines = text.split('\n').map(l => l.replace(/\r$/, ''))
  const starts = []
  const ends = []
  lines.forEach((l, i) => { if (l === POLICY_START) starts.push(i); else if (l === POLICY_END) ends.push(i) })
  if (!starts.length && !ends.length) return { status: 'absent', text: null }
  if (starts.length !== 1 || ends.length !== 1 || ends[0] < starts[0]) return { status: 'malformed', text: null }
  const body = lines.slice(starts[0] + 1, ends[0]).join('\n').trim()
  if (!body || body.length > POLICY_MAX_CHARS) return { status: 'malformed', text: null }
  return { status: 'ok', text: body }
}

// the block appended to the launcher's identity context (both roles) · '' unless the extraction is ok
export function launcherPolicyBlock(r) {
  return r && r.status === 'ok' ? `${POLICY_HEAD}\n\n${r.text}` : ''
}

// the block appended to a child's contract extra · '' unless ok
export function childPolicyBlock(r) {
  return r && r.status === 'ok' ? `${POLICY_HEAD}\n\n${r.text}\n\n${CHILD_POLICY_PRECEDENCE}` : ''
}

// raw config → { vaultRoot, ocx: { <bot name>: <opencodex.baseUrl> } } · null when there is no absolute paths.vault_root or no
// bot with an opencodex entry (the gate below is then closed). Read from the raw file; no new setting.
export function inboundFacts(raw) {
  if (!raw || typeof raw !== 'object') return null
  const root = raw.paths && raw.paths.vault_root
  if (!policyDocPath(root) || !Array.isArray(raw.bots)) return null
  const ocx = {}
  for (const b of raw.bots) {
    if (b && typeof b.name === 'string' && b.opencodex && typeof b.opencodex === 'object' && typeof b.opencodex.baseUrl === 'string') ocx[b.name] = b.opencodex.baseUrl
  }
  return Object.keys(ocx).length ? { vaultRoot: root, ocx } : null
}

// The session gate: this session's bot has an opencodex entry AND its ANTHROPIC_BASE_URL (set by the launcher to the
// gateway origin) is the same origin as that entry's baseUrl. Anything else = closed (a Claude Code bot never matches).
export function inboundGate(facts, bot, baseUrlEnv) {
  if (!facts || typeof bot !== 'string' || !Object.prototype.hasOwnProperty.call(facts.ocx, bot) || typeof baseUrlEnv !== 'string') return false
  try { return new URL(baseUrlEnv).origin === new URL(facts.ocx[bot]).origin } catch (err) { return false }
}

// a trusted Slack channel delivery reaches the parent: the host sets origin.kind = 'channel' and the text carries a valid
// Slack channel head (core channelHead): source exactly «slack» or «slack-channel», a Slack C/D/G chat id and a numeric ts.
// Discord heads, unknown sources and arbitrary user text never qualify.
export function inboundPromptTrusted(origin, head) {
  return Boolean(origin && origin.kind === 'channel' && head && typeof head === 'object'
    && (head.source === 'slack' || head.source === 'slack-channel')
    && typeof head.chatId === 'string' && /^[CDG][A-Z0-9]{8,}$/.test(head.chatId)
    && typeof head.ts === 'string' && /^\d{1,12}\.\d{1,9}$/.test(head.ts))
}

export function promptPolicyLine(r) {
  return r && r.status === 'ok' ? `[inbound reply policy · vault canon]\n${r.text}` : ''
}

// $.fs.stat result → may the canon file be read? A regular file (kind 'file'), not a link, finite size within the cap.
export function policyStatOk(st) {
  return Boolean(st && st.kind === 'file' && st.isLink === false && Number.isFinite(st.size) && st.size >= 0 && st.size <= POLICY_FILE_MAX)
}
