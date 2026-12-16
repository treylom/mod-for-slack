"""Which PreToolUse calls a native policy can ever decide on — a mirror of each policy's own first return.

The runner starts no policy process for any other call. A busy machine then cannot turn a Read, a Skill or a
Slack reply into hook-timeout-or-interrupt for a policy that would only have said «no opinion»: in 7 days
(11-02..11-09) rsync-safety timed out 255 times and every one was such a call (143 not Bash, 112 Bash without
«rsync»); aside-web 31 of 53 (내부 작업 기록). The original vault hooks were registered with this
scope (settings matcher «Bash» for rsync-safety-guard.sh; «Bash|mcp__claude-in-chrome__.*|mcp__.*playwright.*|
mcp__computer-use__.*» for aside_web_gate.py) and pilot/README.md asks for a Bash matcher on rsync-safety, while
the live configs carry matcher '.*'.

Only plain early returns are mirrored, never widened: a malformed input (tool_input not an object, command not
a string, no tool name) still goes to the policy, which raises and so denies. What a skipped call no longer
gets is the policy's own integrity refusals (classifier hash changed, state folder unsafe) — the original hook
never ran on those tools either. A new native policy is not listed here and therefore always runs.
"""


def applies(policy, event):
    if not isinstance(event, dict) or event.get('hook_event_name') != 'PreToolUse': return True
    name = event.get('tool_name')
    if not isinstance(name, str) or not name: return True
    if policy == 'rsync-safety':
        ti = event.get('tool_input') or {}            # rsync_safety.handle: the same «or {}»
        if not isinstance(ti, dict): return True       # the policy raises -> deny
        if name != 'Bash': return False                # rsync_safety.handle: tool_name != 'Bash' -> None
        cmd = ti.get('command')
        if not isinstance(cmd, str): return True       # the policy raises -> deny
        return 'rsync' in cmd                          # rsync_safety.handle: 'rsync' not in cmd -> None
    if policy == 'aside-web':
        # aside_web_gate.classify_tool returns no kind for any other tool name, whatever the input.
        return (name == 'Bash' or name.startswith('mcp__claude-in-chrome__') or 'playwright' in name
                or name.startswith('mcp__computer-use__'))
    return True
