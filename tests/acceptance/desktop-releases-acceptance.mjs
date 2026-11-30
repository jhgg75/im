import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, createHash, verify, constants } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'node:net';
import { gzipSync } from 'node:zlib';

const directory = await mkdtemp(resolve('.dbg/releases-acceptance-'));
const socket = createServer(); await new Promise(done => socket.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${socket.address().port}`; await new Promise(done => socket.close(done));
const env = { ...process.env, ASPNETCORE_ENVIRONMENT: 'Production', ASPNETCORE_URLS: base, DatabaseProvider: 'SQLite',
    ConnectionStrings__DefaultConnection: `Data Source=${directory}/test.db`, ChatEncryption__Key: randomBytes(32).toString('base64'), Jwt__Key: randomBytes(48).toString('base64'),
    ChatEncryption__MediaPath: `${directory}/media`, DesktopUpdates__StoragePath: `${directory}/updates`, Networking__InsecureHttpOrigin: base };
let host, checks = 0, hostLog = '';
async function stop() { if (host && host.exitCode === null) { const done = new Promise(resolve => host.once('exit', resolve)); host.kill(); await done; } }
async function start(legacy = false) {
    hostLog = '';
    host = spawn('dotnet', [resolve(legacy ? '.dbg/desktop-1.0.7-build/IMApp.HttpApi.Host.dll' : process.env.IM_TEST_HOST_DLL || '.dbg/desktop-1.0.11-build/IMApp.HttpApi.Host.dll')], { cwd: directory, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const collect = bytes => { hostLog = (hostLog + bytes.toString()).slice(-30000); };
    host.stdout.on('data', collect); host.stderr.on('data', collect);
    for (let i = 0; i < 120; i++) {
        if (host.exitCode !== null) throw Error('Isolated acceptance host exited');
        try { await fetch(base, { signal: AbortSignal.timeout(300) }); return; } catch { await new Promise(done => setTimeout(done, 250)); }
    }
    throw Error('Isolated acceptance host did not start');
}
async function api(route, body, token, method = body ? 'POST' : 'GET', expected = 200) {
    const response = await fetch(base + route, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const result = await response.json().catch(() => null);
    assert.equal(response.status, expected, `${method} ${route}: ${result?.message || response.status}`); checks++;
    if (expected === 200) assert(result?.success);
    return result?.data;
}
const password = randomBytes(18).toString('base64url'), username = 'release_' + randomBytes(6).toString('hex');
const installer = Buffer.concat([Buffer.from('MZ'), randomBytes(130000)]);
const blockmap = gzipSync(JSON.stringify({ version: '2', files: [{ name: 'file', offset: 0, checksums: ['fixture'], sizes: [installer.length] }] }));
async function upload(release, kind, bytes, token, expected = 200, fileName) {
    const form = new FormData(); form.append('file', new Blob([bytes]), fileName || release.installerName + (kind === 'blockmap' ? '.blockmap' : ''));
    const response = await fetch(`${base}/api/admin/desktop-releases/${release.id}/artifacts/${kind}`, { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: form });
    const value = await response.json(); assert.equal(response.status, expected, value.message); checks++; return value.data;
}
try {
    await start(true);
    const user = await api('/api/auth/register', { username, password, nickname: '版本发布验收', clientType: 'pc' });
    const outsider = await api('/api/auth/register', { username: username + '_other', password, clientType: 'pc' });
    await stop(); env.Administration__UserIds = user.userId; await start();
    const admin = await api('/api/admin/auth/login', { username, password });
    await api('/api/admin/desktop-releases', undefined, undefined, 'GET', 401);
    await api('/api/admin/desktop-releases', undefined, outsider.token, 'GET', 401);
    await api('/api/admin/auth/login', { username: username + '_other', password }, undefined, 'POST', 401);
    await api('/api/admin/desktop-releases', { version: '1.2', notes: '无效' }, admin.token, 'POST', 400);
    await api('/api/admin/desktop-releases', { version: '1.0.9', notes: ' ' }, admin.token, 'POST', 400);
    assert.equal(await api('/api/desktop-updates/windows-x64/latest'), null);
    const publicKey = await api('/api/desktop-updates/windows-x64/public-key');
    const release = await api('/api/admin/desktop-releases', { version: '1.0.9', notes: '版本说明\n中文和引号 " 保持原样' }, admin.token);
    await api('/api/admin/desktop-releases', { version: '1.0.9', notes: '重复' }, admin.token, 'POST', 409);
    await api(`/api/admin/desktop-releases/${release.id}/publish`, {}, admin.token, 'POST', 400);
    await upload(release, 'installer', Buffer.alloc(0), admin.token, 400);
    await upload(release, 'installer', installer, admin.token, 400, '../wrong.exe');
    await upload(release, 'installer', Buffer.from('not an exe'), admin.token, 400);
    await upload(release, 'blockmap', Buffer.from('not gzip'), admin.token, 400);
    await upload(release, 'blockmap', Buffer.alloc(8 * 1024 * 1024 + 1), admin.token, 400);
    await upload(release, 'installer', installer, admin.token); await upload(release, 'blockmap', blockmap, admin.token);
    const draftDownload = await fetch(base + `/api/desktop-updates/windows-x64/releases/${release.id}/${release.installerName}`); assert.equal(draftDownload.status, 404); checks++;
    await api(`/api/admin/desktop-releases/${release.id}/publish`, {}, admin.token);
    const signed = await api('/api/desktop-updates/windows-x64/latest');
    const payload = Buffer.from(signed.payload, 'base64');
    assert(verify('sha256', payload, { key: publicKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }, Buffer.from(signed.signature, 'base64'))); checks++;
    const manifest = JSON.parse(payload); assert.equal(manifest.sha512, createHash('sha512').update(installer).digest('base64')); assert.equal(manifest.version, '1.0.9');
    const download = await fetch(base + manifest.feedPath + manifest.path); assert.equal(download.status, 200); assert.match(download.headers.get('content-disposition'), /^attachment;/); assert.deepEqual(Buffer.from(await download.arrayBuffer()), installer); checks++;
    const partial = await fetch(base + manifest.feedPath + manifest.path, { headers: { Range: 'bytes=2-100' } }); assert.equal(partial.status, 206); assert.deepEqual(Buffer.from(await partial.arrayBuffer()), installer.subarray(2, 101)); checks++;
    const feed = await (await fetch(base + manifest.feedPath + 'latest.yml')).json(); assert.equal(feed.files[0].sha512, manifest.sha512); assert.equal(feed.releaseNotes, release.notes); checks++;
    await upload(release, 'installer', installer, admin.token, 400);
    const next = await api('/api/admin/desktop-releases', { version: '1.0.10', notes: '数字版本排序' }, admin.token);
    await upload(next, 'installer', installer, admin.token); await upload(next, 'blockmap', blockmap, admin.token);
    await api(`/api/admin/desktop-releases/${next.id}/publish`, {}, admin.token);
    const nextManifest = JSON.parse(Buffer.from((await api('/api/desktop-updates/windows-x64/latest')).payload, 'base64'));
    assert.equal(nextManifest.version, '1.0.10');
    assert.equal((await fetch(base + nextManifest.feedPath + release.installerName + '.blockmap')).status, 200); checks++;
    const old = await api('/api/admin/desktop-releases', { version: '1.0.2', notes: '禁止降低发布版本' }, admin.token);
    await upload(old, 'installer', installer, admin.token); await upload(old, 'blockmap', blockmap, admin.token);
    await api(`/api/admin/desktop-releases/${old.id}/publish`, {}, admin.token, 'POST', 400);
    const listing = await api('/api/admin/desktop-releases?pageNumber=1&pageSize=1', undefined, admin.token); assert.equal(listing.totalCount, 3); assert.equal(listing.items[0].version, '1.0.10'); assert.equal(listing.items.length, 1);
    await api(`/api/admin/desktop-releases/${next.id}/withdraw`, {}, admin.token);
    const withdrawn = await fetch(base + nextManifest.feedPath + nextManifest.path); assert.equal(withdrawn.status, 404); checks++;
    assert.equal(JSON.parse(Buffer.from((await api('/api/desktop-updates/windows-x64/latest')).payload, 'base64')).version, '1.0.9');
    await stop(); await start(); assert.equal(await api('/api/desktop-updates/windows-x64/public-key'), publicKey); checks++;
    const stillAdmin = await api('/api/admin/auth/login', { username, password });
    assert.equal((await api('/api/admin/desktop-releases', undefined, stillAdmin.token)).totalCount, 3);
    if (process.env.IM_RELEASE_UI_SCRIPT) {
        const child = spawn(process.execPath, [process.env.IM_RELEASE_UI_SCRIPT], { cwd: resolve('.'), env: { ...process.env, IM_TEST_API_URL: base, IM_TEST_ADMIN_USERNAME: username, IM_TEST_ADMIN_PASSWORD: password }, windowsHide: true, stdio: 'inherit' });
        assert.equal(await new Promise(done => child.once('exit', done)), 0, 'Admin interface acceptance');
    }
    console.log(`PASS: ${checks} release API checks including authorization, real legacy database upgrade, signing, artifact integrity/range, immutability, numeric versions, withdrawal, differential blockmap compatibility and durable key/release data`);
} catch (error) {
    console.error(hostLog.split('\n').filter(line => /Exception|^\s+at |Unhandled API/.test(line)).slice(-24).join('\n'));
    throw error;
} finally { await stop(); }
