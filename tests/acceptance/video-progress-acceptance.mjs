import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { randomBytes, randomUUID, createCipheriv, createDecipheriv } from 'node:crypto';
const require = createRequire(import.meta.url);
const signalR = require('../../frontend/chat/node_modules/@microsoft/signalr');
const work = await fs.mkdtemp(path.resolve('.dbg/video-progress-'));
const reservation = net.createServer(); await new Promise(done => reservation.listen(0, '127.0.0.1', done));
const base = 'http://127.0.0.1:' + reservation.address().port; await new Promise(done => reservation.close(done));
const env = { ...process.env, ASPNETCORE_ENVIRONMENT: 'Production', ASPNETCORE_URLS: base, DatabaseProvider: 'SQLite', Networking__InsecureHttpOrigin: base,
    ConnectionStrings__DefaultConnection: 'Data Source=' + path.join(work, 'test.db'), ChatEncryption__MediaPath: path.join(work, 'media'),
    ChatEncryption__Key: randomBytes(32).toString('base64'), Jwt__Key: randomBytes(48).toString('base64') };
const host = spawn('dotnet', [path.resolve('backend/IMApp/src/IMApp.HttpApi.Host/bin/Release/net8.0/IMApp.HttpApi.Host.dll')], { cwd: work, env, windowsHide: true, stdio: 'ignore' });
const connections = [], password = randomBytes(24).toString('base64url');
async function api(actor, route, body, method = body ? 'POST' : 'GET') {
    const response = await fetch(base + route, { method, headers: { 'Content-Type': 'application/json', ...(actor ? { Authorization: 'Bearer ' + actor.token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const result = await response.json(); assert(response.ok && result.success, route + ': ' + response.status + ' ' + result.message); return result.data;
}
async function actor() { const value = await api(null, '/api/auth/register', { username: 'video_' + randomBytes(7).toString('hex'), password, clientType: 'pc' }); value.wire = await api(value, '/api/messages/session'); return value; }
function open(actor, purpose, envelope) {
    const bytes = Buffer.from(envelope.payload, 'base64'), cipher = createDecipheriv('aes-256-gcm', Buffer.from(actor.wire.receiveKey, 'base64'), bytes.subarray(0, 12));
    cipher.setAAD(Buffer.from(purpose)); cipher.setAuthTag(bytes.subarray(-16)); return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString());
}
async function wire(actor, route, purpose, body) {
    const nonce = randomBytes(12), cipher = createCipheriv('aes-256-gcm', Buffer.from(actor.wire.sendKey, 'base64'), nonce); cipher.setAAD(Buffer.from(purpose));
    const bytes = Buffer.concat([cipher.update(JSON.stringify(body)), cipher.final()]);
    return open(actor, purpose, await api(actor, route, { session: actor.wire.id, payload: Buffer.concat([nonce, bytes, cipher.getAuthTag()]).toString('base64') }));
}
async function connect(actor) {
    const connection = new signalR.HubConnectionBuilder().withUrl(base + '/hubs/chat', { accessTokenFactory: () => actor.token }).configureLogging(signalR.LogLevel.None).build();
    const events = []; connection.on('MessageUploadProgress', value => events.push(value)); await connection.start(); connections.push(connection); return { connection, events };
}
try {
    for (let i = 0; ; i++) { if (host.exitCode !== null) throw Error('Isolated API exited'); try { if ((await fetch(base + '/api/auth/github/status')).ok) break; } catch {} assert(i < 200); await new Promise(done => setTimeout(done, 100)); }
    const sender = await actor(), peer = await actor(), outsider = await actor();
    const a = await connect(sender), b = await connect(peer), c = await connect(outsider);
    for (const chat of [await api(sender, '/api/conversations/private', { targetUserId: peer.userId }), await api(sender, '/api/conversations/group', { title: '上传进度验收', initialMembers: [peer.userId] })]) {
        const uploadId = randomUUID(), progress = { uploadId, conversationId: chat.id, totalBytes: 10000, uploadedBytes: 0, duration: 5, stage: 0 };
        await a.connection.invoke('ReportUploadProgress', progress);
        await a.connection.invoke('ReportUploadProgress', { ...progress, uploadedBytes: 5000, stage: 1 });
        await new Promise(done => setTimeout(done, 100));
        const received = b.events.filter(event => event.uploadId === uploadId);
        assert.deepEqual(received.map(item => item.percent), [0, 50]);
        assert(received.every(item => item.senderId === sender.userId)); assert.equal(c.events.length, 0);
        const history = await wire(peer, '/api/messages/history', 'history', { conversationId: chat.id });
        assert.equal(history.messages.length, 0, 'Progress must not create a persisted or unread message');
        await assert.rejects(() => c.connection.invoke('ReportUploadProgress', { ...progress, uploadId: randomUUID() }));
        await assert.rejects(() => a.connection.invoke('ReportUploadProgress', { ...progress, uploadedBytes: 4000, stage: 1 }));
        await assert.rejects(() => a.connection.invoke('ReportUploadProgress', { ...progress, uploadId: randomUUID(), totalBytes: -1 }));
        await a.connection.invoke('ReportUploadProgress', { ...progress, uploadedBytes: 5000, stage: 3 });
        console.log('PASS: ' + (chat.type === 1 ? 'private' : 'group') + ' real-time audience, identity, progress, cancellation, bounds and no persisted message');
    }
    const group = await api(sender, '/api/conversations/group', { title: '解散权限验收', initialMembers: [peer.userId] });
    await api(sender, '/api/conversations/' + group.id + '?dissolveGroup=true', undefined, 'DELETE');
    await assert.rejects(() => a.connection.invoke('ReportUploadProgress', { uploadId: randomUUID(), conversationId: group.id, totalBytes: 100, uploadedBytes: 0, stage: 0 }));
    console.log('PASS: dissolved groups reject upload presence');
} finally { for (const connection of connections) await connection.stop().catch(() => {}); if (host.exitCode === null) { const ended = new Promise(done => host.once('exit', done)); host.kill(); await ended; } }
