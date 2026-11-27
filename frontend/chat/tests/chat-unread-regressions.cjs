const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const req = createRequire(path.resolve(__dirname, '..', 'package.json'));
const { parse } = req('@vue/compiler-sfc');
const shared = req('@dcloudio/uni-cli-shared');
shared.initPreContext('h5');
const parsed = parse(shared.preHtml(fs.readFileSync(path.resolve(__dirname, '..', 'components', 'chat', 'ChatPanel.vue'), 'utf8')));
const source = shared.preJs(parsed.descriptor.script.content).replace(/^import .*$/mg, '').replace('export default', 'return');

function fixture({ all, loaded = all, read = 0, last = all.at(-1)?.sequence || 0, above = last - read, failBoundary = 0, failAck = false, newArrival = false }) {
  const events = [], notices = [], positions = [];
  let boundaryCalls = 0;
  const backend = { read, last };
  const conversationApi = {
    getMine: async () => {
      boundaryCalls++;
      if (boundaryCalls === failBoundary) throw new Error('边界读取失败');
      return [{ id: 'conversation', lastReadSequence: backend.read, lastMessageSequence: backend.last, unreadCount: Math.max(backend.last - backend.read, 0) }];
    },
    createGroup: async body => { events.push(['create-group', body]); return { id: 'new-group', title: body.title }; }
  };
  const messageApi = {
    getHistory: async (id, before, count) => {
      events.push(['history', before, count]);
      const candidates = all.filter(item => before === null || item.sequence < before);
      return { messages: candidates.slice(-count), hasMore: candidates.length >= count };
    },
    markRead: async (id, ids) => {
      events.push(['read', ids]);
      if (!failAck) backend.read = Math.max(backend.read, ...ids.map(id => all.find(item => item.id === id)?.sequence || 0));
      if (newArrival) backend.last++;
    }
  };
  const options = new Function('messageApi', 'conversationApi', 'showToast', 'ContextMenu', 'UiIcon', 'UserProfilePopover', source)(messageApi, conversationApi, text => notices.push(text), {}, {}, {});
  const instance = {
    ...options.data(), currentUserId: 'me', conversationId: 'conversation', messages: loaded,
    initialLastReadSequence: read, initialLastMessageSequence: last, aboveUnreadCount: above,
    initialUnreadPending: above > 0, unreadBoundaryLoading: false, unreadBoundaryReady: true,
    unreadHistoryStartSequence: loaded.length ? loaded[0].sequence : null,
    unreadHistoryHasMore: loaded.length < all.length, hasMore: loaded.length < all.length,
    active: true, disposed: false
  };
  Object.entries(options.methods).forEach(([key, value]) => { instance[key] = value.bind(instance); });
  Object.entries(options.computed).forEach(([key, value]) => Object.defineProperty(instance, key, { get: () => value.call(instance), configurable: true }));
  instance.$nextTick = () => Promise.resolve();
  instance.scrollToMessage = id => positions.push(id);
  instance.finishHistoryPreserve = () => {};
  instance.scheduleLayoutMeasure = () => {};
  global.uni = { $emit: () => {}, navigateTo: () => {}, setStorageSync: () => {} };
  return { instance, events, notices, positions, backend };
}

const message = (sequence, senderId = 'other', recalled = false) => ({ id: `m${sequence}`, sequence, senderId, conversationId: 'conversation', recalledAt: recalled ? '2026-11-27T00:00:00Z' : null });

async function run() {
  const history = Array.from({ length: 50 }, (_, index) => message(index + 1));
  let test = fixture({ all: history, loaded: history.slice(-30) });
  test.instance.messages = [history[0], ...test.instance.messages];
  assert.equal(await test.instance.markAllRead(), false);
  await test.instance.jumpToFirstUnread();
  assert.equal(test.positions[0], 'm1');
  assert.equal(test.instance.messages.length, 50);
  assert.deepEqual(test.events.filter(event => event[0] === 'read'), [['read', ['m50']]]);
  assert.equal(test.instance.aboveUnreadCount, 0);

  test = fixture({ all: [message(25, 'me')], read: 24 });
  await test.instance.jumpToFirstUnread();
  assert.equal(test.positions[0], 'm25', 'own messages remain valid sequence anchors');
  assert.equal(test.instance.aboveUnreadCount, 0);

  test = fixture({ all: [message(20, 'me', true)], read: 19 });
  await test.instance.jumpToFirstUnread();
  assert.equal(test.positions[0], 'm20', 'recalled message placeholders remain valid anchors');
  assert.equal(test.instance.aboveUnreadCount, 0);

  test = fixture({ all: [message(25, 'me')], read: 25, above: 1 });
  test.instance.initialLastReadSequence = 24;
  await test.instance.jumpToFirstUnread();
  assert.equal(test.instance.aboveUnreadCount, 0, 'server-confirmed zero reconciles a stale UI count');
  assert.equal(test.events.length, 0, 'stale state must not perform an unnecessary write');

  test = fixture({ all: [message(24)], read: 24, last: 25, above: 1 });
  await test.instance.jumpToFirstUnread();
  assert.equal(test.instance.aboveUnreadCount, 1, 'unknown missing unread must not be silently cleared');
  assert.equal(test.events.filter(event => event[0] === 'read').length, 0);
  assert.ok(test.notices.some(notice => notice.includes('已保留未读状态')));

  test = fixture({ all: [message(1)], failBoundary: 1 });
  await test.instance.jumpToFirstUnread();
  assert.equal(test.instance.aboveUnreadCount, 1, 'failed boundary refresh must preserve the count');
  assert.equal(test.events.length, 0);

  test = fixture({ all: [message(1)], failAck: true });
  const expectedErrors = [];
  const originalError = console.error;
  try {
    console.error = (...arguments) => expectedErrors.push(arguments);
    await test.instance.jumpToFirstUnread();
  } finally {
    console.error = originalError;
  }
  assert.equal(test.instance.aboveUnreadCount, 1, 'a successful HTTP response without read progress must not clear UI');
  assert.equal(expectedErrors.length, 1, 'unacknowledged progress must report its failure');

  test = fixture({ all: [message(1)], newArrival: true });
  await test.instance.jumpToFirstUnread();
  assert.equal(test.instance.aboveUnreadCount, 0);
  assert.equal(test.instance.newMessageCount, 1, 'newer unseen messages remain in the downward prompt');
  assert.deepEqual(test.events.filter(event => event[0] === 'read'), [['read', ['m1']]]);

  test = fixture({ all: [message(1), message(2, 'me')] });
  await test.instance.jumpToFirstUnread();
  assert.deepEqual(test.events.filter(event => event[0] === 'read'), [['read', ['m2']]]);
  assert.equal(test.instance.aboveUnreadCount, 0);

  test = fixture({ all: [] });
  test.instance.conversation = { type: 1, members: [{ userId: 'me', nickname: '本人', avatar: 'local.png' }] };
  assert.equal(test.instance.privateChatUser.nickname, '本人');
  test.instance.selectedAddMemberIds = [null, '', 'me', 'friend', 'friend'];
  test.instance.closeMoreSheet = () => {};
  await test.instance.submitAddMembers();
  assert.deepEqual(test.events.find(event => event[0] === 'create-group')[1].initialMembers, ['friend']);
  console.log('PASS: 10 unread/self-chat regression scenarios (own/recall/stale/missing/failure/new-arrival/paging/ID boundary)');
}

module.exports = run;
if (require.main === module) run().catch(error => { console.error(error); process.exit(1); });
