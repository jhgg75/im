import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const requireChat = createRequire(new URL('../../frontend/chat/package.json', import.meta.url));
const { HubConnectionBuilder, LogLevel } = requireChat('@microsoft/signalr');
const base = (process.env.IM_TEST_API_URL || 'http://localhost:58034').replace(/\/+$/, '');
const target = new URL(base);
if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password || target.search || target.hash) throw new Error('Invalid API URL');
const report = { checks: [], testUsers: [], groupId: null, privateId: null };
const connections = [];
const assert = (condition, message) => { if (!condition) throw new Error(message); };
async function request(actor, path, method = 'GET', body) {
    return fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(actor ? { Authorization: `Bearer ${actor.token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000), redirect: 'error' });
}
async function api(actor, path, method = 'GET', body) {
    const response = await request(actor, path, method, body);
    const value = await response.json();
    if (!response.ok || !value.success || value.data?.success === false) throw new Error(`API ${response.status}: ${value.message || value.data?.message}`);
    return value.data;
}
function open(actor, purpose, envelope) {
    const bytes = Buffer.from(envelope.payload, 'base64');
    const cipher = createDecipheriv('aes-256-gcm', Buffer.from(actor.wire.receiveKey, 'base64'), bytes.subarray(0, 12));
    cipher.setAAD(Buffer.from(purpose)); cipher.setAuthTag(bytes.subarray(-16));
    return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString());
}
async function encrypted(actor, path, purpose, body) {
    const nonce = randomBytes(12), cipher = createCipheriv('aes-256-gcm', Buffer.from(actor.wire.sendKey, 'base64'), nonce);
    cipher.setAAD(Buffer.from(purpose));
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(body)), cipher.final()]);
    return open(actor, purpose, await api(actor, path, 'POST', { session: actor.wire.id, payload: Buffer.concat([nonce, ciphertext, cipher.getAuthTag()]).toString('base64') }));
}
const list = async actor => open(actor, 'conversations', await api(actor, '/api/conversations'));
const history = (actor, id) => encrypted(actor, '/api/messages/history', 'history', { conversationId: id, count: 30 });
async function check(name, action) {
    try { await action(); report.checks.push({ name, passed: true }); }
    catch (error) { report.checks.push({ name, passed: false, reason: error.message }); }
}
async function connect(actor) {
    actor.events = [];
    const connection = new HubConnectionBuilder().withUrl(`${base}/hubs/chat`, { accessTokenFactory: () => actor.token }).configureLogging(LogLevel.Error).build();
    connection.on('ReceiveMessage', envelope => { actor.events.push(open(actor, 'realtime', envelope)); });
    await connection.start(); connections.push(connection);
}
async function delivered(actor, messageId) {
    const deadline = Date.now() + 6000;
    while (Date.now() < deadline) {
        const value = actor.events.find(event => event.id === messageId);
        if (value) return value;
        await new Promise(resolve => setTimeout(resolve, 40));
    }
    throw new Error('Realtime delivery timed out');
}
async function main() {
    const suffix = Date.now().toString(36), password = `Qa_${randomBytes(18).toString('base64url')}!7`;
    const users = [];
    for (let index = 0; index < 11; index++) {
        const username = `notify_qa_${index}_${suffix}`;
        const created = await api(null, '/api/auth/register', 'POST', { username, nickname: `交互验收${index}`, password });
        const actor = { id: created.userId, token: created.token, username };
        actor.wire = await api(actor, '/api/messages/session');
        users.push(actor); report.testUsers.push({ id: actor.id, username });
    }
    const [a, b, c] = users;
    await connect(a); await connect(b); await connect(c);
    const friend = await api(a, '/api/friend-requests', 'POST', { receiverId: b.id, message: '好友验证交互验收' });
    const deniedAccept = await api(c, '/api/friend-requests/accept', 'POST', { requestId: friend.id }).then(() => false, () => true);
    await check('Stranger cannot accept someone else’s friend request', async () => assert(deniedAccept, 'Unauthorised acceptance succeeded'));
    await api(b, '/api/friend-requests/accept', 'POST', { requestId: friend.id });
    const privateItem = (await list(a)).find(item => item.otherUserId === b.id); report.privateId = privateItem?.id;
    await check('Both friends receive the same durable acceptance system message', async () => {
        assert(privateItem, 'Private conversation missing');
        const first = (await history(a, privateItem.id)).messages;
        const second = (await history(b, privateItem.id)).messages;
        assert(first.length === 1 && second.length === 1 && first[0].id === second[0].id && first[0].type === 99 && first[0].content === '通过好友验证，我们一起聊天吧~', 'Acceptance history mismatch');
        const ea = await delivered(a, first[0].id), eb = await delivered(b, first[0].id);
        assert(ea.shouldNotify === false && eb.shouldNotify === false, 'System message triggered an alert');
        assert((await list(b)).find(item => item.id === privateItem.id)?.lastMessageId === first[0].id, 'Receiver summary not updated');
    });
    await check('Duplicate acceptance does not duplicate the conversation or system message', async () => {
        const rejected = await api(b, '/api/friend-requests/accept', 'POST', { requestId: friend.id }).then(() => false, () => true);
        assert(rejected && (await history(a, privateItem.id)).messages.length === 1, 'Duplicate acceptance created another message');
    });
    const group = await api(a, '/api/conversations/group', 'POST', { title: '免打扰与群头像验收', initialMembers: users.slice(1, 10).map(user => user.id) }); report.groupId = group.id;
    const mine = actor => list(actor).then(items => items.find(item => item.id === group.id));
    await check('Group avatar preview is capped at nine active members in stable order', async () => {
        const first = await mine(a), second = await mine(a);
        assert(first.avatarMembers.length === 9 && new Set(first.avatarMembers.map(member => member.userId)).size === 9, 'Avatar preview is not capped/deduplicated');
        assert(JSON.stringify(first.avatarMembers) === JSON.stringify(second.avatarMembers), 'Avatar order changed without membership changes');
        assert((await list(users[10])).every(item => item.id !== group.id), 'Non-member received group avatar metadata');
    });
    await check('Group avatar metadata uses the current user profile', async () => {
        const changed = (await mine(a)).avatarMembers[0];
        const actor = users.find(user => user.id === changed.userId);
        await api(actor, '/api/users/me', 'PUT', { nickname: '头像资料已更新' });
        assert((await mine(a)).avatarMembers[0].displayName === '头像资料已更新', 'Stale avatar profile metadata');
    });
    await api(b, `/api/conversations/${group.id}/mute`, 'POST', { isMuted: true });
    async function send(extraData, conversationId = group.id, messageType = 1) {
        return encrypted(a, '/api/messages', 'send', { conversationId, messageType, content: '免打扰交互验收', ...(extraData === undefined ? {} : { extraData }) });
    }
    await check('Muted recipient still receives the message silently; normal recipient gets an alert', async () => {
        const sent = await send();
        const ea = await delivered(a, sent.id), eb = await delivered(b, sent.id), ec = await delivered(c, sent.id);
        assert(ea.shouldNotify === false && eb.shouldNotify === false && ec.shouldNotify === true, 'Wrong per-recipient notification policy');
        assert((await mine(b)).isMuted && (await mine(b)).unreadCount > 0, 'Silent unread message was discarded');
    });
    await check('Explicit @ bypasses mute only for the mentioned recipient', async () => {
        const sent = await send(JSON.stringify({ mentions: [{ userId: b.id, name: '乙' }] }));
        assert((await delivered(b, sent.id)).shouldNotify === true && (await mine(b)).hasUnreadMention, 'Mention exception missing');
    });
    await check('Mentioning another user does not bypass this recipient’s mute', async () => {
        const sent = await send(JSON.stringify({ mentions: [{ userId: c.id }] }));
        assert((await delivered(b, sent.id)).shouldNotify === false, 'Other-user mention bypassed mute');
    });
    await check('Malformed mention metadata stays silent and does not break delivery', async () => {
        for (const extra of ['invalid json', 'null', '{"mentions":[null,{}, {"userId":123}]}']) {
            const sent = await send(extra);
            assert((await delivered(b, sent.id)).shouldNotify === false, 'Malformed mention triggered an alert');
        }
    });
    await check('Turning notifications back on takes effect on the next delivery', async () => {
        await api(b, `/api/conversations/${group.id}/mute`, 'POST', { isMuted: false });
        assert((await delivered(b, (await send()).id)).shouldNotify === true, 'Unmute did not take effect');
    });
    await check('Private mute cannot be bypassed by fabricated group mention metadata', async () => {
        await api(b, `/api/conversations/${privateItem.id}/mute`, 'POST', { isMuted: true });
        const sent = await send(JSON.stringify({ mentions: [{ userId: b.id }] }), privateItem.id);
        assert((await delivered(b, sent.id)).shouldNotify === false, 'Private mute was bypassed');
    });
    await check('Clients cannot forge friend-acceptance system messages', async () => {
        assert(await send(undefined, privateItem.id, 99).then(() => false, () => true), 'Client-created system message accepted');
    });
    const moment = await api(a, '/api/moments', 'POST', { content: '单条详情与朋友圈权限验收', images: [] });
    await api(b, `/api/moments/${moment.id}/like`, 'POST');
    const comment = await api(b, `/api/moments/${moment.id}/comments`, 'POST', { content: '详情评论' });
    await api(a, `/api/moments/${moment.id}/comments`, 'POST', { content: '详情回复', replyToCommentId: comment.id });
    await check('Detail endpoint returns exactly one post with likes, comments and reply context', async () => {
        const detail = await api(b, `/api/moments/${moment.id}`);
        assert(detail.id === moment.id && detail.likes.length === 1 && Object.hasOwn(detail.likes[0], 'avatar') && detail.comments.length === 2 && detail.comments[1].replyToUserId === b.id, 'Incomplete detail data');
    });
    await check('Post owner can open details directly', async () => assert((await api(a, `/api/moments/${moment.id}`)).id === moment.id, 'Owner detail failed'));
    await check('Strangers and unauthenticated callers cannot read post details', async () => {
        assert((await request(c, `/api/moments/${moment.id}`)).status === 403 && (await request(null, `/api/moments/${moment.id}`)).status === 401, 'Detail permission boundary missing');
    });
    await check('Nonexistent post does not expose detail data', async () => assert((await request(b, `/api/moments/${randomUUID()}`)).status === 403, 'Missing post was readable'));
    await check('Blocking a friend revokes access to the same detail URL', async () => {
        const contacts = await api(a, '/api/contacts');
        const contact = contacts.find(item => item.contactUserId === b.id);
        await api(a, `/api/contacts/${contact.id}/block`, 'POST', { isBlocked: true });
        try { assert((await request(b, `/api/moments/${moment.id}`)).status === 403, 'Reverse block failed to revoke detail access'); }
        finally { await api(a, `/api/contacts/${contact.id}/block`, 'POST', { isBlocked: false }); }
    });
}
try { await main(); }
catch (error) { report.checks.push({ name: 'Fixture and execution', passed: false, reason: error.message }); }
finally {
    await Promise.allSettled(connections.map(connection => connection.stop()));
    const output = resolve(dirname(fileURLToPath(import.meta.url)), '../../TestResults/acceptance');
    await mkdir(output, { recursive: true }); await writeFile(resolve(output, 'chat-notification-details-acceptance.json'), JSON.stringify(report, null, 2));
    const failed = report.checks.filter(check => !check.passed);
    console.log(`${report.checks.length - failed.length}/${report.checks.length} chat notification/detail API checks passed`);
    for (const item of failed) console.error(`FAIL ${item.name}: ${item.reason}`);
    process.exitCode = failed.length ? 1 : 0;
}
