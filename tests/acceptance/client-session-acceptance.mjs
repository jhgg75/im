import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const requireChat = createRequire(new URL('../../frontend/chat/package.json', import.meta.url));
const { HubConnectionBuilder, LogLevel } = requireChat('@microsoft/signalr');
const base = (process.env.IM_TEST_API_URL || 'http://localhost:58034').replace(/\/+$/, '');
const url = new URL(base);
if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('Invalid API URL');
const connections = [], report = { checks: [] };
const assert = (condition, message) => { if (!condition) throw new Error(message); };
async function request(actor, path, method = 'GET', body) {
    return fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(actor ? { Authorization: `Bearer ${actor.token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000), redirect: 'error' });
}
async function api(actor, path, method = 'GET', body) {
    const response = await request(actor, path, method, body), value = await response.json();
    if (!response.ok || !value.success || value.data?.success === false) throw new Error(`HTTP ${response.status}: ${value.message || value.data?.message}`);
    return value.data;
}
async function check(name, action) { try { await action(); report.checks.push({ name, passed: true }); } catch (error) { report.checks.push({ name, passed: false, reason: error.message }); } }
const claims = actor => JSON.parse(Buffer.from(actor.token.split('.')[1], 'base64url').toString());
async function connect(actor) {
    actor.replaced = []; actor.envelopes = [];
    const connection = new HubConnectionBuilder().withUrl(`${base}/hubs/chat`, { accessTokenFactory: () => actor.token }).configureLogging(LogLevel.None).build();
    connection.on('SessionReplaced', value => { actor.replaced.push(value); });
    connection.on('ReceiveMessage', value => { actor.envelopes.push(value); });
    actor.closed = false; connection.onclose(() => { actor.closed = true; });
    await connection.start(); connections.push(connection);
}
async function until(condition) { const end = Date.now() + 6000; while (Date.now() < end) { if (condition()) return; await new Promise(resolve => setTimeout(resolve, 30)); } throw new Error('Realtime condition timed out'); }
function open(actor, purpose, envelope) { const bytes = Buffer.from(envelope.payload, 'base64'), cipher = createDecipheriv('aes-256-gcm', Buffer.from(actor.wire.receiveKey, 'base64'), bytes.subarray(0, 12)); cipher.setAAD(Buffer.from(purpose)); cipher.setAuthTag(bytes.subarray(-16)); return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString()); }
async function send(actor, conversationId) { const nonce = randomBytes(12), cipher = createCipheriv('aes-256-gcm', Buffer.from(actor.wire.sendKey, 'base64'), nonce); cipher.setAAD(Buffer.from('send')); const encrypted = Buffer.concat([cipher.update(JSON.stringify({ conversationId, messageType: 1, content: 'PC 与移动端共用消息验收' })), cipher.final()]); return open(actor, 'send', await api(actor, '/api/messages', 'POST', { session: actor.wire.id, payload: Buffer.concat([nonce, encrypted, cipher.getAuthTag()]).toString('base64') })); }
async function assertReplaced(actor) { const response = await request(actor, '/api/users/me'); const body = await response.json(); assert(response.status === 403 && body.code === 'session_replaced', 'Old access token remains authorised'); }
async function main() {
    const username = `session_qa_${Date.now().toString(36)}`, password = `Qa_${randomBytes(18).toString('base64url')}!8`;
    const registered = await api(null, '/api/auth/register', 'POST', { username, password, nickname: '分端登录验收', clientType: 'pc' });
    report.username = username; report.userId = registered.userId;
    const login = type => api(null, '/api/auth/login', 'POST', { username, password, clientType: type });
    const refresh = actor => api(null, '/api/auth/refresh-token', 'POST', { refreshToken: actor.refreshToken });
    const pc = registered; await connect(pc);
    const mobile = await login('mobile'); await connect(mobile);
    await check('PC and mobile login coexist with signed, distinct platform session IDs', async () => {
        assert(claims(pc).im_client_type === 'pc' && claims(mobile).im_client_type === 'mobile' && claims(pc).im_client_session !== claims(mobile).im_client_session, 'Invalid signed session claims');
        assert((await request(pc, '/api/users/me')).status === 200 && (await request(mobile, '/api/users/me')).status === 200 && pc.replaced.length === 0, 'Cross-platform login replaced the other platform');
    });
    const pc2 = await login('pc'); await connect(pc2);
    await check('Second PC login ends only the old PC SignalR connection', async () => {
        await until(() => pc.replaced.length === 1 && pc.closed);
        assert(pc.replaced[0].sessionId.replace(/-/g, '') === claims(pc).im_client_session && mobile.replaced.length === 0 && !mobile.closed, 'Wrong session was disconnected');
    });
    await check('Replaced PC token is rejected by HTTP', () => assertReplaced(pc));
    await check('Replaced PC refresh token cannot reclaim the PC slot', async () => assert(await refresh(pc).then(() => false, () => true), 'Old refresh token restored the session'));
    await check('Replaced PC cannot establish a new SignalR connection', async () => {
        const connection = new HubConnectionBuilder().withUrl(`${base}/hubs/chat`, { accessTokenFactory: () => pc.token }).configureLogging(LogLevel.None).build();
        let denied = false; try { await connection.start(); } catch { denied = true; } finally { await connection.stop(); }
        assert(denied, 'Old PC token reconnected');
    });
    await check('Invalid platform does not allocate a third slot or revoke valid clients', async () => {
        assert((await request(null, '/api/auth/login', 'POST', { username, password, clientType: 'tablet-extra' })).status === 400, 'Unknown platform accepted');
        assert((await request(pc2, '/api/users/me')).status === 200 && (await request(mobile, '/api/users/me')).status === 200, 'Invalid login changed active slots');
    });
    await check('Wrong password cannot replace a current session', async () => {
        assert((await request(null, '/api/auth/login', 'POST', { username, password: password + 'wrong', clientType: 'pc' })).status === 400, 'Wrong password accepted');
        assert((await request(pc2, '/api/users/me')).status === 200, 'Failed login replaced current PC');
    });
    await check('Refreshing one platform preserves its slot and leaves the other platform online', async () => {
        const updated = await refresh(pc2); assert(claims(updated).im_client_session === claims(pc2).im_client_session, 'Refresh created another device session');
        Object.assign(pc2, updated);
        assert((await request(pc2, '/api/users/me')).status === 200 && (await request(mobile, '/api/users/me')).status === 200, 'Refresh broke cross-platform coexistence');
    });
    const self = await api(pc2, '/api/conversations/private', 'POST', { targetUserId: registered.userId });
    pc2.wire = await api(pc2, '/api/messages/session'); mobile.wire = await api(mobile, '/api/messages/session');
    await check('PC and mobile receive the same persisted message and self-message stays silent on both', async () => {
        const sent = await send(pc2, self.id);
        await until(() => pc2.envelopes.length > 0 && mobile.envelopes.length > 0);
        const p = open(pc2, 'realtime', pc2.envelopes.at(-1)), m = open(mobile, 'realtime', mobile.envelopes.at(-1));
        assert(p.id === sent.id && m.id === sent.id && p.shouldNotify === false && m.shouldNotify === false, 'Cross-platform message semantics differ');
    });
    const mobile2 = await login('mobile'); await connect(mobile2);
    await check('Second mobile login disconnects only the first mobile session', async () => {
        await until(() => mobile.replaced.length === 1 && mobile.closed);
        await assertReplaced(mobile); assert(pc2.replaced.length === 0 && !pc2.closed && (await request(pc2, '/api/users/me')).status === 200, 'Mobile replacement disconnected PC');
    });
    await check('Replaced mobile refresh token is rejected', async () => assert(await refresh(mobile).then(() => false, () => true), 'Old mobile refresh token restored session'));
    await check('Logout uses signed current-session claims and cannot log out the other platform', async () => {
        await api(pc2, '/api/auth/logout', 'POST', { clientType: 'mobile', sessionId: claims(mobile2).im_client_session });
        await until(() => pc2.closed);
        await assertReplaced(pc2);
        assert((await request(mobile2, '/api/users/me')).status === 200 && !mobile2.closed, 'PC logout affected mobile');
        assert(await refresh(pc2).then(() => false, () => true), 'Logged-out refresh token accepted');
    });
    await check('Re-login after logout restores that platform without affecting the other', async () => {
        const pc3 = await login('PC');
        assert(claims(pc3).im_client_type === 'pc' && (await request(pc3, '/api/users/me')).status === 200 && (await request(mobile2, '/api/users/me')).status === 200, 'Re-login failed');
    });
    await check('Normal simultaneous PC/mobile logins retain both slots', async () => {
        const [p, m] = await Promise.all([login('pc'), login('mobile')]);
        assert((await request(p, '/api/users/me')).status === 200 && (await request(m, '/api/users/me')).status === 200, 'Concurrent cross-platform login lost a slot');
        await api(p, '/api/auth/logout', 'POST'); await api(m, '/api/auth/logout', 'POST');
    });
    await check('Two simultaneous PC logins leave exactly one authorised session', async () => {
        const actors = await Promise.all([login('pc'), login('pc')]);
        const statuses = await Promise.all(actors.map(async actor => (await request(actor, '/api/users/me')).status));
        assert(statuses.filter(status => status === 200).length === 1 && statuses.filter(status => status === 403).length === 1, 'Same-platform concurrency left multiple valid sessions');
        const loser = actors[statuses.indexOf(403)], winner = actors[statuses.indexOf(200)];
        assert(await refresh(loser).then(() => false, () => true), 'Concurrent loser could restore its session');
        await api(winner, '/api/auth/logout', 'POST');
    });
}
try { await main(); } catch (error) { report.checks.push({ name: 'Fixture and execution', passed: false, reason: error.message }); }
finally {
    await Promise.allSettled(connections.map(connection => connection.stop()));
    const output = resolve(dirname(fileURLToPath(import.meta.url)), '../../TestResults/acceptance'); await mkdir(output, { recursive: true });
    await writeFile(resolve(output, 'client-session-acceptance.json'), JSON.stringify(report, null, 2));
    const failed = report.checks.filter(check => !check.passed); console.log(`${report.checks.length - failed.length}/${report.checks.length} client-session checks passed`);
    for (const item of failed) console.error(`FAIL ${item.name}: ${item.reason}`); process.exitCode = failed.length ? 1 : 0;
}
