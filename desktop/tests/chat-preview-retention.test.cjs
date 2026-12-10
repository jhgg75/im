const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');

function fixture() {
    let now = 0, cutoff = null, failure = false, closed = 0, clears = 0, nextTimer = 0;
    const timers = new Map(), stored = new Map();
    const source = process.env.IM_RETENTION_PREVIEW_BASELINE
        ? execFileSync('git', ['show', 'HEAD:frontend/chat/utils/chatRetention.js'], { encoding: 'utf8', cwd: path.resolve(__dirname, '../..') })
        : fs.readFileSync(path.resolve(__dirname, '../../frontend/chat/utils/chatRetention.js'), 'utf8');
    const context = {
        console, performance: { now: () => now },
        getBaseUrl: () => 'https://retention.example', getToken: () => 'isolated-session', getUserInfo: () => ({ id: 'isolated-user' }), tokenSessionId: value => value,
        conversationCache: { items: [] }, resetLiveHistory() {}, setCacheReadValidator() {}, getTimeValue: value => Date.parse(value),
        clearLocalChatCache: async () => { clears++; },
        window: { imDesktop: { chatCache: {}, closeImageViewer: () => { closed++; } } },
        uni: { getStorageSync: key => stored.get(key), setStorageSync: (key, value) => stored.set(key, value), $emit() {}, closePreviewImage() {} },
        request: { get: async () => {
            if (failure) throw Error('server unavailable');
            const time = Date.parse('2026-12-10T00:00:00Z') + now;
            return { serverTimeUtc: new Date(time).toISOString(), cacheValidUntilUtc: new Date(time + 120000).toISOString(), purgedBeforeUtc: cutoff };
        } },
        setTimeout: (callback, duration) => { const id = ++nextTimer; timers.set(id, { callback, at: now + duration }); return id; },
        clearTimeout: id => timers.delete(id)
    };
    const api = vm.runInNewContext(source.replace(/^import .*$/mg, '').replace(/export /g, '')
        + '\n;({ensureChatRetention,lockChatHistory,isChatHistoryVerified})', context);
    return { api, get closed() { return closed; }, get clears() { return clears; },
        setCutoff: value => { cutoff = value; }, setFailure: () => { failure = true; },
        expire: () => { now += 120000; for (const [id, timer] of [...timers]) if (timer.at <= now && timers.delete(id)) timer.callback(); } };
}

test('native preview occlusion revalidates history without closing an image covered by the existing lease', async () => {
    const state = fixture(); await state.api.ensureChatRetention();
    state.api.lockChatHistory('', { preservePreview: true });
    assert.equal(state.api.isChatHistoryVerified(), false, 'Main history stays locked while replacement authorization is pending');
    assert.equal(state.closed, 0, 'Maximizing the preview must not close that same preview');
    await state.api.ensureChatRetention(true);
    assert.equal(state.closed, 0); assert.equal(state.api.isChatHistoryVerified(), true);
});

test('a preserved preview still closes on lease expiry, failed revalidation and advanced deletion cutoff', async () => {
    for (const reason of ['expiry', 'failure', 'cutoff']) {
        const state = fixture(); await state.api.ensureChatRetention();
        state.api.lockChatHistory('', { preservePreview: true });
        assert.equal(state.closed, 0);
        if (reason === 'expiry') state.expire();
        else if (reason === 'failure') {
            state.setFailure(); await assert.rejects(state.api.ensureChatRetention(true), /server unavailable/);
        } else {
            state.setCutoff('2026-12-09T00:00:00Z'); await state.api.ensureChatRetention(true); assert.equal(state.clears, 1);
        }
        assert(state.closed >= 1, reason + ' must revoke the image preview');
    }
});

test('normal logout, disconnect and retention locks continue closing native previews immediately', async () => {
    const state = fixture(); await state.api.ensureChatRetention();
    state.api.lockChatHistory('session ended'); assert.equal(state.closed, 1);
});
