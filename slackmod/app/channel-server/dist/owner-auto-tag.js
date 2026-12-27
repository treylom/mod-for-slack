const OWNER_ID = /^[UW][A-Z0-9]{5,}$/;
const FOR_SOMEBODY_ELSE = /^\s*<@[UW][A-Z0-9]+(?:\|[^>]*)?>/;
const LINE_FORMAT = /^\s*(?:```|>|&gt;|[-*•]\s|\d+[.)]\s)/; // a code block, quote or list keeps its own first line
const CODE = /```[\s\S]*?```|`[^`\n]*`/g;
/** On unless the bridge .env (or, without a line there, the process env) says 0 — and only with a valid owner id. */
export function ownerAutoTagOn(ownerId, envValue, processValue) {
    return OWNER_ID.test(ownerId ?? '') && (envValue ?? processValue ?? '').trim() !== '0';
}
/** `channelToo` = a channel thread reply that mentions the owner: always shown in the channel too. */
export function createOwnerTagger(opts) {
    const tag = `<@${opts.ownerId}>`;
    const found = new Set();
    const mentionsOwner = (raw) => {
        const text = raw.replace(CODE, '');
        return text.includes(tag) || text.includes(`<@${opts.ownerId}|`);
    };
    // the owner's account with an app id on it = an app posted it, not the owner
    const typedByOwner = (m) => m.user === opts.ownerId && !m.bot_id && !m.app_id;
    async function ownerWroteIn(channel, ts) {
        const key = `${channel}:${ts}`;
        if (found.has(key))
            return true;
        let timer;
        let late = false;
        const readThread = async () => {
            let cursor;
            do {
                const r = await opts.replies({ channel, ts, limit: 200, ...(cursor ? { cursor } : {}) });
                if (!r?.ok)
                    throw new Error(r?.error ?? 'not ok');
                if ((r.messages ?? []).some(typedByOwner))
                    return true;
                cursor = r.response_metadata?.next_cursor || undefined;
            } while (cursor && !late);
            return false;
        };
        try {
            const wrote = await Promise.race([
                readThread(),
                new Promise((_, reject) => { timer = setTimeout(() => { late = true; reject(new Error('timeout')); }, opts.timeoutMs ?? 3000); }),
            ]);
            if (wrote)
                found.add(key);
            return wrote;
        }
        catch (err) {
            opts.note?.(`owner tag: thread ${key} not read (${err instanceof Error ? err.message : String(err)}) — tagged anyway`);
            return true;
        }
        finally {
            clearTimeout(timer);
        }
    }
    return async (a) => {
        const asIs = { text: a.text, channelToo: false };
        if (!opts.on || (a.isDm ? !a.isOwnerDm : !a.threadTs))
            return asIs;
        if (mentionsOwner(a.text))
            return { text: a.text, channelToo: !a.isDm };
        if (!a.isDm && (FOR_SOMEBODY_ELSE.test(a.text) || !(await ownerWroteIn(a.channel, a.threadTs))))
            return asIs;
        return { text: `${tag}${LINE_FORMAT.test(a.text) ? '\n' : ' '}${a.text}`, channelToo: !a.isDm };
    };
}
