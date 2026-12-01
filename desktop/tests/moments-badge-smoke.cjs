const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { HubConnectionBuilder, LogLevel } = require('../../frontend/chat/node_modules/@microsoft/signalr');
const { _electron: electron } = require('playwright');

(async () => {
    const base = process.env.IM_TEST_API_URL || 'http://localhost:58034';
    const password = randomBytes(18).toString('base64url');
    async function api(actor, route, body, method = body ? 'POST' : 'GET', status = 200) {
        const response = await fetch(base + route, { method, headers: { 'Content-Type': 'application/json', ...(actor ? { Authorization: 'Bearer ' + actor.token } : {}) }, body: body ? JSON.stringify(body) : undefined });
        assert.equal(response.status, status, `${route}: ${response.status}`);
        if (status !== 200) return;
        const result = await response.json(); assert(result.success, result.message); return result.data;
    }
    async function register(nickname, clientType = 'pc') {
        const username = 'moment_' + randomBytes(6).toString('hex');
        return { ...await api(null, '/api/auth/register', { username, password, nickname, clientType }), username };
    }
    const reader = await register('动态角标验收', 'mobile'), friend = await register('动态好友'), stranger = await register('非好友');
    const pc = await api(null, '/api/auth/login', { username: reader.username, password, clientType: 'pc' });
    const stats = actor => api(actor, '/api/moments/stats');
    const post = (actor, content) => api(actor, '/api/moments', { content, images: [] });
    const read = (actor, id) => api(actor, '/api/moments/feed/read', { throughMomentId: id });
    assert.equal((await stats(reader)).hasUnseenMoments, false);
    const own = await post(reader, '自己的动态不亮红点');
    const hidden = await post(stranger, '非好友不可见');
    assert.equal((await stats(reader)).hasUnseenMoments, false);
    const request = await api(reader, '/api/friend-requests', { receiverId: friend.userId, message: '动态验收' });
    await api(friend, '/api/friend-requests/accept', { requestId: request.id });
    const connections = [], events = [[], []];
    let application;
    try {
        for (const [index, actor] of [pc, reader].entries()) {
            const connection = new HubConnectionBuilder().withUrl(base + '/hubs/chat', { accessTokenFactory: () => actor.token }).configureLogging(LogLevel.Error).build();
            connection.on('MomentFeedChanged', data => { events[index].push(data); });
            await connection.start(); connections.push(connection);
        }
        async function waitEvents(count) {
            const until = Date.now() + 10000;
            while (Date.now() < until && events.some(items => items.length < count)) await new Promise(resolve => setTimeout(resolve, 25));
            assert(events.every(items => items.length >= count), 'PC and mobile receive feed changes');
        }
        const first = await post(friend, '好友动态一'); await waitEvents(1);
        assert.equal((await stats(reader)).hasUnseenMoments, true);
        assert.equal((await read(pc, first.id)).hasUnseenMoments, false); await waitEvents(2);
        assert.equal((await stats(reader)).hasUnseenMoments, false, 'PC read progress is shared with mobile');
        const second = await post(friend, '好友动态二'), third = await post(friend, '好友动态三');
        assert.equal((await read(pc, second.id)).hasUnseenMoments, true, 'A newer post remains unseen');
        await read(reader, third.id); await read(pc, first.id);
        assert.equal((await stats(reader)).hasUnseenMoments, false, 'An older acknowledgement cannot regress progress');
        await api(reader, '/api/moments/feed/read', { throughMomentId: hidden.id }, 'POST', 403);
        await api(reader, '/api/moments/feed/read', { throughMomentId: own.id }, 'POST', 403);
        await api(stranger, '/api/moments/feed/read', { throughMomentId: third.id }, 'POST', 403);
        await api(null, '/api/moments/feed/read', { throughMomentId: third.id }, 'POST', 401);
        const contact = (await api(reader, '/api/contacts')).find(item => item.contactUserId === friend.userId);
        await api(reader, '/api/contacts/' + contact.id + '/block', null, 'POST');
        await post(friend, '拉黑后不应亮点'); assert.equal((await stats(reader)).hasUnseenMoments, false);
        await api(reader, '/api/contacts/' + contact.id + '/unblock', null, 'POST');
        const reverse = (await api(friend, '/api/contacts')).find(item => item.contactUserId === reader.userId);
        await api(friend, '/api/contacts/' + reverse.id + '/block', null, 'POST');
        await post(friend, '对方拉黑也不可见'); assert.equal((await stats(reader)).hasUnseenMoments, false);
        await api(friend, '/api/contacts/' + reverse.id + '/unblock', null, 'POST');
        await read(reader, (await stats(reader)).latestFriendMomentId);
        for (const connection of connections) await connection.stop();
        console.log('PASS: new-post visibility, self/stranger/block filtering, authenticated boundary, PC/mobile realtime and monotonic persistent read progress');

        const profile = await fs.mkdtemp(path.resolve('.dbg/moments-badge-ui-'));
        const serverUrl = process.env.IM_DESKTOP_TEST_SERVER_URL || base;
        await fs.writeFile(path.join(profile, 'connection.json'), JSON.stringify({ serverUrl }));
        const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
        const executable = process.env.IM_DESKTOP_TEST_EXECUTABLE;
        application = await electron.launch({ executablePath: executable || require('electron'), args: [...(executable ? [] : [path.resolve(__dirname, '..')]), '--user-data-dir=' + profile], env });
        let page = await application.firstWindow();
        if (!executable) {
            await page.locator('#server').fill(serverUrl); const next = application.waitForEvent('window');
            await page.getByRole('button', { name: '连接', exact: true }).click(); page = await next;
        }
        await page.getByText('欢迎回来', { exact: true }).waitFor();
        if (process.env.IM_DESKTOP_TEST_SERVER_URL) {
            await page.addInitScript(baseUrl => { window.__IMAPP_CONFIG__ = { baseUrl, allowInsecureHttp: true }; }, base); await page.reload();
        }
        const rendererErrors = [];
        page.on('pageerror', error => rendererErrors.push(error.message));
        await page.locator('uni-input[aria-label="用户名"] input').fill(reader.username);
        await page.locator('uni-input[aria-label="密码"] input').fill(password);
        await page.locator('.submit-btn').click(); await page.locator('.conversation-pane').waitFor();
        const window = await application.browserWindow(page); await window.evaluate(window => window.webContents.setBackgroundThrottling(false));
        const entry = page.locator('.uni-tabbar__item').nth(2), dot = entry.locator('.uni-tabbar__reddot:not(.uni-tabbar__badge)');
        await entry.locator('.uni-tabbar__reddot').waitFor({ state: 'detached' });
        await post(friend, '实时新动态红点'); await dot.waitFor();
        const size = await dot.boundingBox(); assert(size.width <= 10 && size.height <= 10 && Math.abs(size.width - size.height) < 1);
        await entry.screenshot({ path: path.resolve('output/desktop/moments-friend-post-dot.png') });
        await entry.click(); await dot.waitFor({ state: 'detached' });
        assert.equal((await stats(reader)).hasUnseenMoments, false);
        await page.locator('.uni-tabbar__item').nth(0).click();
        await post(friend, '自己发动态之前的好友动态'); await dot.waitFor();
        await post(reader, '最新一条是我自己的动态');
        assert.equal((await stats(reader)).hasUnseenMoments, false, 'A newer own post does not keep an older friend-post red dot');
        await dot.waitFor({ state: 'detached' });
        await post(friend, '点赞与新动态共存'); await dot.waitFor();
        await api(friend, '/api/moments/' + own.id + '/like', null, 'POST');
        await entry.locator('.uni-tabbar__badge').filter({ hasText: '1' }).waitFor();
        await post(reader, '自己的动态不清除点赞提醒');
        const ownPostStats = await stats(reader);
        assert.equal(ownPostStats.hasUnseenMoments, false);
        assert.equal(ownPostStats.unreadNotificationCount, 1, 'Own posts never clear interaction notifications');
        await entry.locator('.uni-tabbar__badge').filter({ hasText: '1' }).waitFor();
        await post(friend, '自己的动态之后好友又有新动态');
        await api(reader, '/api/moments/notifications/read', null, 'POST'); await dot.waitFor();
        assert.equal((await stats(reader)).hasUnseenMoments, true, 'Clearing likes cannot clear unseen posts');
        const failure = route => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ success: false, message: '动态加载失败验收' }) });
        await page.route('**/api/moments?*', failure); await entry.click();
        await page.getByText('动态加载失败验收', { exact: true }).first().waitFor();
        assert.equal((await stats(reader)).hasUnseenMoments, true);
        await page.unroute('**/api/moments?*', failure);
        await page.getByRole('button', { name: '刷新朋友圈', exact: true }).click(); await dot.waitFor({ state: 'detached' });
        await page.locator('.uni-tabbar__item').nth(0).click();
        await post(friend, '加载开始前的动态'); await dot.waitFor();
        let release, fetched;
        const gate = new Promise(resolve => { release = resolve; });
        const snapshotReady = new Promise(resolve => { fetched = resolve; });
        const delayed = async route => { const response = await route.fetch(); fetched(); await gate; await route.fulfill({ response }); };
        await page.route('**/api/moments?*', delayed);
        const requested = page.waitForResponse(response => response.url().includes('/api/moments?'));
        await entry.click();
        // Wait for the server-side snapshot to have been fetched, while holding its UI response.
        let deadline;
        await Promise.race([snapshotReady, new Promise((_, reject) => { deadline = setTimeout(() => reject(Error('Feed snapshot timed out')), 30000); })]).finally(() => clearTimeout(deadline));
        await post(friend, '加载期间发布的新动态'); release(); await requested;
        await page.waitForFunction(() => !document.querySelector('[aria-label="刷新朋友圈"]').hasAttribute('disabled'));
        assert.equal((await stats(reader)).hasUnseenMoments, true, 'A post arriving during load is not cleared');
        await dot.waitFor(); await page.unroute('**/api/moments?*', delayed);
        await page.getByRole('button', { name: '刷新朋友圈', exact: true }).click(); await dot.waitFor({ state: 'detached' });
        assert.equal((await stats(reader)).hasUnseenMoments, false);
        assert.deepEqual(rendererErrors, []);
        console.log('PASS: actual rail red dot, opening feed clears it, independent like count, failed load preserves it and a concurrent new post is retained');
    } finally {
        if (application) await application.close();
        await Promise.all(connections.map(connection => connection.stop()));
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
