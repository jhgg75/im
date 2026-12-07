const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../utils/api.js'), 'utf8').replace(/^import .*$/mg, '').replace(/export /g, '');
let cached, token = 'owner', response, writes = 0;
const calls = [];
const api = new Function('getToken', 'readCachedPage', 'liveHistoryLease', 'postEncrypted', 'rememberValidatedHistory', 'writeCachedPage', 'normalizeChatMessage', 'applyCachedRecalls', 'cacheReceivedFiles', 'ensureChatRetention', 'filterRetainedMessages', source + ';return messageApi;')(
    () => token, async () => cached, () => ({}), async (route, purpose, query) => {
        calls.push({ route, purpose, query }); if (response instanceof Error) throw response; return structuredClone(response);
    }, () => writes++, async () => {}, item => item, items => items, () => {}, async () => {}, items => items
);
api.renewMedia = async () => assert.fail('History must not depend on per-attachment renewal');
(async () => {
    const text = { id: 'text', content: '文字记录' };
    cached = { page: { messages: [text], cacheVersion: 'text-version' } };
    response = { notModified: true, hasMore: false };
    assert.equal((await api.getHistory('chat')).messages[0].content, text.content);
    assert.equal(calls.at(-1).query.cacheVersion, 'text-version');
    const media = { id: 'photo', type: 2, mediaReference: 'private-reference', content: '', mediaExpiresAt: null };
    cached = { page: { messages: [text, media], cacheVersion: 'media-version' } };
    response = { messages: [text, { ...media, content: '/api/messages/media/fresh', mediaExpiresAt: new Date(Date.now() + 60000).toISOString() }], hasMore: false };
    const fresh = await api.getHistory('chat');
    assert.equal(calls.at(-1).query.cacheVersion, undefined);
    assert.equal(fresh.messages.length, 2); assert.equal(fresh.messages[1].content, '/api/messages/media/fresh');
    cached.page.messages[1] = { ...media, content: 'expired-link', mediaExpiresAt: new Date(Date.now() - 1).toISOString() };
    await api.getHistory('chat'); assert.equal(calls.at(-1).query.cacheVersion, undefined);
    cached.page.messages[1].recalledAt = new Date().toISOString();
    response = { notModified: true };
    await api.getHistory('chat'); assert.equal(calls.at(-1).query.cacheVersion, 'media-version');
    response = new Error('没有会话权限');
    await assert.rejects(api.getHistory('chat'), /没有会话权限/);
    assert.equal(writes, 4, 'Permission and network failures must not turn into cached success');
    console.log('PASS: cached text reuses validation, media gets fresh links in one history request, recalls persist, and authorization failures remain visible');
})().catch(error => { console.error(error); process.exitCode = 1; });
