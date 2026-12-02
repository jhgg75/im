const fs = require('node:fs/promises');
const path = require('node:path');

const scheme = 'imapp';
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
function parseOAuthReturn(value) {
    if (typeof value !== 'string' || value.length > 256) return null;
    try {
        const url = new URL(value);
        if (url.protocol !== scheme + ':' || url.hostname !== 'oauth' || url.pathname !== '/complete' ||
            url.username || url.password || url.port || url.hash || [...url.searchParams].length !== 2) return null;
        const provider = url.searchParams.get('provider'), ticket = url.searchParams.get('ticket');
        return ['github', 'gitee'].includes(provider) && tokenPattern.test(ticket || '') ? { provider, ticket } : null;
    } catch { return null; }
}

function createOAuthReturn({ file, safeStorage, getOrigin, now = Date.now }) {
    let state, queue = Promise.resolve();
    const fresh = item => item && item.origin === getOrigin() && Date.parse(item.expiresAt) > now();
    const same = (item, value) => fresh(item) && item.provider === value.provider && item.ticket === value.ticket;
    function serial(action) {
        const result = queue.then(async () => {
            if (!state) {
                state = {};
                try {
                    const bytes = await fs.readFile(file);
                    if (bytes.length <= 8192 && safeStorage.isEncryptionAvailable()) {
                        const decoded = JSON.parse(safeStorage.decryptString(bytes));
                        if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) state = decoded;
                    }
                } catch { /* Missing, expired or unreadable handoffs cannot authorize a login. */ }
            }
            if (!fresh(state.pending)) delete state.pending;
            if (!fresh(state.completed)) delete state.completed;
            return action();
        });
        queue = result.catch(() => {});
        return result;
    }
    async function save() {
        if ((!state.pending && !state.completed) || !safeStorage.isEncryptionAvailable()) {
            await fs.rm(file, { force: true });
            return;
        }
        await fs.mkdir(path.dirname(file), { recursive: true });
        const temporary = file + '.tmp';
        await fs.writeFile(temporary, safeStorage.encryptString(JSON.stringify(state)), { mode: 0o600 });
        await fs.rename(temporary, file);
    }
    return {
        register: value => serial(async () => {
            if (!value || !['github', 'gitee'].includes(value.provider) || !tokenPattern.test(value.ticket || '') || !tokenPattern.test(value.secret || '')) throw Error('授权信息无效');
            const expires = Date.parse(value.expiresAt), origin = getOrigin();
            const url = new URL(value.authorizationUrl);
            if (!origin || url.origin !== origin || url.username || url.password || url.hash || url.pathname !== `/api/auth/${value.provider}/authorize` ||
                [...url.searchParams].length !== 1 || url.searchParams.get('ticket') !== value.ticket || !Number.isFinite(expires) || expires <= now() || expires > now() + 11 * 60000) throw Error('授权来源或有效期无效');
            state.pending = { provider: value.provider, ticket: value.ticket, secret: value.secret, authorizationUrl: url.href, expiresAt: new Date(expires).toISOString(), origin };
            delete state.completed;
            await save();
        }),
        pending: () => serial(() => state.pending ? { ...state.pending } : null),
        clear: value => serial(async () => {
            if (!value || !same(state.pending, value)) return;
            if (value.completed === true) {
                const { provider, ticket, expiresAt, origin } = state.pending;
                state.completed = { provider, ticket, expiresAt, origin };
            }
            delete state.pending;
            await save();
        }),
        accept: value => serial(() => {
            const parsed = parseOAuthReturn(value);
            return parsed && (same(state.pending, parsed) || same(state.completed, parsed)) ? parsed : null;
        })
    };
}

module.exports = { scheme, parseOAuthReturn, createOAuthReturn };
