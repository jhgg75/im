import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'node:net';
import { createRequire } from 'node:module';
const requireChat = createRequire(new URL('../../frontend/chat/package.json', import.meta.url));
const { HubConnectionBuilder, LogLevel } = requireChat('@microsoft/signalr');

let child;
let base = process.env.IM_TEST_API_URL;
const checks = [];
const password = randomBytes(18).toString('base64url');
const username = () => `valid_${randomBytes(6).toString('hex')}`;
async function request(path, body, token, method = 'POST') {
    const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000) });
    return { status: response.status, value: await response.json() };
}
async function register(changes = {}) {
    return request('/api/auth/register', { username: username(), password, nickname: '注册规则验收', clientType: 'pc', ...changes });
}
async function check(name, action) { await action(); checks.push(name); }
try {
    if (!base) {
        await mkdir('.dbg', { recursive: true });
        const cwd = await mkdtemp(resolve('.dbg/registration-api-'));
        const reservation = createServer();
        await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve));
        base = `http://127.0.0.1:${reservation.address().port}`;
        await new Promise(resolve => reservation.close(resolve));
        const env = { ...process.env, ASPNETCORE_ENVIRONMENT: 'Production', ASPNETCORE_URLS: base,
            DatabaseProvider: 'SQLite', ConnectionStrings__DefaultConnection: `Data Source=${cwd}/test.db`,
            ChatEncryption__Key: randomBytes(32).toString('base64'), Jwt__Key: randomBytes(48).toString('base64'),
            ChatEncryption__MediaPath: `${cwd}/media`, Networking__InsecureHttpOrigin: base };
        let diagnostics = '';
        child = spawn('dotnet', [resolve('.dbg/desktop-1.0.1-build/IMApp.HttpApi.Host.dll')], { cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
        const capture = chunk => { diagnostics = (diagnostics + chunk.toString()).slice(-7000); };
        child.stdout.on('data', capture); child.stderr.on('data', capture);
        for (let attempt = 0; attempt < 120; attempt++) {
            if (child.exitCode !== null) throw new Error('Validation API failed to start: ' + diagnostics);
            try { await fetch(base, { signal: AbortSignal.timeout(500) }); break; }
            catch { await new Promise(resolve => setTimeout(resolve, 250)); }
        }
    }
    await check('username minimum and maximum', async () => {
        for (const username of ['', 'ab', 'a'.repeat(33)]) assert.equal((await register({ username })).status, 400);
    });
    await check('password minimum and maximum', async () => {
        for (const password of ['', '12345', 'a'.repeat(65)]) assert.equal((await register({ password })).status, 400);
    });
    await check('invalid email formats cannot bypass the UI', async () => {
        for (const email of ['abc', 'a@', '@example.com', 'a@localhost', 'a..b@example.com', 'a b@example.com', 'a@-host.com', 'a@example..com', 'a@host.c', 'x'.repeat(100) + '@example.com']) {
            assert.equal((await register({ email })).status, 400, email);
        }
    });
    let actor;
    await check('valid email and common plus tags', async () => {
        const result = await register({ email: 'valid+tag@example.com' });
        assert.equal(result.status, 200);
        actor = result.value.data;
        assert(actor.token);
    });
    await check('email remains optional', async () => {
        for (const email of [null, '', '   ']) assert.equal((await register({ email })).status, 200);
    });
    await check('profile update rejects invalid email atomically', async () => {
        const before = await request('/api/users/me', undefined, actor.token, 'GET');
        assert.equal((await request('/api/users/me', { nickname: '不应保存', email: 'bad-email' }, actor.token, 'PUT')).status, 400);
        const after = await request('/api/users/me', undefined, actor.token, 'GET');
        assert.equal(after.value.data.nickname, before.value.data.nickname);
        assert.equal(after.value.data.email, 'valid+tag@example.com');
    });
    await check('new inbound friend requests are distinguished from status updates', async () => {
        const sender = (await register()).value.data;
        const connection = new HubConnectionBuilder().withUrl(`${base}/hubs/chat`, { accessTokenFactory: () => actor.token }).configureLogging(LogLevel.None).build();
        const events = [];
        connection.on('FriendRequestChanged', payload => events.push(payload));
        try {
            await connection.start();
            const sent = await request('/api/friend-requests', { receiverId: actor.userId, message: '好友提醒验收' }, sender.token);
            assert.equal(sent.status, 200);
            for (let i = 0; i < 40 && !events.some(e => e.isNewRequest); i++) await new Promise(resolve => setTimeout(resolve, 50));
            assert(events.some(e => e.isNewRequest === true && e.pendingReceivedCount === 1));
            assert.equal((await request('/api/friend-requests/reject', { requestId: sent.value.data.id }, actor.token)).status, 200);
            for (let i = 0; i < 40 && !events.some(e => e.isNewRequest === false); i++) await new Promise(resolve => setTimeout(resolve, 50));
            assert(events.some(e => e.isNewRequest === false && e.pendingReceivedCount === 0));
        } finally { await connection.stop(); }
    });
    console.log(`PASS: ${checks.length} registration validation groups, including API bypasses and atomic profile failure`);
} finally {
    if (child && child.exitCode === null) {
        const exit = new Promise(resolve => child.once('exit', resolve)); child.kill(); await exit;
    }
}
