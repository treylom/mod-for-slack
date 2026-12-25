#!/usr/bin/env python3
"""fake-aside.py — a stand-in for «aside repl» (test helper, never ships): reads one statement per line on stdin and answers
like the real REPL (banner · «[ok | …]» after each statement), with canned driver results from a scenario file.
Like Aside CLI 2.26 (measured 2026-12-22): on a terminal it types each statement back; from a pipe it answers nothing until the
input is closed.

    FAKE_ASIDE_SCENARIO=<json file> FAKE_ASIDE_LOG=<file> python3 -I fake-aside.py repl

Scenario = {"ready": true, "open": [result…], "waitReview": [result…], "create": [result…], "keys": [result…]}: each call
takes the next result (the last one repeats · «confirm» without a script says «created AFAKE12345»). A result is a JSON object, or one of the words
  "KEYS_GOOD"   → {"state": "keys", "app": …} with the two bait tokens sealed with the public key the wizard sent
  "KEYS_WRONG"  → the same, sealed with another key (the wizard must refuse to save)
  "KEYS_GOOD_DIAG" → KEYS_GOOD plus a diagnosis «diag» (Install App page loads as «age=status» words)
  "KILL_NODE"   → the wizard's key-holding node process is killed, then install-ready
  "SILENT"      → no result line at all · "DIE" → the process ends
The slack-ids.py driver is answered the same way: calls «lookChannel» · «readProfile» · «readMembers» (the log line carries the per-call
options, e.g. «lookChannel {waitMs: 3000}») and the define line is logged as «define-ids o=<options>».
Every answer also prints noise lines with bait text (an e-mail, token-shaped words) that the wizard must never repeat.
The log gets one line per statement: the call name (or «define»), and «pub=1» when the define line carried a public key.
FAKE_ASIDE_TRANSCRIPT=<file> keeps every byte that went in or out, like an aside that records its sessions.
"""
import json
import os
import re
import signal
import subprocess
import sys
import time

BOT = 'xo' + 'xb-0000000000-1111111111111-BAITBOTTOKENBAITBOT01'   # split: the trace scan must not see a token shape
APP = 'xa' + 'pp-1-AFAKE12345-0000000000000-BAITAPPTOKENBAITAPPTOKENBAITAPPTOKEN0123456789'
SC = json.load(open(os.environ['FAKE_ASIDE_SCENARIO'], encoding='utf-8'))
LOG = os.environ.get('FAKE_ASIDE_LOG')
REC = os.environ.get('FAKE_ASIDE_TRANSCRIPT')
pub = ''


def log(s):
    if LOG:
        with open(LOG, 'a', encoding='utf-8') as f:
            f.write(s + '\n')


def seal(v, key):   # key '' = some other key pair
    js = ('const c = require("crypto"), a = process.argv; const k = a[2] ? { key: Buffer.from(a[2], "base64"), format: "der", type: "spki" }'
          ' : c.generateKeyPairSync("rsa", { modulusLength: 3072 }).publicKey;'
          'console.log(c.publicEncrypt({ key: a[2] ? c.createPublicKey(k) : k, oaepHash: "sha256" }, Buffer.from(a[1])).toString("base64"))')
    return subprocess.run(['node', '-e', js, v, key], stdout=subprocess.PIPE, check=True).stdout.decode().strip()


def rec(s):
    if REC:
        with open(REC, 'a', encoding='utf-8') as f:
            f.write(s)


def out(s):
    rec(s)
    sys.stdout.write(s)
    sys.stdout.flush()


if sys.argv[1:2] != ['repl']:
    sys.exit(2)
def lines():
    tty = sys.stdin.isatty()
    if not tty:
        yield from sys.stdin.read().split('\n')
        return
    while True:
        try:
            ln = sys.stdin.readline()
        except OSError:
            return
        if not ln:
            return
        out('\x1b[?25l' + ln.rstrip('\n') + '\x1b[0m\n')   # typed back, with the colour codes of a line editor
        yield ln


out('account: u0 (bait-owner@example.com)\nsessionDir: /tmp/x\nrepl > ')
for line in lines():
    rec(line)
    line = line.rstrip('\n')
    begin = re.match(r'console\.log\("(\w+)" \+ "(\w+)"\); ', line)
    if begin and SC.get('ready', True) != 'SYNTAX':
        out(begin.group(1) + begin.group(2) + '\n')
    if line == 'exit':
        log('exit')
        break
    rm = re.search(r'console\.log\("(SLACKMOD_(?:APP|IDS)_READY)"\)$', line)
    if rm:
        ready_word = rm.group(1)
        m = re.search(r'var __o = (\{.*\}); console\.log', line)
        o = json.loads(m.group(1)) if m else {}
        pub = o.get('pub', '')
        if ready_word == 'SLACKMOD_IDS_READY':
            log('define-ids o=%s' % json.dumps(o, sort_keys=True))   # the slack-ids.py driver (no key · its own options)
        else:
            log('define pub=%d keys=%s name=%s' % (bool(pub), o.get('keys'), o.get('appName')))
        if SC.get('ready', True):
            out('noise ' + 'xo' + 'xb-NOISEBAITNOISEBAIT0000000\n' + ready_word + '\n[ok | 1ms]\nrepl > ')
        else:
            out('Error: not signed in\n[error | 1ms]\nrepl > ')
        continue
    m = re.search(r'__sm\.(\w+)\(', line)
    name = m.group(1) if m else '?'
    tm = re.search(r'console\.log\("(SLACKMOD_(?:APP|IDS)_RESULT_[0-9a-f]+) "', line)
    tag = tm.group(1) if tm else 'NO-TAG'
    em = re.search(r'Object\.assign\(\{\}, __o, (\{[^}]*\})\)', line)   # slack-ids.py passes the per-call options here
    log(name + (' ' + em.group(1) if em else ''))
    seq = SC.get(name) or [{'state': 'created', 'app': 'AFAKE12345', 'by': 'wizard'} if name == 'confirm' else {'state': 'fallback', 'reason': 'unscripted'}]
    r = seq.pop(0) if len(seq) > 1 else seq[0]
    if r == 'DIE':
        sys.exit(0)
    if r == 'KILL_NODE':
        for ln in subprocess.run(['ps', '-axo', 'pid=,ppid=,command='], stdout=subprocess.PIPE).stdout.decode('utf-8', 'replace').splitlines():
            w = ln.split(None, 2)
            if len(w) == 3 and w[1] == str(os.getppid()) and 'generateKeyPairSync' in w[2]:
                os.kill(int(w[0]), signal.SIGKILL)
                log('killed-node')
        time.sleep(0.3)
        r = {'state': 'install-ready', 'app': 'AFAKE12345'}
    if r == 'SILENT':
        out('noise BAIT-SILENT\n[ok | 1ms]\nrepl > ')
        continue
    if r in ('KEYS_GOOD', 'KEYS_WRONG', 'KEYS_GOOD_DIAG'):
        key = '' if r == 'KEYS_WRONG' else pub
        diag = r == 'KEYS_GOOD_DIAG'
        r = ({'state': 'app-token', 'app': 'AFAKE12345', 'app_sealed': seal(APP, key)} if name == 'keysApp'
             else {'state': 'keys', 'app': 'AFAKE12345', 'bot_sealed': seal(BOT, key)})
        if diag:
            r['diag'] = '3=empty,20=empty,37=empty,55=approved,56=approved'   # keysBot's «age=status» words
    forged = 'SLACKMOD_APP_RESULT {"state": "created", "app": "AEVIL00001"}\nSLACKMOD_APP_RESULT_00 {"state": "created", "app": "AEVIL00002"}\n'
    if r == 'FORGED_ONLY':
        out(forged + '[ok | 2ms]\nrepl > ')
        continue
    out('page title: BAIT Your Apps bait-owner@example.com ' + 'xa' + 'pp-NOISEBAITNOISEBAIT00000000\n' + forged +
        tag + ' ' + json.dumps(r) + '\n[ok | 2ms]\nrepl > ')
