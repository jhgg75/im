const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const vm = require('node:vm');

async function fixture() {
    const stored = new Map(), events = [], timers = new Map();
    const state = { token: 'token-a', user: 'account-a', clock: 0, request: null, clears: [], resets: [], validator: null, sessions: new Map() };
    const disk = new Map([['account-a', ['old-private-image', 'old-group-text']], ['account-b', ['other-account-private-data']]]);
    const serverTime = Date.parse('2026-12-07T16:00:00Z');
    const metadata = (cutoff = null) => ({ serverTimeUtc: new Date(serverTime).toISOString(), cacheValidUntilUtc: new Date(serverTime + 120000).toISOString(), purgedBeforeUtc: cutoff });
    state.request = async () => metadata();
    const requestMock = { getBaseUrl: () => 'https://im.test', getToken: () => state.token, getUserInfo: () => ({ id: state.user }),
        request: { get: route => { assert.equal(route, '/api/messages/retention'); return state.request(); } } };
    const cache = { items: [{ lastMessageId: 'old', lastMessageContent: 'private-preview', lastMessageTime: '2026-12-01', unreadCount: 2 }], revision: 0 };
    const context = vm.createContext({ console, Date, Number, Math, Error, Promise, performance: { now: () => state.clock },
        setTimeout: (callback, delay) => { const id = Symbol(); timers.set(id, { callback, due: state.clock + delay }); return id; }, clearTimeout: id => timers.delete(id),
        window: { imDesktop: { chatCache: {}, closeImageViewer: () => {} } },
        uni: { getStorageSync: key => stored.get(key), setStorageSync: (key, value) => stored.set(key, value), $emit: (name, payload) => events.push({ name, ...payload }), closePreviewImage: () => {} } });
    const modules = new Map();
    function synthetic(name, exports) {
        const module = new vm.SyntheticModule(Object.keys(exports), function () { for (const [key, value] of Object.entries(exports)) this.setExport(key, value); }, { context, identifier: name });
        modules.set(name, module); return module;
    }
    synthetic('./request.js', requestMock);
    synthetic('./clientSession.js', { tokenSessionId: token => state.sessions.get(token) || token });
    synthetic('./desktopCache.js', { resetLiveHistory: connected => state.resets.push(connected), setCacheReadValidator: fn => { state.validator = fn; },
        clearLocalChatCache: async () => { const user = state.user; state.clears.push(user); await state.clearRequest?.(); disk.set(user, []); } });
    synthetic('./conversationCache.js', { conversationCache: cache });
    modules.set('./time.js', new vm.SourceTextModule(await fs.readFile(path.join(__dirname, '../utils/time.js'), 'utf8'), { context }));
    const module = new vm.SourceTextModule(await fs.readFile(path.join(__dirname, '../utils/chatRetention.js'), 'utf8'), { context });
    await module.link(name => { assert(modules.has(name), name); return modules.get(name); }); await module.evaluate();
    return { api: module.namespace, state, disk, metadata, events, stored, cache, timers };
}

test('cached reads require an authenticated server lease and a malformed response fails closed', async () => {
    const f = await fixture();
    assert.equal(f.api.isChatHistoryVerified(), false); assert.equal(typeof f.state.validator, 'function');
    assert.equal(f.api.filterRetainedMessages([{ content: 'private-data', createdAt: '2026-12-07T00:00:00Z' }]).length, 0);
    f.state.request = async () => ({ serverTimeUtc: 'invalid' });
    await assert.rejects(f.state.validator(), /聊天缓存校验失败/); assert.equal(f.api.isChatHistoryVerified(), false);
    f.state.token = ''; await assert.rejects(f.state.validator(), /请先登录/);
});

test('a monotonic purge cutoff clears account-scoped history/media and previews before unlocking', async () => {
    const f = await fixture(); await f.api.ensureChatRetention();
    const cutoff = '2026-12-04T16:00:00Z';
    let release; f.state.request = () => new Promise(done => { release = done; });
    f.api.lockChatHistory(); const pending = f.api.ensureChatRetention(true);
    assert.equal(f.api.isChatHistoryVerified(), false); assert.equal(f.cache.items[0].lastMessageContent, null);
    release(f.metadata(cutoff)); await pending;
    assert.equal(f.api.isChatHistoryVerified(), true); assert.deepEqual(f.state.clears, ['account-a']);
    assert.deepEqual(f.disk.get('account-a'), []); assert.equal(f.disk.get('account-b').length, 1);
    assert(f.events.some(event => event.ready === false)); assert.equal(f.events.at(-1).ready, true);
    const filtered = f.api.filterRetainedMessages([
        { id: 'old', createdAt: '2026-12-04T15:59:59Z' },
        { id: 'boundary', createdAt: '2026-12-04T16:00:00' },
        { id: 'recent', createdAt: '2026-12-07T00:00:00Z', replyToMessageId: 'old', replyToMessage: { content: 'expired-quote', createdAt: '2026-12-01T00:00:00Z' } }
    ]);
    assert.deepEqual(Array.from(filtered, message => message.id), ['boundary', 'recent']); assert.equal(filtered[1].replyToMessage, null);
    f.state.request = async () => f.metadata('2026-12-01T00:00:00Z'); await f.api.ensureChatRetention(true);
    assert.equal(f.api.filterRetainedMessages([{ createdAt: '2026-12-03T00:00:00Z' }]).length, 0, 'a rollback cannot resurrect purged cached records');
});

test('lease expiry and account switches lock history even when the server cannot be contacted', async () => {
    const f = await fixture(); await f.api.ensureChatRetention();
    f.state.clock = 130000; assert.equal(f.api.isChatHistoryVerified(), false);
    assert.equal(f.api.filterRetainedMessages([{ createdAt: '2026-12-07T00:00:00Z' }]).length, 0);
    f.state.request = async () => { throw Error('offline'); };
    await assert.rejects(f.api.ensureChatRetention(), /offline/); assert.equal(f.events.at(-1).ready, false);
    f.state.user = 'account-b'; f.state.token = 'token-b'; assert.equal(f.api.isChatHistoryVerified(), false);
    f.state.request = async () => f.metadata(); await f.api.ensureChatRetention(); assert.equal(f.api.isChatHistoryVerified(), true);
});

test('a response from the previous login cannot unlock another account', async () => {
    const f = await fixture(); let release;
    f.state.request = () => new Promise(done => { release = done; }); const pending = f.api.ensureChatRetention();
    f.state.user = 'account-b'; f.state.token = 'token-b'; release(f.metadata());
    await assert.rejects(pending, /账号已切换/); assert.equal(f.api.isChatHistoryVerified(), false);
});

test('a cleanup notification transparently replaces an older in-flight lease without unlocking stale history', async () => {
    const f = await fixture(); let release;
    f.state.request = () => new Promise(done => { release = done; });
    const old = f.api.ensureChatRetention();
    f.api.lockChatHistory(); f.state.request = async () => f.metadata('2026-12-04T00:00:00Z');
    await f.api.ensureChatRetention(true); release(f.metadata()); await old;
    assert.equal(f.api.isChatHistoryVerified(), true);
    assert.equal(f.api.filterRetainedMessages([{ createdAt: '2026-12-01T00:00:00Z' }]).length, 0);
    assert.deepEqual(f.state.clears, ['account-a']);
});

test('refreshing an access token within the same login keeps its existing history lease', async () => {
    const f = await fixture();
    f.state.sessions.set('token-a', 'same-session');
    f.state.sessions.set('refreshed-token', 'same-session');
    await f.api.ensureChatRetention();
    f.state.token = 'refreshed-token';
    f.state.request = () => assert.fail('A normal access-token refresh must not reload every conversation');
    assert.equal(f.api.isChatHistoryVerified(), true);
    await f.api.ensureChatRetention();
});

test('an expired response is renewed instead of extending cached access or showing an internal error', async () => {
    const f = await fixture();
    let calls = 0;
    f.state.request = async () => { if (++calls === 1) f.state.clock += 120000; return f.metadata(); };
    await f.api.ensureChatRetention();
    assert.equal(calls, 2); assert.equal(f.api.isChatHistoryVerified(), true);
    assert(!f.events.some(event => event.error));
});

test('repeated slow responses stop after bounded retries and keep history locked', async () => {
    const f = await fixture(); let calls = 0;
    f.state.request = async () => { calls++; f.state.clock += 120000; return f.metadata(); };
    await assert.rejects(f.api.ensureChatRetention(), /聊天缓存校验失败/);
    assert.equal(calls, 3);
    assert.equal(f.api.isChatHistoryVerified(), false);
    assert.equal(f.events.at(-1).ready, false);
});

test('superseded waiters share the newest verification and cannot clear or fail its result', async () => {
    const f = await fixture(); const requests = [];
    f.state.request = () => new Promise((resolve, reject) => requests.push({ resolve, reject }));
    const first = f.api.ensureChatRetention(), joined = f.api.ensureChatRetention();
    f.api.lockChatHistory(); const current = f.api.ensureChatRetention(true);
    assert.equal(requests.length, 2);
    requests[0].reject(Error('obsolete network failure'));
    await new Promise(setImmediate); assert.equal(requests.length, 2);
    assert.equal(f.api.isChatHistoryVerified(), false);
    requests[1].resolve(f.metadata('2026-12-04T00:00:00Z'));
    await Promise.all([first, joined, current]);
    assert.equal(f.api.isChatHistoryVerified(), true); assert.equal(requests.length, 2);
    assert(!f.events.some(event => event.error));
});

test('normal lease renewal preserves the live history cache without another ready event', async () => {
    const f = await fixture(); await f.api.ensureChatRetention();
    const resets = f.state.resets.length, events = f.events.length;
    await f.api.ensureChatRetention(true);
    assert.equal(f.state.resets.length, resets); assert.equal(f.events.length, events);
});

test('lease expiry during background renewal resumes waiting chat reads through the fresh timer request', async () => {
    const f = await fixture(); await f.api.ensureChatRetention();
    const scheduled = [...f.timers.values()].sort((a, b) => a.due - b.due), requests = [];
    f.state.request = () => new Promise(resolve => requests.push(resolve));
    f.state.clock = scheduled[0].due; scheduled[0].callback();
    const reader = f.api.ensureChatRetention(true);
    f.state.clock = scheduled[1].due; scheduled[1].callback();
    assert.equal(requests.length, 2); assert.equal(f.api.isChatHistoryVerified(), false);
    requests[1](f.metadata()); await new Promise(setImmediate);
    requests[0](f.metadata()); await reader;
    assert.equal(f.api.isChatHistoryVerified(), true);
    assert(!f.events.some(event => event.error));
});

test('switching accounts during disk cleanup cannot write the old cutoff under the new account', async () => {
    const f = await fixture(); let release;
    f.state.request = async () => f.metadata('2026-12-04T00:00:00Z');
    f.state.clearRequest = () => new Promise(done => { release = done; });
    const pending = f.api.ensureChatRetention();
    const rejected = assert.rejects(pending, /账号已切换/);
    await new Promise(setImmediate); assert(release);
    f.state.user = 'account-b'; f.state.token = 'token-b';
    f.state.request = async () => f.metadata(); f.state.clearRequest = null;
    await f.api.ensureChatRetention(); release(); await rejected;
    assert.equal(f.api.isChatHistoryVerified(), true);
    assert.equal(f.api.filterRetainedMessages([{ createdAt: '2026-12-01T00:00:00Z' }]).length, 1);
    assert(![...f.stored.keys()].some(key => key.endsWith(':account-b')));
});
