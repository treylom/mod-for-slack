#!/bin/sh
# 브리지(.env SLACK_AUTO_SCRIPT)·플러그인(board_block_argv)·주기 실행이 부르는 얇은 입구 — 설정 경로만 붙인다.
exec /usr/bin/env python3 -I "$(dirname "$0")/slack_auto.py" --config "${SLACK_AUTO_CONFIG:-$HOME/.mods-harness/slack-auto/config.json}" "$@"
