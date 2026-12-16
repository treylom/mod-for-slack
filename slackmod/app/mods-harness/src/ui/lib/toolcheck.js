// 10-26 세션 도구 점검표 (주인 10-26 00:44 «직접 조회할 방법 없었나요» → 00:52 «예» · 봇 하위 세션).
// At session start the ui lane measures, with the bot's hands at zero, what this session can reach: PATH and
// `command -v` for the tools a bot leans on, the engine's own --plugin-dir / --mcp-config / --setting-sources, the bot
// name env and the folder — one JSON line in <session.state_dir>/toolcheck/<id>.json, a summary in the live record and
// «도구 점검: 정상 N/N · 빠짐 X» on the ▣ line. Criterion reused from bot-NNNNNN verify_bot.sh (process argv
// --plugin-dir + process env PATH): the codex-made bots' broken form was 2 plugin dirs + a 5-entry PATH.
// Pure: the two shell texts run through $.process.run (index.js runToolcheck); every parse and judgment is here.

// The tools a bot's own work reaches for (the 10-26 incident: codex·ouroboros missing from a 5-entry PATH).
export const TOOLCHECK_TOOLS = Object.freeze(['codex', 'ouroboros', 'aside', 'node', 'python3', 'git'])
// Also located, never judged: which `claude` a Bash call would start (may differ from the engine binary).
export const TOOLCHECK_EXTRA = Object.freeze(['claude'])

// One probe: «path\t<PATH>» · «cmd\t<name>\t<where or empty>» per tool · «argv\t<match>\t<pid>\t<command line>» for the
// engine. The engine is found by walking up from this shell (≤6 steps): first the ancestor whose command line holds
// «--session-id <this session's id>» ($1), else the first one that looks like a claude binary. Nothing else is printed
// (no environment dump, no ps -E): the bot name env is read in the module with literal names.
export const PROBE_SH = [
  'sid=$1; shift',
  'printf "path\\t%s\\n" "$PATH"',
  'for t do p=$(command -v "$t" 2>/dev/null); case "$p" in /*) ;; *) p="";; esac; printf "cmd\\t%s\\t%s\\n" "$t" "$p"; done',
  'pid=$PPID; i=0; first=""',
  'while [ "$i" -lt 6 ] && [ -n "$pid" ] && [ "$pid" -gt 1 ] 2>/dev/null; do',
  '  a=$(ps -o command= -p "$pid" 2>/dev/null | tr "\\n\\t" "  ")',
  '  if [ -n "$sid" ]; then case "$a" in *"--session-id $sid"*) printf "argv\\tsession-id\\t%s\\t%s\\n" "$pid" "$a"; exit 0;; esac; fi',
  '  if [ -z "$first" ]; then case "$a" in *claude*) first="$pid";; esac; fi',
  '  pid=$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d " "); i=$((i+1))',
  'done',
  'if [ -n "$first" ]; then printf "argv\\tclaude-name\\t%s\\t%s\\n" "$first" "$(ps -o command= -p "$first" 2>/dev/null | tr "\\n\\t" "  ")"; fi',
  'exit 0',
].join('\n')

// Per plugin dir: «count\t<skills>\t<agents>\t<dir>» (skills/*/SKILL.md · agents/*.md — one level, never recursive).
export const COUNT_SH = [
  'for d do',
  '  s=0; for f in "$d"/skills/*/SKILL.md; do [ -f "$f" ] && s=$((s+1)); done',
  '  a=0; for f in "$d"/agents/*.md; do [ -f "$f" ] && a=$((a+1)); done',
  '  [ -d "$d" ] || { s=-1; a=-1; }',
  '  printf "count\\t%s\\t%s\\t%s\\n" "$s" "$a" "$d"',
  'done',
  'exit 0',
].join('\n')

export function parseProbe(stdout) {
  const out = { path: null, cmds: {}, argv: null, match: null, pid: null }
  for (const line of String(stdout || '').split('\n')) {
    const f = line.split('\t')
    if (f[0] === 'path' && f.length >= 2) out.path = f.slice(1).join('\t')
    else if (f[0] === 'cmd' && f.length >= 3 && f[1]) out.cmds[f[1]] = f[2] || null
    else if (f[0] === 'argv' && f.length >= 4) { out.match = f[1]; out.pid = Number(f[2]) || null; out.argv = f.slice(3).join('\t') }
  }
  // the probe's first line is always «path»: without it the shell did not run the probe (a stub, a cut-off run) —
  // not measured, so «못 잼» and never «0/6 · 빠짐 everything»
  if (out.path === null) out.cmds = null
  return out
}

export function parseCounts(stdout) {
  const out = []
  for (const line of String(stdout || '').split('\n')) {
    const f = line.split('\t')
    if (f[0] !== 'count' || f.length < 4) continue
    const n = (v) => { const x = Number(v); return Number.isFinite(x) && x >= 0 ? x : null }
    out.push({ dir: f.slice(3).join('\t'), skills: n(f[1]), agents: n(f[2]) })
  }
  return out
}

// `ps -o command=` joins argv with one space and quotes nothing: split on single spaces so an empty value
// (--setting-sources '') stays an empty token. A value with a space in it cannot be told apart — known limit.
// --plugin-dir takes one value each time (a child's first prompt follows it) · --mcp-config takes values up to the next
// flag (the CLI's <configs...>) · --settings is dropped on purpose (never stored).
export function parseArgv(line) {
  const out = { plugin_dirs: [], mcp_configs: [], setting_sources: null, session_id: null }
  if (typeof line !== 'string' || !line) return out
  const t = line.split(' ')
  const isFlag = (s) => typeof s === 'string' && s.startsWith('--')
  for (let i = 0; i < t.length; i++) {
    const k = t[i]
    if (k === '--plugin-dir') { if (i + 1 < t.length && !isFlag(t[i + 1]) && t[i + 1]) out.plugin_dirs.push(t[++i]) }
    else if (k.startsWith('--plugin-dir=')) out.plugin_dirs.push(k.slice(13))
    else if (k === '--mcp-config') { while (i + 1 < t.length && !isFlag(t[i + 1])) { const v = t[++i]; if (v) out.mcp_configs.push(v) } }
    else if (k === '--setting-sources') { out.setting_sources = i + 1 < t.length && !isFlag(t[i + 1]) ? t[++i] : '' }
    else if (k.startsWith('--setting-sources=')) out.setting_sources = k.slice(18)
    else if (k === '--session-id' && i + 1 < t.length) out.session_id = t[++i]
  }
  return out
}

// MCP server names of one config text: keys of mcpServers (names only, never the commands or env inside).
export function mcpNames(text) {
  try {
    const j = JSON.parse(String(text))
    const s = j && typeof j === 'object' && j.mcpServers && typeof j.mcpServers === 'object' ? j.mcpServers : null
    return s ? Object.keys(s).filter((k) => typeof k === 'string').slice(0, 40) : null
  } catch (err) {
    return null
  }
}

export function pathEntries(path) {
  return typeof path === 'string' ? path.split(':').filter((p) => p !== '') : []
}

// ok = tools `command -v` found · missing = the rest, in TOOLCHECK_TOOLS order · measured = the probe ran.
export function judgeTools(cmds) {
  const c = cmds && typeof cmds === 'object' ? cmds : null
  if (!c) return { measured: false, ok: 0, total: TOOLCHECK_TOOLS.length, missing: [] }
  const missing = TOOLCHECK_TOOLS.filter((t) => !c[t])
  return { measured: true, ok: TOOLCHECK_TOOLS.length - missing.length, total: TOOLCHECK_TOOLS.length, missing }
}

// The one line every reader shows (▣ line · live record readers · a later Slack board line).
export function toolcheckText(j) {
  if (!j || !j.measured) return '도구 점검: 못 잼'
  const head = '도구 점검: 정상 ' + j.ok + '/' + j.total
  return j.missing && j.missing.length ? head + ' · 빠짐 ' + j.missing.join('·') : head
}

// The JSON record (one line). in = { at, ms, version, cwd, env, probe, counts, mcp } — all already measured.
export function toolcheckRecord(input) {
  const i = input || {}
  const probe = i.probe || { path: null, cmds: null, argv: null, match: null, pid: null }
  const argv = parseArgv(probe.argv)
  const counts = Array.isArray(i.counts) ? i.counts : []
  const byDir = new Map(counts.map((c) => [c.dir, c]))
  const j = judgeTools(probe.cmds)
  const cmds = {}
  for (const t of [...TOOLCHECK_TOOLS, ...TOOLCHECK_EXTRA]) cmds[t] = probe.cmds && probe.cmds[t] ? probe.cmds[t] : null
  return {
    version: 1,
    at: i.at || null,
    ms: Number.isFinite(i.ms) ? i.ms : null,
    id: i.id || null,
    session_uuid: i.uuid || null,
    claude_version: i.version || null,
    cwd: i.cwd || null,
    env: i.env || {},
    path: pathEntries(probe.path),
    cmds,
    engine: { match: probe.match || null, pid: probe.pid || null, session_id: argv.session_id },
    setting_sources: argv.setting_sources,
    plugin_dirs: argv.plugin_dirs.map((d) => {
      const c = byDir.get(d)
      return { dir: d, skills: c ? c.skills : null, agents: c ? c.agents : null }
    }),
    mcp: (i.mcp || []).map((m) => ({ config: m.config, servers: m.servers })),
    summary: { ok: j.ok, total: j.total, missing: j.missing, measured: j.measured, text: toolcheckText(j) },
  }
}

// What rides in the live record (small) and what the ▣ line reads.
export function toolcheckSummary(rec) {
  const s = rec && rec.summary
  if (!s) return null
  return { ok: s.ok, total: s.total, missing: [...(s.missing || [])], measured: s.measured === true, at: rec.at || null }
}

// The ▣ line's piece — an alarm, quiet while all is well: missing = amber «도구 3/6 · 빠짐 codex·ouroboros» · all there,
// not measured, none yet = nothing (the ▣ line stays exactly as before; «정상 6/6» lives in the record and the live file).
// `cut: 'tail'` = a narrow line folds it before the model cell (band.js sysLine).
export function toolcheckSegments(tc) {
  if (!tc || !tc.measured || !tc.missing || !tc.missing.length) return []
  return [{ text: ' · ', cut: 'tail' }, { text: '도구 ' + tc.ok + '/' + tc.total + ' · 빠짐 ' + tc.missing.join('·'), color: 'amber', cut: 'tail' }]
}
