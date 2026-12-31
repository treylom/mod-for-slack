/**
 * Tags on answers: an answer starts with the mention of whoever is waiting for it, so Slack notifies them, and an
 * answer in a channel thread is also shown in the channel itself, so it is not missed inside the thread.
 * The bridge does it, so every session behind this bridge (sub-sessions too) is covered, whatever its own tools do.
 *
 * In a channel thread: the people who asked since the bot's last answer — the owner or a listed guest, all of them when
 * several did; while the bot goes on answering and nobody asked anew, the ones who asked last — and the owner too,
 * whenever they wrote in the thread. In the owner's own DM: the owner, on every text.
 * Left as it is: a text that starts with a mention (the session said whom it is for; shown in the channel too when that
 * is the owner or a listed guest) · a mention the text already has (one inside code does not count: Slack notifies
 * nobody) · a top-level channel post · a DM with another person · a thread none of these people asked in. Posts of bots
 * and apps are nobody's question.
 *
 * Who asked comes from the thread, read page by page for each answer, and from the posts this bridge handed to the
 * session (`received`) that are not answered yet. When the lookup fails or takes over `timeoutMs`, those posts alone decide, and `note` says so.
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

/** Who asked in one thread, in order. An answer closes the round; the next question starts a new one. */
class Asked {
  people = new Set<string>();
  ownerWrote = false;
  answered = false;
  add(user: string, isOwner: boolean): void {
    if (this.answered) this.people.clear();
    this.answered = false;
    this.people.add(user);
    this.ownerWrote ||= isOwner;
  }
}

/** `guestIds` = ALLOWED_SLACK_GUEST_IDS as written · `selfId` = this bot. `channelToo` = shown in the channel too. */
export function createOwnerTagger(opts: { ownerId: string; guestIds?: string; selfId: () => string; on: boolean; replies: Replies; timeoutMs?: number; note?: (line: string) => void }) {
  const guests = (opts.guestIds ?? '').split(',').map((s) => s.trim()).filter((id) => USER_ID.test(id));
  const handedOver = new Map<string, Asked>(); // thread → posts of people handed to the session since the bridge started
  const mentions = (raw: string, id: string) => {
    const text = raw.replace(CODE, '');
    return text.includes(`<@${id}>`) || text.includes(`<@${id}|`);
  };

  /** A person's post in a channel thread was handed to the session (an app id on it = an app posted it, not the person). */
  function received(channel: string, ts: string, m: SlackMessage): void {
    if (!m.user || m.bot_id || m.app_id) return;
    const key = `${channel}:${ts}`;
    if (!handedOver.has(key) && handedOver.size >= THREADS_KEPT) {
      const [oldest] = handedOver.keys();
      handedOver.delete(oldest!);
    }
    const asked = handedOver.get(key) ?? new Asked();
    asked.add(m.user, m.user === opts.ownerId);
    handedOver.set(key, asked);
  }

  /** The same from the thread itself: a guest's post counts only when it calls this bot, as at the bridge's sender gate. */
  async function readThread(channel: string, ts: string, stopped: () => boolean): Promise<Asked> {
    const asked = new Asked();
    let cursor: string | undefined;
    do {
      const r = await opts.replies({ channel, ts, limit: 200, ...(cursor ? { cursor } : {}) });
      if (!r?.ok) throw new Error(r?.error ?? 'not ok');
      for (const m of r.messages ?? []) {
        if (m.user === opts.selfId()) asked.answered = true;
        else if (!m.user || m.bot_id || m.app_id) continue;
        else if (m.user === opts.ownerId) asked.add(m.user, true);
        else if (guests.includes(m.user) && (m.text ?? '').includes(`<@${opts.selfId()}>`)) asked.add(m.user, false);
      }
      cursor = r.response_metadata?.next_cursor || undefined;
    } while (cursor && !stopped());
    return asked;
  }

  async function waiting(channel: string, ts: string): Promise<string[]> {
    const key = `${channel}:${ts}`;
    let timer: NodeJS.Timeout | undefined;
    let late = false;
    let read: Asked | undefined;
    try {
      read = await Promise.race([
        readThread(channel, ts, () => late),
        new Promise<never>((_, reject) => { timer = setTimeout(() => { late = true; reject(new Error('timeout')); }, opts.timeoutMs ?? 3000); }),
      ]);
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      opts.note?.(`owner tag: thread ${key} not read (${why}) — ${handedOver.has(key) ? 'tagged by the posts handed over since the bridge started' : 'left as it is'}`);
    } finally {
      clearTimeout(timer);
    }
    const known = handedOver.get(key);
    // Thread read: only the posts still waiting for an answer are added — a status line the bot posted by another way
    // looks like the answer in the thread. Not read: they are all there is.
    const people = new Set([...(read?.people ?? []), ...(known && !(read && known.answered) ? known.people : [])]);
    if (read?.ownerWrote || known?.ownerWrote) people.add(opts.ownerId);
    return [...people];
  }

  const tagAnswer = async (a: { text: string; channel: string; threadTs?: string; isDm: boolean; isOwnerDm: boolean }): Promise<{ text: string; channelToo: boolean }> => {
    if (!opts.on || (a.isDm ? !a.isOwnerDm : !a.threadTs)) return { text: a.text, channelToo: false };
    const first = a.isDm ? undefined : STARTS_WITH_MENTION.exec(a.text)?.[1];
    const people = a.isDm ? [opts.ownerId] : first ? [] : await waiting(a.channel, a.threadTs!);
    const known = handedOver.get(`${a.channel}:${a.threadTs}`);
    if (known) known.answered = true;
    const missing = people.filter((id) => !mentions(a.text, id)).map((id) => `<@${id}>`);
    return {
      text: missing.length ? `${missing.join(' ')}${LINE_FORMAT.test(a.text) ? '\n' : ' '}${a.text}` : a.text,
      channelToo: !a.isDm && (first ? first === opts.ownerId || guests.includes(first) : people.length > 0 || mentions(a.text, opts.ownerId)),
    };
  };
  return Object.assign(tagAnswer, { received });
}
