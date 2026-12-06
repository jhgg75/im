const assert = require('node:assert/strict');
const signalR = require('../../frontend/chat/node_modules/@microsoft/signalr');

module.exports = async ({ api, base, createActor, admin, check }) => {
    const member = await createActor('公告验收');
    const path = '/api/admin/announcements';
    const feed = '/api/announcements';
    const title = '公告发布验收';
    const content = '仅供隔离环境检查。\n<markup>应为普通文本</markup>';
    const hub = new signalR.HubConnectionBuilder().withUrl(base + '/hubs/chat', { accessTokenFactory: () => member.token })
        .configureLogging(signalR.LogLevel.None).build();
    let changes = 0;
    hub.on('SystemAnnouncementsChanged', () => { changes++; });
    await hub.start();
    try {
        await check('announcements allow only authenticated chat readers and admin sessions for maintenance', async () => {
            await api(null, feed, undefined, 'GET', 401);
            await api(admin, feed, undefined, 'GET', 401);
            await api(member, path, undefined, 'GET', 401);
            await api(member, path, { title, content }, 'POST', 401);
            await api(admin, path, { title: ' ', content }, 'POST', 400);
            await api(admin, path, { title, content: 'a'.repeat(2001) }, 'POST', 400);
        });
        await check('draft, publish, edit, withdraw and delete enforce versions and synchronize the live feed', async () => {
            const draft = await api(admin, path, { title, content });
            assert.equal(draft.isPublished, false);
            assert(!(await api(member, feed)).some(row => row.id === draft.id));
            const route = `${path}/${draft.id}`;
            const publish = revision => api(admin, `${route}/publication`, { revision, isPublished: true }, 'PUT');
            const published = await publish(draft.revision);
            assert(published.isPublished);
            await api(admin, route, { revision: draft.revision, title, content }, 'PUT', 409);
            await api(admin, `${route}?revision=${published.revision}`, undefined, 'DELETE', 400);
            const updated = await api(admin, route, { revision: published.revision, title, content: `${content}\n已更新` }, 'PUT');
            const visible = (await api(member, feed)).find(row => row.id === draft.id);
            assert.equal(visible.revision, updated.revision);
            assert.equal(visible.content, updated.content);
            const withdrawn = await api(admin, `${route}/publication`, { revision: updated.revision, isPublished: false }, 'PUT');
            assert(!withdrawn.isPublished);
            assert(!(await api(member, feed)).some(row => row.id === draft.id));
            for (let attempt = 0; changes < 3 && attempt < 100; attempt++) await new Promise(resolve => setTimeout(resolve, 30));
            assert.equal(changes, 3, 'Only publish, published edit and withdrawal change the live feed');
            await api(admin, `${route}?revision=${withdrawn.revision}`, undefined, 'DELETE');
            assert.equal((await api(admin, `${path}?keyword=${encodeURIComponent(title)}`)).totalCount, 0);
        });
    } finally { await hub.stop(); }
};
