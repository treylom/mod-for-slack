const USER_ID = /^[UW][A-Z0-9]{5,}$/;
const STARTS_WITH_MENTION = /^\s*<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/;
const LINE_FORMAT = /^\s*(?:```|>|&gt;|[-*•]\s|\d+[.)]\s)/; // a code block, quote or list keeps its own first line
const CODE = /```[\s\S]*?```|`[^`\n]*`/g;
const THREADS_KEPT = 500;
/** On unless the bridge .env (or, without a line there, the process env) says 0 — and only with a valid owner id. */
export function ownerAutoTagOn(ownerId, envValue, processValue) {
    return USER_ID.test(ownerId ?? '') && (envValue ?? processValue ?? '').trim() !== '0';
}
/** Who asked in one thread, in order. An answer closes the round; the next question starts a new one. */
class Asked {
    people = new Set();
    ownerWrote = false;
    answered = false;
    add(user, isOwner) {
        if (this.answered)
            this.people.clear();
        this.answered = false;
        this.people.add(user);
        this.ownerWrote ||= isOwner;
    }
}
/** `guestIds` = ALLOWED_SLACK_GUEST_IDS as written · `selfId` = this bot. `channelToo` = shown in the channel too. */
export function createOwnerTagger(opts) {
    const guests = (opts.guestIds ?? '').split(',').map((s) => s.trim()).filter((id) => USER_ID.test(id));
    const handedOver = new Map(); // thread → posts of people handed to the session since the bridge started
    const mentions = (raw, id) => {
        const text = raw.replace(CODE, '');
        return text.includes(`<@${id}>`) || text.includes(`<@${id}|`);
    };
    /** A person's post in a channel thread was handed to the session (an app id on it = an app posted it, not the person). */
    function received(channel, ts, m) {
        if (!m.user || m.bot_id || m.app_id)
            return;
        const key = `${channel}:${ts}`;
        if (!handedOver.has(key) && handedOver.size >= THREADS_KEPT) {
            const [oldest] = handedOver.keys();
            handedOver.delete(oldest);
        }
        const asked = handedOver.get(key) ?? new Asked();
        asked.add(m.user, m.user === opts.ownerId);
        handedOver.set(key, asked);
    }
    /** The same from the thread itself: a guest's post counts only when it calls this bot, as at the bridge's sender gate. */
    async function readThread(channel, ts, stopped) {
        const asked = new Asked();
        let cursor;
        do {
            const r = await opts.replies({ channel, ts, limit: 200, ...(cursor ? { cursor } : {}) });
            if (!r?.ok)
                throw new Error(r?.error ?? 'not ok');
            for (const m of r.messages ?? []) {
                if (m.user === opts.selfId())
                    asked.answered = true;
                else if (!m.user || m.bot_id || m.app_id)
                    continue;
                else if (m.user === opts.ownerId)
                    asked.add(m.user, true);
                else if (guests.includes(m.user) && (m.text ?? '').includes(`<@${opts.selfId()}>`))
                    asked.add(m.user, false);
            }
            cursor = r.response_metadata?.next_cursor || undefined;
        } while (cursor && !stopped());
        return asked;
    }
    async function waiting(channel, ts) {
        const key = `${channel}:${ts}`;
        let timer;
        let late = false;
        let read;
        try {
            read = await Promise.race([
                readThread(channel, ts, () => late),
                new Promise((_, reject) => { timer = setTimeout(() => { late = true; reject(new Error('timeout')); }, opts.timeoutMs ?? 3000); }),
            ]);
        }
        catch (err) {
            const why = err instanceof Error ? err.message : String(err);
            opts.note?.(`owner tag: thread ${key} not read (${why}) — ${handedOver.has(key) ? 'tagged by the posts handed over since the bridge started' : 'left as it is'}`);
        }
        finally {
            clearTimeout(timer);
        }
        const known = handedOver.get(key);
        // Thread read: only the posts still waiting for an answer are added — a status line the bot posted by another way
        // looks like the answer in the thread. Not read: they are all there is.
        const people = new Set([...(read?.people ?? []), ...(known && !(read && known.answered) ? known.people : [])]);
        if (read?.ownerWrote || known?.ownerWrote)
            people.add(opts.ownerId);
        return [...people];
    }
    const tagAnswer = async (a) => {
        if (!opts.on || (a.isDm ? !a.isOwnerDm : !a.threadTs))
            return { text: a.text, channelToo: false };
        const first = a.isDm ? undefined : STARTS_WITH_MENTION.exec(a.text)?.[1];
        const people = a.isDm ? [opts.ownerId] : first ? [] : await waiting(a.channel, a.threadTs);
        const known = handedOver.get(`${a.channel}:${a.threadTs}`);
        if (known)
            known.answered = true;
        const missing = people.filter((id) => !mentions(a.text, id)).map((id) => `<@${id}>`);
        return {
            text: missing.length ? `${missing.join(' ')}${LINE_FORMAT.test(a.text) ? '\n' : ' '}${a.text}` : a.text,
            channelToo: !a.isDm && (first ? first === opts.ownerId || guests.includes(first) : people.length > 0 || mentions(a.text, opts.ownerId)),
        };
    };
    return Object.assign(tagAnswer, { received });
}
