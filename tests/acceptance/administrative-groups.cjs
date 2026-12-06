const assert = require('node:assert/strict');
const { randomBytes, createCipheriv, createDecipheriv } = require('node:crypto');
const signalR = require('../../frontend/chat/node_modules/@microsoft/signalr');

module.exports = async ({ api, base, createActor, admin, check, start, stop, setExpiry }) => {
    const owner = await createActor('群主验收'), member = await createActor('在线群员验收'), offline = await createActor('离线群员验收'), removed = await createActor('已移出群员验收'), outsider = await createActor('非群成员验收');
    const actors = [owner, member, offline, removed, outsider], connections = [];
    const noticeText = '该群已被系统管理员解散';
    const route = id => '/api/admin/groups/' + id;
    function open(actor, purpose, envelope) {
        const bytes = Buffer.from(envelope.payload, 'base64'), cipher = createDecipheriv('aes-256-gcm', Buffer.from(actor.wire.receiveKey, 'base64'), bytes.subarray(0, 12));
        cipher.setAAD(Buffer.from(purpose)); cipher.setAuthTag(bytes.subarray(-16));
        return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]));
    }
    function seal(actor, purpose, body) {
        const nonce = randomBytes(12), cipher = createCipheriv('aes-256-gcm', Buffer.from(actor.wire.sendKey, 'base64'), nonce);
        cipher.setAAD(Buffer.from(purpose)); const bytes = Buffer.concat([cipher.update(JSON.stringify(body)), cipher.final()]);
        return { session: actor.wire.id, payload: Buffer.concat([nonce, bytes, cipher.getAuthTag()]).toString('base64') };
    }
    async function wire(actor, path, purpose, body, status = 200) {
        const value = await api(actor, path, seal(actor, purpose, body), 'POST', status);
        return status === 200 ? open(actor, purpose, value) : null;
    }
    const mine = async actor => open(actor, 'conversations', await api(actor, '/api/conversations'));
    const text = (id, content) => ({ conversationId: id, content, messageType: 1 });
    async function connect(actor) {
        const connection = new signalR.HubConnectionBuilder().withUrl(base + '/hubs/chat', { accessTokenFactory: () => actor.token }).configureLogging(signalR.LogLevel.None).build();
        const events = { messages: [], changes: [], connection };
        connection.on('ReceiveMessage', envelope => events.messages.push(open(actor, 'realtime', envelope)));
        connection.on('ConversationChanged', event => events.changes.push(event));
        await connection.start(); connections.push(connection); return events;
    }
    async function until(predicate) { for (let i = 0; i < 160; i++) { if (predicate()) return; await new Promise(done => setTimeout(done, 30)); } throw Error('Expected group event did not arrive'); }
    try {
        for (const actor of actors) actor.wire = await api(actor, '/api/messages/session');
        const group = await api(owner, '/api/conversations/group', { title: '管理员群管验收', initialMembers: [member.userId, offline.userId, removed.userId] });
        const ownerEvents = await connect(owner), memberEvents = await connect(member), outsiderEvents = await connect(outsider);
        const first = await wire(owner, '/api/messages', 'send', text(group.id, '封控期间应保留的历史记录'));
        await check('overview reports 14 Beijing calendar days of real registrations, groups and messages to administrators only', async () => {
            await api(null, '/api/admin/overview', undefined, 'GET', 401);
            await api(owner, '/api/admin/overview', undefined, 'GET', 401);
            const overview = await api(admin, '/api/admin/overview');
            const beijingDate = value => new Date(Date.parse(value) + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
            assert.equal(overview.activity.length, 14);
            assert.equal(overview.activity.at(-1).date, beijingDate(new Date().toISOString()));
            assert(overview.activity.some(day => day.users > 0));
            assert(overview.activity.find(day => day.date === beijingDate(group.createdAt)).groups > 0);
            assert(overview.activity.find(day => day.date === beijingDate(first.createdAt)).messages > 0);
            assert.deepEqual(Object.values(overview.activity[0]).slice(1), [0, 0, 0]);
        });
        await check('group moderation accepts only authenticated administration sessions, never ordinary chat tokens', async () => {
            for (const actor of [null, owner, member]) {
                await api(actor, route(group.id) + '/restriction', { isRestricted: true }, 'PUT', 401);
                await api(actor, route(group.id) + '/dissolve', undefined, 'POST', 401);
            }
            await api(admin, route(group.id) + '/restriction', {}, 'PUT', 400);
            const privateChat = await api(owner, '/api/conversations/private', { targetUserId: owner.userId });
            await api(admin, route(privateChat.id) + '/restriction', { isRestricted: true }, 'PUT', 404);
            await api(admin, route(privateChat.id) + '/dissolve', undefined, 'POST', 404);
        });
        await check('administrative restriction persists, notifies current members and blocks encrypted HTTP and Hub sends including the owner', async () => {
            await api(owner, '/api/conversations/' + group.id + '/speech', { restricted: true }, 'PUT');
            await api(admin, route(group.id) + '/restriction', { isRestricted: true }, 'PUT');
            await until(() => ownerEvents.changes.some(e => e.type === 'AdministrativeRestrictionChanged') && memberEvents.changes.some(e => e.type === 'AdministrativeRestrictionChanged'));
            for (const actor of [owner, member]) {
                const detail = await api(actor, '/api/conversations/' + group.id);
                assert(detail.isAdministrativelyRestricted); assert.match(detail.speechRestriction, /系统管理员封控/);
                await wire(actor, '/api/messages', 'send', text(group.id, '封控期间不可发送'), 403);
            }
            await assert.rejects(() => ownerEvents.connection.invoke('SendMessage', seal(owner, 'send', text(group.id, 'Hub 也不可绕过封控'))));
            const history = await wire(member, '/api/messages/history', 'history', { conversationId: group.id, count: 30 });
            assert(history.messages.some(message => message.id === first.id));
            const groups = await api(admin, '/api/admin/groups?pageNumber=1&pageSize=100'); assert(groups.items.find(item => item.id === group.id).isAdministrativelyRestricted);
            assert(!outsiderEvents.changes.some(event => event.conversationId === group.id));
        });
        await check('restriction survives restart and release restores sending while preserving the original owner mute rules', async () => {
            await Promise.all(connections.map(connection => connection.stop())); await stop(); await start();
            for (const actor of actors) actor.wire = await api(actor, '/api/messages/session');
            assert((await api(owner, '/api/conversations/' + group.id)).isAdministrativelyRestricted);
            await wire(owner, '/api/messages', 'send', text(group.id, '重启后仍不可发送'), 403);
            await api(admin, route(group.id) + '/restriction', { isRestricted: false }, 'PUT');
            const detail = await api(owner, '/api/conversations/' + group.id); assert.equal(detail.isAdministrativelyRestricted, false);
            assert.equal(detail.isGroupMuted, true);
            assert.equal(detail.speechRestriction, null);
            assert.match((await api(member, '/api/conversations/' + group.id)).speechRestriction, /群主已开启全群禁言/);
            await wire(member, '/api/messages', 'send', text(group.id, '原有禁言规则仍生效'), 403);
            await api(owner, '/api/conversations/' + group.id + '/speech', { restricted: false }, 'PUT');
            await wire(owner, '/api/messages', 'send', text(group.id, '解封后恢复发送'));
        });
        await check('temporary group moderation expires automatically without changing the owner moderation settings', async () => {
            const restriction = route(group.id) + '/restriction';
            await api(admin, restriction, { mode: 'temporary' }, 'PUT', 400);
            await api(admin, restriction, { mode: 'temporary', hours: 0 }, 'PUT', 400);
            await api(admin, restriction, { mode: 'permanent', hours: 12 }, 'PUT', 400);
            await api(admin, restriction, { mode: 'permanent', isRestricted: false }, 'PUT', 400);
            await api(owner, '/api/conversations/' + group.id + '/speech', { restricted: true }, 'PUT');
            await api(admin, restriction, { mode: 'temporary', hours: 2, reason: '临时封控验收' }, 'PUT');
            const before = await api(owner, '/api/conversations/' + group.id);
            assert(before.isAdministrativelyRestricted && before.administrativeRestrictionRemainingMs > 7_100_000);
            assert(Date.parse(before.administrativeRestrictionUntil) > Date.now());
            const listed = (await api(admin, '/api/admin/groups?pageSize=100')).items.find(row => row.id === group.id);
            assert.equal(listed.isPermanentlyRestricted, false);
            assert.equal(listed.administrativeRestrictionReason, '临时封控验收');
            await wire(owner, '/api/messages', 'send', text(group.id, '临时封控禁止发送'), 403);
            setExpiry(group.id, new Date(Date.now() - 5000));
            const expired = await api(owner, '/api/conversations/' + group.id);
            assert.equal(expired.isAdministrativelyRestricted, false);
            assert.equal(expired.administrativeRestrictionUntil, null);
            assert.equal(expired.speechRestriction, null);
            assert.match((await api(member, '/api/conversations/' + group.id)).speechRestriction, /群主已开启全群禁言/);
            await wire(owner, '/api/messages', 'send', text(group.id, '到期恢复发送'));
            assert.equal((await api(admin, '/api/admin/groups?pageSize=100')).items.find(row => row.id === group.id).isAdministrativelyRestricted, false);
            await api(owner, '/api/conversations/' + group.id + '/speech', { restricted: false }, 'PUT');
        });
        await api(owner, '/api/conversations/' + group.id + '/members/' + removed.userId, undefined, 'DELETE');
        await api(offline, '/api/conversations/' + group.id, undefined, 'DELETE');
        const liveOwner = await connect(owner), liveMember = await connect(member), liveRemoved = await connect(removed);
        await check('an administrator outside the group dissolves it once and delivers a committed encrypted notice to every current member including the owner', async () => {
            assert(!(await api(admin, '/api/admin/groups?pageSize=100')).items.find(item => item.id === group.id).isAdministrativelyRestricted);
            await api(admin, route(group.id) + '/dissolve', undefined, 'POST');
            await until(() => [liveOwner, liveMember].every(events => events.messages.some(message => message.conversationId === group.id && message.content === noticeText)));
            for (const events of [liveOwner, liveMember]) {
                const notice = events.messages.find(message => message.conversationId === group.id && message.type === 99);
                assert.equal(notice.content, noticeText); assert.equal(notice.senderName, '系统管理员');
                await until(() => events.changes.some(event => event.conversationId === group.id && event.dissolvedByAdministrator));
                assert.equal(events.messages.filter(message => message.type === 99 && message.conversationId === group.id).length, 1);
            }
            assert(!liveRemoved.messages.some(message => message.conversationId === group.id));
            await api(admin, route(group.id) + '/dissolve', undefined, 'POST', 404);
            await api(admin, route(group.id) + '/restriction', { isRestricted: false }, 'PUT', 404);
            assert(!(await api(admin, '/api/admin/groups?pageSize=100')).items.some(item => item.id === group.id));
        });
        await check('owner and online/offline members can read only the administrative notice; former members, outsiders and the administrator cannot read old group messages', async () => {
            for (const actor of [owner, member, offline]) {
                const list = (await mine(actor)).find(item => item.id === group.id); assert(list.isDissolved && list.dissolvedByAdministrator);
                const detail = await api(actor, '/api/conversations/' + group.id); assert(detail.isDissolved && detail.dissolvedByAdministrator);
                const history = await wire(actor, '/api/messages/history', 'history', { conversationId: group.id, count: 30 });
                assert.equal(history.messages.length, 1); assert.equal(history.messages[0].content, noticeText); assert.equal(history.messages[0].senderName, '系统管理员');
                await wire(actor, '/api/messages', 'send', text(group.id, '解散后不可发送'), 400);
                await wire(actor, '/api/messages/search', 'search', { conversationId: group.id, keyword: '历史记录' }, 400);
            }
            for (const actor of [removed, outsider]) {
                assert(!(await mine(actor)).some(item => item.id === group.id));
                await wire(actor, '/api/messages/history', 'history', { conversationId: group.id, count: 30 }, 400);
            }
        });
        await Promise.all(connections.map(connection => connection.stop())); await stop(); await start();
        for (const actor of actors) actor.wire = await api(actor, '/api/messages/session');
        await check('administrative dissolution and its sender identity survive API restart and offline retrieval', async () => {
            for (const actor of [owner, offline]) {
                const history = await wire(actor, '/api/messages/history', 'history', { conversationId: group.id, count: 30 });
                assert.equal(history.messages[0].content, noticeText); assert.equal(history.messages[0].senderName, '系统管理员');
                assert((await mine(actor)).find(item => item.id === group.id).dissolvedByAdministrator);
            }
        });
    } finally { await Promise.allSettled(connections.map(connection => connection.stop())); }
};
