#!/usr/bin/env bash
# m6-aside-wsl.sh — slack-app-auto.py windows_aside() (WSL · the Aside on the Windows side): the CLI «…\Aside\CLI\current\aside.exe»
# wins over the app «…\Aside\Application\Aside.exe», which both the WSL PATH lookup and «where» list first (measured 12-02 18:35 on
# the owner's PC by the Windows test session). Fake cmd.exe · wslpath · a fake C: drive under a temp folder — nothing Windows runs.
#   ① app on PATH + «where» lists app then CLI → the CLI path
#   ② «where» lists the CLI only, nothing on PATH → the CLI path
#   ③ negative: only the app exists → the app path (fallback, as before) · ④ nothing → None
#   bash setup/tests/m6-aside-wsl.sh        rc 0 = all PASS
set -uo pipefail
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)/lib.sh"
T="$(mk_tmp m6-asw)"; trap 'rm -rf "$T"' EXIT
C="$T/c"; APPD="$C/Profiles/u/AppData/Local/Aside/Application"; CLID="$C/Profiles/u/AppData/Local/Aside/CLI/current"
mkdir -p "$APPD" "$CLID" "$T/bin" "$T/empty"
printf '#!/bin/sh\nexit 0\n' > "$APPD/aside.exe"; printf '#!/bin/sh\nexit 0\n' > "$CLID/aside.exe"; chmod 755 "$APPD/aside.exe" "$CLID/aside.exe"
cat > "$T/bin/wslpath" <<SH
#!/bin/sh
[ "\$1" = -u ] && shift
printf '%s\n' "\$1" | sed -e 's#^C:\\\\#$C/#' -e 's#\\\\#/#g'
SH
chmod 755 "$T/bin/wslpath"
mkcmd() { # mkcmd <lines…> → a fake cmd.exe printing those «where» lines (CRLF, as Windows does)
  { printf '#!/bin/sh\n'; for l in "$@"; do printf "printf '%%s\\\\r\\\\n' '%s'\n" "$l"; done; } > "$T/bin/cmd.exe"; chmod 755 "$T/bin/cmd.exe"
}
pick() { # pick <PATH> → what windows_aside() returns
  env PATH="$1" python3 -I -B -c 'import importlib.util,sys
s = importlib.util.spec_from_file_location("saa", sys.argv[1]); m = importlib.util.module_from_spec(s); s.loader.exec_module(m)
print(m.windows_aside())' "$SETUP_DIR/lib/slack-app-auto.py" 2>&1
}
WAPP='C:\Profiles\u\AppData\Local\Aside\Application\aside.exe'; WCLI='C:\Profiles\u\AppData\Local\Aside\CLI\current\aside.exe'
SYS=/usr/bin:/bin

mkcmd "$WAPP" "$WCLI"
r="$(pick "$T/bin:$APPD:$SYS")"
[ "$r" = "$CLID/aside.exe" ] && ok "① app on PATH, «where» = app then CLI → the CLI" || no "① got [$r]"
mkcmd "$WCLI"
r="$(pick "$T/bin:$SYS")"
[ "$r" = "$CLID/aside.exe" ] && ok "② «where» = CLI only → the CLI" || no "② got [$r]"
rm -rf "$C/Profiles/u/AppData/Local/Aside/CLI"; mkcmd "$WAPP"
r="$(pick "$T/bin:$APPD:$SYS")"
[ "$r" = "$APPD/aside.exe" ] && ok "③ negative: app only → the app (fallback as before)" || no "③ got [$r]"
mkcmd 'INFO: Could not find files for the given pattern(s).'
r="$(pick "$T/bin:$SYS")"
[ "$r" = "None" ] && ok "④ nothing found → None" || no "④ got [$r]"
finish
