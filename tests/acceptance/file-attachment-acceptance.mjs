import assert from 'node:assert/strict';
import { randomBytes, randomUUID, createCipheriv, createDecipheriv, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const base = process.env.IM_TEST_API_URL;
assert(base, 'Set IM_TEST_API_URL to the acceptance API');
const password = randomBytes(20).toString('base64url');
let checks = 0;
async function api(actor, route, body, method = body ? 'POST' : 'GET', required = true) {
    const response = await fetch(base + route, { method, headers: { 'Content-Type': 'application/json', ...(actor ? { Authorization: `Bearer ${actor.token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body) });
    const value = await response.json().catch(() => null);
    if (required) assert(response.ok && value?.success, `${route}: HTTP ${response.status} ${value?.message || ''}`);
    return { response, value, data: value?.data };
}
function open(actor, purpose, envelope) {
    const bytes = Buffer.from(envelope.payload, 'base64');
    const cipher = createDecipheriv('aes-256-gcm', Buffer.from(actor.wire.receiveKey, 'base64'), bytes.subarray(0, 12));
    cipher.setAAD(Buffer.from(purpose)); cipher.setAuthTag(bytes.subarray(-16));
    return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString());
}
async function encrypted(actor, route, purpose, data, required = true) {
    const nonce = randomBytes(12), cipher = createCipheriv('aes-256-gcm', Buffer.from(actor.wire.sendKey, 'base64'), nonce);
    cipher.setAAD(Buffer.from(purpose));
    const bytes = Buffer.concat([cipher.update(JSON.stringify(data)), cipher.final()]);
    const result = await api(actor, route, { session: actor.wire.id, payload: Buffer.concat([nonce, bytes, cipher.getAuthTag()]).toString('base64') }, 'POST', required);
    return result.response.ok ? open(actor, purpose, result.data) : result;
}
async function actor() {
    const person = (await api(null, '/api/auth/register', { username: `file_${randomBytes(6).toString('hex')}`, password, nickname: '文件接口验收', clientType: 'mobile' })).data;
    person.wire = (await api(person, '/api/messages/session')).data; return person;
}
async function upload(person, name, bytes, type = 'application/octet-stream', asFile = true, required = true) {
    const form = new FormData(); form.append('file', new Blob([bytes], { type }), name);
    const response = await fetch(base + '/api/messages/upload' + (asFile ? '?asFile=true' : ''), { method: 'POST', headers: { Authorization: `Bearer ${person.token}` }, body: form });
    const value = await response.json();
    if (required) assert(response.ok && value.success, value.message);
    return response.ok ? open(person, 'upload', value.data) : { response, value };
}
async function send(person, conversationId, file, messageType = 3, required = true) {
    return encrypted(person, '/api/messages', 'send', { conversationId, messageType, content: file.mediaReference,
        extraData: JSON.stringify({ fileName: file.fileName, fileSize: file.fileSize, contentType: file.contentType }) }, required);
}
const owner = await actor(), peer = await actor(), outsider = await actor();
const group = (await api(owner, '/api/conversations/group', { title: '文件权限验收', initialMembers: [peer.userId] })).data;
const other = (await api(outsider, '/api/conversations/group', { title: '文件边界验收', initialMembers: [peer.userId] })).data;
const bytes = randomBytes(130000);
const file = await upload(owner, '文档说明.txt', bytes, 'text/plain');
assert.equal(file.fileSize, bytes.length); assert.equal(file.fileName, '文档说明.txt');
assert(file.mediaReference.startsWith('file1.')); checks++;
const message = await send(owner, group.id, file);
const download = await fetch(base + message.content);
assert.equal(download.status, 200);
assert.equal(download.headers.get('content-type'), 'application/octet-stream');
assert.match(download.headers.get('content-disposition'), /^attachment;/);
assert(download.headers.get('content-disposition').includes(encodeURIComponent(file.fileName)));
assert.equal(download.headers.get('x-content-type-options'), 'nosniff');
assert.deepEqual(Buffer.from(await download.arrayBuffer()), bytes); checks++;
const partial = await fetch(base + message.content, { headers: { Range: 'bytes=65000-66000' } });
assert.equal(partial.status, 206); assert.deepEqual(Buffer.from(await partial.arrayBuffer()), bytes.subarray(65000, 66001)); checks++;
const history = await encrypted(peer, '/api/messages/history', 'history', { conversationId: group.id, count: 30 });
const received = history.messages.find(item => item.id === message.id);
assert.equal(received.type, 3); assert.equal(JSON.parse(received.extraData).fileName, file.fileName);
const renewed = await encrypted(peer, '/api/messages/media', 'media', { reference: received.mediaReference });
assert.equal((await fetch(base + renewed.url)).status, 200); checks++;
assert(!(await encrypted(outsider, '/api/messages/media', 'media', { reference: received.mediaReference }, false)).response.ok);
assert(!(await encrypted(outsider, '/api/messages/history', 'history', { conversationId: group.id, count: 30 }, false)).response.ok);
assert(!(await send(outsider, other.id, file, 3, false)).response.ok); checks++;
assert(!(await send(owner, group.id, { ...file, mediaReference: '/etc/passwd' }, 3, false)).response.ok);
assert(!(await send(owner, group.id, file, 2, false)).response.ok); checks++;
assert.equal((await upload(owner, 'empty.txt', Buffer.alloc(0), 'text/plain', true, false)).response.status, 400); checks++;
const longName = await upload(owner, 'a' + '😀'.repeat(100) + '.txt', Buffer.from('name boundary'));
assert(longName.fileName.length <= 180); assert(!/[\uD800-\uDBFF]$/.test(longName.fileName));
assert(!longName.fileName.includes('\uFFFD')); checks++;
assert(longName.fileName.endsWith('.txt'));
const htmlBytes = Buffer.from('<html><script>alert("file")</script></html>');
const html = await upload(owner, '../folder/测试.html', htmlBytes, 'text/html');
assert.equal(html.fileName, '测试.html');
const htmlMessage = await send(owner, group.id, html);
const htmlDownload = await fetch(base + htmlMessage.content);
assert.equal(htmlDownload.headers.get('content-type'), 'application/octet-stream');
assert.match(htmlDownload.headers.get('content-disposition'), /^attachment;/); checks++;
await encrypted(owner, '/api/messages/recall', 'recall', { messageId: message.id });
assert.equal((await fetch(base + message.content)).status, 404);
assert(!(await encrypted(peer, '/api/messages/media', 'media', { reference: received.mediaReference }, false)).response.ok); checks++;
const peerHtml = (await encrypted(peer, '/api/messages/history', 'history', { conversationId: group.id, count: 30 })).messages.find(item => item.id === htmlMessage.id);
await api(peer, `/api/conversations/${group.id}/leave`, {});
assert.equal((await fetch(base + peerHtml.content)).status, 404);
assert.equal((await fetch(base + htmlMessage.content)).status, 200); checks++;
const pngBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z+jEAAAAASUVORK5CYII=', 'base64');
const image = await upload(owner, 'legacy.png', pngBytes, 'image/png', false);
const imageMessage = await send(owner, group.id, image, 2);
const imageDownload = await fetch(base + imageMessage.content);
assert.equal(imageDownload.headers.get('content-type'), 'image/png');
assert.deepEqual(Buffer.from(await imageDownload.arrayBuffer()), pngBytes); checks++;

const chunkRoute = '/api/messages/upload/chunks';
const bigUpload = { uploadId: randomUUID(), fileName: '分片验收.bin', size: 100 * 1024 * 1024 + 65_537, asFile: true };
assert.equal((await api(null, chunkRoute, bigUpload, 'POST', false)).response.status, 401);
assert.equal((await api(owner, chunkRoute, { ...bigUpload, size: 0 }, 'POST', false)).response.status, 400);
assert.equal((await api(owner, chunkRoute, { ...bigUpload, fileName: 'image.png', asFile: false }, 'POST', false)).response.status, 400);
const started = (await api(owner, chunkRoute, bigUpload)).data;
const partSize = started.partSize;
assert.equal(partSize, 4 * 1024 * 1024);
const activeRoute = `${chunkRoute}/${bigUpload.uploadId}`;
const complete = actor => api(actor, `${activeRoute}/complete`, {}, 'POST', false);
assert.equal((await complete(owner)).response.status, 409);
assert.equal((await complete(outsider)).response.status, 404);
assert.equal((await api(owner, chunkRoute, { ...bigUpload, size: bigUpload.size + 1 }, 'POST', false)).response.status, 409);
checks++;

async function putPart(actor, number, buffer, expected = 200) {
    const response = await fetch(`${base}${activeRoute}/${number}`, { method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream', Authorization: `Bearer ${actor.token}` }, body: buffer });
    const value = await response.json();
    assert.equal(response.status, expected, `Part ${number}: ${value.message}`);
    return value.data;
}
const marker = randomBytes(32);
const sample = randomBytes(partSize);
marker.copy(sample, 8);
await putPart(owner, 1, sample, 409);
await putPart(owner, 0, sample.subarray(0, partSize - 1), 400);
await putPart(outsider, 0, sample, 404);
const checkpoint = await putPart(owner, 0, sample);
assert.equal(checkpoint.receivedBytes, partSize);
assert.deepEqual(await putPart(owner, 0, sample), checkpoint);
assert.deepEqual((await api(owner, chunkRoute, bigUpload)).data, checkpoint);
if (process.env.IM_TEST_MEDIA_ROOT) {
    const staging = path.join(process.env.IM_TEST_MEDIA_ROOT, 'chunk-uploads', owner.userId.replaceAll('-', ''), bigUpload.uploadId.replaceAll('-', ''));
    assert(!(await readFile(path.join(staging, 'data.enc'))).includes(marker), 'Incomplete parts must already be encrypted at rest');
    assert(!(await readFile(path.join(staging, 'state.enc'), 'utf8')).includes(bigUpload.fileName), 'The stored upload name is encrypted');
}
checks++;

const expectedDigest = createHash('sha256').update(sample);
for (let part = 1, sent = partSize; sent < bigUpload.size; part++) {
    sample.writeUInt32LE(part, 0);
    const block = sample.subarray(0, Math.min(partSize, bigUpload.size - sent));
    expectedDigest.update(block);
    sent += block.length;
    assert.equal((await putPart(owner, part, block)).receivedBytes, sent);
}
const finished = await complete(owner);
assert.equal(finished.response.status, 200);
const bigFile = open(owner, 'upload', finished.data);
assert.equal(bigFile.fileSize, bigUpload.size);
assert.equal(bigFile.sha256, expectedDigest.digest('hex'));
assert.equal(open(owner, 'upload', (await complete(owner)).data).fileId, bigFile.fileId);
const bigMessage = await send(owner, group.id, bigFile);
const bigDownload = await fetch(base + bigMessage.content);
assert.equal(bigDownload.status, 200);
assert.equal(Number(bigDownload.headers.get('content-length')), bigUpload.size);
const receivedDigest = createHash('sha256');
for await (const buffer of bigDownload.body) receivedDigest.update(buffer);
assert.equal(receivedDigest.digest('hex'), bigFile.sha256);
const bigRange = await fetch(base + bigMessage.content, { headers: { Range: `bytes=${partSize - 7}-${partSize + 10}` } });
assert.equal(bigRange.status, 206);
assert.equal((await bigRange.arrayBuffer()).byteLength, 18);
checks++;
console.log(`PASS: chunked upload/download of ${bigUpload.size} bytes, retry/resume checkpoint, owner isolation, range and full SHA-256 match.`);
console.log(`PASS: ${checks} attachment checks: encrypted bytes/range, filename/attachment headers, receiver history, ownership/membership boundaries, recall/leave invalidation, empty files, HTML download and existing image flow`);
