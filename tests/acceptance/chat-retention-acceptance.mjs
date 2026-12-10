import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import { createWriteStream } from 'node:fs';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { randomBytes, randomUUID, createCipheriv, createDecipheriv } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const require = createRequire(import.meta.url);
const signalR = require('../../frontend/chat/node_modules/@microsoft/signalr');
const work = await fs.mkdtemp(path.resolve('.dbg/chat-retention-'));
const reservation = net.createServer(); await new Promise(done => reservation.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${reservation.address().port}`; await new Promise(done => reservation.close(done));
const database = path.join(work, 'test.db');
const password = randomBytes(24).toString('base64url');
const env = { ...process.env, ASPNETCORE_ENVIRONMENT: 'Production', ASPNETCORE_URLS: base, DatabaseProvider: 'SQLite', Networking__InsecureHttpOrigin: base,
  ConnectionStrings__DefaultConnection: `Data Source=${database}`, ChatEncryption__MediaPath: path.join(work, 'media'),
  ChatEncryption__Key: randomBytes(32).toString('base64'), Jwt__Key: randomBytes(48).toString('base64') };
let host, checks = 0;
const connections = [];
async function start() {
  const log = createWriteStream(path.join(work, 'host.log'), { flags: 'a' });
  host = spawn('dotnet', [path.resolve('backend/IMApp/src/IMApp.HttpApi.Host/bin/Release/net8.0/IMApp.HttpApi.Host.dll')], { cwd: work, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  host.stdout.pipe(log, { end: false }); host.stderr.pipe(log, { end: false }); host.once('exit', () => log.end());
  for (let i = 0; i < 240; i++) {
    if (host.exitCode !== null) throw Error('Isolated API exited; see ' + work);
    try { if ((await fetch(base + '/api/auth/github/status')).ok) return; } catch {}
    await new Promise(done => setTimeout(done, 100));
  }
  throw Error('Isolated API did not start; see ' + work);
}
async function stop() {
  for (const connection of connections.splice(0)) await connection.stop().catch(() => {});
  if (host?.exitCode === null) { const ended = new Promise(done => host.once('exit', done)); host.kill(); await ended; }
}
async function api(actor, route, body, method = body ? 'POST' : 'GET', status = 200) {
  const response = await fetch(base + route, { method, headers: { 'Content-Type': 'application/json', ...(actor ? { Authorization: 'Bearer ' + actor.token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.equal(response.status, status, `${method} ${route}: unexpected HTTP ${response.status}`);
  if (status !== 200) return;
  const value = await response.json(); assert(value.success, value.message); return value.data;
}
async function actor(name) {
  const username = 'retentionqa_' + randomBytes(6).toString('hex');
  const value = await api(null, '/api/auth/register', { username, password, nickname: name, clientType: 'pc' });
  return { ...value, username, wire: await api(value, '/api/messages/session') };
}
function open(actor, purpose, envelope) {
  const bytes = Buffer.from(envelope.payload, 'base64'), cipher = createDecipheriv('aes-256-gcm', Buffer.from(actor.wire.receiveKey, 'base64'), bytes.subarray(0, 12));
  cipher.setAAD(Buffer.from(purpose)); cipher.setAuthTag(bytes.subarray(-16));
  return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString());
}
async function wire(actor, route, purpose, body, status = 200) {
  const nonce = randomBytes(12), cipher = createCipheriv('aes-256-gcm', Buffer.from(actor.wire.sendKey, 'base64'), nonce); cipher.setAAD(Buffer.from(purpose));
  const bytes = Buffer.concat([cipher.update(JSON.stringify(body)), cipher.final()]);
  const result = await api(actor, route, { session: actor.wire.id, payload: Buffer.concat([nonce, bytes, cipher.getAuthTag()]).toString('base64') }, 'POST', status);
  return result ? open(actor, purpose, result) : undefined;
}
const sqlDate = value => value.toISOString().replace('T', ' ').replace('Z', '');
function sql(action) { const db = new DatabaseSync(database); try { db.exec('PRAGMA busy_timeout=5000;'); return action(db); } finally { db.close(); } }
async function until(action, description, timeout = 25000) {
  const deadline = Date.now() + timeout;
  do { if (await action()) return; await new Promise(done => setTimeout(done, 100)); } while (Date.now() < deadline);
  throw Error('Timed out: ' + description + '; see ' + work);
}
async function check(name, action) { await action(); checks++; console.log('PASS: ' + name); }
const taskRoute = '/api/admin/background-tasks/chat-retention';
try {
  await start();
  const manager = await actor('清理任务管理员'), peer = await actor('清理任务接收者');
  await stop(); env.Administration__UserIds = manager.userId; await start();
  const admin = await api(null, '/api/admin/auth/login', { username: manager.username, password });
  let settings;
  await check('configuration is administrator-only, defaults to three days and schedules China midnight without deleting on first startup', async () => {
    await api(null, taskRoute, undefined, 'GET', 401); await api(peer, taskRoute, undefined, 'GET', 401);
    settings = await api(admin, taskRoute);
    assert.equal(settings.retentionDays, 3); assert.equal(settings.batchSize, 200); assert.equal(settings.enabled, true);
    assert.equal(settings.purgedBeforeUtc, null); assert(Date.parse(settings.nextRunAtUtc) > Date.now());
    assert.equal(new Date(settings.nextRunAtUtc).getUTCHours(), 16);
    const state = await api(peer, '/api/messages/retention'); assert.equal(state.purgedBeforeUtc, null);
    assert(Date.parse(state.cacheValidUntilUtc) - Date.parse(state.serverTimeUtc) <= 120000);
  });
  await check('settings validate bounds and concurrency and survive restart', async () => {
    const config = { ...settings, retentionDays: 5, batchSize: 10, batchDelayMilliseconds: 100 };
    await api(admin, taskRoute, { ...config, retentionDays: 0 }, 'PUT', 400);
    await api(admin, taskRoute, { ...config, batchSize: 1001 }, 'PUT', 400);
    await api(admin, taskRoute, { ...config, batchDelayMilliseconds: 0 }, 'PUT', 400);
    settings = await api(admin, taskRoute, config, 'PUT'); assert.equal(settings.retentionDays, 5);
    await api(admin, taskRoute, config, 'PUT', 400);
    await stop(); await start(); settings = await api(admin, taskRoute); assert.equal(settings.retentionDays, 5);
    settings = await api(admin, taskRoute, { ...settings, retentionDays: 3 }, 'PUT');
  });
  await check('online state requires an active chat connection, combines PC/mobile and drops disconnected sessions', async () => {
    const online = async () => (await api(admin, '/api/admin/users?keyword=' + peer.username)).items.find(user => user.id === peer.userId).isOnline;
    assert.equal(await online(), false);
    const mobile = await api(null, '/api/auth/login', { username: peer.username, password, clientType: 'mobile' });
    for (const person of [peer, mobile]) {
      const connection = new signalR.HubConnectionBuilder().withUrl(base + '/hubs/chat', { accessTokenFactory: () => person.token }).configureLogging(signalR.LogLevel.None).build();
      await connection.start(); connections.push(connection); await connection.invoke('LeaveConversation', randomUUID());
    }
    assert.equal(await online(), true); await connections[0].stop(); assert.equal(await online(), true);
    await connections[1].stop(); await until(async () => !(await online()), 'mobile disconnect reflected in admin users');
    connections.length = 0;
  });
  const privateChat = await api(manager, '/api/conversations/private', { targetUserId: peer.userId });
  const group = await api(manager, '/api/conversations/group', { title: '过期群消息验收', initialMembers: [peer.userId] });
  const emptyGroup = await api(manager, '/api/conversations/group', { title: '仅旧记录的群', initialMembers: [peer.userId] });
  const oldPrivate = await wire(manager, '/api/messages', 'send', { conversationId: privateChat.id, messageType: 1, content: 'expired-private-secret' });
  const oldGroup = await wire(manager, '/api/messages', 'send', { conversationId: group.id, messageType: 1, content: 'expired-group-secret' });
  const oldOnly = await wire(manager, '/api/messages', 'send', { conversationId: emptyGroup.id, messageType: 1, content: 'expired-only-secret' });
  const form = new FormData(); form.append('file', new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z+jEAAAAASUVORK5CYII=', 'base64')], { type: 'image/png' }), 'retention.png');
  const uploaded = await (await fetch(base + '/api/messages/upload', { method: 'POST', headers: { Authorization: 'Bearer ' + manager.token }, body: form })).json(); assert(uploaded.success);
  const media = open(manager, 'upload', uploaded.data);
  const oldImage = await wire(manager, '/api/messages', 'send', { conversationId: group.id, messageType: 2, content: media.mediaReference });
  assert.equal((await fetch(base + oldImage.content)).status, 200);
  const peerImages = await wire(peer, '/api/messages/history', 'history', { conversationId: group.id, count: 100 });
  const sourceImage = peerImages.messages.find(item => item.id === oldImage.id);
  const favorite = await wire(peer, '/api/messages/favorite-images', 'favorite-image', { reference: sourceImage.mediaReference });
  assert(favorite.reference.startsWith('file1.'));
  const imageBytes = Buffer.from(await (await fetch(base + favorite.url)).arrayBuffer());
  await wire(manager, '/api/messages/favorite-images/link', 'favorite-image', { reference: favorite.reference }, 404);
  await stop();
  sql(db => {
    db.prepare('UPDATE Messages SET CreatedAt = ?').run(sqlDate(new Date(Date.now() - 4 * 86400000)));
    const template = db.prepare('SELECT * FROM Messages WHERE Id = ?').get(oldGroup.id.toUpperCase()); assert(template);
    const columns = Object.keys(template), insert = db.prepare('INSERT INTO Messages (' + columns.map(name => '[' + name + ']').join(',') + ') VALUES (' + columns.map(() => '?').join(',') + ')');
    for (let sequence = 3; sequence <= 27; sequence++) {
      const row = { ...template, Id: randomUUID().toUpperCase(), Sequence: sequence };
      insert.run(...columns.map(column => row[column]));
    }
    db.prepare('UPDATE Conversations SET LastMessageSequence = 27, MessageCount = 27 WHERE Id = ?').run(group.id.toUpperCase());
  });
  await start();
  const freshPrivate = await wire(peer, '/api/messages', 'send', { conversationId: privateChat.id, messageType: 1, content: 'retained-private-message', replyToMessageId: oldPrivate.id });
  const freshGroup = await wire(peer, '/api/messages', 'send', { conversationId: group.id, messageType: 1, content: 'retained-group-message' });
  const eventConnection = new signalR.HubConnectionBuilder().withUrl(base + '/hubs/chat', { accessTokenFactory: () => manager.token }).configureLogging(signalR.LogLevel.None).build();
  let notifications = 0; eventConnection.on('ChatHistoryRetentionChanged', () => notifications++); await eventConnection.start(); connections.push(eventConnection);
  await check('disabled task does not purge, then dynamic enable runs bounded batches and emits a cache invalidation', async () => {
    settings = await api(admin, taskRoute, { ...settings, enabled: false }, 'PUT');
    sql(db => db.prepare('UPDATE ChatRetentionPolicies SET NextRunAtUtc = ?').run(sqlDate(new Date(Date.now() - 60000))));
    await new Promise(done => setTimeout(done, 500)); assert.equal(sql(db => db.prepare('SELECT COUNT(*) AS n FROM Messages').get().n), 31);
    settings = await api(admin, taskRoute, { ...settings, enabled: true }, 'PUT');
    await until(async () => { const state = await api(admin, taskRoute); if (state.lastError) throw Error(state.lastError); return state.lastFinishedAtUtc && state.deletedMessageCount === 29; }, 'background deletion completed');
    assert.equal(notifications, 1);
    const result = await api(admin, taskRoute); assert(result.completedBatchCount >= 5); assert.equal(result.deletedMessageCount, 29);
  });
  await check('expired rows, quote targets, previews, unread positions and signed media are removed while recent chats and membership survive', async () => {
    const p = await wire(peer, '/api/messages/history', 'history', { conversationId: privateChat.id, count: 100 });
    assert.deepEqual(p.messages.map(message => message.id), [freshPrivate.id]); assert.equal(p.messages[0].replyToMessageId, null); assert.equal(p.messages[0].replyToMessage, null);
    const g = await wire(peer, '/api/messages/history', 'history', { conversationId: group.id, count: 100 }); assert.deepEqual(g.messages.map(message => message.id), [freshGroup.id]);
    const empty = await wire(peer, '/api/messages/history', 'history', { conversationId: emptyGroup.id }); assert.equal(empty.messages.length, 0);
    assert.equal((await fetch(base + oldImage.content)).status, 404);
    assert.equal((await wire(peer, '/api/messages/search', 'search', { conversationId: privateChat.id, keyword: 'expired-private' })).length, 0);
    const list = open(peer, 'conversations', await api(peer, '/api/conversations'));
    const emptyPreview = list.find(item => item.id === emptyGroup.id); assert(emptyPreview); assert.equal(emptyPreview.lastMessageContent, null); assert.equal(emptyPreview.unreadCount, 0);
    assert.equal(sql(db => db.prepare('SELECT COUNT(*) AS n FROM Messages').get().n), 2);
    assert.equal(sql(db => db.prepare('SELECT COUNT(*) AS n FROM ConversationMembers WHERE IsDeleted = 0').get().n), 6);
    const next = await wire(manager, '/api/messages', 'send', { conversationId: group.id, messageType: 1, content: 'message-after-cleanup' }); assert(next.sequence > freshGroup.sequence);
    const state = await api(peer, '/api/messages/retention'); assert(state.purgedBeforeUtc);
  });
  await stop(); await start();
  await check('cleanup watermark, daily schedule and monotonic sequence survive restart', async () => {
    const result = await api(admin, taskRoute); assert.equal(result.deletedMessageCount, 29); assert(Date.parse(result.nextRunAtUtc) > Date.now());
    const history = await wire(peer, '/api/messages/history', 'history', { conversationId: group.id }); assert.equal(history.messages.length, 2);
    const state = await api(peer, '/api/messages/retention'); assert.equal(state.purgedBeforeUtc, result.purgedBeforeUtc);
  });
  await check('a held lease is respected and a failed batch rolls back, records failure and resumes without losing recent messages', async () => {
    const candidate = await wire(manager, '/api/messages', 'send', { conversationId: group.id, messageType: 1, content: 'expired-retry-secret' });
    await stop();
    const heldRun = randomUUID().toUpperCase();
    sql(db => {
      db.prepare('UPDATE Messages SET CreatedAt = ? WHERE Id = ?').run(sqlDate(new Date(Date.now() - 4 * 86400000)), candidate.id.toUpperCase());
      db.prepare('UPDATE ChatRetentionPolicies SET NextRunAtUtc = ?, RunId = ?, LeaseUntilUtc = ?')
        .run(sqlDate(new Date(Date.now() - 60000)), heldRun, sqlDate(new Date(Date.now() + 120000)));
    });
    await start();
    assert.equal(sql(db => db.prepare('SELECT RunId FROM ChatRetentionPolicies').get().RunId), heldRun);
    assert(sql(db => db.prepare('SELECT Id FROM Messages WHERE Id = ?').get(candidate.id.toUpperCase())));
    await stop();
    sql(db => {
      db.exec("CREATE TRIGGER qa_retention_failure BEFORE DELETE ON Messages BEGIN SELECT RAISE(ABORT, 'qa batch rollback'); END;");
      db.prepare('UPDATE ChatRetentionPolicies SET RunId = NULL, LeaseUntilUtc = NULL').run();
    });
    await start();
    await until(async () => !!(await api(admin, taskRoute)).lastError, 'failed batch is reported');
    assert(sql(db => db.prepare('SELECT Id FROM Messages WHERE Id = ?').get(candidate.id.toUpperCase())));
    assert.equal((await wire(peer, '/api/messages/search', 'search', { conversationId: group.id, keyword: 'expired-retry-secret' })).length, 0);
    await stop();
    sql(db => { db.exec('DROP TRIGGER qa_retention_failure;'); db.prepare('UPDATE ChatRetentionPolicies SET LeaseUntilUtc = NULL').run(); });
    await start();
    await until(async () => { const result = await api(admin, taskRoute); return result.lastFinishedAtUtc && !result.lastError && result.deletedMessageCount === 1; }, 'failed batch resumes');
    assert.equal(sql(db => db.prepare('SELECT COUNT(*) AS n FROM Messages').get().n), 3);
  });
  await check('recent dissolution notices remain unread after a retention cutoff is active', async () => {
    const dissolved = await api(manager, '/api/conversations/group', { title: '清理后解散提示验收', initialMembers: [peer.userId] });
    await api(manager, '/api/conversations/' + dissolved.id + '?dissolveGroup=true', undefined, 'DELETE');
    const list = open(peer, 'conversations', await api(peer, '/api/conversations'));
    const notice = list.find(item => item.id === dissolved.id);
    assert(notice?.isDissolved);
    assert.equal(notice.unreadCount, 1, 'A current dissolution notice must not lose its unread reminder');
    const history = await wire(peer, '/api/messages/history', 'history', { conversationId: dissolved.id });
    assert.equal(history.messages.length, 1);
    assert.equal(history.messages[0].type, 99);
  });
  await check('saved stickers survive real cleanup, offline restart and re-login without reviving deleted message access', async () => {
    const loggedIn = await api(null, '/api/auth/login', { username: peer.username, password, clientType: 'pc' });
    loggedIn.wire = await api(loggedIn, '/api/messages/session');
    const link = await wire(loggedIn, '/api/messages/favorite-images/link', 'favorite-image', { reference: favorite.reference });
    const response = await fetch(base + link.url); assert.equal(response.status, 200);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), imageBytes);
    await wire(loggedIn, '/api/messages/media', 'media', { reference: sourceImage.mediaReference }, 404);
    await wire(loggedIn, '/api/messages/favorite-images', 'favorite-image', { reference: sourceImage.mediaReference }, 404);
    const sent = await wire(loggedIn, '/api/messages', 'send', { conversationId: group.id, messageType: 2, content: favorite.reference });
    const sentResponse = await fetch(base + sent.content); assert.equal(sentResponse.status, 200);
    assert.deepEqual(Buffer.from(await sentResponse.arrayBuffer()), imageBytes);
  });
  if (process.argv.includes('--ui')) await require('../../desktop/tests/chat-retention-smoke.cjs')({ base, manager, peer, password, admin, api, wire, sql, taskRoute, work });
  console.log(`PASS: ${checks} isolated chat retention, cache boundary and presence checks`);
} catch (error) { console.error(error.message); process.exitCode = 1; }
finally { await stop(); }
