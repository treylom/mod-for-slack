/**
 * DM threading: a reply to a DM goes into that DM message's thread. It is NOT
 * copied into the DM body by default (`reply_broadcast` off): the reply ends
 * with a link to itself instead (dm-self-link.ts), so the DM stays one line per
 * request and the newest comment is still one click away. A bridge .env with
 * SLACK_DM_REPLY_BROADCAST=1 brings the copy back.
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

/**
 * Where a reply goes and whether it is broadcast.
 * - Channel target: thread_ts passes through unchanged; never broadcast (a
 *   channel must not fill up with bot answers).
 * - DM target: a thread_ts only counts if a real DM inbound carried it (the
 *   message's own ts or the thread it was written in) — a model-invented one
 *   is dropped and the reply goes top-level. A threaded DM reply is never
 *   broadcast while the bridge setting is off (the default), whatever the
 *   session asked; with the setting on, the session's choice wins (default on).
 */
export function resolveReplyThreading(args: {
  isImTarget: boolean;
  requestedThreadTs: string | undefined;
  knownImThreads: ReadonlySet<string>;
  requestedBroadcast: boolean | undefined;
  dmBroadcastDefault: boolean;
}): { threadTs: string | undefined; broadcast: boolean } {
  const { isImTarget, requestedThreadTs, knownImThreads, requestedBroadcast } = args;
  if (!isImTarget) return { threadTs: requestedThreadTs, broadcast: false };
  const threadTs = requestedThreadTs && knownImThreads.has(requestedThreadTs) ? requestedThreadTs : undefined;
  const broadcast = threadTs && args.dmBroadcastDefault ? (requestedBroadcast ?? true) : false;
  return { threadTs, broadcast };
}
