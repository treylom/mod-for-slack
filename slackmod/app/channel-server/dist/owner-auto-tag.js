const OWNER_ID = /^[UW][A-Z0-9]{5,}$/;
const STARTS_WITH_MENTION = /^\s*<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/;
const LINE_FORMAT = /^\s*(?:```|>|&gt;|[-*•]\s|\d+[.)]\s)/; // a code block, quote or list keeps its own first line
const CODE = /```[\s\S]*?```|`[^`\n]*`/g;
const THREADS_KEPT = 500;
/** On unless the bridge .env (or, without a line there, the process env) says 0 — and only with a valid owner id. */
export function ownerAutoTagOn(ownerId, envValue, processValue) {
    return OWNER_ID.test(ownerId ?? '') && (envValue ?? processValue ?? '').trim() !== '0';
}
/** `channelToo` = a channel thread reply for the owner: always shown in the channel too. */
export function createOwnerTagger(opts) {
    const tag = `<@${opts.ownerId}>`;
    const onlyOwnerAsked = new Map(); // thread → every post handed over from it is the owner's
    const mentionsOwner = (raw) => {
        const text = raw.replace(CODE, '');
        return text.includes(tag) || text.includes(`<@${opts.ownerId}|`);
    };
    const forSomebodyElse = (text) => (STARTS_WITH_MENTION.exec(text)?.[1] ?? opts.ownerId) !== opts.ownerId;
    // the owner's account with an app id on it = an app posted it, not the owner
    const typedByOwner = (m) => m.user === opts.ownerId && !m.bot_id && !m.app_id;
    const typedByOther = (m) => !!m.user && m.user !== opts.ownerId && m.user !== 'USLACKBOT' && !m.bot_id;
    /** A person's post in this channel thread was handed to the session (a peer bot's post is not reported here). */
    function received(channel, ts, fromOwner) {
        const key = `${channel}:${ts}`;
        if (!onlyOwnerAsked.has(key) && onlyOwnerAsked.size >= THREADS_KEPT) {
            const [oldest] = onlyOwnerAsked.keys();
            onlyOwnerAsked.delete(oldest);
        }
        onlyOwnerAsked.set(key, fromOwner && (onlyOwnerAsked.get(key) ?? true));
    }
    async function ownersThread(channel, ts) {
        let timer;
        let late = false;
        const readThread = async () => {
            let cursor;
            let ownerWrote = false;
            do {
                const r = await opts.replies({ channel, ts, limit: 200, ...(cursor ? { cursor } : {}) });
                if (!r?.ok)
                    throw new Error(r?.error ?? 'not ok');
                const messages = r.messages ?? [];
                if (messages.some(typedByOther))
                    return false;
                ownerWrote = ownerWrote || messages.some(typedByOwner);
                cursor = r.response_metadata?.next_cursor || undefined;
            } while (cursor && !late);
            return ownerWrote;
        };
        try {
            return await Promise.race([
                readThread(),
                new Promise((_, reject) => { timer = setTimeout(() => { late = true; reject(new Error('timeout')); }, opts.timeoutMs ?? 3000); }),
            ]);
        }
        catch (err) {
            const key = `${channel}:${ts}`;
            const all = onlyOwnerAsked.get(key) ?? false;
            opts.note?.(`owner tag: thread ${key} not read (${err instanceof Error ? err.message : String(err)}) — ${all ? 'tagged: only the owner asked here' : 'left as it is'}`);
            return all;
        }
        finally {
            clearTimeout(timer);
        }
    }
    const tagOwner = async (a) => {
        const asIs = { text: a.text, channelToo: false };
        if (!opts.on || (a.isDm ? !a.isOwnerDm : !a.threadTs || forSomebodyElse(a.text)))
            return asIs;
        if (mentionsOwner(a.text))
            return { text: a.text, channelToo: !a.isDm };
        if (!a.isDm && !(await ownersThread(a.channel, a.threadTs)))
            return asIs;
        return { text: `${tag}${LINE_FORMAT.test(a.text) ? '\n' : ' '}${a.text}`, channelToo: !a.isDm };
    };
    return Object.assign(tagOwner, { received });
}
