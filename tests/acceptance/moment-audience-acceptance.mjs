import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdtemp as makeTemp, writeFile as saveFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createServer } from 'node:net';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';

const require = createRequire(import.meta.url), signalR = require('../../frontend/chat/node_modules/@microsoft/signalr');
const work = await makeTemp(resolve('.dbg/moment-audience-'));
const reservation = createServer(); await new Promise(done => reservation.listen(0, '127.0.0.1', done));
const base = 'http://127.0.0.1:' + reservation.address().port; await new Promise(done => reservation.close(done));
const database = join(work, 'test.db');
const env = { ...process.env, ASPNETCORE_ENVIRONMENT: 'Production', ASPNETCORE_URLS: base, DatabaseProvider: 'SQLite',
    Networking__InsecureHttpOrigin: base, ConnectionStrings__DefaultConnection: 'Data Source=' + database,
    ChatEncryption__MediaPath: join(work, 'media'), ChatEncryption__Key: randomBytes(32).toString('base64'), Jwt__Key: randomBytes(48).toString('base64') };
const currentDll = resolve(process.env.IM_TEST_API_DLL || 'backend/IMApp/src/IMApp.HttpApi.Host/bin/Release/net8.0/IMApp.HttpApi.Host.dll');
const legacyDll = resolve(process.env.IM_TEST_LEGACY_API_DLL || 'output/update-1.0.27/api/IMApp.HttpApi.Host.dll');
let host, launch = 0;
const connections = [], checks = [];
async function start(dll) {
    host = spawn('dotnet', [dll], { cwd: work, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const log = createWriteStream(join(work, 'api-' + ++launch + '.log')); host.stdout.pipe(log); host.stderr.pipe(log);
    for (let i = 0; i < 180; i++) { if (host.exitCode !== null) throw Error('Isolated API exited; ' + work); try { await fetch(base); return; } catch { await new Promise(done => setTimeout(done, 100)); } }
    throw Error('Isolated API did not start');
}
async function stop() { if (host?.exitCode === null) { const ended = new Promise(done => host.once('exit', done)); host.kill(); await ended; } }
async function api(actor, route, body, method = body ? 'POST' : 'GET', expected = 200) {
    const response = await fetch(base + route, { method, headers: { 'Content-Type': 'application/json', ...(actor ? { Authorization: 'Bearer ' + actor.token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    assert.equal(response.status, expected, route + ': ' + (response.status === expected ? '' : await response.text()));
    if (expected !== 200) return null;
    const value = await response.json(); assert(value.success, route); return value.data;
}
const password = randomBytes(24).toString('base64url');
const actor = nickname => api(null, '/api/auth/register', { username: 'audience_' + randomBytes(8).toString('hex'), password, nickname });
async function friends(left, right) {
    const request = await api(left, '/api/friend-requests', { receiverId: right.userId, message: '朋友圈可见范围验收' });
    await api(right, '/api/friend-requests/accept', { requestId: request.id });
}
async function connect(actor) {
    const events = [];
    const connection = new signalR.HubConnectionBuilder().withUrl(base + '/hubs/chat', { accessTokenFactory: () => actor.token }).configureLogging(signalR.LogLevel.Error).build();
    for (const type of ['MomentFeedChanged', 'MomentNotificationChanged']) connection.on(type, payload => { events.push({ type, payload }); });
    await connection.start(); connections.push(connection); return events;
}
async function check(name, run) { await run(); checks.push(name); console.log('PASS: ' + name); }
const timeline = actor => api(actor, '/api/moments?page=1&pageSize=50');
const notifications = actor => api(actor, '/api/moments/notifications');
try {
    await start(legacyDll);
    const owner = await actor('发布者'), selected = await actor('可见好友'), excluded = await actor('被排除好友'), other = await actor('其他好友'), outsider = await actor('陌生人');
    for (const person of [selected, excluded, other]) await friends(owner, person);
    const legacy = await api(owner, '/api/moments', { content: '升级前的旧动态', images: [] });
    await stop();
    const oldDb = new DatabaseSync(database, { readOnly: true });
    assert(!oldDb.prepare("PRAGMA table_info('Moments')").all().some(column => column.name === 'Visibility')); oldDb.close();
    await start(currentDll);
    await check('old database, users, sessions and posts survive additive migration with default friend visibility', async () => {
        assert.equal((await api(selected, '/api/moments/' + legacy.id)).visibility, 0);
        assert.equal((await api(owner, '/api/users/me')).id, owner.userId);
    });
    await check('recipient picker filters mutual friends, searches on the server and paginates without duplicates', async () => {
        const first = await api(owner, '/api/moments/publish-contacts?pageSize=1'); assert(first.hasMore); assert.equal(first.items.length, 1);
        const second = await api(owner, '/api/moments/publish-contacts?pageSize=1&page=2'); assert.notEqual(first.items[0].userId, second.items[0].userId);
        assert.equal((await api(owner, '/api/moments/publish-contacts?keyword=' + encodeURIComponent('可见好友'))).items[0].userId, selected.userId);
        assert.equal((await api(outsider, '/api/moments/publish-contacts')).items.length, 0);
        await api(null, '/api/moments/publish-contacts', null, 'GET', 401);
        await api(owner, '/api/moments/publish-contacts?keyword=' + 'x'.repeat(65), null, 'GET', 400);
    });
    const selectedEvents = await connect(selected), excludedEvents = await connect(excluded);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jB1sAAAAASUVORK5CYII=', 'base64');
    const upload = new FormData(); upload.append('file', new Blob([png], { type: 'image/png' }), 'audience.png');
    const uploadResponse = await fetch(base + '/api/moments/upload', { method: 'POST', headers: { Authorization: 'Bearer ' + owner.token }, body: upload });
    assert.equal(uploadResponse.status, 200); const imageReference = (await uploadResponse.json()).data.reference;
    let imageUrl;
    const scoped = await api(owner, '/api/moments', { content: '只给指定好友，离线保留提醒', images: [imageReference], visibility: 2,
        audienceUserIds: [selected.userId, other.userId], mentionUserIds: [selected.userId, selected.userId, other.userId] });
    await check('selected audience gates timeline, profile, detail, likes, comments, badge and real-time feed delivery', async () => {
        assert.equal((await api(selected, '/api/moments/' + scoped.id)).audienceUserIds.length, 0, 'Hidden lists must not leak to viewers');
        imageUrl = (await api(selected, '/api/moments/' + scoped.id)).images[0];
        const photo = await fetch(base + imageUrl); assert.equal(photo.status, 200); assert.match(photo.headers.get('content-type'), /image\/png/);
        assert(Buffer.from(await photo.arrayBuffer()).equals(png), 'Authorized image bytes must remain intact');
        assert((await timeline(selected)).some(item => item.id === scoped.id));
        assert(!(await timeline(excluded)).some(item => item.id === scoped.id));
        assert(!(await api(excluded, '/api/moments?userId=' + owner.userId)).some(item => item.id === scoped.id));
        for (const person of [excluded, outsider]) {
            await api(person, '/api/moments/' + scoped.id, null, 'GET', 403);
            await api(person, '/api/moments/' + scoped.id + '/like', {}, 'POST', 403);
            await api(person, '/api/moments/' + scoped.id + '/comments', { content: '越权评论' }, 'POST', 403);
            assert.notEqual((await api(person, '/api/moments/stats')).latestFriendMomentId, scoped.id);
        }
        assert.equal((await api(selected, '/api/moments/stats')).latestFriendMomentId, scoped.id);
        for (let i = 0; i < 80 && selectedEvents.length < 2; i++) await new Promise(done => setTimeout(done, 50));
        assert(selectedEvents.some(event => event.type === 'MomentFeedChanged'));
        assert(selectedEvents.some(event => event.type === 'MomentNotificationChanged'));
        assert.equal(excludedEvents.length, 0);
    });
    await check('mentions are deduplicated, persist for offline friends, link to detail and participate in unread/read sync', async () => {
        for (const person of [selected, other]) {
            const items = (await notifications(person)).filter(item => item.momentId === scoped.id);
            assert.equal(items.length, 1); assert.equal(items[0].type, 4); assert.equal(items[0].typeText, '提醒你看'); assert(!items[0].isRead);
        }
        assert.equal((await notifications(excluded)).length, 0);
        await api(other, '/api/moments/notifications/read', {});
        assert.equal((await api(other, '/api/moments/stats')).unreadNotificationCount, 0);
    });
    const privatePost = await api(owner, '/api/moments', { content: '仅自己', images: [], visibility: 1 });
    const excludedPost = await api(owner, '/api/moments', { content: '不给某位好友看', images: [], visibility: 3, audienceUserIds: [excluded.userId] });
    await check('only-me and excluded-friend modes enforce the same server rules and retain owner access', async () => {
        assert((await timeline(owner)).some(item => item.id === privatePost.id));
        await api(selected, '/api/moments/' + privatePost.id, null, 'GET', 403);
        assert.equal((await api(selected, '/api/moments/' + excludedPost.id)).id, excludedPost.id);
        await api(excluded, '/api/moments/' + excludedPost.id, null, 'GET', 403);
    });
    await check('invalid audience, nonfriend/self/hidden reminders, empty choices and oversized requests never create partial posts', async () => {
        const before = (await timeline(owner)).length;
        const cases = [{ visibility: 99 }, { visibility: 2 }, { visibility: 0, audienceUserIds: [selected.userId] },
            { visibility: 1, mentionUserIds: [selected.userId] }, { mentionUserIds: [outsider.userId] }, { mentionUserIds: [owner.userId] },
            { visibility: 2, audienceUserIds: [selected.userId], mentionUserIds: [other.userId] },
            { visibility: 3, audienceUserIds: [selected.userId], mentionUserIds: [selected.userId] },
            { visibility: 2, audienceUserIds: [randomUUID()] }, { mentionUserIds: Array(21).fill(selected.userId) },
            { visibility: 2, audienceUserIds: Array(501).fill(selected.userId) }];
        for (const rule of cases) await api(owner, '/api/moments', { content: '非法发布', images: [], ...rule }, 'POST', 400);
        assert.equal((await timeline(owner)).length, before);
    });
    await check('normal likes/comments remain available inside the audience', async () => {
        assert((await api(selected, '/api/moments/' + scoped.id + '/like', {})).isLikedByMe);
        await api(selected, '/api/moments/' + scoped.id + '/comments', { content: '可见好友评论' });
        assert((await notifications(owner)).some(item => item.momentId === scoped.id && item.type === 2));
    });
    await check('a subsequent block removes access, reminders, unread counts and publish candidates immediately', async () => {
        const contact = (await api(selected, '/api/contacts')).find(item => item.contactUserId === owner.userId);
        await api(selected, '/api/contacts/' + contact.id + '/block', {});
        await api(selected, '/api/moments/' + scoped.id, null, 'GET', 403);
        assert.equal((await notifications(selected)).length, 0);
        assert.equal((await api(selected, '/api/moments/stats')).unreadNotificationCount, 0);
        assert.equal((await fetch(base + imageUrl)).status, 404, 'A previously signed image link cannot bypass a later block');
        assert(!(await api(owner, '/api/moments/publish-contacts')).items.some(item => item.userId === selected.userId));
    });
    await Promise.all(connections.splice(0).map(connection => connection.stop()));
    await stop(); await start(currentDll);
    await check('repeat migration and restart preserve audience membership and offline read state', async () => {
        const own = await api(owner, '/api/moments/' + scoped.id);
        assert.equal(own.visibility, 2); assert.equal(own.audienceUserIds.length, 2); assert.equal(own.mentionUserIds.length, 2);
        assert.equal((await notifications(other)).find(item => item.momentId === scoped.id).isRead, true);
        await api(excluded, '/api/moments/' + scoped.id, null, 'GET', 403);
        assert.equal((await api(other, '/api/moments/' + legacy.id)).content, '升级前的旧动态');
    });
    await saveFile(join(work, 'report.json'), JSON.stringify({ checks, count: checks.length }, null, 2));
    console.log('Diagnostics: ' + work);
} finally {
    await Promise.allSettled(connections.map(connection => connection.stop())); await stop();
}
