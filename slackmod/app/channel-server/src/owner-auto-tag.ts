/**
 * Tags on answers: an answer in a channel thread starts with the mention of everybody who has asked the bot in that
 * thread — the owner and listed guests — so Slack notifies them, and is also shown in the channel itself, so it is not
 * missed inside the thread. In the owner's own DM every text starts with the owner's mention.
 * The bridge does it, so every session behind this bridge (sub-sessions too) is covered, whatever its own tools do.
 *
 * Everybody, on every answer: the bridge cannot tell whose question a text answers, or whether it is the answer at all
 * and not «I will look into it». A session that answers one person starts the text with that person's mention.
 * Left as it is: a text that starts with a mention (shown in the channel too when it calls the owner or a listed guest) ·
 * a mention the text already has (one inside code does not count: Slack notifies nobody) · a top-level channel post ·
 * a DM with another person · a thread none of these people asked in. Posts of bots and apps are nobody's question.
 *
 * Who asked is read from the thread, page by page, for each answer, plus the people whose posts this bridge handed to the
 * session since it started (`received` · Slack may not return the newest post yet). When the lookup fails or takes over
 * `timeoutMs`, it is the latter alone, and `note` says so; they are kept for THREADS_KEPT threads.
 * `replies` must come from a client of its own that fails at once on a rate limit (a 429 holds every call of the client
 * it hit, the reply itself included).
 *
 * On by default; nothing happens without a valid owner id (ALLOWED_SLACK_USER_ID). Off: SLACK_OWNER_AUTO_TAG=0
 * (config.json `owner_tag: false` writes it).
 */
type SlackMessage = { user?: string; bot_id?: string; app_id?: string; text?: string };
type Page = { ok?: boolean; error?: string; messages?: SlackMessage[]; response_metadata?: { next_cursor?: string } };
type Replies = (args: { channel: string; ts: string; limit: number; cursor?: string }) => Promise<Page>;

const USER_ID = /^[UW][A-Z0-9]{5,}$/;
const STARTS_WITH_MENTION = /^\s*<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/;
const LINE_FORMAT = /^\s*(?:```|>|&gt;|[-*•]\s|\d+[.)]\s)/; // a code block, quote or list keeps its own first line
const CODE = /```[\s\S]*?```|`[^`\n]*`/g;
const THREADS_KEPT = 500;

/** On unless the bridge .env (or, without a line there, the process env) says 0 — and only with a valid owner id. */
export function ownerAutoTagOn(ownerId: string | undefined, envValue?: string, processValue?: string): boolean {
  return USER_ID.test(ownerId ?? '') && (envValue ?? processValue ?? '').trim() !== '0';
}

/** `guestIds` = ALLOWED_SLACK_GUEST_IDS as written · `selfId` = this bot. `channelToo` = shown in the channel too. */
export function createOwnerTagger(opts: { ownerId: string; guestIds?: string; selfId: () => string; on: boolean; replies: Replies; timeoutMs?: number; note?: (line: string) => void }) {
  const guests = (opts.guestIds ?? '').split(',').map((s) => s.trim()).filter((id) => USER_ID.test(id));
  const handedOver = new Map<string, Set<string>>(); // thread → people whose posts were handed to the session
  const mentions = (raw: string, id: string) => {
    const text = raw.replace(CODE, '');
    return text.includes(`<@${id}>`) || text.includes(`<@${id}|`);
  };

  /** A person's post in a channel thread was handed to the session (an app id on it = an app posted it, not the person). */
  function received(channel: string, ts: string, m: SlackMessage): void {
    if (!m.user || m.bot_id || m.app_id) return;
    const key = `${channel}:${ts}`;
    const people = handedOver.get(key) ?? new Set();
    handedOver.delete(key); // set again below: the threads nobody asked in for longest stay at the front
    handedOver.set(key, people.add(m.user));
    if (handedOver.size > THREADS_KEPT) handedOver.delete(handedOver.keys().next().value!);
  }

  /** The same from the thread itself: a guest's post counts only when it calls this bot, as at the bridge's sender gate. */
  async function readThread(channel: string, ts: string, stopped: () => boolean): Promise<Set<string>> {
    const asked = new Set<string>();
    let cursor: string | undefined;
    do {
      const r = await opts.replies({ channel, ts, limit: 200, ...(cursor ? { cursor } : {}) });
      if (!r?.ok) throw new Error(r?.error ?? 'not ok');
      for (const m of r.messages ?? []) {
        if (!m.user || m.bot_id || m.app_id) continue;
        if (m.user === opts.ownerId || (guests.includes(m.user) && (m.text ?? '').includes(`<@${opts.selfId()}>`))) asked.add(m.user);
      }
      cursor = r.response_metadata?.next_cursor || undefined;
    } while (cursor && !stopped());
    return asked;
  }

  async function whoAsked(channel: string, ts: string): Promise<string[]> {
    const key = `${channel}:${ts}`;
    let timer: NodeJS.Timeout | undefined;
    let late = false;
    const read = await Promise.race([
      readThread(channel, ts, () => late),
      new Promise<never>((_, reject) => { timer = setTimeout(() => { late = true; reject(new Error('timeout')); }, opts.timeoutMs ?? 3000); }),
    ]).catch((err) => {
      opts.note?.(`owner tag: thread ${key} not read (${err instanceof Error ? err.message : String(err)}) — ${handedOver.has(key) ? 'tagged by the posts handed over since the bridge started' : 'left as it is'}`);
      return [];
    }).finally(() => clearTimeout(timer));
    return [...new Set([...read, ...(handedOver.get(key) ?? [])])];
  }

  const tagAnswer = async (a: { text: string; channel: string; threadTs?: string; isDm: boolean; isOwnerDm: boolean }): Promise<{ text: string; channelToo: boolean }> => {
    if (!opts.on || (a.isDm ? !a.isOwnerDm : !a.threadTs)) return { text: a.text, channelToo: false };
    const first = a.isDm ? undefined : STARTS_WITH_MENTION.exec(a.text)?.[1];
    const people = a.isDm ? [opts.ownerId] : first ? [] : await whoAsked(a.channel, a.threadTs!);
    const missing = people.filter((id) => !mentions(a.text, id)).map((id) => `<@${id}>`);
    return {
      text: missing.length ? `${missing.join(' ')}${LINE_FORMAT.test(a.text) ? '\n' : ' '}${a.text}` : a.text,
      channelToo: !a.isDm && (first ? first === opts.ownerId || guests.includes(first) : people.length > 0 || mentions(a.text, opts.ownerId)),
    };
  };
  return Object.assign(tagAnswer, { received });
}
