import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import { createWriteStream } from 'node:fs';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID, createCipheriv, createDecipheriv } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const work = await fs.mkdtemp(path.resolve('.dbg/message-send-'));
const reservation = net.createServer(); await new Promise(done => reservation.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${reservation.address().port}`; await new Promise(done => reservation.close(done));
const password = randomBytes(24).toString('base64url');
const env = { ...process.env, ASPNETCORE_ENVIRONMENT: 'Production', ASPNETCORE_URLS: base, DatabaseProvider: 'SQLite',
  Networking__InsecureHttpOrigin: base, ConnectionStrings__DefaultConnection: `Data Source=${path.join(work, 'test.db')}`,
  ChatEncryption__MediaPath: path.join(work, 'media'), ChatEncryption__Key: randomBytes(32).toString('base64'), Jwt__Key: randomBytes(48).toString('base64') };
let host, checks = 0;
async function start() {
  const log = createWriteStream(path.join(work, 'host.log'), { flags: 'a' });
  host = spawn('dotnet', [path.resolve('backend/IMApp/src/IMApp.HttpApi.Host/bin/Release/net8.0/IMApp.HttpApi.Host.dll')], { cwd: work, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  host.stdout.pipe(log, { end: false }); host.stderr.pipe(log, { end: false }); host.once('exit', () => log.end());
  for (let i = 0; i < 240; i++) {
    if (host.exitCode !== null) throw Error('Isolated API exited');
    try { if ((await fetch(base + '/api/auth/github/status')).ok) return; } catch {}
    await new Promise(done => setTimeout(done, 100));
  }
  throw Error('Isolated API did not become ready');
}
async function stop() { if (host?.exitCode === null) { const done = new Promise(resolve => host.once('exit', resolve)); host.kill(); await done; } }
async function api(actor, route, body, method = body ? 'POST' : 'GET', expected = 200) {
  const response = await fetch(base + route, { method, headers: { 'Content-Type': 'application/json', ...(actor ? { Authorization: 'Bearer ' + actor.token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  assert.equal(response.status, expected, route); if (expected !== 200) return;
  const result = await response.json(); assert(result.success, result.message); return result.data;
}
async function actor(nickname) {
  const username = 'sendqa_' + randomBytes(7).toString('hex');
  const value = await api(null, '/api/auth/register', { username, password, nickname });
  return { ...value, username, wire: await api(value, '/api/messages/session') };
}
function open(person, purpose, result) {
  const bytes = Buffer.from(result.payload, 'base64'), decipher = createDecipheriv('aes-256-gcm', Buffer.from(person.wire.receiveKey, 'base64'), bytes.subarray(0, 12));
  decipher.setAAD(Buffer.from(purpose)); decipher.setAuthTag(bytes.subarray(-16));
  return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]).toString());
}
async function wire(person, route, purpose, body, expected = 200) {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', Buffer.from(person.wire.sendKey, 'base64'), iv); cipher.setAAD(Buffer.from(purpose));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(body)), cipher.final()]);
  const result = await api(person, route, { session: person.wire.id, payload: Buffer.concat([iv, ciphertext, cipher.getAuthTag()]).toString('base64') }, 'POST', expected);
  if (!result) return;
  return open(person, purpose, result);
}
async function check(name, run) { await run(); checks++; console.log('PASS: ' + name); }
try {
  await start();
  const owner = await actor('连续发送验收'), peer = await actor('接收验收'), outsider = await actor('非成员');
  const group = await api(owner, '/api/conversations/group', { title: '发送去重验收', initialMembers: [peer.userId] });
  const payload = { clientMessageId: randomUUID(), conversationId: group.id, messageType: 1, content: '相同内容也可以被用户有意再次发送' };
  const first = await wire(owner, '/api/messages', 'send', payload);
  await check('retrying an acknowledged or lost-ack send returns the same persisted identity and sequence', async () => {
    const before = open(peer, 'conversations', await api(peer, '/api/conversations')).find(item => item.id === group.id);
    const again = await wire(owner, '/api/messages', 'send', payload);
    assert.equal(first.id, payload.clientMessageId); assert.equal(again.id, first.id); assert.equal(again.sequence, first.sequence);
    const history = await wire(peer, '/api/messages/history', 'history', { conversationId: group.id });
    assert.equal(history.messages.filter(item => item.id === first.id).length, 1);
    const after = open(peer, 'conversations', await api(peer, '/api/conversations')).find(item => item.id === group.id);
    assert.equal(after.unreadCount, before.unreadCount); assert.equal(after.lastMessageSequence, before.lastMessageSequence);
  });
  await check('identical text remains valid when intentionally sent with a new ID or an older client', async () => {
    const next = await wire(owner, '/api/messages', 'send', { ...payload, clientMessageId: randomUUID() });
    const { clientMessageId, ...legacy } = payload;
    const old = await wire(owner, '/api/messages', 'send', legacy);
    assert.notEqual(next.id, first.id); assert.notEqual(old.id, next.id); assert(old.sequence > next.sequence);
  });
  await check('a send ID cannot expose or overwrite another sender, conversation, reply or message body', async () => {
    await wire(owner, '/api/messages', 'send', { ...payload, content: '伪造新正文' }, 400);
    await wire(owner, '/api/messages', 'send', { ...payload, replyToMessageId: first.id }, 400);
    await wire(peer, '/api/messages', 'send', payload, 400);
    await wire(outsider, '/api/messages', 'send', payload, 403);
    const other = await api(owner, '/api/conversations/group', { title: '隔离会话', initialMembers: [peer.userId] });
    await wire(owner, '/api/messages', 'send', { ...payload, conversationId: other.id }, 400);
    await wire(owner, '/api/messages', 'send', { ...payload, clientMessageId: '00000000-0000-0000-0000-000000000000' }, 400);
  });
  await check('retry cannot resurrect a recalled message or allocate another unread position', async () => {
    await wire(owner, '/api/messages/recall', 'recall', { messageId: first.id });
    const result = await wire(owner, '/api/messages', 'send', payload);
    assert.equal(result.id, first.id); assert(result.recalledAt); assert.equal(result.sequence, first.sequence);
  });
  await stop(); await start();
  await check('send identity survives server restart without in-memory deduplication', async () => {
    owner.wire = await api(owner, '/api/messages/session'); peer.wire = await api(peer, '/api/messages/session');
    const result = await wire(owner, '/api/messages', 'send', payload); assert.equal(result.id, first.id); assert(result.recalledAt);
  });
  if (process.argv.includes('--ui')) await require('../../desktop/tests/message-send-smoke.cjs')({ base, owner, peer, password, api, wire, work });
  if (process.argv.includes('--theme-ui')) await require('../../desktop/tests/wecom-theme-smoke.cjs')({ base, owner, peer, password, api, wire, work });
  console.log(`PASS: ${checks} isolated message-send scenarios; diagnostics ${work}`);
} finally { await stop(); }
