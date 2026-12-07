const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const req = createRequire(path.resolve(__dirname, '../../frontend/chat/package.json'));
const { parse } = req('@vue/compiler-sfc');
const shared = req('@dcloudio/uni-cli-shared');
const original = fs.readFileSync(path.resolve(__dirname, '../../frontend/chat/components/chat/ChatPanel.vue'), 'utf8');
const row = sequence => ({ id: 'message-' + sequence, conversationId: 'chat', sequence, content: 'message ' + sequence, type: 1 });
const page = sequences => ({ messages: sequences.map(row), hasMore: true });

function fixture() {
    const requests = [], notices = [], context = {
        console: { error() {} }, showToast: text => notices.push(text), emojiList: [],
        setTimeout, clearTimeout,
        messageApi: { getHistory: (...args) => new Promise(resolve => requests.push({ args, resolve })) }
    };
    shared.initPreContext('h5');
    const script = shared.preJs(parse(original).descriptor.script.content);
    for (const match of script.matchAll(/^import (.*?) from .*$/mg)) {
        const specifier = match[1];
        const names = specifier.startsWith('{') ? specifier.slice(1, -1).split(',').map(name => name.trim()) : [specifier];
        for (const name of names) if (!(name in context)) context[name] = {};
    }
    const options = vm.runInNewContext('(function(){' + script.replace(/^import .*$/mg, '').replace('export default', 'return') + '})()', context);
    const state = {
        conversationId: 'chat', disposed: false, active: true, chatUnavailable: false, isDissolved: false,
        historyLoading: false, historyEpoch: 0, historyRequestVersion: 0, historyAccessReady: true,
        initialScrollPending: false, hasMore: true, beforeSequence: null, unreadHistoryStartSequence: null,
        historyMessageIds: new Set(), messages: [], favoriteMessages: [], favoriteImages: [], favoritesRequest: 0,
        finishCount: 0, scrollCount: 0, isDesktopLayout: false,
        $nextTick: async () => {},
        ensureBottomVisible() { this.scrollCount++; },
        queueMarkAllRead() {}, stopVoicePlayback() {}, closeMentionResults() {}, closeMessageMenu() {},
        captureNativeScrollState: () => null, beginHistoryPreserve() {}, finishHistoryPreserve() { this.finishCount++; },
        loadConversationDetail: async () => {}, loadInitialUnreadBoundary: async () => {}
    };
    for (const name of ['loadHistory', 'handleHistoryAccessChanged', 'upsertMessage', 'initPage', 'jumpToFirstUnread']) state[name] = options.methods[name].bind(state);
    return { state, requests, notices };
}

test('a retired history response cannot unlock a newer request or start duplicate pagination', async () => {
    const { state, requests, notices } = fixture();
    const first = state.loadHistory();
    state.handleHistoryAccessChanged({ ready: false }); state.handleHistoryAccessChanged({ ready: true });
    assert.equal(requests.length, 2);
    requests[0].resolve(page([1, 2])); await first;
    assert.equal(state.historyLoading, true, 'Only the current request owns the loading flag');
    await state.loadHistory(); assert.equal(requests.length, 2, 'Pagination stays single-flight');
    state.upsertMessage(row(34)); requests[1].resolve(page([33, 31, 32, 34]));
    await new Promise(setImmediate);
    assert.deepEqual(Array.from(state.messages, item => item.sequence), [31, 32, 33, 34]);
    assert.equal(new Set(state.messages.map(item => item.id)).size, 4);
    assert.equal(state.historyLoading, false); assert.deepEqual(notices, []);
});

test('initial positioning waits for the replacement history and ignores the retired request', async () => {
    const { state, requests } = fixture(); state.initialScrollPending = true;
    const first = state.initPage();
    state.handleHistoryAccessChanged({ ready: false }); state.handleHistoryAccessChanged({ ready: true });
    requests[0].resolve(page([1])); await first;
    assert.equal(state.initialScrollPending, true);
    requests[1].resolve(page([51, 52])); await new Promise(setImmediate);
    assert.equal(state.initialScrollPending, false);
    assert.deepEqual(Array.from(state.messages, item => item.sequence), [51, 52]);
});

test('a ready event does not reset the cursor of a history request already using the current lease', async () => {
    const { state, requests } = fixture(); state.beforeSequence = 30;
    const pending = state.loadHistory(); state.handleHistoryAccessChanged({ ready: true });
    assert.equal(state.beforeSequence, 30); assert.equal(requests.length, 1);
    requests[0].resolve(page([28, 29])); await pending;
});

test('retired unread positioning cannot unlock or scroll the replacement history', async () => {
    const { state, requests, notices } = fixture(); let release;
    state.initialUnreadPending = true;
    state.readUnreadBoundary = () => new Promise(resolve => { release = resolve; });
    const old = state.jumpToFirstUnread();
    state.handleHistoryAccessChanged({ ready: false }); state.handleHistoryAccessChanged({ ready: true });
    assert.equal(requests.length, 1);
    release({ unreadCount: 0 }); await old;
    assert.equal(state.historyLoading, true);
    assert.deepEqual(notices, []);
    requests[0].resolve(page([40, 41])); await new Promise(setImmediate);
    assert.equal(state.historyLoading, false);
});
