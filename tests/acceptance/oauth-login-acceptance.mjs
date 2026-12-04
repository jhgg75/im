import assert from 'node:assert/strict';
import http, { createServer } from 'node:http';
import { connect } from 'node:net';
import { spawn } from 'node:child_process';
import { randomBytes, createHash } from 'node:crypto';
import { mkdtemp, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// Entirely isolated API/database and local GitHub simulator. No real provider credentials.
const providerName = process.env.IM_TEST_OAUTH_PROVIDER || 'github';
assert(['github','gitee'].includes(providerName));
const identityColumn = providerName === 'github' ? 'GitHubUserId' : 'GiteeUserId';
const work = await mkdtemp(path.resolve('.dbg/github-oauth-'));
const password = randomBytes(24).toString('base64url');
const codes = new Map();
let nextProfile, exchanges = 0, running;
const provider = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://local');
    res.setHeader('Content-Type', 'application/json');
    if (['/login/oauth/authorize','/oauth/authorize'].includes(url.pathname)) {
        const github = url.pathname.startsWith('/login/');
        if(github){assert.equal(url.searchParams.get('code_challenge_method'),'S256');assert.equal(url.searchParams.get('code_challenge')?.length,43);assert.equal(url.searchParams.get('scope'),null);}else{assert.equal(url.searchParams.get('scope'),'user_info');assert.equal(url.searchParams.get('response_type'),'code');assert.equal(url.searchParams.get('code_challenge'),null);}
        const code = randomBytes(24).toString('hex');
        codes.set(code, { challenge: url.searchParams.get('code_challenge'), profile: nextProfile });
        const callback = new URL(url.searchParams.get('redirect_uri'));
        callback.searchParams.set('code', code); callback.searchParams.set('state', url.searchParams.get('state'));
        res.writeHead(302, { Location: callback.href }); res.end(); return;
    }
    if (['/login/oauth/access_token','/oauth/token'].includes(url.pathname)) {
        const github = url.pathname.startsWith('/login/');
        exchanges++;
        let body = ''; for await (const chunk of req) body += chunk;
        const form = new URLSearchParams(body), code = codes.get(form.get('code'));
        codes.delete(form.get('code'));
        if (!code || form.get('client_secret') !== password || (github && code.challenge !== createHash('sha256').update(form.get('code_verifier') || '').digest('base64url')) || form.get('grant_type') !== 'authorization_code') {
            res.end(JSON.stringify({ error: 'bad_verification_code' })); return;
        }
        if (code.profile.tokenFailure === 'disconnect') { req.socket.destroy(); return; }
        if (code.profile.tokenFailure === 'invalid-json') { res.end('<untrusted provider body>'); return; }
        const token = randomBytes(20).toString('hex'); codes.set(token, code);
        res.end(JSON.stringify({ access_token: token })); return;
    }
    if (['/user','/api/v5/user'].includes(url.pathname)) {
        const token = req.headers.authorization?.slice(7), record = codes.get(token);
        codes.delete(token);
        if (!record) { res.writeHead(401); res.end('{}'); return; }
        res.end(JSON.stringify(record.profile)); return;
    }
    res.writeHead(404); res.end('{}');
});
await new Promise(done => provider.listen(0, '127.0.0.1', done));
const providerUrl = 'http://127.0.0.1:' + provider.address().port;
const reservation = createServer(); await new Promise(done => reservation.listen(0, '127.0.0.1', done));
const base = 'http://127.0.0.1:' + reservation.address().port; await new Promise(done => reservation.close(done));
const apiReservation = createServer(); await new Promise(done => apiReservation.listen(0, '127.0.0.1', done));
const apiBase = 'http://127.0.0.1:' + apiReservation.address().port; await new Promise(done => apiReservation.close(done));
const proxy = createServer(async (req, res) => {
    if (/^\/(api|uploads|hubs)\//.test(req.url)) {
        const remote = http.request(new URL(req.url, apiBase), { method: req.method, headers: req.headers }, response => { res.writeHead(response.statusCode, response.headers); response.pipe(res); });
        remote.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); }); req.pipe(remote); return;
    }
    try {
        const root = path.resolve('frontend/chat/dist/build/h5'), file = path.resolve(root, decodeURIComponent(new URL(req.url, base).pathname).slice(1) || 'index.html');
        if (!file.startsWith(root + path.sep)) throw Error('path');
        let bytes = await readFile(file);
        if (file.endsWith(path.sep + 'runtime-config.js')) bytes = Buffer.from('window.__IMAPP_CONFIG__={baseUrl:"",allowInsecureHttp:true};');
        res.writeHead(200, { 'Content-Type': ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' })[path.extname(file)] || 'application/octet-stream' }); res.end(bytes);
    } catch { res.writeHead(404); res.end(); }
});
proxy.on('upgrade', (req, socket, head) => {
    const remote = connect(new URL(apiBase).port, '127.0.0.1', () => {
        remote.write(req.method + ' ' + req.url + ' HTTP/1.1\r\n' + Object.entries(req.headers).map(([k, v]) => k + ': ' + v).join('\r\n') + '\r\n\r\n'); remote.write(head); socket.pipe(remote).pipe(socket);
    }); remote.on('error', () => socket.destroy()); socket.on('error', () => remote.destroy());
});
await new Promise(done => proxy.listen(new URL(base).port, '127.0.0.1', done));
const env = { ...process.env, ASPNETCORE_ENVIRONMENT: 'Testing', ASPNETCORE_URLS: apiBase, DatabaseProvider: 'SQLite',
    ConnectionStrings__DefaultConnection: 'Data Source=' + path.join(work, 'im.db'), ChatEncryption__MediaPath: path.join(work, 'media'),
    ChatEncryption__Key: randomBytes(32).toString('base64'), Jwt__Key: randomBytes(48).toString('base64'),
    Networking__InsecureHttpOrigin: base, OAuth__GitHub__ClientId: 'isolated-client', OAuth__GitHub__ClientSecret: password,
    OAuth__GitHub__CallbackUrl: base + '/api/auth/github/callback', OAuth__GitHub__TestProviderUrl: providerUrl,
    OAuth__Gitee__ClientId:'isolated-gitee',OAuth__Gitee__ClientSecret:password,OAuth__Gitee__CallbackUrl:base+'/api/auth/gitee/callback',OAuth__Gitee__TestProviderUrl:providerUrl };
const checks = [];
async function check(name, action) { await action(); checks.push(name); console.log('PASS: ' + name); }
async function start(dll) {
    running = spawn('dotnet', [path.resolve(dll)], { cwd: work, env, windowsHide: true, stdio: 'ignore' });
    for (let attempt = 0; attempt < 160; attempt++) {
        if (running.exitCode !== null) throw Error('Isolated host exited: ' + running.exitCode);
        try { await fetch(apiBase, { signal: AbortSignal.timeout(300) }); return; } catch { await new Promise(done => setTimeout(done, 150)); }
    }
    throw Error('Isolated host failed to start');
}
async function stop() {
    if (running?.exitCode === null) { const ended = new Promise(done => running.once('exit', done)); running.kill(); await ended; }
}
async function request(route, body, actor) {
    return fetch(base + route, { method: body ? 'POST' : 'GET', headers: { ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(actor ? { Authorization: 'Bearer ' + actor.token } : {}) }, body: body ? JSON.stringify(body) : undefined });
}
async function api(route, body, actor) {
    const response = await request(route, body, actor), result = await response.json();
    assert(response.ok && result.success, route + ': ' + (result.message || response.status)); return result.data;
}
const claim = actor => JSON.parse(Buffer.from(actor.token.split('.')[1], 'base64url'));
const poll = flow => api(`/api/auth/${flow.provider}/poll`, { ticket: flow.ticket, secret: flow.secret });
const begin = (platform, provider = providerName) => api(`/api/auth/${provider}/start`, { clientType: platform });
const profile = (id = 9021001, nickname = 'GitHub 验收') => ({ id, login: 'existing_github_name', name: nickname, avatar_url: 'https://avatars.githubusercontent.com/u/' + id });
async function authorize(flow, user = profile()) {
    const redirect = await fetch(flow.authorizationUrl, { redirect: 'manual' });
    assert.equal(redirect.status, 302); assert.match(redirect.headers.get('cache-control'), /no-store/);
    const cookie = redirect.headers.get('set-cookie').split(';')[0];
    assert.match(redirect.headers.get('set-cookie'), /httponly/i); assert.match(redirect.headers.get('set-cookie'), /samesite=lax/i);
    nextProfile = user;
    const providerResponse = await fetch(redirect.headers.get('location'), { redirect: 'manual' });
    return { callback: providerResponse.headers.get('location'), cookie };
}
async function finish(flow, user = profile()) {
    const { callback, cookie } = await authorize(flow, user);
    const response = await fetch(callback, { headers: { Cookie: cookie } });
    const html = await response.text(); assert(!html.includes(flow.secret)); assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    return { response, html, callback, cookie };
}
let existing;
try {
    const legacy = process.env.IM_TEST_LEGACY_API_DLL;
    if (legacy) {
        await start(legacy);
        existing = await api('/api/auth/register', { username: 'existing_github_name', password, clientType: 'mobile' });
        await stop();
    }
    await start(process.env.IM_TEST_API_DLL || '.dbg/github-api-check/IMApp.HttpApi.Host.dll');
    if (!existing) existing = await api('/api/auth/register', { username: 'existing_github_name', password, clientType: 'mobile' });
    await check('additive OAuth schema upgrade preserves existing accounts and sessions', async () => {
        assert.equal((await request('/api/users/me', null, existing)).status, 200);
        const db = new DatabaseSync(path.join(work, 'im.db'));
        assert(db.prepare('PRAGMA table_info(Users)').all().some(row => row.name === identityColumn));
        db.close();
    });
    await check('provider status is public but exposes no client secret', async () => {
        const response = await request(`/api/auth/${providerName}/status`); const text = await response.text();
        assert.equal(response.status, 200); assert.equal(JSON.parse(text).data.enabled, true); assert(!text.includes(password));
    });
    await check('invalid client type cannot start authorization', async () => assert.equal((await request(`/api/auth/${providerName}/start`, { clientType: 'extra' })).status, 400));
    await check('invalid or mobile desktop-return targets cannot start authorization', async () => {
        assert.equal((await request(`/api/auth/${providerName}/start`, { clientType: 'pc', returnTarget: 'imapp://evil' })).status, 400);
        assert.equal((await request(`/api/auth/${providerName}/start`, { clientType: 'mobile', returnTarget: 'desktop' })).status, 400);
    });
    await check('callback return follows the initiating surface and contains no login secrets', async () => {
        const web = await begin('pc'); const result = await finish(web, profile(9021050));
        assert.match(result.html, /href="\/#\/pages\/login\/login"/); assert(!result.html.includes('imapp://'));
        const desktop = await api(`/api/auth/${providerName}/start`, { clientType: 'pc', returnTarget: 'desktop' });
        const completed = await finish(desktop, profile(9021051));
        assert.match(completed.html, new RegExp('imapp://oauth/complete\\?provider=' + providerName + '&amp;ticket=' + desktop.ticket));
        assert(!completed.html.includes(desktop.secret)); assert(!completed.html.includes('access_token'));
        assert.equal((await poll(desktop)).status, 'completed');
    });
    const first = await begin('pc');
    await check('provider-mixed tickets cannot be polled, cancelled or exchanged', async () => {
        const other = providerName === 'github' ? 'gitee' : 'github';
        const payload = { ticket: first.ticket, secret: first.secret };
        assert.equal((await request('/api/auth/' + other + '/poll', payload)).status, 403);
        assert.equal((await request('/api/auth/' + other + '/cancel', payload)).status, 403);
        assert.equal((await poll(first)).status, 'pending');
    });
    await check('handoff requires a separate high entropy secret', async () => {
        assert.equal(first.ticket.length, 43); assert.equal(first.secret.length, 43); assert.notEqual(first.ticket, first.secret);
        assert.equal((await request(`/api/auth/${providerName}/poll`, { ticket: first.ticket, secret: first.ticket })).status, 403);
        assert.equal((await poll(first)).status, 'pending');
    });
    await check('forged state and missing browser correlation never exchange a provider code', async () => {
        const before = exchanges;
        await fetch(base + `/api/auth/${providerName}/callback?state=` + first.ticket + '&code=forged');
        assert.equal(exchanges, before); assert.equal((await poll(first)).status, 'pending');
    });
    let firstResult, pc;
    await check(providerName + ' authorization uses the provider protocol and creates one IM account', async () => {
        firstResult = await finish(first); assert.match(firstResult.html, /授权完成/);
        const result = await poll(first); assert.equal(result.status, 'completed'); pc = result.login;
        assert.notEqual(pc.userId, existing.userId); assert.equal(pc.nickname, 'GitHub 验收'); assert.equal(claim(pc).im_client_type, 'pc');
        assert.equal((await request('/api/users/me', null, pc)).status, 200);
    });
    await check('authorization and session results are single use', async () => {
        assert.equal((await request(`/api/auth/${providerName}/poll`, { ticket: first.ticket, secret: first.secret })).status, 403);
        const count = exchanges;
        const repeated = await fetch(firstResult.callback);
        assert.match(await repeated.text(), /授权完成/); assert.equal(exchanges, count);
    });
    await check('same numeric ID or nickname from another provider cannot claim an existing account', async () => {
        const other = await begin('pc', providerName === 'github' ? 'gitee' : 'github');
        await finish(other); const result = await poll(other);
        assert.equal(result.status, 'completed'); assert.notEqual(result.login.userId, pc.userId);
        assert.equal((await request('/api/users/me', null, pc)).status, 200);
    });
    let mobile;
    await check('returning provider identity logs into the same account and PC/mobile coexist', async () => {
        const flow = await begin('mobile'); await finish(flow, profile(9021001, 'Provider new name')); mobile = (await poll(flow)).login;
        assert.equal(mobile.userId, pc.userId); assert.equal(mobile.nickname, pc.nickname);
        assert.equal((await request('/api/users/me', null, pc)).status, 200); assert.equal((await request('/api/users/me', null, mobile)).status, 200);
    });
    await check('another OAuth PC login replaces only the PC and rejects its old refresh token', async () => {
        const flow = await begin('pc'); await finish(flow); const replacement = (await poll(flow)).login;
        assert.equal((await request('/api/users/me', null, pc)).status, 403); assert.equal((await request('/api/users/me', null, mobile)).status, 200);
        assert.equal((await request('/api/auth/refresh-token', { refreshToken: pc.refreshToken })).status, 403); pc = replacement;
    });
    await check('OAuth sessions use the existing refresh and logout protocol', async () => {
        const updated = await api('/api/auth/refresh-token', { refreshToken: pc.refreshToken }); Object.assign(pc, updated);
        assert.equal((await request('/api/users/me', null, pc)).status, 200);
        await api('/api/auth/logout', {}, pc); assert.equal((await request('/api/users/me', null, pc)).status, 403);
        assert.equal((await request('/api/users/me', null, mobile)).status, 200);
    });
    await check('cancelled and denied authorizations never allocate an IM session', async () => {
        const cancel = await begin('pc'); await api(`/api/auth/${providerName}/cancel`, { ticket: cancel.ticket, secret: cancel.secret });
        assert.equal((await poll(cancel)).status, 'failed');
        const denied = await begin('pc'), redirect = await fetch(denied.authorizationUrl, { redirect: 'manual' });
        await fetch(base + `/api/auth/${providerName}/callback?error=access_denied&state=` + denied.ticket, { headers: { Cookie: redirect.headers.get('set-cookie').split(';')[0] } });
        const result = await poll(denied); assert.equal(result.status, 'failed'); assert.match(result.message, /取消/);
    });
    await check('invalid provider codes and invalid provider identities are rejected', async () => {
        const bad = await begin('pc'), redirect = await fetch(bad.authorizationUrl, { redirect: 'manual' });
        await fetch(base + `/api/auth/${providerName}/callback?code=bad&state=` + bad.ticket, { headers: { Cookie: redirect.headers.get('set-cookie').split(';')[0] } });
        assert.equal((await poll(bad)).status, 'failed');
        const invalid = await begin('pc'); await finish(invalid, profile(0)); assert.equal((await poll(invalid)).status, 'failed');
    });
    await check('provider connection and response failures are explained consistently without claiming cancellation', async () => {
        for (const [failure, pattern] of [['disconnect', /无法连接.*授权服务/], ['invalid-json', /授权服务返回异常/]]) {
            const flow = await begin('pc');
            const result = await finish(flow, { ...profile(9021003), tokenFailure: failure });
            const polled = await poll(flow);
            assert.equal(polled.status, 'failed'); assert.match(polled.message, pattern);
            const decoded = result.html.replace(/&#x([0-9A-F]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)));
            assert.match(decoded, pattern); assert(!decoded.includes('已取消')); assert(!decoded.includes('untrusted provider body'));
            const count = exchanges; await fetch(result.callback); assert.equal(exchanges, count);
        }
    });
    await check('concurrent first PC/mobile authorizations create one identity with two valid sessions', async () => {
        const p = await begin('pc'), m = await begin('mobile'); await finish(p, profile(9021002)); await finish(m, profile(9021002));
        const [pr, mr] = await Promise.all([poll(p), poll(m)]); assert.equal(pr.login.userId, mr.login.userId);
        assert.equal((await request('/api/users/me', null, pr.login)).status, 200); assert.equal((await request('/api/users/me', null, mr.login)).status, 200);
    });
    await check('suspended or deleted OAuth accounts cannot return or silently re-register', async () => {
        const db = new DatabaseSync(path.join(work, 'im.db'));
        db.prepare(`UPDATE Users SET PermanentlySuspended = 1 WHERE ${identityColumn} = ?`).run(9021001); db.close();
        const suspended = await begin('pc'); await finish(suspended); const denied = await poll(suspended); assert.equal(denied.status, 'failed'); assert.match(denied.message, /封禁/);
        const db2 = new DatabaseSync(path.join(work, 'im.db'));
        db2.prepare(`UPDATE Users SET PermanentlySuspended = 0, IsDeleted = 1 WHERE ${identityColumn} = ?`).run(9021001); db2.close();
        const deleted = await begin('pc'); await finish(deleted); const result = await poll(deleted); assert.equal(result.status, 'failed'); assert.match(result.message, /删除/);
        const db3 = new DatabaseSync(path.join(work, 'im.db'));
        assert.equal(db3.prepare(`SELECT COUNT(*) AS count FROM Users WHERE ${identityColumn} = ?`).get(9021001).count, 1); db3.close();
    });
    if (process.env.IM_TEST_OAUTH_UI === 'true') {
        for (const script of ['desktop/tests/oauth-login-smoke.cjs', 'desktop/tests/oauth-return-coldstart-smoke.cjs', 'tests/acceptance/oauth-web-login-smoke.mjs']) {
            nextProfile = profile(script.startsWith('desktop') ? 9022001 : 9022002, 'GitHub界面验收');
            const test = spawn(process.execPath, [script], { env: { ...process.env, IM_TEST_API_URL: base }, stdio: 'inherit', windowsHide: true });
            const code = await new Promise(done => test.once('exit', done)); assert.equal(code, 0, script);
        }
    }
    await stop(); env.ASPNETCORE_ENVIRONMENT = 'Production';
    await start(process.env.IM_TEST_API_DLL || '.dbg/github-api-check/IMApp.HttpApi.Host.dll');
    await check('production ignores test-provider overrides and always uses the official provider authorization endpoint', async () => {
        const flow = await begin('pc'), redirect = await fetch(flow.authorizationUrl, { redirect: 'manual' });
        assert.equal(new URL(redirect.headers.get('location')).origin, providerName==='github'?'https://github.com':'https://gitee.com');
    });
    await stop(); env[providerName==='github'?'OAuth__GitHub__ClientSecret':'OAuth__Gitee__ClientSecret'] = '';
    await start(process.env.IM_TEST_API_DLL || '.dbg/github-api-check/IMApp.HttpApi.Host.dll');
    await check('missing OAuth configuration disables only the selected provider and leaves normal password login available', async () => {
        assert.equal((await api(`/api/auth/${providerName}/status`)).enabled, false);
        assert.equal((await request(`/api/auth/${providerName}/start`, { clientType: 'pc' })).status, 400);
        const result = await api('/api/auth/login', { username: 'existing_github_name', password, clientType: 'pc' });
        assert.equal(result.userId, existing.userId);
    });
    await writeFile(path.join(work, 'results.json'), JSON.stringify({ passed: checks, count: checks.length }, null, 2));
    console.log('PASS: ' + checks.length + ' isolated ' + providerName + ' OAuth integration checks');
} finally { await stop(); proxy.closeAllConnections(); proxy.close(); provider.closeAllConnections(); await new Promise(done => provider.close(done)); }
