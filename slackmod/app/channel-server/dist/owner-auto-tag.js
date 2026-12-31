const USER_ID = /^[UW][A-Z0-9]{5,}$/;
const STARTS_WITH_MENTION = /^\s*<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/;
const LINE_FORMAT = /^\s*(?:```|>|&gt;|[-*•]\s|\d+[.)]\s)/; // a code block, quote or list keeps its own first line
const CODE = /```[\s\S]*?```|`[^`\n]*`/g;
const THREADS_KEPT = 500;
/** On unless the bridge .env (or, without a line there, the process env) says 0 — and only with a valid owner id. */
export function ownerAutoTagOn(ownerId, envValue, processValue) {
    return USER_ID.test(ownerId ?? '') && (envValue ?? processValue ?? '').trim() !== '0';
}
/** `guestIds` = ALLOWED_SLACK_GUEST_IDS as written · `selfId` = this bot. `channelToo` = shown in the channel too. */
export function createOwnerTagger(opts) {
    const guests = (opts.guestIds ?? '').split(',').map((s) => s.trim()).filter((id) => USER_ID.test(id));
    const handedOver = new Map(); // thread → people whose posts were handed to the session
    const mentions = (raw, id) => {
        const text = raw.replace(CODE, '');
        return text.includes(`<@${id}>`) || text.includes(`<@${id}|`);
    };
    /** A person's post in a channel thread was handed to the session (an app id on it = an app posted it, not the person). */
    function received(channel, ts, m) {
        if (!m.user || m.bot_id || m.app_id)
            return;
        const key = `${channel}:${ts}`;
        const people = handedOver.get(key) ?? new Set();
        handedOver.delete(key); // set again below: the threads nobody asked in for longest stay at the front
        handedOver.set(key, people.add(m.user));
        if (handedOver.size > THREADS_KEPT)
            handedOver.delete(handedOver.keys().next().value);
    }
    /** The same from the thread itself: a guest's post counts only when it calls this bot, as at the bridge's sender gate. */
    async function readThread(channel, ts, stopped) {
        const asked = new Set();
        let cursor;
        do {
            const r = await opts.replies({ channel, ts, limit: 200, ...(cursor ? { cursor } : {}) });
            if (!r?.ok)
                throw new Error(r?.error ?? 'not ok');
            for (const m of r.messages ?? []) {
                if (!m.user || m.bot_id || m.app_id)
                    continue;
                if (m.user === opts.ownerId || (guests.includes(m.user) && (m.text ?? '').includes(`<@${opts.selfId()}>`)))
                    asked.add(m.user);
            }
            cursor = r.response_metadata?.next_cursor || undefined;
        } while (cursor && !stopped());
        return asked;
    }
    async function whoAsked(channel, ts) {
        const key = `${channel}:${ts}`;
        let timer;
        let late = false;
        const read = await Promise.race([
            readThread(channel, ts, () => late),
            new Promise((_, reject) => { timer = setTimeout(() => { late = true; reject(new Error('timeout')); }, opts.timeoutMs ?? 3000); }),
        ]).catch((err) => {
            opts.note?.(`owner tag: thread ${key} not read (${err instanceof Error ? err.message : String(err)}) — ${handedOver.has(key) ? 'tagged by the posts handed over since the bridge started' : 'left as it is'}`);
            return [];
        }).finally(() => clearTimeout(timer));
        return [...new Set([...read, ...(handedOver.get(key) ?? [])])];
    }
    const tagAnswer = async (a) => {
        if (!opts.on || (a.isDm ? !a.isOwnerDm : !a.threadTs))
            return { text: a.text, channelToo: false };
        const first = a.isDm ? undefined : STARTS_WITH_MENTION.exec(a.text)?.[1];
        const people = a.isDm ? [opts.ownerId] : first ? [] : await whoAsked(a.channel, a.threadTs);
        const missing = people.filter((id) => !mentions(a.text, id)).map((id) => `<@${id}>`);
        return {
            text: missing.length ? `${missing.join(' ')}${LINE_FORMAT.test(a.text) ? '\n' : ' '}${a.text}` : a.text,
            channelToo: !a.isDm && (first ? first === opts.ownerId || guests.includes(first) : people.length > 0 || mentions(a.text, opts.ownerId)),
        };
    };
    return Object.assign(tagAnswer, { received });
}
