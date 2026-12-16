// lane: session · owner: 봇 — 11-15 하네스 점검 T2 · F-19: why a due «fresh» restart has not happened yet.
// Every minute tick that runs while freshState.dueSince is set ends on one of nine paths (index.js freshTick). Each path
// leaves ONE short JSON line in <state_dir>/fresh/rest.log — nothing else changes (no return value, order or side effect).
// Lines: {at, bot, path, why, due_reasons, due_since, why_all} (why_all = 11-19, see restLogLine). Same name (path + why) within one due round = one line per 10 min;
// a new name (or a new due round) = a line at once. The file stops growing at 5 MB (one status line says so). The values
// are code constants, counts and the bot's name — no environment value, token or conversation text goes in.
export const REST_LOG_FILE = 'rest.log'
export const REST_LOG_QUIET_MS = 10 * 60 * 1000
export const REST_LOG_MAX_BYTES = 5 * 1024 * 1024
export const REST_PATHS = Object.freeze(['rest_false', 'drained', 'clear_path', 'self_or_pane_unread', 'no_restart_mode',
  'lock_held_by_other', 'lock_takeover_failed', 'lock_retake_failed', 'run_shell_failed', 'restart_launched'])
export const REST_LOG_TIMEOUT_MS = 5000      // the append never holds the tick longer (verifier 11-16: a FIFO / stuck disk)
export const REST_LOG_FULL_TEXT = 'fresh: 쉼 기록이 5MB 에 닿아 더 적지 않습니다 — 새로 켜기 동작은 그대로입니다'
// append one line: refuses a symlink or anything not a plain file (a FIFO would block) · makes the folder if missing · exit 4 = the line would pass the cap (not written)
export const REST_LOG_SH = 'umask 077; f=$1; m=$2; n=$3; d=${f%/*}; [ -d "$d" ] || /bin/mkdir -p "$d" || exit 5; [ -L "$f" ] && exit 3; [ -e "$f" ] && [ ! -f "$f" ] && exit 3; s=0; [ -f "$f" ] && s=$(/usr/bin/wc -c < "$f"); [ $(( $s + $n )) -gt "$m" ] && exit 4; cat >> "$f"'

const clip = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, n)
const iso = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString() : null)

export const restLogKey = (path, why, dueSince) => `${path}|${why}|${Number.isFinite(dueSince) ? dueSince : ''}`
// last = { key, at } of the last line this process wrote (or tried to) · null = none yet
// a clock that went back (nowMs before last.at) writes too — never silent for longer than the quiet time
export function restLogDue(last, key, nowMs) {
  return !last || last.key !== key || !(nowMs - last.at < REST_LOG_QUIET_MS && nowMs >= last.at)
}
// 11-19 F-19 why_all (내부 작업 기록): the six keys above keep their names, meanings and order and
// `why` stays the FIRST condition — one key is added LAST: why_all = every condition that held the rest back on that tick
// (lib/fresh.js restReasons · lib/postcompact.js eagerRestReasons; [] on the paths after the rest verdict passed). The line
// minus `,"why_all":[…]` is byte-for-byte the line before this change, and the quiet key (restLogKey) is unchanged, so lines
// are written at the same ticks as before — readers of the old six keys count the same. why_all is the set at the tick the
// line was written (a change inside the 10 quiet minutes shows on the next line, not at once).
export const REST_WHY_ALL_MAX = 8
export function restLogLine({ at, bot, path, why, dueReasons, dueSince, whyAll }) {
  const reasons = Array.isArray(dueReasons) ? dueReasons.slice(0, 8).map((r) => clip(r, 60)) : []
  const all = Array.isArray(whyAll) ? whyAll.slice(0, REST_WHY_ALL_MAX).map((r) => clip(r, 120)) : []
  return JSON.stringify({ at: iso(at), bot: clip(bot, 64), path: REST_PATHS.includes(path) ? path : 'unknown', why: clip(why, 120),
    due_reasons: reasons, due_since: iso(dueSince), why_all: all }) + '\n'
}
