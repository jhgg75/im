const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const vm = require('node:vm');

async function fixture() {
    const stored = new Map(), events = [], timers = new Map();
    const state = { token: 'token-a', user: 'account-a', clock: 0, request: null, clears: [], validator: null, sessions: new Map() };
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
    synthetic('./desktopCache.js', { resetLiveHistory: () => {}, setCacheReadValidator: fn => { state.validator = fn; },
        clearLocalChatCache: async () => { state.clears.push(state.user); disk.set(state.user, []); } });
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

test('a cleanup notification supersedes an older in-flight lease without unlocking stale history', async () => {
    const f = await fixture(); let release;
    f.state.request = () => new Promise(done => { release = done; });
    const old = f.api.ensureChatRetention(); const rejected = assert.rejects(old, /状态已变化/);
    f.api.lockChatHistory(); f.state.request = async () => f.metadata('2026-12-04T00:00:00Z');
    await f.api.ensureChatRetention(true); release(f.metadata()); await rejected;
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

test('network time consumes the lease instead of extending cached access after a slow response', async () => {
    const f = await fixture();
    f.state.request = async () => { f.state.clock = 120000; return f.metadata(); };
    await assert.rejects(f.api.ensureChatRetention(), /状态已变化/);
    assert.equal(f.api.isChatHistoryVerified(), false);
    assert.equal(f.events.at(-1).ready, false);
});
