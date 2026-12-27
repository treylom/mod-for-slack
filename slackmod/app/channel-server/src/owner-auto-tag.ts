/**
 * Owner tag on answers: an answer the owner is waiting for starts with the owner's mention, so Slack notifies them,
 * and an answer in a channel thread is also shown in the channel itself, so it is not missed inside the thread.
 * The bridge does it, so every session behind this bridge (sub-sessions too) is covered, whatever its own tools do.
 *
 * Tagged: every text in the owner's own DM · a reply into a channel thread the owner wrote in.
 * Left as it is: a text that already mentions the owner (a mention inside code does not count: Slack notifies nobody) ·
 * a text that starts with somebody else's mention (it is for them) · a top-level channel post · a DM with another
 * person · a channel thread without a message the owner typed.
 *
 * The whole thread is read, page by page; a thread once found is remembered. A lookup that fails or takes over
 * `timeoutMs` = tagged (one notification too many beats an answer the owner never sees), and `note` says so. `replies`
 * must come from a client of its own that fails at once on a rate limit (a 429 holds every call of the client it hit,
 * the reply itself included).
 *
 * On by default; nothing happens without a valid owner id (ALLOWED_SLACK_USER_ID). Off: SLACK_OWNER_AUTO_TAG=0
 * (config.json `owner_tag: false` writes it).
 */
type SlackMessage = { user?: string; bot_id?: string; app_id?: string };
type Page = { ok?: boolean; error?: string; messages?: SlackMessage[]; response_metadata?: { next_cursor?: string } };
type Replies = (args: { channel: string; ts: string; limit: number; cursor?: string }) => Promise<Page>;

const OWNER_ID = /^[UW][A-Z0-9]{5,}$/;
const FOR_SOMEBODY_ELSE = /^\s*<@[UW][A-Z0-9]+(?:\|[^>]*)?>/;
const LINE_FORMAT = /^\s*(?:```|>|&gt;|[-*•]\s|\d+[.)]\s)/; // a code block, quote or list keeps its own first line
const CODE = /```[\s\S]*?```|`[^`\n]*`/g;

/** On unless the bridge .env (or, without a line there, the process env) says 0 — and only with a valid owner id. */
export function ownerAutoTagOn(ownerId: string | undefined, envValue?: string, processValue?: string): boolean {
  return OWNER_ID.test(ownerId ?? '') && (envValue ?? processValue ?? '').trim() !== '0';
}

/** `channelToo` = a channel thread reply that mentions the owner: always shown in the channel too. */
export function createOwnerTagger(opts: { ownerId: string; on: boolean; replies: Replies; timeoutMs?: number; note?: (line: string) => void }) {
  const tag = `<@${opts.ownerId}>`;
  const found = new Set<string>();
  const mentionsOwner = (raw: string) => {
    const text = raw.replace(CODE, '');
    return text.includes(tag) || text.includes(`<@${opts.ownerId}|`);
  };
  // the owner's account with an app id on it = an app posted it, not the owner
  const typedByOwner = (m: SlackMessage) => m.user === opts.ownerId && !m.bot_id && !m.app_id;

  async function ownerWroteIn(channel: string, ts: string): Promise<boolean> {
    const key = `${channel}:${ts}`;
    if (found.has(key)) return true;
    let timer: NodeJS.Timeout | undefined;
    let late = false;
    const readThread = async (): Promise<boolean> => {
      let cursor: string | undefined;
      do {
        const r = await opts.replies({ channel, ts, limit: 200, ...(cursor ? { cursor } : {}) });
        if (!r?.ok) throw new Error(r?.error ?? 'not ok');
        if ((r.messages ?? []).some(typedByOwner)) return true;
        cursor = r.response_metadata?.next_cursor || undefined;
      } while (cursor && !late);
      return false;
    };
    try {
      const wrote = await Promise.race([
        readThread(),
        new Promise<never>((_, reject) => { timer = setTimeout(() => { late = true; reject(new Error('timeout')); }, opts.timeoutMs ?? 3000); }),
      ]);
      if (wrote) found.add(key);
      return wrote;
    } catch (err) {
      opts.note?.(`owner tag: thread ${key} not read (${err instanceof Error ? err.message : String(err)}) — tagged anyway`);
      return true;
    } finally {
      clearTimeout(timer);
    }
  }

  return async (a: { text: string; channel: string; threadTs?: string; isDm: boolean; isOwnerDm: boolean }): Promise<{ text: string; channelToo: boolean }> => {
    const asIs = { text: a.text, channelToo: false };
    if (!opts.on || (a.isDm ? !a.isOwnerDm : !a.threadTs)) return asIs;
    if (mentionsOwner(a.text)) return { text: a.text, channelToo: !a.isDm };
    if (!a.isDm && (FOR_SOMEBODY_ELSE.test(a.text) || !(await ownerWroteIn(a.channel, a.threadTs!)))) return asIs;
    return { text: `${tag}${LINE_FORMAT.test(a.text) ? '\n' : ' '}${a.text}`, channelToo: !a.isDm };
  };
}
