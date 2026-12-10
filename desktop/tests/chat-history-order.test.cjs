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
    const requests = [], notices = [], frames = [], detailRequests = [], context = {
        console: { error() {} }, showToast: text => notices.push(text), emojiList: [],
        setTimeout, clearTimeout,
        requestAnimationFrame: callback => frames.push(callback),
        conversationApi: { getDetail: () => new Promise(resolve => detailRequests.push({ resolve })) },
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
        getH5ScrollContainer: () => ({ clientHeight: 700 }),
        forceH5ScrollToBottom() { this.positionedWhileHidden = this.initialScrollPending; this.positionCount = (this.positionCount || 0) + 1; },
        queueMarkAllRead() {}, stopVoicePlayback() {}, clearVideoUploads() {}, closeMentionResults() {}, closeMessageMenu() {},
        captureNativeScrollState: () => null, beginHistoryPreserve() {}, finishHistoryPreserve() { this.finishCount++; },
        loadConversationDetail: async () => {}, loadInitialUnreadBoundary: async () => {}
    };
    for (const name of ['loadHistory', 'handleHistoryAccessChanged', 'upsertMessage', 'initPage', 'positionInitialHistory', 'jumpToFirstUnread']) state[name] = options.methods[name].bind(state);
    async function flushFrames() {
        for (let index = 0; index < 4; index++) {
            await new Promise(setImmediate);
            frames.splice(0).forEach(callback => callback());
        }
    }
    return { state, requests, notices, frames, flushFrames, detailRequests, options };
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
    const { state, requests, flushFrames } = fixture(); state.initialScrollPending = true;
    const first = state.initPage();
    state.handleHistoryAccessChanged({ ready: false }); state.handleHistoryAccessChanged({ ready: true });
    requests[0].resolve(page([1])); await first;
    assert.equal(state.initialScrollPending, true);
    requests[1].resolve(page([51, 52])); await flushFrames();
    assert.equal(state.initialScrollPending, false);
    assert.deepEqual(Array.from(state.messages, item => item.sequence), [51, 52]);
});

test('retention replacement stays concealed until its own latest page has been positioned, including mobile H5', async () => {
    const { state, requests, flushFrames } = fixture();
    state.messages = page([30, 31]).messages; state.beforeSequence = 30;
    state.handleHistoryAccessChanged({ ready: false });
    assert.equal(state.initialScrollPending, true);
    assert.deepEqual(Array.from(state.messages), []);
    state.handleHistoryAccessChanged({ ready: true });
    requests[0].resolve(page([51, 52])); await new Promise(setImmediate);
    assert.equal(state.initialScrollPending, true, 'Receiving the page alone must not reveal the old scroll position');
    await flushFrames();
    assert.equal(state.positionedWhileHidden, true);
    assert.equal(state.initialScrollPending, false);
    assert.deepEqual(Array.from(state.messages, item => item.sequence), [51, 52]);
});

test('retired animation frames cannot reveal or scroll the next retention replacement', async () => {
    const { state, requests, frames, flushFrames } = fixture();
    const first = state.initPage(); requests[0].resolve(page([1, 2])); await new Promise(setImmediate);
    assert(frames.length > 0);
    state.handleHistoryAccessChanged({ ready: false }); state.handleHistoryAccessChanged({ ready: true });
    await flushFrames(); await first;
    assert.equal(state.initialScrollPending, true); assert.equal(state.positionCount || 0, 0);
    requests[1].resolve(page([61, 62])); await flushFrames();
    assert.equal(state.positionCount, 1); assert.equal(state.initialScrollPending, false);
});

test('a hidden panel waits until it returns and has a viewport before revealing refreshed history', async () => {
    const { state, requests, flushFrames } = fixture(); state.active = false;
    const first = state.initPage(); requests[0].resolve(page([51, 52])); await first;
    assert.equal(state.initialScrollPending, true); assert.equal(state.positionCount || 0, 0);
    state.active = true; state.getH5ScrollContainer = () => ({ clientHeight: 0 });
    const hidden = state.positionInitialHistory(); await flushFrames(); await hidden;
    assert.equal(state.initialScrollPending, true);
    state.getH5ScrollContainer = () => ({ clientHeight: 700 });
    const visible = state.positionInitialHistory(); await flushFrames(); await visible;
    assert.equal(state.positionedWhileHidden, true); assert.equal(state.initialScrollPending, false);
});

test('layout and visibility events cannot queue duplicate positioning for the same history request', async () => {
    const { state, requests, frames, flushFrames } = fixture();
    const first = state.initPage(); requests[0].resolve(page([51, 52])); await new Promise(setImmediate);
    void state.positionInitialHistory(); void state.positionInitialHistory();
    assert.equal(frames.length, 1);
    await flushFrames(); await first;
    assert.equal(state.positionCount, 1); assert.equal(state.initialScrollPending, false);
});

test('late group metadata preserves bottom alignment or the current reader anchor before it paints', async () => {
    for (const atBottom of [true, false]) {
        const { state, detailRequests, options } = fixture();
        const anchor = { container: { clientHeight: 700 }, scrollHeight: 1700, scrollTop: atBottom ? 1000 : 200 };
        Object.assign(state, { detailRequestVersion: 0, conversation: {}, isGroupConversation: true,
            captureNativeScrollState: () => anchor, scheduleRestrictionRefresh() {}, shouldHoldHistoryPosition: () => false,
            applyNativeScrollState(value) { this.restoredAnchor = value; } });
        const loading = options.methods.loadConversationDetail.call(state);
        detailRequests[0].resolve({ type: 2, title: 'group', isDissolved: false }); await loading;
        assert.equal(state.conversation.type, 2);
        if (atBottom) assert.equal(state.positionCount, 1);
        else { assert.equal(state.positionCount || 0, 0); assert.equal(state.restoredAnchor, anchor); }
    }
});

test('a layout-driven scroll cannot cancel bottom following before delayed images have settled', () => {
    const { state, options } = fixture();
    Object.assign(state, { followingLatest: true, pendingScrollToBottom: true, viewportHeight: 500, composerHeight: 150,
        shouldHoldHistoryPosition: () => false, reconcileInitialUnreadVisibility() {} });
    state.updateScrollMetrics = options.methods.updateScrollMetrics.bind(state);
    options.methods.handleNativeScroll.call(state, { target: { scrollHeight: 2200, scrollTop: 1000, clientHeight: 700 } });
    assert.equal(state.pendingScrollToBottom, true, 'A content resize is not user intent to read history');
    assert.equal(state.viewportHeight, 700, 'Bottom metrics use the actual scroll viewport');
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
