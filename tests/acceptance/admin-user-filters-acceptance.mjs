import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import { createWriteStream } from 'node:fs';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const require = createRequire(import.meta.url), signalR = require('../../frontend/chat/node_modules/@microsoft/signalr');
const work = await fs.mkdtemp(path.resolve('.dbg/admin-filters-'));
const socket = net.createServer(); await new Promise(done => socket.listen(0, '127.0.0.1', done));
const base = 'http://127.0.0.1:' + socket.address().port; await new Promise(done => socket.close(done));
const database = path.join(work, 'test.db'), password = randomBytes(24).toString('base64url');
const prefix = 'filterqa_' + randomBytes(5).toString('hex') + '_';
const env = { ...process.env, ASPNETCORE_ENVIRONMENT: 'Production', ASPNETCORE_URLS: base, DatabaseProvider: 'SQLite', Networking__InsecureHttpOrigin: base,
    ConnectionStrings__DefaultConnection: 'Data Source=' + database, ChatEncryption__MediaPath: path.join(work, 'media'),
    ChatEncryption__Key: randomBytes(32).toString('base64'), Jwt__Key: randomBytes(48).toString('base64') };
const connections = [];
let host, checks = 0;
async function start() {
    const log = createWriteStream(path.join(work, 'host.log'), { flags: 'a' });
    host = spawn('dotnet', [path.resolve('backend/IMApp/src/IMApp.HttpApi.Host/bin/Release/net8.0/IMApp.HttpApi.Host.dll')], { cwd: work, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    host.stdout.pipe(log, { end: false }); host.stderr.pipe(log, { end: false }); host.once('exit', () => log.end());
    for (let i = 0; i < 240; i++) {
        if (host.exitCode !== null) throw Error('Isolated API exited; see ' + work);
        try { if ((await fetch(base + '/api/auth/github/status')).ok) return; } catch {}
        await new Promise(done => setTimeout(done, 100));
    }
    throw Error('API did not start; see ' + work);
}
async function stop() {
    for (const connection of connections.splice(0)) await connection.stop().catch(() => {});
    if (host?.exitCode === null) { const ended = new Promise(done => host.once('exit', done)); host.kill(); await ended; }
}
async function api(actor, route, body, method = body ? 'POST' : 'GET', status = 200) {
    const response = await fetch(base + route, { method, headers: { 'Content-Type': 'application/json', ...(actor ? { Authorization: 'Bearer ' + actor.token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    assert.equal(response.status, status, method + ' ' + route + ': HTTP ' + response.status);
    if (status !== 200) return;
    const result = await response.json(); assert(result.success, result.message); return result.data;
}
async function actor(name) {
    const username = prefix + name;
    return { ...await api(null, '/api/auth/register', { username, password, nickname: '筛选验收 ' + name, clientType: 'pc' }), username, password };
}
async function connect(person) {
    const connection = new signalR.HubConnectionBuilder().withUrl(base + '/hubs/chat', { accessTokenFactory: () => person.token }).configureLogging(signalR.LogLevel.None).build();
    await connection.start(); connections.push(connection);
    await connection.invoke('LeaveConversation', '00000000-0000-0000-0000-000000000001');
    return connection;
}
function sql(action) { const db = new DatabaseSync(database); try { db.exec('PRAGMA busy_timeout=5000'); action(db); } finally { db.close(); } }
async function check(name, action) { await action(); checks++; console.log('PASS: ' + name); }
let admin;
const list = filters => api(admin, '/api/admin/users?' + new URLSearchParams({ keyword: prefix, ...filters }));
try {
    await start(); const manager = await actor('manager');
    const normals = []; for (let i = 0; i < 12; i++) normals.push(await actor('normal' + String(i).padStart(2, '0')));
    const temporary = await actor('temporary'), permanent = await actor('permanent'), expired = await actor('expired');
    const github = await actor('github'), gitee = await actor('gitee'), removed = await actor('removed');
    await stop();
    sql(db => {
        db.prepare('UPDATE Users SET GitHubUserId = ? WHERE Id = ?').run(940000001, github.userId.toUpperCase());
        db.prepare('UPDATE Users SET GiteeUserId = ? WHERE Id = ?').run(940000002, gitee.userId.toUpperCase());
        db.prepare('UPDATE Users SET SuspendedUntil = ? WHERE Id = ?').run(new Date(Date.now() - 60000).toISOString().replace('T', ' ').replace('Z', ''), expired.userId.toUpperCase());
        db.prepare('UPDATE Users SET IsDeleted = 1 WHERE Id = ?').run(removed.userId.toUpperCase());
    });
    env.Administration__UserIds = manager.userId; await start();
    admin = await api(null, '/api/admin/auth/login', { username: manager.username, password });
    await api(admin, '/api/admin/users/' + temporary.userId + '/suspension', { mode: 'temporary', hours: 1 }, 'PUT');
    await api(admin, '/api/admin/users/' + permanent.userId + '/suspension', { mode: 'permanent' }, 'PUT');
    await check('user filtering requires an administrator and validates every filter and paging bound', async () => {
        for (const requester of [null, manager]) await api(requester, '/api/admin/users?isOnline=true', undefined, 'GET', 401);
        for (const query of ['isOnline=maybe', 'accountStatus=unknown', 'registrationSource=unknown', 'pageSize=101', 'pageNumber=0']) await api(admin, '/api/admin/users?' + query, undefined, 'GET', 400);
    });
    await check('filters run before counting/paging, defaults remain ten and deleted accounts are excluded', async () => {
        const first = await list({}), second = await list({ pageNumber: 2 });
        assert.equal(first.pageSize, 10); assert.equal(first.items.length, 10); assert.equal(first.totalCount, 18); assert.equal(second.items.length, 8);
        const ids = [...first.items, ...second.items].map(row => row.id); assert.equal(new Set(ids).size, 18); assert(!ids.includes(removed.userId));
        const temp = await list({ accountStatus: 'temporary' }), perm = await list({ accountStatus: 'permanent' });
        assert.deepEqual(temp.items.map(row => row.id), [temporary.userId]); assert.equal(temp.totalCount, 1);
        assert.deepEqual(perm.items.map(row => row.id), [permanent.userId]); assert.equal(perm.totalCount, 1);
        const normal = await list({ accountStatus: 'normal', pageSize: 100 }); assert.equal(normal.totalCount, 16); assert(normal.items.some(row => row.id === expired.userId));
    });
    await check('registration sources combine with account state and keywords without exposing secrets', async () => {
        for (const [source, person] of [['github', github], ['gitee', gitee]]) {
            const page = await list({ registrationSource: source, accountStatus: 'normal' });
            assert.equal(page.totalCount, 1); assert.equal(page.items[0].id, person.userId); assert.equal(page.items[0].registrationSource, source);
            for (const key of Object.keys(page.items[0])) assert(!/password|salt|token|stamp/i.test(key));
        }
        assert.equal((await list({ registrationSource: 'password', accountStatus: 'normal' })).totalCount, 14);
        assert.equal((await list({ registrationSource: 'github', accountStatus: 'permanent' })).totalCount, 0);
        assert.equal((await list({ keyword: github.username, registrationSource: 'gitee' })).totalCount, 0);
    });
    const pc = await connect(normals[0]);
    const mobileSession = await api(null, '/api/auth/login', { username: normals[0].username, password, clientType: 'mobile' });
    const mobile = await connect(mobileSession); await connect(normals[1]);
    await check('online filtering uses live connections before pagination and combines PC/mobile sessions', async () => {
        const first = await list({ isOnline: true, accountStatus: 'normal', registrationSource: 'password', pageSize: 1 });
        const second = await list({ isOnline: true, accountStatus: 'normal', registrationSource: 'password', pageSize: 1, pageNumber: 2 });
        assert.equal(first.totalCount, 2); assert.equal(first.items.length, 1); assert.equal(second.items.length, 1); assert.notEqual(first.items[0].id, second.items[0].id);
        assert([...first.items, ...second.items].every(row => row.isOnline));
        const offline = await list({ isOnline: false, pageSize: 100 }); assert.equal(offline.totalCount, 16); assert(offline.items.every(row => !row.isOnline));
        await pc.stop(); assert.equal((await list({ isOnline: true })).totalCount, 2);
        await mobile.stop();
        for (let i = 0; i < 40 && (await list({ isOnline: true })).totalCount !== 1; i++) await new Promise(done => setTimeout(done, 25));
        assert.equal((await list({ isOnline: true })).totalCount, 1);
    });
    await stop(); await start(); admin = await api(null, '/api/admin/auth/login', { username: manager.username, password });
    await check('restart drops stale online flags while source and suspension filters persist', async () => {
        assert.equal((await list({ isOnline: true })).totalCount, 0); assert.equal((await list({ isOnline: false })).totalCount, 18);
        assert.equal((await list({ accountStatus: 'permanent' })).items[0].id, permanent.userId);
        assert.equal((await list({ registrationSource: 'gitee' })).items[0].id, gitee.userId);
    });
    if (process.argv.includes('--ui')) await require('../../desktop/tests/admin-filters-smoke.cjs')({ base, manager, password, prefix, api, work, connect, normal: normals[0] });
    console.log('PASS: ' + checks + ' isolated administrator filtering scenarios; evidence ' + work);
} catch (error) { console.error(error.stack || error.message); process.exitCode = 1; }
finally { await stop(); }
