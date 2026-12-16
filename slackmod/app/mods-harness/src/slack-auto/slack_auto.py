#!/usr/bin/env python3
"""slack-auto — Slack 안에서 보는 하네스 현황 (stdlib 만 · 새 웹훅·새 비밀 0 · 이미 있는 봇 열쇠만).

부르는 쪽:
  home                 — 브리지(channel-server)가 app_home_opened 때 부름 → stdout = 홈 탭 view JSON (읽기만 · 버튼 0)
  block-sync --note P  — 플러그인 board_post(막힘) 뒤 부름 → 그 프로젝트 막힘 카드 1장을 올리거나 고쳐 씀
  block-action ...     — 브리지가 «봤음»·«풀림» 버튼 때 부름 → 게시판 줄 1개 + 카드 다시 그림 (그 밖 실행 0)
  promise-sync [--dry] — 주기 실행 → 대장 약속 시각(«MM-DD HH:MM 점검»)에 예약 글을 걸고, 지켜지면 취소
계약 = 이 폴더 README.md · 시험 = test_slack_auto.py (네트워크 0).
"""
import argparse
import datetime
import errno
import fcntl
import glob
import hashlib
import json
import os
import re
import sqlite3
import subprocess
import sys
import urllib.parse
import urllib.request

KST = datetime.timezone(datetime.timedelta(hours=9))
SEEN_ACTION = "harness_block_seen_v1"
CLEAR_ACTION = "harness_block_clear_v1"
ACTIONS = (SEEN_ACTION, CLEAR_ACTION)
SEEN_TEXT = "Slack «봤음» 버튼 — 주인이 막힘을 봄({hm}) · 아직 열림"
CLEAR_TEXT = "Slack «풀림» 버튼 — 주인 확인({hm})으로 막힘 닫음"
SEEN_MARK = "Slack «봤음» 버튼"
SID_RE = re.compile(r"^[a-z][a-z0-9-]{1,80}$")
PROJECT_RE = re.compile(r"^[A-Za-z0-9가-힣][A-Za-z0-9가-힣._-]{0,63}$")
VALUE_MAX = 1900
CARD_MAX = 10
# 플러그인 core.js LINE_RE 와 같은 꼴
LINE_RE = re.compile(r"^\[(\d{2}:\d{2}:\d{2}) KST\] ([^\s(|]+)(?:\(([^)]*)\))? \| (결정|질문|답|막힘|알림|끝)(?: q-(\d+))?(?: → (\S+))? \| (.*)$")
STATUS_KINDS = ("결정", "막힘", "끝")
ENDED = ("ended", "failed")
# 봇 약속 감시(bot-ledger-promise-watch.py) OPTIN_RE 와 같은 식 — 시험이 원본과 대조한다
OPTIN_RE = re.compile(r"(?<![\d:])(?:(20\d\d)[-/.])?(\d{1,2})[-/.](\d{1,2})\s+(\d{1,2}):([0-5]\d)\s*점검")
PROMISE_STATUSES = ("착수", "부분", "이월")  # 감시의 옵트인 점검과 같은 범위
SCHEDULE_MIN_LEAD_S = 90
SCHEDULE_MAX_DAYS = 120


class Refuse(Exception):
    """입력 거절 — 종료 코드 2, 아무것도 쓰지 않음."""


# ── 공통 ────────────────────────────────────────────────────────────────

def one_line(s):
    s = re.sub(r"[\x00-\x1f\x7f]+", " ", "" if s is None else str(s))
    return re.sub(r"\s+", " ", s).strip()


def mrkdwn_esc(s):
    """Slack mrkdwn 글 안의 & < > 를 글자로 — 게시판 글이 멘션·채널 링크·<!here> 로 바뀌지 않게(계약 G «카드 = 멘션 없음»)."""
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def board_line(hms, by, typ, kind, text):
    who = f"{by}({one_line(typ)})" if typ else by
    return f"[{hms} KST] {who} | {kind} | {one_line(text)[:600]}\n"


def parse_board(text):
    out = []
    for line in (text or "").splitlines():
        m = LINE_RE.match(line)
        if m:
            out.append({"at": m.group(1), "by": m.group(2), "type": m.group(3) or "", "kind": m.group(4), "text": m.group(7)})
    return out


def blocked_sessions(entries, is_live):
    """project.js blockedSessions 와 같은 뜻: 같은 by 의 마지막 상태 줄(결정·막힘·끝)이 막힘이고 그 세션이 안 끝남."""
    last = {}
    for i, e in enumerate(entries):
        if e.get("kind") in STATUS_KINDS and e.get("by"):
            last[e["by"]] = (i, e)
    hits = [(i, e) for i, e in last.values() if e["kind"] == "막힘" and is_live(e["by"])]
    return [dict(e) for _, e in sorted(hits, key=lambda x: x[0])]


def seen_after_last_block(entries, sid):
    idx = None
    for i, e in enumerate(entries):
        if e["by"] == sid and e["kind"] == "막힘":
            idx = i
    if idx is None:
        return False
    return any(e["by"] == sid and e["kind"] == "알림" and SEEN_MARK in e["text"] for e in entries[idx + 1:])


def registry_live(registry_dir, sid):
    if not SID_RE.match(sid or ""):
        return False
    try:
        with open(os.path.join(registry_dir, f"{sid}.json"), encoding="utf-8") as f:
            row = json.load(f)
    except (OSError, ValueError):
        return False
    return row.get("status") not in ENDED


def kst_now():
    return datetime.datetime.now(KST)


def read_token(env_file):
    with open(env_file, encoding="utf-8") as f:
        for line in f:
            if line.startswith("SLACK_BOT_TOKEN="):
                tok = line.split("=", 1)[1].strip().strip('"').strip("'")
                if tok:
                    return tok
    raise Refuse("SLACK_BOT_TOKEN 줄 없음")


def slack_api_for(token):
    def call(method, payload):
        if not re.match(r"^[a-zA-Z.]+$", method):
            raise Refuse("bad method")
        req = urllib.request.Request(
            "https://slack.com/api/" + method, data=json.dumps(payload).encode("utf-8"),
            headers={"Authorization": "Bearer " + token, "Content-Type": "application/json; charset=utf-8"})
        with urllib.request.urlopen(req, timeout=15) as r:
            return json.load(r)
    return call


def atomic_json(path, data):
    os.makedirs(os.path.dirname(path), mode=0o700, exist_ok=True)
    tmp = f"{path}.tmp-{os.getpid()}"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1, sort_keys=True)
    os.replace(tmp, path)


def load_json(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


class Lock:
    def __init__(self, path):
        self.path = path

    def __enter__(self):
        os.makedirs(os.path.dirname(self.path), mode=0o700, exist_ok=True)
        self.fd = os.open(self.path, os.O_CREAT | os.O_RDWR, 0o600)
        fcntl.flock(self.fd, fcntl.LOCK_EX)
        return self

    def __exit__(self, *a):
        fcntl.flock(self.fd, fcntl.LOCK_UN)
        os.close(self.fd)


# ── 게시판 경로 ─────────────────────────────────────────────────────────

def project_of_note(path):
    m = re.match(r"^.+--(.+)\.md$", os.path.basename(path))
    return m.group(1) if m else None


def project_notes(board_root, project):
    pats = [os.path.join(board_root, "*", "boards", f"*--{project}.md"),
            os.path.join(board_root, "_boards", project, "boards", f"*--{project}.md")]
    seen, out = set(), []
    for p in pats:
        for f in sorted(glob.glob(p)):
            if f not in seen and not os.path.islink(f):
                seen.add(f)
                out.append(f)
    return out


def open_blocks_for_project(cfg, project):
    """프로젝트의 모든 게시판 노트를 노트마다 판정한 뒤 sid 로 합침(project.js blockedAcross 와 같음)."""
    out, seen = [], set()
    root = cfg["board_root"]
    for note in project_notes(root, project):
        try:
            text = open(note, encoding="utf-8").read()
        except OSError:
            continue
        ents = parse_board(text)
        for b in blocked_sessions(ents, lambda s: registry_live(cfg["registry_dir"], s)):
            if b["by"] in seen:
                continue
            seen.add(b["by"])
            b["note_rel"] = os.path.relpath(note, root)
            b["seen"] = seen_after_last_block(ents, b["by"])
            out.append(b)
    return out


def no_links_under(root, path):
    """root(포함 안 함) 아래부터 path 까지 어느 칸도 심볼릭 링크가 아님."""
    rel = os.path.relpath(path, root)
    cur = root
    for part in rel.split(os.sep):
        cur = os.path.join(cur, part)
        if os.path.islink(cur):
            return False
    return True


def safe_note(cfg, rel):
    root = os.path.realpath(cfg["board_root"])
    if not isinstance(rel, str) or not rel or os.path.isabs(rel) or "\x00" in rel:
        raise Refuse("note 경로 꼴")
    parts = rel.split("/")
    if any(p in ("", ".", "..") for p in parts) or "boards" not in parts[:-1] or not rel.endswith(".md"):
        raise Refuse("note 경로 꼴")
    path = os.path.join(root, *parts)
    if not no_links_under(root, path):
        raise Refuse("note 경로에 링크")
    real = os.path.realpath(path)
    if os.path.commonpath([real, root]) != root:
        raise Refuse("note 가 board_root 밖")
    if not os.path.isfile(path):
        raise Refuse("note 없음")
    return path


def validate_value(cfg, value):
    if not isinstance(value, str) or len(value) > VALUE_MAX:
        raise Refuse("value 길이")
    try:
        v = json.loads(value)
    except ValueError:
        raise Refuse("value JSON 아님")
    if not isinstance(v, dict) or set(v) != {"v", "project", "sid", "note"} or v.get("v") != 1:
        raise Refuse("value 칸")
    if not isinstance(v["sid"], str) or not SID_RE.match(v["sid"]):
        raise Refuse("sid 꼴")
    if not isinstance(v["project"], str) or not PROJECT_RE.match(v["project"]) or ".." in v["project"]:
        raise Refuse("project 꼴")
    path = safe_note(cfg, v["note"])
    if project_of_note(path) != v["project"]:
        raise Refuse("project 와 note 가 다름")
    return dict(v, abs=path)


def append_line(cfg, path, line):
    root = os.path.realpath(cfg["board_root"])
    if not no_links_under(root, path):
        raise Refuse("note 경로에 링크")
    fd = os.open(path, os.O_WRONLY | os.O_APPEND | os.O_NOFOLLOW)
    try:
        data = line.encode("utf-8")
        if os.write(fd, data) != len(data):
            raise OSError(errno.EIO, "short write")
    finally:
        os.close(fd)


# ── ② 막힘 카드 ─────────────────────────────────────────────────────────

def card_payload(project, blocks, now, ops_channel):
    hm = now.strftime("%H:%M")
    head = {"type": "header", "text": {"type": "plain_text", "text": f"🧱 하네스 막힘 — {project}"[:150]}}
    body = [head]
    if not blocks:
        body.append({"type": "section", "text": {"type": "mrkdwn", "text": f"✅ 열린 막힘 없음 · {hm} 기준"}})
        return {"channel": ops_channel, "text": f"하네스 막힘 — {project}: 열린 막힘 없음", "blocks": body}
    for i, b in enumerate(blocks[:CARD_MAX]):
        typ = f" ({mrkdwn_esc(b['type'])})" if b.get("type") else ""
        body.append({"type": "section", "text": {"type": "mrkdwn",
                     "text": f"*{mrkdwn_esc(b['by'])}*{typ} · {b['at'][:5]} — {mrkdwn_esc(one_line(b['text'])[:200])}"}})
        value = json.dumps({"v": 1, "project": project, "sid": b["by"], "note": b["note_rel"]}, ensure_ascii=False)
        elems = []
        if b.get("seen"):
            body.append({"type": "context", "elements": [{"type": "mrkdwn", "text": "👀 주인이 봤음 · 아직 열림"}]})
        else:
            elems.append({"type": "button", "action_id": SEEN_ACTION, "text": {"type": "plain_text", "text": "봤음"}, "value": value})
        elems.append({"type": "button", "action_id": CLEAR_ACTION, "style": "primary",
                      "text": {"type": "plain_text", "text": "풀림"}, "value": value})
        body.append({"type": "actions", "block_id": f"hb-{i}", "elements": elems})
    more = len(blocks) - CARD_MAX
    note = f"열린 막힘 {len(blocks)}건 · {hm} 기준 · 봤음 = 게시판에 «봤음» 알림 줄(막힘은 열린 채) · 풀림 = 게시판에 «끝» 줄(막힘 닫힘)"
    if more > 0:
        note += f" · 외 {more}건은 웹 현황판에서"
    body.append({"type": "context", "elements": [{"type": "mrkdwn", "text": note}]})
    return {"channel": ops_channel, "text": f"하네스 막힘 — {project}: 열린 막힘 {len(blocks)}건", "blocks": body}


def render_card(cfg, project, api, now):
    blocks = open_blocks_for_project(cfg, project)
    state_path = os.path.join(cfg["state_dir"], "block-cards.json")
    with Lock(os.path.join(cfg["state_dir"], "block-cards.lock")):
        st = load_json(state_path, {})
        cur = st.get(project)
        payload = card_payload(project, blocks, now, cfg["ops_channel"])
        if cur:
            r = api("chat.update", dict(payload, channel=cur["channel"], ts=cur["ts"]))
            if r.get("ok"):
                return f"card updated · {project} · open {len(blocks)}"
            if r.get("error") not in ("message_not_found", "cant_update_message", "channel_not_found"):
                raise RuntimeError(f"chat.update {r.get('error')}")
        if not blocks:
            return f"card not created · {project} · open 0"
        r = api("chat.postMessage", payload)
        if not r.get("ok"):
            raise RuntimeError(f"chat.postMessage {r.get('error')}")
        st[project] = {"channel": r.get("channel") or payload["channel"], "ts": r["ts"]}
        atomic_json(state_path, st)
        return f"card posted · {project} · open {len(blocks)}"


def block_sync(cfg, note, api, now):
    project = project_of_note(note)
    if not project or not PROJECT_RE.match(project):
        raise Refuse("note 이름에서 프로젝트를 못 읽음")
    return render_card(cfg, project, api, now)


def block_action(cfg, action, value, user, api, now, run=None):
    """→ (종료 코드, 한 줄). 주인 아님·꼴 틀림 = 2 · 쓰기·Slack 0."""
    run = run or subprocess.run
    try:
        if action not in ACTIONS:
            raise Refuse("action_id")
        if user != cfg["owner_id"]:
            raise Refuse("owner 아님")
        v = validate_value(cfg, value)
    except Refuse as e:
        return 2, f"refused: {e}"
    with Lock(os.path.join(cfg["state_dir"], "block-action.lock")):
        ents = parse_board(open(v["abs"], encoding="utf-8").read())
        mine = [b for b in blocked_sessions(ents, lambda s: s == v["sid"]) if b["by"] == v["sid"]]
        hm = now.strftime("%H:%M")
        if not mine:
            msg = "already closed" if action == CLEAR_ACTION and any(e["by"] == v["sid"] and e["kind"] == "끝" for e in ents) else "not blocked"
            return 0, f"{msg} · {v['sid']}"
        typ = mine[0]["type"]
        if action == SEEN_ACTION:
            if seen_after_last_block(ents, v["sid"]):
                return 0, f"already seen · {v['sid']}"
            line = board_line(now.strftime("%H:%M:%S"), v["sid"], typ, "알림", SEEN_TEXT.format(hm=hm))
        else:
            line = board_line(now.strftime("%H:%M:%S"), v["sid"], typ, "끝", CLEAR_TEXT.format(hm=hm))
        append_line(cfg, v["abs"], line)
    if cfg.get("board_sync_argv"):
        try:
            run(list(cfg["board_sync_argv"]) + [v["abs"]], timeout=30, shell=False)
        except Exception as e:  # noqa: BLE001 — 동기화 실패는 기록만(줄은 이미 씀)
            print(f"sync failed: {type(e).__name__}", file=sys.stderr)
    try:
        card = render_card(cfg, v["project"], api, now)
    except Exception as e:  # noqa: BLE001
        card = f"card redraw failed: {e}"
    return 0, f"{'seen' if action == SEEN_ACTION else 'cleared'} · {v['sid']} · {card}"


# ── ① 홈 탭 ────────────────────────────────────────────────────────────

MASKS = [
    re.compile(r"(?:~|/Users|/private|/tmp|/var|/opt|/home)/[^\s'\"`)\]»]*"),
    re.compile(r"\b\d{10}\.\d{6}\b"),
    re.compile(r"\bL-[A-Z]-[\w-]+"),
    re.compile(r"\b[UCDFGW]0[A-Z0-9]{8,}\b"),
    re.compile(r"\b[0-9a-f]{7,}\b"),
]


def mask(s):
    s = one_line(s)
    for r in MASKS:
        s = r.sub("…", s)
    return s


def fetch_web_board(cfg):
    wb = cfg.get("web_board") or {}
    u = urllib.parse.urlparse(wb.get("url") or "")
    if u.scheme != "http" or u.hostname not in ("127.0.0.1", "localhost", "::1"):
        raise Refuse("웹 현황판은 이 기계 안 주소만")
    key = open(os.path.expanduser(wb["key_file"]), encoding="utf-8").read().strip()
    req = urllib.request.Request(wb["url"].rstrip("/") + "/api/board", headers={"Authorization": "Bearer " + key})
    with urllib.request.urlopen(req, timeout=5) as r:
        return json.load(r)


def parse_iso(s):
    return datetime.datetime.fromisoformat(str(s).replace("Z", "+00:00"))


def approvals_open(appr_dir, now):
    """대기 = 요청이 있고 claims·revoked·events 어디에도 없고 아직 안 끝난 것 (승인됐는데 안 쓴 것은 대기 아님)."""
    req_dir = os.path.join(appr_dir, "requests")
    if not os.path.isdir(req_dir):
        raise OSError("approvals dir")
    out = []
    for f in os.listdir(req_dir):
        if not f.endswith(".json"):
            continue
        rid = f[:-5]
        if any(os.path.exists(os.path.join(appr_dir, d, f)) for d in ("claims", "revoked", "events")):
            continue
        rec = load_json(os.path.join(req_dir, f), {}).get("record") or {}
        try:
            if parse_iso(rec["expires_at"]) <= now:
                continue
            created = parse_iso(rec["created_at"])
        except (KeyError, ValueError, TypeError):
            continue
        out.append({"id": rid, "created": created, "bot": rec.get("button_bot_id") or ""})
    return sorted(out, key=lambda x: x["created"])


def sec(text):
    return {"type": "section", "text": {"type": "mrkdwn", "text": text[:2900]}}


def home_view(cfg, now, fetch_board=fetch_web_board):
    blocks = [{"type": "header", "text": {"type": "plain_text", "text": f"🧭 지금 현황 · {now.strftime('%H:%M')}"}}]
    try:
        board = fetch_board(cfg)
        ob = board.get("openBlocks") or []
        lines = [f"*🧱 막힌 일 {len(ob)}건*"]
        for b in ob[:5]:
            lines.append(f"• {mask(b.get('bot') or '')} · {mask(b.get('project') or '프로젝트 없음')} — {mask(b.get('text'))[:120]}")
        if len(ob) > 5:
            lines.append(f"• 외 {len(ob) - 5}건")
        blocks.append(sec("\n".join(lines)))
        stale = [x for x in (board.get("bots") or []) if x.get("state") == "stale"]
        n = (board.get("counts") or {}).get("stale", len(stale))
        names = ", ".join(mask(x.get("name") or x.get("bot") or "") for x in stale[:8])
        blocks.append(sec(f"*⏸ 멈춘 일 {n}건*" + (f"\n• {names}" if names else "")))
    except Exception:  # noqa: BLE001 — 한 칸이 못 읽어도 화면은 그린다
        blocks.append(sec("*🧱 막힌 일 — 못 읽음*\n웹 현황판이 지금 답하지 않습니다."))
        blocks.append(sec("*⏸ 멈춘 일 — 못 읽음*"))
    try:
        ap = approvals_open(os.path.expanduser(cfg.get("approvals_dir") or ""), now)
        t = f"*✋ 승인 대기 {len(ap)}건*"
        if ap:
            o = ap[0]
            mins = int((now - o["created"]).total_seconds() // 60)
            t += f"\n• 가장 오래된 것 {o['created'].astimezone(KST).strftime('%H:%M')} ({mins}분 전) · 요청 봇 {mask(o['bot'])} · 버튼은 DM 승인 카드에서"
        blocks.append(sec(t))
    except Exception:  # noqa: BLE001
        blocks.append(sec("*✋ 승인 대기 — 못 읽음*"))
    blocks.append({"type": "context", "elements": [{"type": "mrkdwn", "text": "읽기만 하는 화면 · 버튼 없음 · 웹 현황판과 같은 자료 · 홈을 열 때마다 새로 그림"}]})
    return {"type": "home", "blocks": blocks}


# ── ③ 약속 시각 예약 글 ────────────────────────────────────────────────

def optin_promises(release_cond, now):
    out = []
    for m in OPTIN_RE.finditer(release_cond or ""):
        y, mo, d, h, mi = m.groups()
        try:
            due = datetime.datetime(int(y or now.year), int(mo), int(d), int(h), int(mi), tzinfo=KST)
        except ValueError:
            continue
        out.append((due, m.group(0)))
    return out


def roster_slack_ids(path):
    ids, cur, in_bots = {}, None, False
    for line in open(path, encoding="utf-8"):
        if re.match(r"^bots:\s*$", line):
            in_bots = True
            continue
        if in_bots and re.match(r"^\S", line):
            in_bots = False
        if not in_bots:
            continue
        m = re.match(r"^  ([a-z][a-z0-9_-]*):\s*$", line)
        if m:
            cur = m.group(1)
            continue
        m = re.match(r'^    slack_user_id:\s*"?(U[A-Z0-9]{8,})"?', line)
        if m and cur:
            ids[cur] = m.group(1)
    return ids


def desired_groups(rows, now):
    # 원하는 목록 = 아직 안 지난 약속 전부(정각 90초 안 포함) — 90초 문턱은 «새로 걸기»에만(promise_sync) · 이미 걸린 글을 창 안에서 취소하지 않게(r3 검수 11-09)
    lo = now
    hi = now + datetime.timedelta(days=SCHEDULE_MAX_DAYS)
    groups = {}
    for r in rows:
        if r["status"] not in PROMISE_STATUSES:
            continue
        for due, phrase in optin_promises(r["release_cond"], now):
            if lo < due <= hi:
                groups.setdefault(int(due.timestamp()), []).append((r["id"], r["owner_norm"] or "", one_line(phrase)))
    return {k: sorted(set(v)) for k, v in groups.items()}


def group_text(items, ids):
    owners = []
    for _, o, _ in items:
        if o not in owners:
            owners.append(o)
    who = " ".join(f"<@{ids[o]}>" if o in ids else o for o in owners)
    rows = " · ".join(f"{rid} ({ph})" for rid, _, ph in items)
    return f"⏰ 약속 시각 — {who} {rows} · 끝났으면 대장 갱신, 아니면 새 시각을 적어 주세요"


def load_promise_rows(path):
    con = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    con.row_factory = sqlite3.Row
    try:
        return [dict(x) for x in con.execute(
            "select id, status, owner_norm, release_cond from directives where status in ('착수','부분','이월')")]
    finally:
        con.close()


def list_scheduled(api, channel):
    ids, cursor = set(), ""
    for _ in range(20):
        p = {"channel": channel, "limit": 200}
        if cursor:
            p["cursor"] = cursor
        r = api("chat.scheduledMessages.list", p)
        if not r.get("ok"):
            return None
        ids |= {m.get("id") for m in r.get("scheduled_messages") or []}
        cursor = (r.get("response_metadata") or {}).get("next_cursor") or ""
        if not cursor:
            break
    return ids


def promise_sync(cfg, api, now, dry=False):
    ch = cfg["ops_channel"]
    ids = cfg.get("roster") if isinstance(cfg.get("roster"), dict) else roster_slack_ids(cfg["roster_path"])
    want = {}
    for k, items in desired_groups(load_promise_rows(cfg["ledger_path"]), now).items():
        text = group_text(items, ids)
        want[str(k)] = {"rows": [i[0] for i in items], "text": text, "sig": hashlib.sha256(text.encode()).hexdigest()[:16]}
    state_path = os.path.join(cfg["state_dir"], "promise-schedule.json")
    plan, log = [], []
    with Lock(os.path.join(cfg["state_dir"], "promise-schedule.lock")):
        st = load_json(state_path, {})
        listed = None if dry else list_scheduled(api, ch)
        nowts = int(now.timestamp())
        for k in sorted(st):
            cur = st[k]
            if int(k) <= nowts:
                plan.append({"op": "posted", "post_at": int(k)})
                if not dry:
                    st.pop(k)
                continue
            if listed is not None and cur.get("id") not in listed:
                plan.append({"op": "vanished", "post_at": int(k)})
                st.pop(k)
                continue
            w = want.get(k)
            if w and w["sig"] == cur.get("sig"):
                continue
            if w and int(k) <= nowts + SCHEDULE_MIN_LEAD_S:
                continue  # 정각 90초 안 · 행은 아직 열림 = 글이 조금 낡아도 둔다(지우면 다시 못 건다)
            plan.append({"op": "cancel", "post_at": int(k), "rows": cur.get("rows")})
            if dry:
                continue
            r = api("chat.deleteScheduledMessage", {"channel": cur.get("channel") or ch, "scheduled_message_id": cur["id"]})
            if not r.get("ok"):
                log.append(f"delete {k}: {r.get('error')}")  # 너무 늦음·이미 없음 = 상태에서만 지움
            st.pop(k)
        for k in sorted(want):
            if k in st or int(k) <= nowts + SCHEDULE_MIN_LEAD_S:
                continue
            w = want[k]
            plan.append({"op": "schedule", "post_at": int(k), "rows": w["rows"]})
            if dry:
                continue
            r = api("chat.scheduleMessage", {"channel": ch, "post_at": int(k), "text": w["text"]})
            if not r.get("ok"):
                log.append(f"schedule {k}: {r.get('error')}")
                continue
            st[k] = {"id": r["scheduled_message_id"], "channel": ch, "rows": w["rows"], "sig": w["sig"]}
        if not dry:
            atomic_json(state_path, st)
    return {"plan": plan, "log": log, "groups": len(want)}


# ── 설정·진입 ──────────────────────────────────────────────────────────

PATH_KEYS = ("board_root", "registry_dir", "block_env_file", "approvals_dir", "ledger_path", "roster_path", "promise_env_file", "state_dir")
NEED = {
    "home": ("owner_id",),
    "block-sync": ("ops_channel", "board_root", "registry_dir", "block_env_file", "state_dir"),
    "block-action": ("owner_id", "ops_channel", "board_root", "registry_dir", "block_env_file", "state_dir"),
    "promise-sync": ("ops_channel", "ledger_path", "roster_path", "promise_env_file", "state_dir"),
}


def load_config(path, need=()):
    cfg = load_json(path, None)
    if not isinstance(cfg, dict):
        raise Refuse("config 를 못 읽음")
    for k in PATH_KEYS:
        if cfg.get(k):
            cfg[k] = os.path.expanduser(cfg[k])
            if not os.path.isabs(cfg[k]):
                raise Refuse(f"{k} 는 절대 경로")
    for k in need:
        if not cfg.get(k):
            raise Refuse(f"config 칸 없음: {k}")
    argv = cfg.get("board_sync_argv")
    if argv is not None and not (isinstance(argv, list) and argv and all(isinstance(x, str) and x for x in argv)):
        raise Refuse("board_sync_argv 꼴")
    return cfg


def main(argv=None):
    ap = argparse.ArgumentParser(prog="slack_auto")
    ap.add_argument("--config", required=True)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("home")
    s = sub.add_parser("block-sync")
    s.add_argument("--note", required=True)
    s.add_argument("extra", nargs="*", help="플러그인이 덧붙이는 [쓴 id, 프로젝트] — 읽지 않음(프로젝트는 노트 이름에서)")
    a = sub.add_parser("block-action")
    a.add_argument("--action", required=True)
    a.add_argument("--value", required=True)
    a.add_argument("--user", required=True)
    p = sub.add_parser("promise-sync")
    p.add_argument("--dry", action="store_true")
    args = ap.parse_args(argv)
    now = kst_now()
    if args.cmd == "home":
        try:
            cfg = load_config(args.config)
        except Refuse:
            cfg = {}
        print(json.dumps(home_view(cfg, now), ensure_ascii=False))
        return 0
    try:
        cfg = load_config(args.config, NEED[args.cmd])
        if args.cmd == "block-sync":
            print(block_sync(cfg, os.path.realpath(args.note), slack_api_for(read_token(cfg["block_env_file"])), now))
            return 0
        if args.cmd == "block-action":
            rc, msg = block_action(cfg, args.action, args.value, args.user, slack_api_for(read_token(cfg["block_env_file"])), now)
            print(msg)
            return rc
        api = (lambda m, p: {"ok": False}) if args.dry else slack_api_for(read_token(cfg["promise_env_file"]))
        print(json.dumps(promise_sync(cfg, api, now, dry=args.dry), ensure_ascii=False))
        return 0
    except Refuse as e:
        print(f"refused: {e}", file=sys.stderr)
        return 2
    except Exception as e:  # noqa: BLE001
        print(f"failed: {type(e).__name__}: {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
