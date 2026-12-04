import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import { createWriteStream } from 'node:fs';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
const require = createRequire(import.meta.url);
const signalR = require('../../frontend/chat/node_modules/@microsoft/signalr');
const work = await fs.mkdtemp(path.resolve('.dbg/admin-password-'));
const reservation = net.createServer(); await new Promise(done => reservation.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${reservation.address().port}`; await new Promise(done => reservation.close(done));
const dbFile = path.join(work, 'test.db');
const env = { ...process.env, ASPNETCORE_ENVIRONMENT: 'Production', ASPNETCORE_URLS: base, DatabaseProvider: 'SQLite', Networking__InsecureHttpOrigin: base,
  ConnectionStrings__DefaultConnection: `Data Source=${dbFile}`, ChatEncryption__MediaPath: path.join(work, 'media'),
  ChatEncryption__Key: randomBytes(32).toString('base64'), Jwt__Key: randomBytes(48).toString('base64') };
const dll = path.resolve(process.env.IM_TEST_API_DLL || 'backend/IMApp/src/IMApp.HttpApi.Host/bin/Release/net8.0/IMApp.HttpApi.Host.dll');
let host, checks = 0;
const connections = [], secrets = [];
const password = () => { const value = `QA_${randomBytes(20).toString('base64url')}!9`; secrets.push(value); return value; };
async function start() {
  const log = createWriteStream(path.join(work, 'host.log'), { flags: 'a' });
  host = spawn('dotnet', [dll], { cwd: work, env, windowsHide: true, stdio: ['ignore','pipe','pipe'] });
  host.stdout.pipe(log, { end: false }); host.stderr.pipe(log, { end: false }); host.once('exit', () => log.end());
  for (let i = 0; i < 240; i++) {
    try { if ((await fetch(`${base}/api/auth/github/status`)).ok) return; } catch {}
    if (host.exitCode !== null) throw Error('Isolated API exited before readiness');
    await new Promise(done => setTimeout(done, 100));
  }
  throw Error('Isolated API did not become ready');
}
async function stop() { if (host?.exitCode === null) { const ended = new Promise(done => host.once('exit', done)); host.kill(); await ended; } }
async function api(actor, route, body, method = body ? 'POST' : 'GET', status = 200) {
  const response = await fetch(base + route, { method, headers: { 'Content-Type': 'application/json', ...(actor ? { Authorization: `Bearer ${actor.token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.equal(response.status, status, `${method} ${route}: unexpected HTTP ${response.status}`);
  if (status !== 200) return;
  const result = await response.json(); assert(result.success, 'API operation failed');
  if (result.data?.success === false) throw Error(result.data.message);
  return result.data;
}
async function actor(nickname) {
  const username = `adminqa_${randomBytes(6).toString('hex')}`, secret = password();
  return { ...await api(null, '/api/auth/register', { username, password: secret, nickname, clientType: 'pc' }), username, password: secret };
}
const login = (actor, secret = actor.password, clientType = 'pc', status = 200) => api(null, '/api/auth/login', { username: actor.username, password: secret, clientType }, 'POST', status);
const adminLogin = (actor, secret = actor.password, status = 200) => api(null, '/api/admin/auth/login', { username: actor.username, password: secret }, 'POST', status);
async function connect(actor) {
  const state = { events: [], closed: false };
  const connection = new signalR.HubConnectionBuilder().withUrl(`${base}/hubs/chat`, { accessTokenFactory: () => actor.token }).configureLogging(signalR.LogLevel.None).build();
  connection.on('SessionReplaced', event => state.events.push(event)); connection.onclose(() => { state.closed = true; });
  await connection.start(); connections.push(connection);
  await connection.invoke('LeaveConversation', '00000000-0000-0000-0000-000000000001');
  return state;
}
async function until(condition) { for (let i = 0; i < 160; i++) { if (condition()) return; await new Promise(done => setTimeout(done, 30)); } throw Error('Realtime logout did not arrive'); }
async function check(name, run) { await run(); checks++; console.log(`PASS: ${name}`); }
try {
  await start();
  const manager = await actor('验收管理员'), second = await actor('备用管理员'), user = await actor('密码重置验收用户'), removed = await actor('已删除的验收用户');
  await stop(); env.Administration__UserIds = `${manager.userId},${second.userId}`; await start();
  const admin = await adminLogin(manager), adminOther = await adminLogin(second), adminDuplicate = await adminLogin(manager);
  const resetRoute = `/api/admin/users/${user.userId}/password`;
  const newUserPassword = password(), newAdminPassword = password();
  const replacement = { newPassword: newUserPassword, confirmPassword: newUserPassword };
  await check('anonymous and ordinary chat tokens cannot reset passwords or change administrator credentials', async () => {
    for (const actor of [null, user, manager]) {
      await api(actor, resetRoute, replacement, 'PUT', 401);
      await api(actor, '/api/admin/account/password', { currentPassword: manager.password, ...replacement }, 'PUT', 401);
    }
    await adminLogin(user, user.password, 401);
  });
  await check('user search identifies configured administrators without exposing password material', async () => {
    const list = await api(admin, '/api/admin/users?pageNumber=1&pageSize=100');
    assert(list.items.find(row => row.id === manager.userId).isAdministrator);
    assert.equal(list.items.find(row => row.id === user.userId).isAdministrator, false);
    for (const row of list.items) for (const key of Object.keys(row)) assert(!/password|salt|stamp|token/i.test(key));
  });
  await check('reset validates length, matching confirmation and new-versus-current password', async () => {
    for (const body of [
      { newPassword: 'short', confirmPassword: 'short' }, { newPassword: 'x'.repeat(65), confirmPassword: 'x'.repeat(65) },
      { newPassword: newUserPassword, confirmPassword: newUserPassword + 'x' },
      { newPassword: '', confirmPassword: '' }, { newPassword: user.password, confirmPassword: user.password },
    ]) await api(admin, resetRoute, body, 'PUT', 400);
    await login(user);
  });
  await check('administrators cannot reset another administrator or target nonexistent/deleted accounts', async () => {
    await api(admin, `/api/admin/users/${second.userId}/password`, replacement, 'PUT', 400);
    await api(admin, '/api/admin/users/00000000-0000-0000-0000-000000000001/password', replacement, 'PUT', 404);
    const db = new DatabaseSync(dbFile); try { db.prepare('UPDATE Users SET IsDeleted = 1 WHERE Id = ?').run(removed.userId.toUpperCase()); } finally { db.close(); }
    await api(admin, `/api/admin/users/${removed.userId}/password`, replacement, 'PUT', 404);
  });
  const pc = await login(user), mobile = await login(user, user.password, 'mobile');
  const pcConnection = await connect(pc), mobileConnection = await connect(mobile);
  await check('password reset commits and immediately disconnects both PC and mobile realtime sessions', async () => {
    const result = await api(admin, resetRoute, replacement, 'PUT'); assert(result.success);
    try { await until(() => pcConnection.closed && mobileConnection.closed && pcConnection.events.length && mobileConnection.events.length); }
    catch (error) { console.log({ pcConnection, mobileConnection, diagnostics: work, http: await Promise.all([pc,mobile].map(actor => fetch(base + '/api/users/me', { headers: { Authorization: `Bearer ${actor.token}` } }).then(r => r.status))) }); throw error; }
  });
  await check('old HTTP tokens, refresh tokens and new realtime connections are denied after reset', async () => {
    for (const old of [pc,mobile]) {
      await api(old, '/api/users/me', undefined, 'GET', 403);
      await api(null, '/api/auth/refresh-token', { refreshToken: old.refreshToken }, 'POST', 403);
      await assert.rejects(() => connect(old));
    }
    await login(user, user.password, 'pc', 400);
    const current = await login(user, newUserPassword); assert.equal(current.userId, user.userId);
  });
  await check('changing administrator password requires the correct current password and matching new values', async () => {
    for (const body of [
      { currentPassword: password(), newPassword: newAdminPassword, confirmPassword: newAdminPassword },
      { currentPassword: manager.password, newPassword: newAdminPassword, confirmPassword: newAdminPassword + 'x' },
      { currentPassword: manager.password, newPassword: manager.password, confirmPassword: manager.password },
    ]) await api(admin, '/api/admin/account/password', body, 'PUT', 400);
    await api(admin, '/api/admin/overview');
  });
  const managerPc = await login(manager), managerMobile = await login(manager, manager.password, 'mobile');
  const managerPcState = await connect(managerPc), managerMobileState = await connect(managerMobile);
  await check('self password change revokes every old admin JWT and chat device while preserving other administrators', async () => {
    await api(admin, '/api/admin/account/password', { currentPassword: manager.password, newPassword: newAdminPassword, confirmPassword: newAdminPassword }, 'PUT');
    await until(() => managerPcState.closed && managerMobileState.closed);
    for (const old of [admin,adminDuplicate]) await api(old, '/api/admin/overview', undefined, 'GET', 401);
    await api(managerPc, '/api/users/me', undefined, 'GET', 403);
    await api(managerMobile, '/api/users/me', undefined, 'GET', 403);
    await api(adminOther, '/api/admin/overview');
    await adminLogin(manager, manager.password, 401); await adminLogin(manager, newAdminPassword);
  });
  await check('chat-side password change also invalidates admin tokens and every device', async () => {
    const currentAdmin = await adminLogin(manager, newAdminPassword), pc = await login(manager, newAdminPassword), mobile = await login(manager, newAdminPassword, 'mobile');
    const state = await connect(mobile), next = password();
    await api(pc, '/api/auth/change-password', { currentPassword: newAdminPassword, newPassword: next, confirmPassword: next });
    await until(() => state.closed);
    await api(currentAdmin, '/api/admin/overview', undefined, 'GET', 401);
    manager.password = next;
  });
  await Promise.all(connections.map(c => c.stop())); await stop(); await start();
  await check('new passwords and token revocation survive server restart', async () => {
    await login(user, user.password, 'pc', 400); await login(user, newUserPassword);
    await adminLogin(manager, manager.password); await api(admin, '/api/admin/overview', undefined, 'GET', 401);
    await api(adminOther, '/api/admin/overview');
  });
  await check('stored rows and diagnostic logs never contain plaintext passwords', async () => {
    const db = new DatabaseSync(dbFile); let content;
    try { content = JSON.stringify(db.prepare('SELECT * FROM Users').all()); } finally { db.close(); }
    const logs = await fs.readFile(path.join(work, 'host.log'), 'utf8');
    for (const secret of secrets) { assert(!content.includes(secret)); assert(!logs.includes(secret)); }
  });
  if (process.argv.includes('--ui')) await require('../../desktop/tests/admin-vben-smoke.cjs')({ base, manager, user: { ...user, password: newUserPassword }, second, api, admin: adminOther, work });
  await check('every administrator list defaults to ten rows, with correct next-page boundaries', async () => {
    for (const kind of ['users', 'groups', 'feedback', 'desktop-releases']) {
      const result = await api(adminOther, '/api/admin/' + kind);
      assert.equal(result.pageSize, 10); assert.equal(result.pageNumber, 1); assert(result.items.length <= 10);
    }
    const before = await api(adminOther, '/api/admin/users');
    for (let i = before.totalCount; i < 11; i++) await actor('分页验收用户 ' + (i + 1));
    const first = await api(adminOther, '/api/admin/users');
    const second = await api(adminOther, '/api/admin/users?pageNumber=2');
    assert.equal(first.items.length, 10); assert.equal(second.items.length, 1);
    assert(!first.items.some(user => second.items.some(other => other.id === user.id)));
  });
  console.log(`PASS: ${checks} isolated administrator/password scenarios; diagnostics ${work}`);
} finally { await Promise.allSettled(connections.map(c => c.stop())); await stop(); }
