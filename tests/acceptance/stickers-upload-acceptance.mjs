import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import { createWriteStream } from 'node:fs';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { randomBytes, createHash, createCipheriv, createDecipheriv } from 'node:crypto';
const require = createRequire(import.meta.url);
const signalR = require('../../frontend/chat/node_modules/@microsoft/signalr');
const work = await fs.mkdtemp(path.resolve('.dbg/stickers-upload-'));
const reservation = net.createServer(); await new Promise(done => reservation.listen(0, '127.0.0.1', done));
const base = 'http://127.0.0.1:' + reservation.address().port; await new Promise(done => reservation.close(done));
const env = { ...process.env, ASPNETCORE_ENVIRONMENT: 'Production', ASPNETCORE_URLS: base, DatabaseProvider: 'SQLite', Networking__InsecureHttpOrigin: base,
    ConnectionStrings__DefaultConnection: 'Data Source=' + path.join(work, 'test.db'), ChatEncryption__MediaPath: path.join(work, 'media'),
    ChatEncryption__Key: randomBytes(32).toString('base64'), Jwt__Key: randomBytes(48).toString('base64') };
const dll = path.resolve(process.env.IM_TEST_API_DLL || 'backend/IMApp/src/IMApp.HttpApi.Host/bin/Release/net8.0/IMApp.HttpApi.Host.dll');
let host, checks = 0;
const connections = [];
const password = randomBytes(24).toString('base64url');
async function start() {
    const log = createWriteStream(path.join(work, 'host.log'), { flags: 'a' });
    host = spawn('dotnet', [dll], { cwd: work, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    host.stdout.pipe(log, { end: false }); host.stderr.pipe(log, { end: false }); host.once('exit', () => log.end());
    for (let i = 0; i < 160; i++) {
        try { if ((await fetch(base + '/api/auth/github/status')).ok) return; } catch {}
        if (host.exitCode !== null) throw Error('Acceptance API exited before readiness');
        await new Promise(done => setTimeout(done, 100));
    }
    throw Error('Acceptance API did not become ready');
}
async function stop() { if (host?.exitCode === null) { const ended = new Promise(done => host.once('exit', done)); host.kill(); await ended; } }
async function api(person, route, body, method = body ? 'POST' : 'GET', status = 200) {
    const response = await fetch(base + route, { method, headers: { 'Content-Type': 'application/json', ...(person ? { Authorization: 'Bearer ' + person.token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    assert.equal(response.status, status, route + ': HTTP ' + response.status);
    if (status !== 200) return;
    const value = await response.json(); assert(value.success, value.message); return value.data;
}
function open(person, purpose, envelope) {
    const bytes = Buffer.from(envelope.payload, 'base64'), cipher = createDecipheriv('aes-256-gcm', Buffer.from(person.wire.receiveKey, 'base64'), bytes.subarray(0, 12));
    cipher.setAAD(Buffer.from(purpose)); cipher.setAuthTag(bytes.subarray(-16));
    return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString());
}
async function wire(person, route, purpose, body, status = 200) {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', Buffer.from(person.wire.sendKey, 'base64'), iv); cipher.setAAD(Buffer.from(purpose));
    const payload = Buffer.concat([iv, cipher.update(JSON.stringify(body)), cipher.final(), cipher.getAuthTag()]).toString('base64');
    const result = await api(person, route, { session: person.wire.id, payload }, 'POST', status);
    return result ? open(person, purpose, result) : undefined;
}
async function actor() {
    const username = 'sticker_' + randomBytes(7).toString('hex');
    const person = { ...await api(null, '/api/auth/register', { username, password, nickname: '表情秒传验收', clientType: 'mobile' }), username };
    person.wire = await api(person, '/api/messages/session'); return person;
}
async function upload(person, name, bytes, { asFile = true, type = 'application/octet-stream', hash = createHash('sha256').update(bytes).digest('hex'), size = bytes.length, status = 200, legacy = false } = {}) {
    const form = new FormData(); form.append('file', new Blob([bytes], { type }), name);
    const response = await fetch(base + '/api/messages/upload' + (asFile ? '?asFile=true' : ''), { method: 'POST', headers: { Authorization: 'Bearer ' + person.token,
        ...(legacy ? {} : { 'X-File-Sha256': hash, 'X-File-Size': String(size) }) }, body: form });
    assert.equal(response.status, status, 'upload status');
    return response.ok ? open(person, 'upload', (await response.json()).data) : null;
}
async function preflight(person, name, bytes, asFile = true, type = 'application/octet-stream') {
    return open(person, 'upload', await api(person, '/api/messages/upload/check', { sha256: createHash('sha256').update(bytes).digest('hex'), size: bytes.length, fileName: name, contentType: type, asFile }));
}
async function connect(person) {
    const events = [];
    const connection = new signalR.HubConnectionBuilder().withUrl(base + '/hubs/chat', { accessTokenFactory: () => person.token }).configureLogging(signalR.LogLevel.Error).build();
    connection.on('StickerSelectionChanged', event => { events.push(event); });
    await connection.start(); connections.push(connection); return events;
}
async function check(name, run) { await run(); checks++; console.log('PASS: ' + name); }
try {
    await start(); const owner = await actor(), peer = await actor();
    const pc = await api(null, '/api/auth/login', { username: owner.username, password, clientType: 'pc' });
    const events = await connect(pc);
    const catalog = await api(owner, '/api/stickers/catalog');
    await check('pinned ChineseBQB catalog and anonymous access boundary', async () => {
        assert.equal(catalog.source, 'https://github.com/zhaoolee/ChineseBQB'); assert.equal(catalog.packs.length, 115); assert.equal(catalog.packs.flatMap(pack => pack.items).length, 5887);
        assert(catalog.packs.every(pack => pack.items.every(item => item.width > 0 && item.height > 0 && /^[a-f0-9]{64}$/.test(item.sha256))));
        await api(null, '/api/stickers/mine', undefined, 'GET', 401);
    });
    await check('small library index, every pack and paginated search expose the complete catalog', async () => {
        const library = await api(owner, '/api/stickers/library');
        assert.equal(library.packs.length, 115); assert.equal(library.totalCount, 5887);
        assert(Buffer.byteLength(JSON.stringify(library)) < 150000);
        assert.equal(catalog.packs.flatMap(pack => pack.items).filter(item => item.url.startsWith('/static/')).length, 101);
        const largest = library.packs.reduce((a,b) => a.count > b.count ? a : b);
        assert.equal(largest.count, 839);
        const first = await api(owner, `/api/stickers/items?packId=${largest.id}&pageNumber=1&pageSize=48`);
        const second = await api(owner, `/api/stickers/items?packId=${largest.id}&pageNumber=2&pageSize=48`);
        assert.equal(first.items.length,48); assert.equal(first.totalCount,839); assert.equal(second.items.length,48);
        assert(!first.items.some(item => second.items.some(other => other.id === item.id)));
        const ids = await api(owner, `/api/stickers/packs/${largest.id}/ids`); assert.equal(ids.stickerIds.length,839);
        const resolved = await api(owner, '/api/stickers/resolve', { ids: ids.stickerIds.slice(-3) }); assert.equal(resolved.length,3);
        const found = await api(owner,'/api/stickers/items?keyword='+encodeURIComponent('猫')+'&pageSize=48'); assert(found.totalCount>100); assert.equal(found.items.length,48);
        await api(null,'/api/stickers/library',undefined,'GET',401);
        await api(owner,'/api/stickers/items?packId=unknown',undefined,'GET',404);
        await api(owner,'/api/stickers/items?pageNumber=0',undefined,'GET',400);
        await api(owner,'/api/stickers/items?pageSize=101',undefined,'GET',400);
        await api(owner,'/api/stickers/resolve',{ids:Array(101).fill(ids.stickerIds[0])},'POST',400);
    });
    let publicAsset;
    await check('on-demand original and thumbnail have valid bytes, immutable caching, range and a fixed asset whitelist', async () => {
        const item = catalog.packs.flatMap(pack=>pack.items).find(item=>item.url.startsWith('/api/') && item.url.endsWith('.jpg') && item.size<50000);
        publicAsset = item.url;
        const response = await fetch(base+item.url,{signal:AbortSignal.timeout(75000)}); assert.equal(response.status,200);
        const bytes = Buffer.from(await response.arrayBuffer()); assert.equal(createHash('sha256').update(bytes).digest('hex'),item.sha256);
        assert.equal(response.headers.get('content-type'),'image/jpeg'); assert(response.headers.get('cache-control').includes('immutable'));
        const conditional = await fetch(base+item.url,{headers:{'If-None-Match':response.headers.get('etag')}}); assert.equal(conditional.status,304);
        const range = await fetch(base+item.url,{headers:{Range:'bytes=0-63'}}); assert.equal(range.status,206); assert.deepEqual(Buffer.from(await range.arrayBuffer()),bytes.subarray(0,64));
        const thumbnail = await fetch(base+item.thumbnailUrl,{signal:AbortSignal.timeout(75000)}); assert.equal(thumbnail.status,200);
        const image=Buffer.from(await thumbnail.arrayBuffer()); assert.equal(thumbnail.headers.get('content-type'),'image/webp'); assert.equal(image.subarray(0,4).toString(),'RIFF'); assert.equal(image.subarray(8,12).toString(),'WEBP');
        const head=await fetch(base+item.url,{method:'HEAD'}); assert.equal(head.status,200); assert.equal((await head.arrayBuffer()).byteLength,0);
        assert.equal((await fetch(base+'/api/stickers/assets/'+'0'.repeat(64)+'.jpg')).status,404);
    });
    const pack = catalog.packs[0], groups = [{ id: 'pack-cats', name: '我的猫猫', stickerIds: pack.items.map(item => item.id) }];
    let saved;
    await check('account collections save, synchronize to PC and never leak to another account', async () => {
        saved = await api(owner, '/api/stickers/mine', { revision: 0, groups }, 'PUT');
        assert.equal(saved.revision, 1); assert.deepEqual((await api(pc, '/api/stickers/mine')).groups, groups);
        assert.deepEqual((await api(peer, '/api/stickers/mine?userId=' + owner.userId)).groups, []);
        for (let i = 0; !events.some(event => event.revision === 1) && i < 60; i++) await new Promise(done => setTimeout(done, 50));
        assert(events.some(event => event.revision === 1));
    });
    await check('invalid sticker IDs, duplicate groups, path-like IDs, oversized groups, null groups and stale revisions are rejected', async () => {
        for (const invalid of [ [{ ...groups[0], stickerIds: ['unknown'] }], [groups[0], groups[0]], [{ ...groups[0], id: '../peer' }],
            [{ ...groups[0], name: 'x'.repeat(25) }], [{ ...groups[0], stickerIds: Array(1001).fill(pack.items[0].id) }], [null] ]) {
            await api(owner, '/api/stickers/mine', { revision: saved.revision, groups: invalid }, 'PUT', 400);
        }
        await api(owner, '/api/stickers/mine', { revision: 0, groups: [] }, 'PUT', 409);
        assert.deepEqual((await api(owner, '/api/stickers/mine')).groups, groups);
    });
    await check('all 115 packs and the complete 839-item largest pack can be saved and synchronized', async () => {
        const all = catalog.packs.map(pack=>({id:'pack-'+pack.id,name:Array.from(pack.name).slice(0,12).join(''),stickerIds:pack.items.map(item=>item.id)}));
        const result=await api(owner,'/api/stickers/mine',{revision:saved.revision,groups:all},'PUT');
        assert.equal(result.groups.length,115); assert.equal(result.groups.flatMap(group=>group.stickerIds).length,5887);
        assert.equal((await api(pc,'/api/stickers/mine')).revision,result.revision);
        saved=await api(owner,'/api/stickers/mine',{revision:result.revision,groups},'PUT');
    });
    await check('concurrent saves use one revision and cannot silently overwrite the other device', async () => {
        const responses = await Promise.all([pc, owner].map(person => fetch(base + '/api/stickers/mine', { method: 'PUT', headers: { Authorization: 'Bearer ' + person.token, 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: saved.revision, groups }) })));
        assert.deepEqual(responses.map(response => response.status).sort(), [200, 409]); saved = await api(owner, '/api/stickers/mine');
    });
    const bytes = randomBytes(140001);
    let file;
    await check('first upload hashes plaintext while encrypting; preflight reuses bytes with a new display name', async () => {
        assert.equal(await preflight(owner, 'first.bin', bytes), null);
        file = await upload(owner, 'first.bin', bytes); assert.equal(file.instantUpload, false);
        const reused = await preflight(owner, '另一份文件.txt', bytes); assert(reused.instantUpload); assert.equal(reused.fileId, file.fileId); assert.equal(reused.fileName, '另一份文件.txt');
        assert.equal(await preflight(peer, 'first.bin', bytes), null);
    });
    await check('same-name different contents miss, and old clients still populate the dedup index', async () => {
        const other = randomBytes(87); assert.equal(await preflight(owner, 'first.bin', other), null);
        const legacy = await upload(owner, '旧客户端.txt', other, { legacy: true });
        assert.equal((await preflight(owner, '新名字.txt', other)).fileId, legacy.fileId);
    });
    await check('parallel identical uploads retain exactly one encrypted copy', async () => {
        const content = randomBytes(65540);
        const results = await Promise.all(Array.from({ length: 4 }, (_, i) => upload(owner, 'parallel-' + i + '.bin', content)));
        assert.equal(new Set(results.map(result => result.fileId)).size, 1); assert.equal(results.filter(result => !result.instantUpload).length, 1);
    });
    await check('forged digest, wrong size, malformed digest and empty uploads never create a usable record', async () => {
        const content = randomBytes(19);
        await upload(owner, 'bad.bin', content, { hash: '0'.repeat(64), status: 400 });
        await upload(owner, 'bad.bin', content, { size: 20, status: 400 });
        await upload(owner, 'bad.bin', content, { hash: '../bad', status: 400 });
        await upload(owner, 'empty.bin', Buffer.alloc(0), { legacy: true, status: 400 });
        assert.equal(await preflight(owner, 'bad.bin', content), null);
    });
    const group = await api(owner, '/api/conversations/group', { title: '秒传权限验收', initialMembers: [peer.userId] });
    const send = (person, attachment, status = 200) => wire(person, '/api/messages', 'send', { conversationId: group.id, messageType: 3, content: attachment.mediaReference, extraData: JSON.stringify({ fileName: attachment.fileName, fileSize: attachment.fileSize }) }, status);
    let first, second;
    await check('dedup retains original names, per-message access and authenticated range downloads', async () => {
        first = await send(owner, file); const again = await preflight(owner, 'renamed.txt', bytes); second = await send(owner, again);
        const downloaded = await fetch(base + second.content, { headers: { Range: 'bytes=65000-66000' } });
        assert.equal(downloaded.status, 206); assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), bytes.subarray(65000, 66001));
        assert(downloaded.headers.get('content-disposition').includes('renamed.txt'));
        await send(peer, file, 400);
        await wire(owner, '/api/messages/recall', 'recall', { messageId: first.id });
        assert.equal((await fetch(base + first.content)).status, 404); assert.equal((await fetch(base + second.content)).status, 200);
        const history = await wire(peer, '/api/messages/history', 'history', { conversationId: group.id, count: 30 });
        const received = history.messages.find(message => message.id === second.id);
        await api(peer, '/api/conversations/' + group.id + '/leave', {});
        assert.equal((await fetch(base + received.content)).status, 404);
    });
    await check('animated stickers use image messages, remain byte-exact and do not share a normal-file identity', async () => {
        const item = catalog.packs.flatMap(pack => pack.items).find(item => item.url.startsWith('/static/') && item.url.endsWith('.gif'));
        const image = await fs.readFile(path.resolve('frontend/chat', item.url.slice(1)));
        const uploaded = await upload(owner, 'sticker.gif', image, { type: 'image/gif', asFile: false });
        assert.equal(await preflight(owner, 'sticker.gif', image, true, 'image/gif'), null);
        const hit = await preflight(owner, 'sticker.gif', image, false, 'image/gif'); assert(hit.instantUpload);
        const message = await wire(owner, '/api/messages', 'send', { conversationId: group.id, messageType: 2, content: uploaded.mediaReference, extraData: JSON.stringify({ width: item.width, height: item.height, stickerId: item.id }) });
        const download = await fetch(base + message.content); assert.equal(download.headers.get('content-type'), 'image/gif'); assert.deepEqual(Buffer.from(await download.arrayBuffer()), image);
    });
    await check('collections and hash indexes are encrypted at rest', async () => {
        const selections = await fs.readFile(path.join(work, 'media/sticker-selections', owner.userId.replaceAll('-', '') + '.enc'), 'utf8');
        assert(!selections.includes(groups[0].name)); assert(selections.startsWith('im:v1:'));
        const files = await fs.readdir(path.join(work, 'media/upload-index', owner.userId.replaceAll('-', ''), 'files'));
        for (const name of files) { const encrypted = await fs.readFile(path.join(work, 'media/upload-index', owner.userId.replaceAll('-', ''), 'files', name), 'utf8'); assert(encrypted.startsWith('im:v1:')); assert(!encrypted.includes(file.fileId)); }
    });
    await Promise.all(connections.map(connection => connection.stop()));
    await stop(); await start();
    await check('server restart retains account selections and instant-upload identities', async () => {
        owner.wire = await api(owner, '/api/messages/session');
        assert.equal((await api(owner, '/api/stickers/mine')).revision, saved.revision);
        const hit = await preflight(owner, 'after-restart.bin', bytes); assert(hit.instantUpload); assert.equal(hit.fileId, file.fileId);
        assert.equal((await fetch(base+publicAsset)).status,200);
    });
    if (process.argv.includes('--ui')) await require('../../desktop/tests/stickers-upload-smoke.cjs')({ base, owner, peer, password, api, wire, work });
    console.log(`PASS: ${checks} isolated sticker and upload acceptance scenarios; diagnostics ${work}`);
} finally { await Promise.all(connections.map(connection => connection.stop())); await stop(); }
