import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createServer } from 'node:net';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { runInNewContext } from 'node:vm';

const require = createRequire(import.meta.url);
const signalR = require('../../frontend/chat/node_modules/@microsoft/signalr');
const work = await mkdtemp(resolve('.dbg/group-lifecycle-'));
const reservation = createServer(); await new Promise(done => reservation.listen(0, '127.0.0.1', done));
const base = 'http://127.0.0.1:' + reservation.address().port; await new Promise(done => reservation.close(done));
const database = join(work, 'test.db');
const env = { ...process.env, ASPNETCORE_ENVIRONMENT: 'Production', ASPNETCORE_URLS: base, DatabaseProvider: 'SQLite',
    Networking__InsecureHttpOrigin: base, ConnectionStrings__DefaultConnection: 'Data Source=' + database,
    ChatEncryption__MediaPath: join(work, 'media'), ChatEncryption__Key: randomBytes(32).toString('base64'), Jwt__Key: randomBytes(48).toString('base64') };
let host;
const connections = [], checks = [];
const deleteTransport = process.env.IM_TEST_GROUP_DELETE_TRANSPORT || 'client';
assert(['client', 'body', 'query'].includes(deleteTransport));
const apiSource = await readFile(resolve('frontend/chat/utils/api.js'), 'utf8');
const conversationApiSource = apiSource.slice(apiSource.indexOf('export const conversationApi ='), apiSource.indexOf('export const messageApi ='))
    .replace('export const', 'const') + '\nconversationApi;';
function clientApi(actor) {
    return runInNewContext(conversationApiSource, { request: { delete: (route, body) => api(actor, route, body, 'DELETE') } });
}
function dissolve(actor, id) {
    if (deleteTransport === 'body') return api(actor, '/api/conversations/' + id, { dissolveGroup: true }, 'DELETE');
    if (deleteTransport === 'query') return api(actor, '/api/conversations/' + id + '?dissolveGroup=true', null, 'DELETE');
    return clientApi(actor).remove(id, true);
}
async function start() {
    host = spawn('dotnet', [resolve(process.env.IM_TEST_API_DLL || 'backend/IMApp/src/IMApp.HttpApi.Host/bin/Release/net8.0/IMApp.HttpApi.Host.dll')], { cwd: work, env, windowsHide: true, stdio: 'ignore' });
    for (let i = 0; i < 160; i++) { if (host.exitCode !== null) throw Error('Isolated API exited'); try { await fetch(base); return; } catch { await new Promise(done => setTimeout(done, 100)); } }
    throw Error('Isolated API did not start');
}
async function stop() { if (host?.exitCode === null) { const ended = new Promise(done => host.once('exit', done)); host.kill(); await ended; } }
async function api(actor, route, body, method = body ? 'POST' : 'GET', expected = 200) {
    const response = await fetch(base + route, { method, headers: { 'Content-Type': 'application/json', ...(actor ? { Authorization: 'Bearer ' + actor.token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    assert.equal(response.status, expected, route);
    if (expected !== 200) return null;
    const result = await response.json(); assert(result.success, result.message); return result.data;
}
function open(actor, purpose, envelope) {
    const bytes = Buffer.from(envelope.payload, 'base64');
    const cipher = createDecipheriv('aes-256-gcm', Buffer.from(actor.wire.receiveKey, 'base64'), bytes.subarray(0, 12));
    cipher.setAAD(Buffer.from(purpose)); cipher.setAuthTag(bytes.subarray(-16));
    return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString());
}
async function wire(actor, route, purpose, body, expected = 200) {
    const nonce = randomBytes(12), cipher = createCipheriv('aes-256-gcm', Buffer.from(actor.wire.sendKey, 'base64'), nonce);
    cipher.setAAD(Buffer.from(purpose)); const encrypted = Buffer.concat([cipher.update(JSON.stringify(body)), cipher.final()]);
    const result = await api(actor, route, { session: actor.wire.id, payload: Buffer.concat([nonce, encrypted, cipher.getAuthTag()]).toString('base64') }, 'POST', expected);
    return result ? open(actor, purpose, result) : null;
}
const mine = async actor => open(actor, 'conversations', await api(actor, '/api/conversations'));
const password = randomBytes(24).toString('base64url');
async function actor(name, clientType = 'pc') {
    const user = await api(null, '/api/auth/register', { username: 'group_' + randomBytes(9).toString('hex'), password, nickname: name, clientType });
    user.wire = await api(user, '/api/messages/session'); return user;
}
async function connect(actor) {
    const connection = new signalR.HubConnectionBuilder().withUrl(base + '/hubs/chat', { accessTokenFactory: () => actor.token }).configureLogging(signalR.LogLevel.Error).build();
    const events = { changes: [], messages: [], reads: [] };
    connection.on('ConversationChanged', value => { events.changes.push(value); });
    connection.on('ReceiveMessage', value => { events.messages.push(open(actor, 'realtime', value)); });
    connection.on('ConversationRead', value => { events.reads.push(value); });
    await connection.start(); connections.push(connection); return events;
}
async function until(predicate) { for (let i = 0; i < 120; i++) { if (predicate()) return; await new Promise(done => setTimeout(done, 50)); } throw Error('Expected realtime event did not arrive'); }
async function check(name, run) { await run(); checks.push(name); console.log('PASS: ' + name); }
try {
    await start();
    const owner = await actor('群主'), reader = await actor('在线群员', 'mobile'), offline = await actor('离线群员'), removed = await actor('被移出群员'), stranger = await actor('非群成员');
    const online = await connect(reader);
    const group = await api(owner, '/api/conversations/group', { title: '群生命周期验收', initialMembers: [reader.userId, removed.userId] });
    await check('group creation immediately notifies initial members without sending any chat message', async () => {
        await until(() => online.changes.some(event => event.type === 'GroupCreated' && event.conversationId === group.id));
        assert((await api(reader, '/api/conversations/groups')).some(item => item.id === group.id));
    });
    await wire(owner, '/api/messages', 'send', { conversationId: group.id, messageType: 1, content: '解散后不能再次提供的历史正文' });
    await api(owner, '/api/conversations/' + group.id + '/members', { userId: offline.userId });
    await check('a new member gets a visible persisted conversation and directory entry before the next message', async () => {
        assert((await api(offline, '/api/conversations/groups')).some(item => item.id === group.id));
        const item = (await mine(offline)).find(item => item.id === group.id); assert(item); assert.equal(item.unreadCount, 0);
        assert.equal(item.lastReadSequence, 1); assert.equal(item.lastMessageSequence, 1);
    });
    await api(owner, '/api/conversations/' + group.id + '/members/' + removed.userId, null, 'DELETE');
    await api(owner, '/api/conversations/' + group.id + '/members', { userId: removed.userId });
    await check('rejoining restores membership without duplicate entries or old unread messages', async () => {
        assert.equal((await mine(removed)).filter(item => item.id === group.id).length, 1);
        assert.equal((await mine(removed)).find(item => item.id === group.id).unreadCount, 0);
    });
    await api(owner, '/api/conversations/' + group.id + '/members/' + removed.userId, null, 'DELETE');
    await api(reader, '/api/conversations/' + group.id, null, 'DELETE');
    const db = new DatabaseSync(database); db.prepare('DELETE FROM UserConversationSummaries WHERE UserId = ?').run(offline.userId.toUpperCase()); db.close();
    await check('the group directory follows membership despite hidden chats or a legacy missing summary', async () => {
        for (const member of [reader, offline]) assert((await api(member, '/api/conversations/groups')).some(item => item.id === group.id));
        assert(!(await api(removed, '/api/conversations/groups')).some(item => item.id === group.id));
        assert.equal((await api(stranger, '/api/conversations/groups')).length, 0);
    });
    await check('a non-owner cannot dissolve the group', async () => {
        const result = await dissolve(reader, group.id);
        assert.equal(result.success, false);
    });
    await check('conflicting or invalid dissolve flags fail without hiding or dissolving the group', async () => {
        await api(owner, '/api/conversations/' + group.id + '?dissolveGroup=true', { dissolveGroup: false }, 'DELETE', 400);
        await api(owner, '/api/conversations/' + group.id + '?dissolveGroup=false', { dissolveGroup: true }, 'DELETE', 400);
        await api(owner, '/api/conversations/' + group.id + '?dissolveGroup=invalid', null, 'DELETE', 400);
        await api(owner, '/api/conversations/' + group.id, { dissolveGroup: 'invalid' }, 'DELETE', 400);
        assert((await api(owner, '/api/conversations/groups')).some(item => item.id === group.id));
        assert((await mine(owner)).some(item => item.id === group.id));
        assert(!online.changes.some(event => event.type === 'GroupDissolved' && event.conversationId === group.id));
    });
    const oldPage = await wire(reader, '/api/messages/history', 'history', { conversationId: group.id, count: 30 });
    const deletion = await dissolve(owner, group.id);
    assert.equal(deletion.message, '群聊已解散', 'The dissolve action must not silently hide only the current chat');
    let notice;
    await check('online members receive one committed encrypted system notice and the dissolution event', async () => {
        await until(() => online.messages.some(message => message.conversationId === group.id && message.type === 99));
        notice = online.messages.find(message => message.conversationId === group.id && message.type === 99);
        assert.equal(notice.content, '群主已解散该群聊');
        await until(() => online.changes.some(event => event.type === 'GroupDissolved' && event.conversationId === group.id));
        assert.equal(online.messages.filter(message => message.type === 99 && message.conversationId === group.id).length, 1);
    });
    await check('former current members see only the notice; old history/search/send and non-member access stay blocked', async () => {
        for (const member of [reader, offline]) {
            const row = (await mine(member)).find(item => item.id === group.id); assert(row.isDissolved); assert.equal(row.unreadCount, 1);
            const detail = await api(member, '/api/conversations/' + group.id); assert(detail.isDissolved); assert.equal(detail.members.length, 0);
            const page = await wire(member, '/api/messages/history', 'history', { conversationId: group.id, count: 30, cacheVersion: oldPage.cacheVersion });
            assert.equal(page.notModified, false); assert.equal(page.messages.length, 1); assert.equal(page.messages[0].id, notice.id); assert.equal(page.hasMore, false);
            assert.equal((await wire(member, '/api/messages/history', 'history', { conversationId: group.id, count: 30, beforeSequence: notice.sequence })).messages.length, 0);
            await wire(member, '/api/messages', 'send', { conversationId: group.id, messageType: 1, content: '不能发送' }, 400);
            await wire(member, '/api/messages/search', 'search', { conversationId: group.id, keyword: '历史正文' }, 400);
            assert(!(await api(member, '/api/conversations/groups')).some(item => item.id === group.id));
        }
        for (const nonMember of [removed, stranger, owner]) {
            assert(!(await mine(nonMember)).some(item => item.id === group.id));
            await wire(nonMember, '/api/messages/history', 'history', { conversationId: group.id, count: 30 }, 400);
        }
    });
    await Promise.all(connections.map(connection => connection.stop())); await stop(); await start();
    await check('an offline member receives the persisted dissolution notice after API restart', async () => {
        const row = (await mine(offline)).find(item => item.id === group.id); assert(row.isDissolved); assert.equal(row.unreadCount, 1);
        const messages = open(offline, 'offline', await api(offline, '/api/messages/offline'));
        assert.equal(messages.filter(message => message.conversationId === group.id).length, 1);
        assert.equal(messages.find(message => message.conversationId === group.id).messageId, notice.id);
    });
    await check('reading a dissolution notice synchronizes the same account on PC and mobile without duplicate read events', async () => {
        const pc = await api(null, '/api/auth/login', { username: reader.username, password, clientType: 'pc' });
        pc.wire = await api(pc, '/api/messages/session');
        const mobileEvents = await connect(reader), pcEvents = await connect(pc), strangerEvents = await connect(stranger);
        await wire(pc, '/api/messages/read', 'read', { conversationId: group.id, messageIds: [notice.id] });
        await until(() => mobileEvents.reads.length === 1 && pcEvents.reads.length === 1);
        assert.equal(mobileEvents.reads[0].unreadCount, 0);
        assert.equal((await mine(reader)).find(item => item.id === group.id).unreadCount, 0);
        await wire(pc, '/api/messages/read', 'read', { conversationId: group.id, messageIds: [notice.id] });
        await new Promise(done => setTimeout(done, 120));
        assert.equal(mobileEvents.reads.length, 1); assert.equal(strangerEvents.reads.length, 0);
    });
    await check('reading and dismissing the notice persist without reviving the dissolved group', async () => {
        await wire(offline, '/api/messages/read', 'read', { conversationId: group.id, messageIds: [notice.id] });
        assert.equal((await mine(offline)).find(item => item.id === group.id).unreadCount, 0);
        await api(offline, '/api/conversations/' + group.id, null, 'DELETE');
        assert(!(await mine(offline)).some(item => item.id === group.id));
        await wire(offline, '/api/messages/history', 'history', { conversationId: group.id, count: 30 }, 400);
    });
    await writeFile(join(work, 'result.json'), JSON.stringify({ passed: checks.length, checks }, null, 2));
    console.log('Completed ' + checks.length + ' isolated group lifecycle checks (' + deleteTransport + '); no credentials printed');
} finally { await Promise.all(connections.map(connection => connection.stop())); await stop(); }
