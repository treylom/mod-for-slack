#!/usr/bin/env python3
"""projects.py — work-folder candidates under one folder (read only · JSON on stdout).

  python3 -I projects.py --root DIR [--depth 2] [--history history.json] [--home H]
  python3 -I projects.py --check "<typed path>" [--home H]     one folder the person typed (the wizard asks for a path first)

Output: {"schema":1,"root":abs,"candidates":[{"path":abs,"name":basename,"why":["git","claude_md","agents_md","history:N"],
         "lecture":"start|complete|sample" (only on the lecture folders)}]}
- Looks at folders at depth 0..--depth under root (root = 0) holding .git (folder or file) · CLAUDE.md · AGENTS.md.
- Folder links are not followed · nothing outside root is listed (checked on the resolved path) · hidden folders and
  node_modules are skipped · at most 40 candidates.
- --history (history.py output): its folders that sit under root are candidates too (why «history:N»); others are left out.
- Order = history sessions (most first) → path.
- --home: the lecture kit's folders sitting right under home (real folders, not links · listed whatever --root is · why
  «lecture_start» / «lecture_complete» / «lecture_sample» + the «lecture» field): practice-vault-start goes first ·
  practice-vault-complete near the end (the answer copy — the wizard marks it «not for pairing») · lecture-sample-vault (the
  older sample) first when no practice vault is there, else last.
--check: «~» · «~/…» · «$HOME/…» → under --home (default: this account's home) · a bare name or relative path → under home ·
  «C:\\…» (a Windows path typed on WSL) → /mnt/c/… · quotes and spaces around are dropped. rc 0 = one JSON line
  {"schema":1,"path":real path,"typed":path as read,"link":bool,"obsidian":bool,"notes":N,"note_folder":bool[,"lecture":kind]}
  (note_folder = a .obsidian folder inside OR NOTE_MIN+ .md notes · links not followed · hidden folders skipped) · rc 3 = one
  Korean line on stdout for the person (missing · a file · home itself · empty).
rc 0 = done · 2 = root missing / not a folder / usage · 3 = --check: not a folder to pair.
"""
import json
import os
import re
import sys

MAX_CANDIDATES = 40
NOTE_MIN = 10          # --check: this many .md notes (or a .obsidian folder) = a note-app folder
NOTES_MAX = 2000
MAX_WALK = 5000
SKIP = {'node_modules'}


def usage(msg):
    sys.stderr.write('projects: %s\n' % msg)
    sys.exit(2)


def parse_args(argv):
    a = {'root': None, 'depth': '2', 'history': None, 'home': None, 'check': None}
    i = 0
    while i < len(argv):
        k = argv[i]
        if k in ('-h', '--help'):
            sys.stdout.write(__doc__)
            sys.exit(0)
        if k in ('--root', '--depth', '--history', '--home', '--check'):
            if i + 1 >= len(argv):
                usage('%s needs a value' % k)
            a[k[2:]] = argv[i + 1]
            i += 2
            continue
        usage('unknown argument %s' % k)
    if a['check'] is not None:
        return a
    if not a['root']:
        usage('--root is required')
    if not os.path.isdir(a['root']):
        usage('root is not a folder: %s' % a['root'])
    try:
        a['depth'] = int(a['depth'])
    except ValueError:
        usage('--depth must be a whole number')
    if a['depth'] < 0 or a['depth'] > 6:
        usage('--depth must be 0..6')
    return a


def inside(path, root_real):
    r = os.path.realpath(path)
    return r == root_real or r.startswith(root_real.rstrip(os.sep) + os.sep)


def markers(d):
    why = []
    if os.path.lexists(os.path.join(d, '.git')):
        why.append('git')
    if os.path.lexists(os.path.join(d, 'CLAUDE.md')):
        why.append('claude_md')
    if os.path.lexists(os.path.join(d, 'AGENTS.md')):
        why.append('agents_md')
    return why


def walk(root, root_real, depth):
    found = {}
    queue = [(root, 0)]
    seen = 0
    while queue and seen < MAX_WALK:
        d, dep = queue.pop(0)
        seen += 1
        if not inside(d, root_real):
            continue
        w = markers(d)
        if w:
            found[d] = w
        if dep >= depth:
            continue
        try:
            entries = sorted(os.scandir(d), key=lambda e: e.name)
        except OSError:
            continue
        for e in entries:
            if e.name.startswith('.') or e.name in SKIP:
                continue
            try:
                if e.is_symlink() or not e.is_dir(follow_symlinks=False):
                    continue
            except OSError:
                continue
            queue.append((os.path.join(d, e.name), dep + 1))
    return found


LECTURE = (('practice-vault-start', 'start'), ('practice-vault-complete', 'complete'), ('lecture-sample-vault', 'sample'))


def lecture_folders(home):
    """the lecture kit's folders right under home → {path: 'start' | 'complete' | 'sample'} (real folders only)"""
    out = {}
    if not home:
        return out
    h = os.path.normpath(os.path.abspath(home))
    h_real = os.path.realpath(h)
    for name, kind in LECTURE:
        p = os.path.join(h, name)
        if not os.path.islink(p) and os.path.isdir(p) and inside(p, h_real):
            out[p] = kind
    return out


def count_notes(top):
    n = 0
    for dirpath, dirnames, filenames in os.walk(top, followlinks=False):
        dirnames[:] = sorted(d for d in dirnames if not d.startswith('.') and d not in SKIP
                             and not os.path.islink(os.path.join(dirpath, d)))
        for f in filenames:
            if f.lower().endswith('.md'):
                n += 1
                if n >= NOTES_MAX:
                    return NOTES_MAX
    return n


def check_path(text, home):
    """one typed folder → (0, JSON line) or (3, one Korean line for the person)"""
    h = os.path.normpath(os.path.abspath(home or os.path.expanduser('~')))
    s = (text or '').strip().strip('"\'').strip()
    if not s:
        return 3, '경로가 비었습니다 — 이을 폴더 경로를 적어 주세요(예: ~/practice-vault-start).'
    w = re.match(r'^([A-Za-z]):[\\/](.*)$', s)
    if w:   # a Windows path typed on WSL
        s = '/mnt/%s/%s' % (w.group(1).lower(), w.group(2).replace('\\', '/'))
    elif s == '~' or s.startswith('~/'):
        s = h + s[1:]
    elif s == '$HOME' or s.startswith('$HOME/'):
        s = h + s[5:]
    elif not os.path.isabs(s):
        s = os.path.join(h, s)
    p = os.path.normpath(s)
    if not os.path.exists(p):
        return 3, '그 폴더가 없습니다 — 철자를 다시 보거나 터미널에서 `ls ~` 로 이름을 확인하세요: %s' % p
    if not os.path.isdir(p):
        return 3, '폴더가 아니라 파일입니다 — 폴더 경로를 적어 주세요: %s' % p
    real = os.path.realpath(p)
    if real in (os.path.realpath(h), os.sep):
        return 3, '홈 폴더나 맨 위 폴더 전체는 이을 수 없습니다 — 그 안의 폴더 하나를 적어 주세요: %s' % p
    obs = os.path.isdir(os.path.join(real, '.obsidian'))
    n = count_notes(real)
    out = {'schema': 1, 'path': real, 'typed': p, 'link': os.path.islink(p), 'obsidian': obs, 'notes': n, 'note_folder': obs or n >= NOTE_MIN}
    lec = {os.path.realpath(k): v for k, v in lecture_folders(h).items()}
    if real in lec:
        out['lecture'] = lec[real]
    return 0, json.dumps(out, ensure_ascii=False)


def history_folders(path, root, root_real):
    try:
        with open(path, 'r', encoding='utf-8') as f:
            h = json.load(f)
    except (OSError, ValueError):
        usage('history file not readable as JSON: %s' % path)
    out = {}
    folders = h.get('folders') if isinstance(h, dict) else None
    if not isinstance(folders, list):
        return out
    for x in folders:
        if not isinstance(x, dict) or not isinstance(x.get('path'), str) or not os.path.isabs(x['path']):
            continue
        p = os.path.normpath(x['path'])
        n = x.get('sessions')
        n = n if isinstance(n, int) and n >= 0 else 0
        if not (p == root or p.startswith(root.rstrip(os.sep) + os.sep)):
            continue
        if os.path.islink(p) or not os.path.isdir(p) or not inside(p, root_real):
            continue
        out[p] = out.get(p, 0) + n
    return out


def main():
    a = parse_args(sys.argv[1:])
    if a['check'] is not None:
        rc, line = check_path(a['check'], a['home'])
        sys.stdout.write(line + '\n')
        return rc
    root = os.path.normpath(os.path.abspath(a['root']))
    root_real = os.path.realpath(root)
    found = walk(root, root_real, a['depth'])
    hist = history_folders(a['history'], root, root_real) if a['history'] else {}
    lec = lecture_folders(a['home'])

    def item(p):
        why = list(found.get(p, []))
        n = hist.get(p)
        if n is not None:
            why.append('history:%d' % n)
        d = {'path': p, 'name': os.path.basename(p) or p, 'why': why}
        if p in lec:
            why.append('lecture_' + lec[p])
            d['lecture'] = lec[p]
        return d

    cands = sorted((-(hist.get(p) or 0), p) for p in (set(found) | set(hist)) - set(lec))
    by = {k: p for p, k in lec.items()}
    practice = 'start' in by or 'complete' in by
    head = [by[k] for k in ('start',) + (() if practice else ('sample',)) if k in by]
    tail = [by[k] for k in ('complete',) + (('sample',) if practice else ()) if k in by]
    middle = [p for _, p in cands][:max(0, MAX_CANDIDATES - len(head) - len(tail))]
    out = {'schema': 1, 'root': root, 'candidates': [item(p) for p in head + middle + tail]}
    sys.stdout.write(json.dumps(out, ensure_ascii=False, indent=1) + '\n')
    return 0


if __name__ == '__main__':
    sys.exit(main())
