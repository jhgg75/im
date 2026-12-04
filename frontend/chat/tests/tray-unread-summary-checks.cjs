const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const requireChat = createRequire(path.resolve(__dirname, '../package.json'));
const { reactive } = requireChat('vue');
const summaries = [], pending = [];
const source = fs.readFileSync(path.resolve(__dirname, '../utils/tabbar.js'), 'utf8').replace(/^import .*$/mg, '').replace(/export /g, '');
const unreadSource = fs.readFileSync(path.resolve(__dirname, '../utils/conversationUnread.js'), 'utf8').replace(/export /g, '');
const badgeCount = new Function(unreadSource + ';return conversationBadgeCount;')();
const api = new Function('window', 'uni', 'conversationBadgeCount', 'formatMessagePreview', 'getTimeValue', 'getUserInfo', source + ';return {syncConversationBadges,syncTabBarBadges};')(
    { imDesktop: { setUnreadSummary: (...args) => summaries.push(structuredClone(args)), setPendingFriends: count => pending.push(count) } },
    { setTabBarBadge: options => options.success(), removeTabBarBadge: options => options.success(), hideTabBarRedDot: options => options.success(), showTabBarRedDot: options => options.success() }, badgeCount, (_type, text) => text || '', value => Date.parse(value) || 0, () => ({ id: 'fixture' }));
(async () => {
    const members = reactive([{ displayName: '林悦', avatar: 'https://example.com/avatar.png' }]);
    const chats = reactive([
        { id: 'one', unreadCount: 2, title: '旧消息', lastMessageTime: '2026-11-29T00:00:00Z', avatarMembers: members },
        { id: 'muted', unreadCount: 5, isMuted: true },
        { id: 'mention', unreadCount: 1, isMuted: true, hasUnreadMention: true, lastMessageTime: '2026-11-30T00:00:00Z' },
        { id: 'read', unreadCount: 0 }
    ]);
    await api.syncConversationBadges(chats);
    assert.equal(summaries[0][0], 3);
    assert.deepEqual(summaries[0][3].map(item => item.id), ['mention', 'one']);
    assert.equal(summaries[0][3][1].avatarMembers[0].displayName, '林悦');
    await api.syncConversationBadges([]);
    assert.equal(summaries[1][0], 0); assert.deepEqual(summaries[1][3], []);
    await api.syncTabBarBadges({ pendingFriendCount: 3 });
    await api.syncTabBarBadges({ pendingFriendCount: 0 });
    assert.deepEqual(pending, [3, 0]);
    console.log('PASS: reactive group avatars cross IPC as plain data, muted/mention filtering, unread ordering, clear and friend summary');
})().catch(error => { console.error(error); process.exitCode = 1; });
