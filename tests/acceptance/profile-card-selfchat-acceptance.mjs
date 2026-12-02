import { mkdirSync, writeFileSync } from 'node:fs';
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const configuredUrl = new URL(process.env.IM_TEST_API_URL || 'http://localhost:58034');
if (!['http:', 'https:'].includes(configuredUrl.protocol) || configuredUrl.username || configuredUrl.password || configuredUrl.search || configuredUrl.hash) {
    throw new Error('IM_TEST_API_URL must be an HTTP(S) base URL without credentials, query, or fragment.');
}
const base = configuredUrl.toString().replace(/\/+$/, '');
const outputDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '../../TestResults/acceptance');
const outputFile = resolve(outputDirectory, 'profile-card-selfchat-acceptance.json');
const avatarPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAANSURBVBhXY9DrDv8PAAQLAhAQCAgPAAAAAElFTkSuQmCC', 'base64');
const report = { checks: [], testUsers: [], fixtureGroups: [], selfConversationId: null };
const allowedCardFields = new Set(['id', 'username', 'nickname', 'avatar', 'country', 'region', 'isSelf', 'isFriend', 'contactId', 'alias', 'extraInfo', 'friendSince', 'commonGroupCount']);
function assert(condition, message) { if (!condition) throw new Error(message); }
async function request(actor, path, method = 'GET', body) {
    return fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(actor ? { Authorization: 'Bearer ' + actor.token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(30000) });
}
async function api(actor, path, method = 'GET', body) {
    const response = await request(actor, path, method, body);
    const value = await response.json();
    if (!response.ok || !value.success || value.data?.success === false) throw new Error(`API failure ${response.status}: ${value.message || value.data?.message || 'unknown'}`);
    return value.data;
}
async function check(name, action) {
    try { await action(); report.checks.push({ name, passed: true }); }
    catch (error) { report.checks.push({ name, passed: false, reason: error.message }); }
}
function open(actor, purpose, envelope) {
    const bytes = Buffer.from(envelope.payload, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', Buffer.from(actor.wire.receiveKey, 'base64'), bytes.subarray(0, 12));
    decipher.setAAD(Buffer.from(purpose)); decipher.setAuthTag(bytes.subarray(-16));
    return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]).toString());
}
async function encrypted(actor, path, purpose, body) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', Buffer.from(actor.wire.sendKey, 'base64'), nonce);
    cipher.setAAD(Buffer.from(purpose));
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(body)), cipher.final()]);
    const envelope = { session: actor.wire.id, payload: Buffer.concat([nonce, ciphertext, cipher.getAuthTag()]).toString('base64') };
    return open(actor, purpose, await api(actor, path, 'POST', envelope));
}
async function expectEncryptedHistoryDenied(actor, conversationId) {
    try { await encrypted(actor, '/api/messages/history', 'history', { conversationId, count: 10 }); }
    catch (error) { if (/API failure (400|403):/.test(error.message)) return; throw error; }
    throw new Error('Non-member could read private history');
}
function limitedCard(card) {
    assert(Object.keys(card).every(key => allowedCardFields.has(key)), 'Profile card contains fields outside finite contract');
    assert(!Object.hasOwn(card, 'phoneNumber') && !Object.hasOwn(card, 'email') && !Object.hasOwn(card, 'passwordHash') && !Object.hasOwn(card, 'salt'), 'Private account fields leaked');
}
async function expectStatus(actor, path, status, method = 'GET', body) {
    const response = await request(actor, path, method, body);
    assert(response.status === status, `HTTP ${response.status}, expected ${status}`);
}
async function main() {
    const password = process.env.IM_TEST_PROFILE_PASSWORD || `Qa_${randomBytes(18).toString('base64url')}!7`;
    delete process.env.IM_TEST_PROFILE_PASSWORD;
    const suffix = Date.now().toString(36) + randomBytes(2).toString('hex');
    const users = [];
    for (const [key, nickname] of [['a', '资料卡验收甲'], ['b', '资料卡验收乙'], ['c', '资料卡验收丙']]) {
        const username = `profile_qa_${key}_${suffix}`;
        const registered = await api(null, '/api/auth/register', 'POST', { username, nickname, password });
        const actor = { id: registered.userId, username, nickname, token: registered.token };
        actor.wire = await api(actor, '/api/messages/session');
        users.push(actor); report.testUsers.push({ id: actor.id, username, nickname });
    }
    const [a, b, c] = users;
    const card = (viewer, target) => api(viewer, `/api/users/${target.id}/profile-card`);
    const conversations = async actor => open(actor, 'conversations', await api(actor, '/api/conversations'));
    const send = (actor, conversationId, content) => encrypted(actor, '/api/messages', 'send', { conversationId, messageType: 1, content });
    const history = (actor, conversationId) => encrypted(actor, '/api/messages/history', 'history', { conversationId, count: 20 });
    const createSelf = () => api(a, '/api/conversations/private', 'POST', { targetUserId: a.id });
    async function uploadAvatar(actor, number) {
        const form = new FormData(); form.append('file', new Blob([avatarPng], { type: 'image/png' }), `profile-${number}.png`);
        const response = await fetch(base + '/api/users/me/avatar', { method: 'POST', headers: { Authorization: 'Bearer ' + actor.token }, body: form, redirect: 'error', signal: AbortSignal.timeout(30000) });
        const result = await response.json();
        assert(response.ok && result.success && result.data.avatar, 'Avatar upload fixture failed');
        return result.data.avatar;
    }
    a.avatar = await uploadAvatar(a, 1);
    await api(a, '/api/users/me', 'PUT', { email: `profile-qa-${suffix}@example.invalid` });
    await check('Profile card requires authentication', () => expectStatus(null, `/api/users/${a.id}/profile-card`, 401));
    await check('Self card returns finite current profile and no friend metadata', async () => {
        const value = await card(a, a); limitedCard(value);
        assert(value.id === a.id && value.isSelf && !value.isFriend && value.avatar === a.avatar && value.contactId === null && value.alias === null && value.extraInfo === null && value.friendSince === null, 'Invalid self card data');
    });
    await check('Stranger card access is denied', () => expectStatus(c, `/api/users/${a.id}/profile-card`, 403));
    await check('Random target cannot disclose profile information', () => expectStatus(c, `/api/users/${randomUUID()}/profile-card`, 403));
    const self = await createSelf(); report.selfConversationId = self.id;
    await check('Self private conversation has one real member', async () => {
        assert(self.type === 1 && self.members.length === 1 && self.members[0].userId === a.id, 'Self conversation duplicated members');
        const detail = await api(a, `/api/conversations/${self.id}`);
        assert(detail.memberCount === 1 && detail.members.length === 1, 'Self detail contains duplicate members');
    });
    await check('Repeated self conversation creation reuses the same ID', async () => {
        assert((await createSelf()).id === self.id && (await createSelf()).id === self.id, 'Repeated self creation duplicated conversation');
    });
    await check('Self conversation list contains one summary with own current avatar and title', async () => {
        const matches = (await conversations(a)).filter(item => item.id === self.id);
        assert(matches.length === 1 && matches[0].title === `${a.nickname}（我）` && matches[0].avatar === a.avatar && matches[0].otherUserId === a.id, 'Self list summary metadata is incorrect');
    });
    a.nickname = '资料卡验收甲·更新';
    await api(a, '/api/users/me', 'PUT', { nickname: a.nickname });
    a.avatar = await uploadAvatar(a, 2);
    await check('Self list refresh uses live nickname and avatar instead of creation snapshot', async () => {
        const actual = (await conversations(a)).find(item => item.id === self.id);
        assert(actual?.title === `${a.nickname}（我）` && actual.avatar === a.avatar, 'Self list retained stale profile');
    });
    const sent = await send(a, self.id, '自聊验收：给自己发送一条备忘，只有本人可以读取。');
    await check('Self message can be read by owner without increasing own unread count', async () => {
        assert((await history(a, self.id)).messages.some(item => item.id === sent.id && item.content === sent.content), 'Own message was not readable');
        assert((await conversations(a)).find(item => item.id === self.id)?.unreadCount === 0, 'Self message produced unread count');
    });
    await check('Non-member cannot read self conversation detail or history', async () => {
        await expectStatus(b, `/api/conversations/${self.id}`, 403); await expectEncryptedHistoryDenied(b, self.id);
        assert(!(await conversations(b)).some(item => item.id === self.id), 'Self conversation leaked to another user list');
    });
    const friendRequest = await api(a, '/api/friend-requests', 'POST', { receiverId: b.id, message: '资料卡权限验收：建立双方好友关系。' });
    await api(b, '/api/friend-requests/accept', 'POST', { requestId: friendRequest.id });
    const aContact = (await api(a, '/api/contacts')).find(item => item.contactUserId === b.id);
    const bContact = (await api(b, '/api/contacts')).find(item => item.contactUserId === a.id);
    assert(aContact && bContact, 'Friend fixture did not create both contact rows');
    await api(a, `/api/contacts/${aContact.id}`, 'PUT', { alias: '甲给乙的备注', extraInfo: '只属于甲的私有联系备注' });
    await api(b, `/api/contacts/${bContact.id}`, 'PUT', { alias: '乙给甲的备注', extraInfo: '只属于乙的私有联系备注' });
    await check('Friend card contains only requesting user own alias and contact metadata', async () => {
        const value = await card(a, b); limitedCard(value);
        assert(value.isFriend && !value.isSelf && value.contactId === aContact.id && value.alias === '甲给乙的备注' && value.extraInfo === '只属于甲的私有联系备注' && Number.isFinite(Date.parse(value.friendSince)) && value.commonGroupCount === 0, 'Friend card metadata is not scoped to viewer');
    });
    await check('Reverse friend card cannot leak the opposite user private notes', async () => {
        const value = await card(b, a); limitedCard(value);
        assert(value.contactId === bContact.id && value.alias === '乙给甲的备注' && value.extraInfo === '只属于乙的私有联系备注', 'Reverse card leaked someone else alias or notes');
    });
    await check('Friend card access does not grant membership in self conversation', () => expectEncryptedHistoryDenied(b, self.id));
    const firstGroup = await api(a, '/api/conversations/group', 'POST', { title: '资料卡共同群验收一', initialMembers: [c.id], maxMembers: 20 });
    const secondGroup = await api(a, '/api/conversations/group', 'POST', { title: '资料卡共同群验收二', initialMembers: [c.id], maxMembers: 20 });
    report.fixtureGroups = [{ id: firstGroup.id, title: firstGroup.title }, { id: secondGroup.id, title: secondGroup.title }];
    await check('Common-group-only member card is allowed without friend metadata', async () => {
        const value = await card(a, c); limitedCard(value);
        assert(!value.isFriend && !value.isSelf && value.contactId === null && value.alias === null && value.extraInfo === null && value.friendSince === null && value.commonGroupCount === 2, 'Common-group card exposes friend-only data or wrong count');
    });
    await check('Common-group count is symmetric and excludes private conversations', async () => assert((await card(c, a)).commonGroupCount === 2 && (await card(a, b)).commonGroupCount === 0, 'Invalid common-group count'));
    await api(c, `/api/conversations/${secondGroup.id}/leave`, 'POST');
    await check('Left group membership is excluded from common-group count', async () => assert((await card(a, c)).commonGroupCount === 1, 'Left group still counted'));
    await api(c, `/api/conversations/${firstGroup.id}/leave`, 'POST');
    await check('Last common group leave revokes non-friend card access', async () => {
        await expectStatus(a, `/api/users/${c.id}/profile-card`, 403); await expectStatus(c, `/api/users/${a.id}/profile-card`, 403);
    });
    await api(a, `/api/conversations/${firstGroup.id}/members`, 'POST', { userId: c.id });
    await api(a, `/api/conversations/${firstGroup.id}/members`, 'POST', { userId: b.id });
    await check('Rejoining a common group restores permitted finite card access', async () => assert((await card(a, c)).commonGroupCount === 1, 'Rejoined group did not restore access'));
    try {
        await api(a, `/api/contacts/${aContact.id}/block`, 'POST');
        await check('Viewer-side block denies friend card despite common group', async () => {
            await expectStatus(a, `/api/users/${b.id}/profile-card`, 403); await expectStatus(b, `/api/users/${a.id}/profile-card`, 403);
        });
        await check('Client query flags cannot forge friendship or current-user authorization', () => expectStatus(a, `/api/users/${b.id}/profile-card?isFriend=true&isSelf=true&currentUserId=${b.id}`, 403));
    } finally { await api(a, `/api/contacts/${aContact.id}/unblock`, 'POST'); }
    try {
        await api(b, `/api/contacts/${bContact.id}/block`, 'POST');
        await check('Reverse-side block also denies friend card despite common group', () => expectStatus(a, `/api/users/${b.id}/profile-card`, 403));
    } finally { await api(b, `/api/contacts/${bContact.id}/unblock`, 'POST'); }
    await check('Unblocking restores viewer-scoped alias and metadata', async () => assert((await card(a, b)).alias === '甲给乙的备注', 'Original fixture contact metadata did not recover'));
    await api(a, `/api/conversations/${self.id}`, 'DELETE');
    await check('Deleting self list entry hides its summary', async () => assert(!(await conversations(a)).some(item => item.id === self.id), 'Self summary was not hidden'));
    assert((await createSelf()).id === self.id, 'Hidden self conversation was duplicated on reentry');
    const restoredMessage = await send(a, self.id, '自聊验收：再次发送后恢复同一个会话及当前头像昵称。');
    await check('New self message restores same conversation with one live summary', async () => {
        const matches = (await conversations(a)).filter(item => item.id === self.id);
        assert(matches.length === 1 && matches[0].title === `${a.nickname}（我）` && matches[0].avatar === a.avatar && matches[0].otherUserId === a.id, 'Restored self list metadata is invalid');
        const messages = (await history(a, self.id)).messages;
        assert(messages.some(item => item.id === sent.id) && messages.some(item => item.id === restoredMessage.id), 'Restoring self summary lost message history');
    });
}
try { await main(); }
catch (error) { report.checks.push({ name: 'Fixture setup or required action', passed: false, reason: error.message }); }
report.passed = report.checks.length > 0 && report.checks.every(check => check.passed);
report.totalChecks = report.checks.length; report.finishedAt = new Date().toISOString();
mkdirSync(outputDirectory, { recursive: true });
writeFileSync(outputFile, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ passed: report.passed, totalChecks: report.totalChecks, failures: report.checks.filter(check => !check.passed), report: 'TestResults/acceptance/profile-card-selfchat-acceptance.json' }));
if (!report.passed) process.exitCode = 1;
