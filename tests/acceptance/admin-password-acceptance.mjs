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
const mediaRoot = path.join(work, 'media');
const env = { ...process.env, ASPNETCORE_ENVIRONMENT: 'Production', ASPNETCORE_URLS: base, DatabaseProvider: 'SQLite', Networking__InsecureHttpOrigin: base,
  ConnectionStrings__DefaultConnection: `Data Source=${dbFile}`, ChatEncryption__MediaPath: mediaRoot,
  ChatEncryption__Key: randomBytes(32).toString('base64'), Jwt__Key: randomBytes(48).toString('base64') };
const dll = path.resolve(process.env.IM_TEST_API_DLL || 'backend/IMApp/src/IMApp.HttpApi.Host/bin/Release/net8.0/IMApp.HttpApi.Host.dll');
let host, checks = 0;
const connections = [], secrets = [];
const password = () => { const value = `QA_${randomBytes(20).toString('base64url')}!9`; secrets.push(value); return value; };
async function start(apiDll = dll) {
  const log = createWriteStream(path.join(work, 'host.log'), { flags: 'a' });
  host = spawn('dotnet', [apiDll], { cwd: work, env, windowsHide: true, stdio: ['ignore','pipe','pipe'] });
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
function setExpiry(groupId, value) {
  const db = new DatabaseSync(dbFile);
  try {
    db.exec('PRAGMA busy_timeout=4000');
    const result = db.prepare('UPDATE Conversations SET AdministrativeRestrictionUntil = ? WHERE upper(Id) = ?')
      .run(value.toISOString().replace('T', ' ').replace('Z', ''), groupId.toUpperCase());
    assert.equal(result.changes, 1);
  } finally { db.close(); }
}
try {
  await start(process.env.IM_TEST_LEGACY_API_DLL || dll);
  const manager = await actor('验收管理员'), second = await actor('备用管理员'), user = await actor('密码重置验收用户'), removed = await actor('已删除的验收用户');
  const externalActors = [{ ...await actor('GitHub 来源验收'), provider: 'github' }, { ...await actor('Gitee 来源验收'), provider: 'gitee' }];
  const legacyGroup = await api(user, '/api/conversations/group', { title: '升级前群聊', initialMembers: [manager.userId] });
  await stop();
  const seed = new DatabaseSync(dbFile);
  try { for (const [index, external] of externalActors.entries()) seed.prepare(`UPDATE Users SET ${external.provider === 'github' ? 'GitHubUserId' : 'GiteeUserId'} = ? WHERE Id = ?`).run(910000001 + index, external.userId.toUpperCase()); }
  finally { seed.close(); }
  env.Administration__UserIds = `${manager.userId},${second.userId}`; await start();
  const admin = await adminLogin(manager), adminOther = await adminLogin(second), adminDuplicate = await adminLogin(manager);
  await check('upgrading an existing group preserves members and defaults to unrestricted operation', async () => {
    const detail = await api(user, '/api/conversations/' + legacyGroup.id);
    assert.equal(detail.isAdministrativelyRestricted, false); assert.equal(detail.members.length, 2);
  });
  const resetRoute = `/api/admin/users/${user.userId}/password`;
  const newUserPassword = password(), newAdminPassword = password();
  const replacement = { newPassword: newUserPassword, confirmPassword: newUserPassword };
  await check('GitHub and Gitee accounts expose their source but cannot change passwords through client or admin APIs', async () => {
    for (const external of externalActors) {
      const profile = await api(external, '/api/users/me'); assert.equal(profile.isExternalAccount, true); assert.deepEqual(profile.externalProviders, [external.provider]);
      const detail = await api(external, '/api/users/' + external.userId + '/profile-card'); assert.deepEqual(detail.externalProviders, [external.provider]);
      await api(external, '/api/auth/change-password', { currentPassword: external.password, newPassword: password() }, 'POST', 403);
      await api(admin, '/api/admin/users/' + external.userId + '/password', replacement, 'PUT', 400);
      await api(external, '/api/users/me');
      const listed = (await api(admin, '/api/admin/users?pageSize=100')).items.find(row => row.id === external.userId);
      assert.equal(listed.registrationSource, external.provider); assert(listed.isExternalAccount);
    }
    assert.equal((await api(manager, '/api/users/me')).isExternalAccount, false);
    assert.equal((await api(admin, '/api/admin/users?pageSize=100')).items.find(row => row.id === manager.userId).registrationSource, 'password');
  });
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
    const state = await connect(mobile), pcState = await connect(pc), next = password();
    await api(null, '/api/auth/change-password', { currentPassword: newAdminPassword, newPassword: next }, 'POST', 401);
    for (const body of [
      { currentPassword: '', newPassword: next }, { currentPassword: newAdminPassword, newPassword: '' },
      { currentPassword: newAdminPassword, newPassword: 'short' }, { currentPassword: newAdminPassword, newPassword: 'x'.repeat(65) },
      { currentPassword: 'x'.repeat(1025), newPassword: next }, { currentPassword: newAdminPassword, newPassword: null },
    ]) await api(pc, '/api/auth/change-password', body, 'POST', 400);
    for (const body of [
      { currentPassword: password(), newPassword: next }, { currentPassword: newAdminPassword, newPassword: newAdminPassword },
    ]) {
      const response = await fetch(base + '/api/auth/change-password', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + pc.token }, body: JSON.stringify(body) });
      assert.equal(response.status, 200); assert.equal((await response.json()).data.success, false);
    }
    await api(pc, '/api/users/me'); await api(mobile, '/api/users/me'); await api(currentAdmin, '/api/admin/overview');
    assert(!state.closed && !pcState.closed, 'Invalid changes preserve both device sessions');
    await api(pc, '/api/auth/change-password', { currentPassword: newAdminPassword, newPassword: next, confirmPassword: next });
    await until(() => state.closed && pcState.closed && state.events.length && pcState.events.length);
    await api(currentAdmin, '/api/admin/overview', undefined, 'GET', 401);
    for (const old of [pc, mobile]) {
      await api(old, '/api/users/me', undefined, 'GET', 403);
      await api(null, '/api/auth/refresh-token', { refreshToken: old.refreshToken }, 'POST', 403);
    }
    await login(manager, newAdminPassword, 'pc', 400); await login(manager, next); await login(manager, next, 'mobile');
    await api(adminOther, '/api/admin/overview');
    manager.password = next;
  });
  await Promise.all(connections.map(c => c.stop())); await stop(); await start();
  await check('new passwords and token revocation survive server restart', async () => {
    await login(user, user.password, 'pc', 400); await login(user, newUserPassword);
    await adminLogin(manager, manager.password); await api(admin, '/api/admin/overview', undefined, 'GET', 401);
    await api(adminOther, '/api/admin/overview');
  });
  await require('./administrative-groups.cjs')({ api, base, createActor: actor, admin: adminOther, check, start, stop, setExpiry });
  await require('./system-announcements.cjs')({ api, base, createActor: actor, admin: adminOther, check });
  if (process.argv.includes('--files')) {
    const files = spawn(process.execPath, ['tests/acceptance/file-attachment-acceptance.mjs'], {
      env: { ...process.env, IM_TEST_API_URL: base, IM_TEST_MEDIA_ROOT: mediaRoot }, windowsHide: true, stdio: 'inherit'
    });
    assert.equal(await new Promise(resolve => files.once('exit', resolve)), 0, 'Attachment acceptance');
  }
  await check('stored rows and diagnostic logs never contain plaintext passwords', async () => {
    const db = new DatabaseSync(dbFile); let content;
    try { content = JSON.stringify(db.prepare('SELECT * FROM Users').all()); } finally { db.close(); }
    const logs = await fs.readFile(path.join(work, 'host.log'), 'utf8');
    for (const secret of secrets) { assert(!content.includes(secret)); assert(!logs.includes(secret)); }
  });
  if (process.argv.includes('--ui')) await require('../../desktop/tests/admin-vben-smoke.cjs')({ base, manager, user: { ...user, password: newUserPassword }, second, api, admin: adminOther, work, externalActors });
  if (process.argv.includes('--client-ui')) await require('../../desktop/tests/client-password-smoke.cjs')({ base, createActor: actor, api, work, externalActors, admin: adminOther, setExpiry });
  await check('every administrator list defaults to ten rows, with correct next-page boundaries', async () => {
    for (const kind of ['users', 'groups', 'announcements', 'feedback', 'desktop-releases']) {
      const result = await api(adminOther, '/api/admin/' + kind);
      assert.equal(result.pageSize, 10); assert.equal(result.pageNumber, 1); assert(result.items.length <= 10);
    }
    const before = await api(adminOther, '/api/admin/users');
    for (let i = before.totalCount; i < 11; i++) await actor('分页验收用户 ' + (i + 1));
    const first = await api(adminOther, '/api/admin/users');
    const second = await api(adminOther, '/api/admin/users?pageNumber=2');
    assert.equal(first.items.length, 10); assert.equal(second.items.length, Math.min(10, first.totalCount - 10));
    assert(!first.items.some(user => second.items.some(other => other.id === user.id)));
  });
  console.log(`PASS: ${checks} isolated administrator/password scenarios; diagnostics ${work}`);
} finally { await Promise.allSettled(connections.map(c => c.stop())); await stop(); }
