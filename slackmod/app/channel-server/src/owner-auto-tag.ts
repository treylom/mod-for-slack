/**
 * Owner tag on answers: an answer the owner is waiting for starts with the owner's mention, so Slack notifies them,
 * and an answer in a channel thread is also shown in the channel itself, so it is not missed inside the thread.
 * The bridge does it, so every session behind this bridge (sub-sessions too) is covered, whatever its own tools do.
 *
 * Tagged: every text in the owner's own DM · a reply into a channel thread where the owner is the only person who wrote.
 * Left as it is: a text that already mentions the owner (a mention inside code does not count: Slack notifies nobody) ·
 * a text that starts with somebody else's mention (it is for them) · a top-level channel post · a DM with another
 * person · a channel thread the owner did not write in · a channel thread somebody else wrote in too: the answer may be
 * for them, and nothing in the text says for whom — there only the session's own mention of the owner counts.
 *
 * The whole thread is read for each answer, page by page (somebody may have joined since the last one). When the lookup
 * fails or takes over `timeoutMs`, the posts this bridge itself handed to the session decide (`received`): tagged if all
 * of them in that thread are the owner's, else left as it is; `note` says which. `replies` must come from a client of
 * its own that fails at once on a rate limit (a 429 holds every call of the client it hit, the reply itself included).
 *
 * On by default; nothing happens without a valid owner id (ALLOWED_SLACK_USER_ID). Off: SLACK_OWNER_AUTO_TAG=0
 * (config.json `owner_tag: false` writes it).
 */
type SlackMessage = { user?: string; bot_id?: string; app_id?: string };
type Page = { ok?: boolean; error?: string; messages?: SlackMessage[]; response_metadata?: { next_cursor?: string } };
type Replies = (args: { channel: string; ts: string; limit: number; cursor?: string }) => Promise<Page>;

const OWNER_ID = /^[UW][A-Z0-9]{5,}$/;
const STARTS_WITH_MENTION = /^\s*<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/;
const LINE_FORMAT = /^\s*(?:```|>|&gt;|[-*•]\s|\d+[.)]\s)/; // a code block, quote or list keeps its own first line
const CODE = /```[\s\S]*?```|`[^`\n]*`/g;
const THREADS_KEPT = 500;

/** On unless the bridge .env (or, without a line there, the process env) says 0 — and only with a valid owner id. */
export function ownerAutoTagOn(ownerId: string | undefined, envValue?: string, processValue?: string): boolean {
  return OWNER_ID.test(ownerId ?? '') && (envValue ?? processValue ?? '').trim() !== '0';
}

/** `channelToo` = a channel thread reply for the owner: always shown in the channel too. */
export function createOwnerTagger(opts: { ownerId: string; on: boolean; replies: Replies; timeoutMs?: number; note?: (line: string) => void }) {
  const tag = `<@${opts.ownerId}>`;
  const onlyOwnerAsked = new Map<string, boolean>(); // thread → every post handed over from it is the owner's
  const mentionsOwner = (raw: string) => {
    const text = raw.replace(CODE, '');
    return text.includes(tag) || text.includes(`<@${opts.ownerId}|`);
  };
  const forSomebodyElse = (text: string) => (STARTS_WITH_MENTION.exec(text)?.[1] ?? opts.ownerId) !== opts.ownerId;
  // the owner's account with an app id on it = an app posted it, not the owner
  const typedByOwner = (m: SlackMessage) => m.user === opts.ownerId && !m.bot_id && !m.app_id;
  const typedByOther = (m: SlackMessage) => !!m.user && m.user !== opts.ownerId && m.user !== 'USLACKBOT' && !m.bot_id;

  /** A person's post in this channel thread was handed to the session (a peer bot's post is not reported here). */
  function received(channel: string, ts: string, fromOwner: boolean): void {
    const key = `${channel}:${ts}`;
    if (!onlyOwnerAsked.has(key) && onlyOwnerAsked.size >= THREADS_KEPT) {
      const [oldest] = onlyOwnerAsked.keys();
      onlyOwnerAsked.delete(oldest!);
    }
    onlyOwnerAsked.set(key, fromOwner && (onlyOwnerAsked.get(key) ?? true));
  }

  async function ownersThread(channel: string, ts: string): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    let late = false;
    const readThread = async (): Promise<boolean> => {
      let cursor: string | undefined;
      let ownerWrote = false;
      do {
        const r = await opts.replies({ channel, ts, limit: 200, ...(cursor ? { cursor } : {}) });
        if (!r?.ok) throw new Error(r?.error ?? 'not ok');
        const messages = r.messages ?? [];
        if (messages.some(typedByOther)) return false;
        ownerWrote = ownerWrote || messages.some(typedByOwner);
        cursor = r.response_metadata?.next_cursor || undefined;
      } while (cursor && !late);
      return ownerWrote;
    };
    try {
      return await Promise.race([
        readThread(),
        new Promise<never>((_, reject) => { timer = setTimeout(() => { late = true; reject(new Error('timeout')); }, opts.timeoutMs ?? 3000); }),
      ]);
    } catch (err) {
      const key = `${channel}:${ts}`;
      const all = onlyOwnerAsked.get(key) ?? false;
      opts.note?.(`owner tag: thread ${key} not read (${err instanceof Error ? err.message : String(err)}) — ${all ? 'tagged: only the owner asked here' : 'left as it is'}`);
      return all;
    } finally {
      clearTimeout(timer);
    }
  }

  const tagOwner = async (a: { text: string; channel: string; threadTs?: string; isDm: boolean; isOwnerDm: boolean }): Promise<{ text: string; channelToo: boolean }> => {
    const asIs = { text: a.text, channelToo: false };
    if (!opts.on || (a.isDm ? !a.isOwnerDm : !a.threadTs || forSomebodyElse(a.text))) return asIs;
    if (mentionsOwner(a.text)) return { text: a.text, channelToo: !a.isDm };
    if (!a.isDm && !(await ownersThread(a.channel, a.threadTs!))) return asIs;
    return { text: `${tag}${LINE_FORMAT.test(a.text) ? '\n' : ' '}${a.text}`, channelToo: !a.isDm };
  };
  return Object.assign(tagOwner, { received });
}
