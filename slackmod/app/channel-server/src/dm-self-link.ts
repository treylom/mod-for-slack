/**
 * DM thread reply link: when the bridge answers a person's DM inside that
 * message's thread, the reply ends with one line pointing at the reply itself
 * («최근 댓글: <link>»), so the newest comment of the thread is one click away
 * from the notification — and the reply is NOT copied into the DM body (see
 * dm-thread.ts, broadcast is off by default).
 *
 * Order (server.ts handleReply):
 *  1. before posting: read the thread and find its newest post that is not a
 *     short bot status line (⏳ … / ✔ …). Its link goes on the last chunk as a
 *     stand-in, so the reply still carries a link if step 3 fails.
 *  2. post the reply (split-reply.ts postChunked — the last chunk gets the line).
 *  3. after the session has been told «sent»: one chat.update of the last chunk
 *     with the line now pointing at that chunk itself.
 * Every step fails open: a read or update error never blocks or un-sends the
 * reply, it only leaves the stand-in link (or no line at all).
 *
 * Only DM thread replies. Channel posts, top-level DM posts and approval cards
 * never come through here. Off switch: SLACK_DM_SELF_LINK=0 in the bridge .env.
 */

export const DM_SELF_LINK_LABEL = '최근 댓글';
/** Characters kept free in every chunk budget for the link line (label + permalink ≈ 130). */
export const DM_SELF_LINK_RESERVE = 300;

/** On unless the bridge .env says SLACK_DM_SELF_LINK=0 (or the process env CLAUDE_CHANNEL_DM_SELF_LINK=0). */
export function dmSelfLinkEnabled(envValue: string | undefined, processValue: string | undefined): boolean {
  return (envValue ?? processValue ?? '').trim() !== '0';
}

/** Slack message link. A post that is the thread root links without the thread query. */
export function threadPermalink(base: string, channel: string, ts: string, threadTs: string): string {
  const p = `${base.replace(/\/+$/, '')}/archives/${channel}/p${ts.replace('.', '')}`;
  return ts === threadTs ? p : `${p}?thread_ts=${threadTs}&cid=${channel}`;
}

export function selfLinkLine(base: string, channel: string, ts: string, threadTs: string): string {
  return `${DM_SELF_LINK_LABEL}: <${threadPermalink(base, channel, ts, threadTs)}>`;
}

export interface ThreadMessage { ts?: unknown; text?: unknown; bot_id?: unknown }

/** A short bot status line (progress / done markers) — never the «newest comment». */
export function isStatusPost(m: ThreadMessage): boolean {
  if (!m.bot_id) return false;
  const text = typeof m.text === 'string' ? m.text.trim() : '';
  return text.length > 0 && text.length <= 60 && /^(⏳|✔|:hourglass(_flowing_sand)?:|:heavy_check_mark:)/u.test(text);
}

/** Newest post of the thread that is not a bot status line, or undefined. */
export function newestThreadPost(messages: readonly ThreadMessage[]): { ts: string } | undefined {
  let best: { ts: string } | undefined;
  for (const m of messages) {
    if (!m || typeof m.ts !== 'string' || !m.ts || isStatusPost(m)) continue;
    if (!best || Number(m.ts) > Number(best.ts)) best = { ts: m.ts };
  }
  return best;
}

/** The promise's value, or undefined once `ms` has passed (a late rejection is swallowed). */
function withDeadline<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
  if (ms <= 0) { p.catch(() => {}); return Promise.resolve(undefined); }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((resolve) => { timer = setTimeout(() => resolve(undefined), ms); });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

export interface SelfLinkWeb {
  conversations: { replies(args: { channel: string; ts: string; limit?: number; cursor?: string }): Promise<unknown> };
  chat: { update(args: { channel: string; ts: string; text: string }): Promise<unknown> };
}

/**
 * Step 1: the stand-in line (link to the thread's newest real post), or '' when
 * the thread cannot be read in time. Slack returns replies oldest first, so
 * every page is read (at most `maxPages` × 200 posts). The whole read is held
 * to `budgetMs`: each call races the time left, so a stalled or rate-limited
 * call never holds the reply longer than that.
 */
export async function standInLine(
  web: SelfLinkWeb,
  a: { base: string; channel: string; threadTs: string; budgetMs?: number; maxPages?: number; now?: () => number },
): Promise<string> {
  if (!a.base) return '';
  const now = a.now ?? Date.now;
  const t0 = now();
  const budget = a.budgetMs ?? 2500;
  const all: ThreadMessage[] = [];
  let cursor: string | undefined;
  try {
    for (let page = 0; page < (a.maxPages ?? 10); page++) {
      if (now() - t0 > budget) return '';
      const left = budget - (now() - t0);
      const r = (await withDeadline(
        web.conversations.replies({ channel: a.channel, ts: a.threadTs, limit: 200, ...(cursor ? { cursor } : {}) }),
        left,
      )) as { ok?: boolean; messages?: ThreadMessage[]; response_metadata?: { next_cursor?: string } } | null | undefined;
      if (!r || r.ok === false) return '';
      all.push(...(r.messages ?? []));
      cursor = r.response_metadata?.next_cursor || undefined;
      if (!cursor) break;
    }
    if (cursor) return ''; // longer than the page cap: no guess at "newest"
  } catch {
    return '';
  }
  const last = newestThreadPost(all);
  return last ? selfLinkLine(a.base, a.channel, last.ts, a.threadTs) : '';
}

/**
 * Step 3: rewrite the last chunk so its link line points at itself. `lastBody`
 * is the chunk exactly as posted, without the link line. Never throws; returns
 * whether Slack accepted the update.
 */
export async function pointAtSelf(
  web: SelfLinkWeb,
  a: { base: string; channel: string; threadTs: string; lastTs: string; lastBody: string },
): Promise<boolean> {
  if (!a.base || !a.lastTs) return false;
  try {
    const r = (await web.chat.update({
      channel: a.channel,
      ts: a.lastTs,
      text: `${a.lastBody}\n${selfLinkLine(a.base, a.channel, a.lastTs, a.threadTs)}`,
    })) as { ok?: boolean } | null;
    return !!r && r.ok !== false;
  } catch {
    return false;
  }
}
