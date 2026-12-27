/**
 * DM threading: a reply to a DM goes into that DM message's thread and ends
 * with a link to itself (dm-self-link.ts). In the OWNER's DM it is also shown in
 * the DM itself (`reply_broadcast`) while the owner tag is on (owner-auto-tag.ts)
 * — a reply that stays in the thread is easy to miss. In another DM it stays in
 * the thread unless the bridge .env says SLACK_DM_REPLY_BROADCAST=1.
 *
 * Pure helpers; server.ts wires them in.
 */

/** The thread an inbound belongs to, for the <channel> tag: the thread it was
 * written in, else the inbound itself becomes the root — DM or channel alike. */
export function inboundThreadTs(event: { thread_ts?: string; ts?: string }, fallbackTs: string): string {
  return event.thread_ts ?? event.ts ?? fallbackTs;
}

/** Broadcasting a threaded DM reply: off unless the bot's .env says
 * SLACK_DM_REPLY_BROADCAST=1 (or the process env CLAUDE_CHANNEL_DM_REPLY_BROADCAST=1). */
export function dmBroadcastDefault(envValue: string | undefined, processValue: string | undefined): boolean {
  const v = (envValue ?? processValue ?? '').trim();
  return v === '1';
}

/** Owner DM: a threaded reply is always shown in the DM too while the owner tag is on.
 * An explicit SLACK_DM_REPLY_BROADCAST=0 in the bridge .env (thread only) still wins. */
export function ownerDmThreadAlways(ownerTagOn: boolean, dmBroadcastValue: string | undefined): boolean {
  return ownerTagOn && (dmBroadcastValue ?? '').trim() !== '0';
}

/**
 * Where a reply goes and whether it is broadcast.
 * - Channel target: thread_ts passes through unchanged; broadcast only when
 *   the session asked for it explicitly (reply_broadcast: true) on a threaded
 *   reply, or the reply is for the owner (server.ts passes true then) — used
 *   for threads bound to a project too, so the reply also shows in the channel. Default stays off (a channel must not fill up with bot
 *   answers), and the DM default never reaches a channel.
 * - DM target: a thread_ts only counts if a real DM inbound carried it (the
 *   message's own ts or the thread it was written in) — a model-invented one
 *   is dropped and the reply goes top-level. A threaded DM reply is never
 *   broadcast while the bridge setting is off (the default), whatever the
 *   session asked; with the setting on, the session's choice wins (default on).
 * - Owner DM (isOwnerDm) while ownerDmAlways is on: a threaded reply is always
 *   broadcast, whatever the session asked.
 */
export function resolveReplyThreading(args: {
  isImTarget: boolean;
  requestedThreadTs: string | undefined;
  knownImThreads: ReadonlySet<string>;
  requestedBroadcast: boolean | undefined;
  dmBroadcastDefault: boolean;
  /** Is the target the owner's DM (ALLOWED_SLACK_USER_ID's IM)? */
  isOwnerDm?: boolean;
  /** Switch for «owner DM thread reply = always shown in the DM» (ownerDmThreadAlways). */
  ownerDmAlways?: boolean;
}): { threadTs: string | undefined; broadcast: boolean } {
  const { isImTarget, requestedThreadTs, knownImThreads, requestedBroadcast } = args;
  if (!isImTarget) return { threadTs: requestedThreadTs, broadcast: Boolean(requestedThreadTs) && requestedBroadcast === true };
  const threadTs = requestedThreadTs && knownImThreads.has(requestedThreadTs) ? requestedThreadTs : undefined;
  if (threadTs && args.isOwnerDm === true && args.ownerDmAlways === true) return { threadTs, broadcast: true };
  const broadcast = threadTs && args.dmBroadcastDefault ? (requestedBroadcast ?? true) : false;
  return { threadTs, broadcast };
}

/** Shape of a Slack message ts (seconds.micro). */
const TS_RE = /^\d{9,11}\.\d{6}$/;

/**
 * Is `ts` a real message in DM `channel`? Asked only for a DM thread_ts the
 * bridge does not know: the in-memory set of DM threads is empty after a bridge
 * restart, so without this a reply into a DM thread opened before the restart
 * would be pushed to the top of the DM. A model-invented ts is not a message
 * there, so it is still dropped, and so is a reply's ts (only a thread root or
 * a plain DM message counts). Any error or a slow answer (over `timeoutMs`)
 * is false, which keeps the old behaviour.
 */
export async function isRealDmMessage(
  replies: (a: { channel: string; ts: string; limit: number }) => Promise<{ ok?: boolean; messages?: Array<{ ts?: string; thread_ts?: string }> }>,
  channel: string,
  ts: string,
  timeoutMs = 3000,
): Promise<boolean> {
  if (!TS_RE.test(ts)) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const r = await Promise.race([
      replies({ channel, ts, limit: 1 }),
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs); }),
    ]);
    // a thread root or a plain DM message only (the bridge's own set never holds a reply's ts)
    return Boolean(r && r.ok && (r.messages ?? []).some((m) => m && m.ts === ts && (!m.thread_ts || m.thread_ts === ts)));
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
