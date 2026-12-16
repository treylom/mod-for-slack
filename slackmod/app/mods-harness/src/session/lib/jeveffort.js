// lane: session · 11-09 Jev child effort (주인 11-09 00:0x DM 0000000000.000000 «기본 추론을 xhigh 로 · 지금은 상황 따라
// low~high 로 스폰되도록 · jev 확률 0.6 으로» · 내부 작업 기록 · 설계 = run/bot-NNNNNN-2/result.md 설계 메모).
// PURE: no `$`, no I/O — index.js does the judge process, the record line and the spawn.
//
// spawn_child with no effort → the judge (Jev, through the vault wrapper jev_effort.py · boundary effort1) reads the task and
// gives a probability to each of low / medium / high. The best one is used when its probability is ≥ 0.60; otherwise (or on
// any failure) the configured session.default_effort stays. The cap (child_effort_cap) applies after, as before.
// Never asked: the parent gave an effort · long_project true · mode off · no argv. Jev never picks xhigh or max.

export const JEV_EFFORT_MODES = Object.freeze(['off', 'shadow', 'on'])
export const JEV_EFFORT_RECORD = 'jev-effort.jsonl'
export const JEV_EFFORT_BOUNDARY = 'effort1'
export const JEV_EFFORT_LABELS = Object.freeze(['low', 'medium', 'high'])
export const JEV_EFFORT_MIN_P = 0.6          // fixed (주인 «0.6») — not a config value
export const JEV_EFFORT_DEFAULTS = Object.freeze({ mode: 'off', argv: null, timeout_ms: 2500 })

const expand = (p, home) => (typeof p === 'string' ? p.replace(/^\$HOME(?=\/|$)/, home || '').replace(/^~(?=\/|$)/, home || '') : p)

// session.jev_effort → { mode, argv, timeout_ms (1000–5000, default 2500) }. A bad mode = off · no usable argv = off.
export function jevEffortConfig(raw, home) {
  const s = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const argv = Array.isArray(s.argv) && s.argv.length && s.argv.every((x) => typeof x === 'string' && x) ? s.argv.map((x) => expand(x, home)) : null
  const t = Number(s.timeout_ms)
  return {
    mode: JEV_EFFORT_MODES.includes(s.mode) && argv ? s.mode : 'off',
    argv,
    timeout_ms: Number.isInteger(t) && t >= 1000 && t <= 5000 ? t : JEV_EFFORT_DEFAULTS.timeout_ms,   // under 1 s = python start alone eats it
  }
}

// whether to ask at all — the first reason not to is named (cost 0)
export function effortAskCheck({ je, input }) {
  if (input && input.effort != null) return { why: 'given' }
  if (input && input.long_project === true) return { why: 'long_project' }
  if (!je || je.mode === 'off' || !je.argv) return { why: 'off' }
  return { why: null }
}

// the request the wrapper reads (700 ms = python start + import + the wrapper's own alarm margin, as in jevroute)
export function effortRequest(input, timeoutMs) {
  return { v: 1, boundary: JEV_EFFORT_BOUNDARY, task: String((input && input.task) || ''), type: (input && typeof input.type === 'string' && input.type) || null,
    timeout_s: Math.max(0.2, ((timeoutMs || JEV_EFFORT_DEFAULTS.timeout_ms) - 700) / 1000) }
}

const isP = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1

// → { verdict: 'pick' | 'low-p' | 'fail', pick, p, probs, why }
//   reads `probs` only (not chosen / confidence) · all three labels must be numbers in [0, 1] · a tie goes to the lower effort
export function decideEffort(resp) {
  if (!resp || typeof resp !== 'object') return { verdict: 'fail', why: 'no-answer' }
  if (resp.ok !== true) return { verdict: 'fail', why: String(resp.reason || 'not-ok').slice(0, 120) }
  const probs = resp.probs && typeof resp.probs === 'object' && !Array.isArray(resp.probs) ? resp.probs : null
  if (!probs) return { verdict: 'fail', why: 'no-probabilities' }
  for (const l of JEV_EFFORT_LABELS) if (!isP(probs[l])) return { verdict: 'fail', why: `bad-probability ${l}` }
  const clean = {}
  for (const l of JEV_EFFORT_LABELS) clean[l] = probs[l]
  let best = JEV_EFFORT_LABELS[0]
  for (const l of JEV_EFFORT_LABELS) if (clean[l] > clean[best]) best = l
  const p = clean[best]
  if (p >= JEV_EFFORT_MIN_P) return { verdict: 'pick', pick: best, p, probs: clean }
  return { verdict: 'low-p', pick: best, p, probs: clean, why: `best ${best} ${p.toFixed(2)} < ${JEV_EFFORT_MIN_P.toFixed(2)}` }
}

// the effort fed to the cap + where it came from. source: given · jev · default:long_project · default:off · default:shadow ·
// default:low-p · default:fail
export function chooseEffort({ input, defaultEffort, check, dec, mode }) {
  if (check && check.why === 'given') return { effort: input.effort, source: 'given', fell: false }
  if (check && check.why) return { effort: defaultEffort, source: `default:${check.why}`, fell: true }
  if (!dec || dec.verdict === 'fail') return { effort: defaultEffort, source: 'default:fail', fell: true }
  if (dec.verdict !== 'pick') return { effort: defaultEffort, source: 'default:low-p', fell: true }
  if (mode !== 'on') return { effort: defaultEffort, source: 'default:shadow', fell: true }
  return { effort: dec.pick, source: 'jev', fell: false }
}

// one line for the spawn reply (Korean-free: the reply's other lines are English)
const pf = (p) => (isP(p) ? p.toFixed(2) : '?')
export function effortReplyLine(ch, dec, finalEffort) {
  if (ch.source === 'given') return null
  if (ch.source === 'jev') return `effort: ${finalEffort} (Jev picked ${dec.pick} ${pf(dec.p)} ≥ ${pf(JEV_EFFORT_MIN_P)})`
  if (ch.source === 'default:low-p') return `effort: ${finalEffort} (config default — Jev best ${dec.pick} ${pf(dec.p)} < ${pf(JEV_EFFORT_MIN_P)})`
  if (ch.source === 'default:shadow') return `effort: ${finalEffort} (config default — Jev shadow: would pick ${dec.pick} ${pf(dec.p)})`
  if (ch.source === 'default:fail') return `effort: ${finalEffort} (config default — Jev failed: ${String((dec && dec.why) || 'no answer').slice(0, 80)})`
  return null     // default:off · default:long_project — as before, nothing to say
}

// ── record (<state_dir>/<parent id>.jev-effort.jsonl · one line per spawn · the task's first line only, clipped) ──
const clip = (s, n) => { const a = Array.from(String(s || '').split('\n')[0].replace(/\s+/g, ' ').trim()); return a.length > n ? a.slice(0, n - 1).join('') + '…' : a.join('') }
// the same masks as the vault client (typesafe_judge._MASK, same order and patterns) for the shapes a task line may carry
export function maskLine(s) {
  return String(s || '')
    .replace(/apikey_[A-Za-z0-9_\-]{8,}/g, 'apikey_***')
    .replace(/bearer\s+[A-Za-z0-9._\-]{12,}/gi, 'Bearer ***')
    .replace(/sk-[A-Za-z0-9_\-]{12,}/g, 'sk-***')
    .replace(/([A-Z][A-Z0-9_]*_(?:API_)?KEY|TOKEN)=\S+/g, '$1=***')
    .replace(/xox[abposr]-[A-Za-z0-9\-]{8,}/g, 'xox?-***')          // + Slack tokens (not in _MASK; a task line may quote one)
}
export function effortRecord({ at, bot, parent, child, input, defaultEffort, ch, dec, finalEffort, lowered, latencyMs, mode }) {
  return {
    at, kind: 'spawn', bot: bot || null, parent: parent || null, child: child || null, mode: mode || 'off',
    source: ch.source, asked: input && input.effort != null ? input.effort : null, default: defaultEffort,
    pick: dec && dec.pick ? dec.pick : null, p: dec && isP(dec.p) ? dec.p : null, probs: dec && dec.probs ? dec.probs : null,
    fell: ch.fell === true, effort: finalEffort, lowered: lowered || null,
    latency_ms: Number.isFinite(latencyMs) ? latencyMs : null, judge_ms: dec && Number.isFinite(dec.judge_ms) ? dec.judge_ms : null,
    why: dec && dec.why ? dec.why : null, task_first: clip(maskLine(String((input && input.task) || '').split('\n')[0]), 80),
  }
}
export const effortRecordLine = (o) => JSON.stringify(o) + '\n'
