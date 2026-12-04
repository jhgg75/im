import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createServer } from 'node:net';
import { DatabaseSync } from 'node:sqlite';

const work = await mkdtemp(resolve('.dbg/profile-location-'));
const reservation = createServer(); await new Promise(done => reservation.listen(0, '127.0.0.1', done));
const base = 'http://127.0.0.1:' + reservation.address().port; await new Promise(done => reservation.close(done));
const database = join(work, 'test.db');
const env = { ...process.env, ASPNETCORE_ENVIRONMENT: 'Production', ASPNETCORE_URLS: base, DatabaseProvider: 'SQLite',
    ConnectionStrings__DefaultConnection: 'Data Source=' + database, ChatEncryption__MediaPath: join(work, 'media'),
    ChatEncryption__Key: randomBytes(32).toString('base64'), Jwt__Key: randomBytes(48).toString('base64'), Networking__InsecureHttpOrigin: base };
let host;
async function start(dll) {
    host = spawn('dotnet', [resolve(dll)], { cwd: work, env, windowsHide: true, stdio: 'ignore' });
    for (let attempt = 0; attempt < 160; attempt++) {
        if (host.exitCode !== null) throw Error('Isolated API exited');
        try { await fetch(base, { signal: AbortSignal.timeout(300) }); return; } catch { await new Promise(done => setTimeout(done, 150)); }
    }
    throw Error('Isolated API did not start');
}
async function stop() {
    if (host?.exitCode === null) { const ended = new Promise(done => host.once('exit', done)); host.kill(); await ended; }
}
async function api(actor, route, body, method = body ? 'POST' : 'GET', expected = 200) {
    const response = await fetch(base + route, { method, headers: { 'Content-Type': 'application/json', ...(actor ? { Authorization: 'Bearer ' + actor.token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    assert.equal(response.status, expected, route);
    if (expected !== 200) return null;
    const result = await response.json(); assert(result.success, result.message); return result.data;
}
const password = randomBytes(24).toString('base64url');
const username = 'loc_' + randomBytes(9).toString('hex');
const checks = [];
async function check(label, action) { await action(); checks.push(label); console.log('PASS: ' + label); }
try {
    assert(process.env.IM_TEST_LEGACY_API_DLL && process.env.IM_TEST_API_DLL);
    await start(process.env.IM_TEST_LEGACY_API_DLL);
    const actor = await api(null, '/api/auth/register', { username, password, nickname: '迁移前资料', clientType: 'pc' });
    await stop();
    let db = new DatabaseSync(database);
    assert(!db.prepare('PRAGMA table_info(Users)').all().some(column => column.name === 'Country')); db.close();
    await start(process.env.IM_TEST_API_DLL);
    await check('additive upgrade keeps the existing account/session and defaults location to empty', async () => {
        const profile = await api(actor, '/api/users/me'); assert.equal(profile.nickname, '迁移前资料'); assert.equal(profile.country, null); assert.equal(profile.region, null);
        db = new DatabaseSync(database); const columns = db.prepare('PRAGMA table_info(Users)').all(); db.close();
        assert(columns.some(column => column.name === 'Country')); assert(columns.some(column => column.name === 'Region'));
    });
    await check('country/region are trimmed and returned in own profile and finite profile card', async () => {
        const profile = await api(actor, '/api/users/me', { country: '  中国  ', region: '  浙江 杭州  ' }, 'PUT');
        assert.equal(profile.country, '中国'); assert.equal(profile.region, '浙江 杭州');
        const card = await api(actor, '/api/users/' + actor.userId + '/profile-card');
        assert.equal(card.country, profile.country); assert.equal(card.region, profile.region);
        for (const privateField of ['email', 'phoneNumber', 'passwordHash', 'salt', 'token']) assert(!Object.hasOwn(card, privateField));
    });
    await check('old clients and avatar-only updates preserve existing location', async () => {
        await api(actor, '/api/users/me', { nickname: '新昵称' }, 'PUT');
        await api(actor, '/api/users/me', { avatar: '', country: null, region: null }, 'PUT');
        const profile = await api(actor, '/api/users/me'); assert.equal(profile.country, '中国'); assert.equal(profile.region, '浙江 杭州');
    });
    await check('server enforces field bounds and control-character rules without partial profile changes', async () => {
        for (const body of [{ country: '国'.repeat(65) }, { region: '区'.repeat(101) }, { country: '中国\n地区' }, { region: '杭州\u0000' }]) {
            await api(actor, '/api/users/me', { nickname: '不应被保存', ...body }, 'PUT', 400);
            const profile = await api(actor, '/api/users/me'); assert.equal(profile.nickname, '新昵称'); assert.equal(profile.country, '中国'); assert.equal(profile.region, '浙江 杭州');
        }
        await api(actor, '/api/users/me', { country: '国'.repeat(64), region: '区'.repeat(100) }, 'PUT');
        await api(actor, '/api/users/me', { country: '中国', region: '浙江 杭州' }, 'PUT');
    });
    const friend = await api(null, '/api/auth/register', { username: 'peer_' + randomBytes(9).toString('hex'), password, clientType: 'pc' });
    await check('location access follows the existing friend/block boundary', async () => {
        await api(friend, '/api/users/' + actor.userId + '/profile-card', null, 'GET', 403);
        const request = await api(actor, '/api/friend-requests', { receiverId: friend.userId });
        await api(friend, '/api/friend-requests/accept', { requestId: request.id });
        assert.equal((await api(friend, '/api/users/' + actor.userId + '/profile-card')).region, '浙江 杭州');
        const contact = (await api(friend, '/api/contacts')).find(item => item.contactUserId === actor.userId);
        await api(friend, '/api/contacts/' + contact.id + '/block', {}, 'POST');
        await api(friend, '/api/users/' + actor.userId + '/profile-card', null, 'GET', 403);
    });
    await check('only the authenticated account changes and anonymous writes are rejected', async () => {
        await api(null, '/api/users/me', { country: '篡改' }, 'PUT', 401);
        await api(friend, '/api/users/me', { userId: actor.userId, country: '日本', region: '东京' }, 'PUT');
        assert.equal((await api(actor, '/api/users/me')).country, '中国');
    });
    await stop(); await start(process.env.IM_TEST_API_DLL);
    await check('location survives API restart and compatibility migration is idempotent', async () => {
        const profile = await api(actor, '/api/users/me'); assert.equal(profile.country, '中国'); assert.equal(profile.region, '浙江 杭州');
    });
    await check('explicit empty strings clear optional country/region', async () => {
        await api(actor, '/api/users/me', { country: '', region: '  ' }, 'PUT');
        const profile = await api(actor, '/api/users/me'); assert.equal(profile.country, null); assert.equal(profile.region, null);
    });
    console.log('PASS: ' + checks.length + ' isolated profile location integration checks');
} finally { await stop(); }
