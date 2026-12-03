const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { createWriteStream } = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { randomBytes, createCipheriv } = require('node:crypto');
const { _electron: electron } = require('playwright');

(async () => {
    const work = await fs.mkdtemp(path.resolve('.dbg/loading-skeleton-'));
    const reservation = net.createServer();
    await new Promise(done => reservation.listen(0, '127.0.0.1', done));
    const apiBase = 'http://127.0.0.1:' + reservation.address().port;
    await new Promise(done => reservation.close(done));
    const host = spawn('dotnet', [path.resolve('backend/IMApp/src/IMApp.HttpApi.Host/bin/Release/net8.0/IMApp.HttpApi.Host.dll')], {
        cwd: work, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env,
            ASPNETCORE_ENVIRONMENT: 'Production', ASPNETCORE_URLS: apiBase, DatabaseProvider: 'SQLite', Networking__InsecureHttpOrigin: apiBase,
            ConnectionStrings__DefaultConnection: 'Data Source=' + path.join(work, 'test.db'), ChatEncryption__MediaPath: path.join(work, 'media'),
            ChatEncryption__Key: randomBytes(32).toString('base64'), Jwt__Key: randomBytes(48).toString('base64') }
    });
    const apiLog = createWriteStream(path.join(work, 'api.log')); host.stdout.pipe(apiLog); host.stderr.pipe(apiLog);
    const webRoot = path.resolve(process.env.IM_TEST_WEB_ROOT || 'frontend/chat/dist/build/h5');
    const web = http.createServer(async (request, response) => {
        const pathname = new URL(request.url, 'http://localhost').pathname;
        if (pathname.startsWith('/api/') || pathname.startsWith('/hubs/')) {
            const upstream = http.request(apiBase + request.url, { method: request.method, headers: { ...request.headers, host: new URL(apiBase).host } }, remote => { response.writeHead(remote.statusCode, remote.headers); remote.pipe(response); });
            upstream.on('error', () => { if (!response.headersSent) response.writeHead(502); response.end(); }); request.pipe(upstream); return;
        }
        if (pathname === '/static/runtime-config.js') { response.setHeader('Content-Type', 'text/javascript'); response.end('window.__IMAPP_CONFIG__={baseUrl:"",allowInsecureHttp:true}'); return; }
        const file = path.resolve(webRoot, '.' + (pathname === '/' ? '/index.html' : decodeURIComponent(pathname)));
        if (!file.startsWith(webRoot + path.sep)) { response.writeHead(403); response.end(); return; }
        try { const bytes = await fs.readFile(file); response.setHeader('Content-Type', ({ '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' })[path.extname(file)] || 'application/octet-stream'); response.end(bytes); }
        catch { response.writeHead(404); response.end(); }
    });
    web.on('upgrade', (request, socket, head) => {
        const upstream = http.request(apiBase + request.url, { headers: { ...request.headers, host: new URL(apiBase).host } });
        upstream.on('upgrade', (response, remote, remoteHead) => {
            socket.write('HTTP/1.1 101 Switching Protocols\r\n' + Object.entries(response.headers).map(([key, value]) => key + ': ' + value).join('\r\n') + '\r\n\r\n');
            if (head.length) remote.write(head); if (remoteHead.length) socket.write(remoteHead);
            socket.pipe(remote); remote.pipe(socket); socket.on('error', () => remote.destroy()); remote.on('error', () => socket.destroy());
        });
        upstream.on('error', () => socket.destroy()); upstream.on('response', () => socket.destroy()); upstream.end();
    });
    await new Promise(done => web.listen(0, '127.0.0.1', done));
    const base = 'http://127.0.0.1:' + web.address().port;
    let application;
    const held = new Set();
    try {
        for (let attempt = 0; attempt < 160; attempt++) { if (host.exitCode !== null) throw Error('Isolated API exited'); try { await fetch(apiBase); break; } catch { await new Promise(done => setTimeout(done, 100)); } }
        async function api(actor, route, body, method = body ? 'POST' : 'GET') {
            const response = await fetch(apiBase + route, { method, headers: { 'Content-Type': 'application/json', ...(actor ? { Authorization: 'Bearer ' + actor.token } : {}) }, body: body ? JSON.stringify(body) : undefined });
            const value = await response.json(); assert(response.ok && value.success, route); return value.data;
        }
        const password = randomBytes(24).toString('base64url');
        const actor = async name => ({ ...await api(null, '/api/auth/register', { username: 'skeleton_' + randomBytes(7).toString('hex'), password, nickname: name, clientType: 'pc' }), nickname: name });
        const reader = await actor('骨架屏验收'), friend = await actor('骨架屏好友');
        const request = await api(reader, '/api/friend-requests', { receiverId: friend.userId, message: '加载效果验收' });
        await api(friend, '/api/friend-requests/accept', { requestId: request.id });
        const group = await api(reader, '/api/conversations/group', { title: '骨架屏消息验收', initialMembers: [friend.userId] });
        const wire = await api(reader, '/api/messages/session');
        const nonce = randomBytes(12), cipher = createCipheriv('aes-256-gcm', Buffer.from(wire.sendKey, 'base64'), nonce); cipher.setAAD(Buffer.from('send'));
        const bytes = Buffer.concat([cipher.update(JSON.stringify({ conversationId: group.id, messageType: 1, content: '真实消息加载完成' })), cipher.final()]);
        await api(reader, '/api/messages', { session: wire.id, payload: Buffer.concat([nonce, bytes, cipher.getAuthTag()]).toString('base64') });
        await api(friend, '/api/moments', { content: '真实动态加载完成', images: [] });
        const env = { ...process.env, IM_DESKTOP_SERVER_URL: base }; delete env.ELECTRON_RUN_AS_NODE;
        application = await electron.launch({ executablePath: require('electron'), args: [path.resolve('desktop'), '--user-data-dir=' + path.join(work, 'profile')], env });
        const page = await application.firstWindow(); page.setDefaultTimeout(7000);
        const warnings = [];
        page.on('console', message => { if (/Failed to resolve component|was accessed during render/.test(message.text())) warnings.push(message.text()); });
        async function hold(pattern) {
            let releaseGate;
            const gate = new Promise(done => { releaseGate = done; }), jobs = [];
            const handler = route => { const task = (async () => { await gate; await route.continue(); })(); jobs.push(task); return task; };
            await page.route(pattern, handler);
            const release = async () => { releaseGate(); await Promise.allSettled(jobs); await page.unroute(pattern, handler); held.delete(release); };
            held.add(release); return release;
        }
        async function skeleton(label, variant) {
            const element = page.getByRole('status', { name: label, exact: true }); await element.waitFor();
            assert.equal(await element.getAttribute('aria-busy'), 'true');
            if (variant) assert((await element.getAttribute('class')).includes('skeleton-' + variant));
            const box = await element.boundingBox(); assert(box.width > 50 && box.height > 5);
            const shapes = element.locator('.skeleton-block'); assert(await shapes.count() > 0);
            const fill = await shapes.first().evaluate(element => getComputedStyle(element).backgroundColor);
            assert.notEqual(fill, 'rgba(0, 0, 0, 0)');
            return element;
        }
        async function theme(mode) {
            await page.locator('.rail-menu-button').click(); await page.getByRole('menuitem', { name: '设置', exact: true }).click();
            await page.getByRole('tab', { name: '通用', exact: true }).click(); await page.getByLabel('外观', { exact: true }).selectOption(mode);
            await page.locator('.rail-dialog-close').click();
        }
        await page.locator('uni-input[aria-label="用户名"] input').fill(reader.username);
        await page.locator('uni-input[aria-label="密码"] input').fill(password);
        const releaseList = await hold('**/api/conversations');
        await page.locator('.submit-btn').click();
        await skeleton('正在加载会话列表', 'list');
        await releaseList(); await page.locator('.conversation-row').filter({ hasText: group.title }).waitFor();
        console.log('PASS: first conversation request shows a structured skeleton and then real conversations');
        if (process.env.IM_TEST_FOCUS_STORAGE === 'true') {
            await require('./storage-links-smoke.cjs')({ page, application, api, reader, friend, group, base, work, restart: async () => {
                await application.close();
                application = await electron.launch({ executablePath: require('electron'), args: [path.resolve('desktop'), '--user-data-dir=' + path.join(work, 'profile')], env });
                const restarted = await application.firstWindow(); restarted.setDefaultTimeout(7000);
                return { page: restarted, application };
            } });
            assert.deepEqual(warnings, []); console.log('Diagnostics directory: ' + work); return;
        }
        if (process.env.IM_TEST_FOCUS_MOMENTS === 'true') {
            await theme('dark');
            await require('./moments-options-locales-smoke.cjs')({ page, application, api, reader, friend, group, base, work });
            assert.deepEqual(warnings, []);
            console.log('Diagnostics directory: ' + work);
            return;
        }
        for (const mode of ['dark', 'light']) {
            await theme(mode);
            const releaseEntry = await hold('**/assets/index.*.js');
            await page.reload({ waitUntil: 'commit' });
            await page.waitForFunction(() => document.querySelector('#app:empty'));
            const boot = await page.evaluate(() => ({ theme: document.documentElement.dataset.imTheme, fill: getComputedStyle(document.documentElement).backgroundColor, shape: getComputedStyle(document.querySelector('#app'), '::before').backgroundImage }));
            assert.equal(boot.theme, mode); assert.notEqual(boot.shape, 'none');
            if (mode === 'dark') assert.equal(boot.fill, 'rgb(30, 30, 31)');
            await page.screenshot({ path: path.join(work, mode + '-startup.png') });
            await releaseEntry(); await page.locator('.conversation-row').filter({ hasText: group.title }).waitFor();
            const releaseChunk = await hold('**/assets/pages-contacts-contacts.*.js');
            const releaseContacts = await hold('**/api/contacts');
            const releaseGroups = await hold('**/api/conversations/groups');
            const releaseRequests = await hold('**/api/friend-requests');
            await page.locator('.uni-tabbar__item').nth(1).click();
            const loader = page.locator('.uni-async-loading'); await loader.waitFor();
            const initial = await loader.evaluate(element => ({ background: getComputedStyle(element).backgroundColor, shapes: getComputedStyle(element.querySelector('.uni-loading')).backgroundImage, route: element.closest('uni-page')?.dataset.page }));
            assert.notEqual(initial.shapes, 'none');
            if (mode === 'dark') assert.equal(initial.background, 'rgb(30, 30, 31)');
            await page.screenshot({ path: path.join(work, mode + '-route.png') });
            await releaseChunk();
            for (const name of ['新的朋友', '群聊', '联系人']) {
                const section = page.locator('.directory-group-toggle').filter({ hasText: name });
                if (await section.getAttribute('aria-expanded') !== 'true') await section.click();
            }
            await skeleton('正在加载好友申请'); await skeleton('正在加载群聊'); await skeleton('正在加载联系人');
            await page.screenshot({ path: path.join(work, mode + '-contacts.png') });
            await Promise.all([releaseContacts(), releaseGroups(), releaseRequests()]);
            await page.locator('.directory-item').filter({ hasText: '@' + friend.username }).waitFor();
            await page.waitForFunction(() => !document.querySelector('.directory-sidebar .loading-skeleton'));
            assert.equal(await page.locator('.directory-sidebar .loading-skeleton').count(), 0);
            await page.locator('.uni-tabbar__item').nth(0).click();
            const releaseHistory = await hold('**/api/messages/history');
            await page.locator('.conversation-row').filter({ hasText: group.title }).click();
            await skeleton('正在加载聊天消息', 'messages');
            await page.screenshot({ path: path.join(work, mode + '-messages.png') });
            await releaseHistory(); await page.locator('.bubble').filter({ hasText: '真实消息加载完成' }).waitFor();
            assert.equal(await page.getByRole('status', { name: '正在加载聊天消息', exact: true }).count(), 0);
            const releaseFeed = await hold('**/api/moments?**');
            await page.locator('.uni-tabbar__item').nth(2).click();
            await skeleton('正在加载朋友圈', 'moments');
            assert.equal(await page.locator('[aria-label="刷新朋友圈"]').evaluate(element => getComputedStyle(element).backgroundColor), 'rgba(0, 0, 0, 0)');
            await page.screenshot({ path: path.join(work, mode + '-moments.png') });
            await page.emulateMedia({ reducedMotion: 'reduce' });
            assert.equal(await page.locator('.skeleton-moments').evaluate(element => getComputedStyle(element).animationName), 'none');
            await page.emulateMedia({ reducedMotion: 'no-preference' });
            await releaseFeed(); await page.locator('.moment-content').filter({ hasText: '真实动态加载完成' }).waitFor();
            await page.locator('[aria-label="刷新朋友圈"]').click();
            assert.equal(await page.getByRole('status', { name: '正在加载朋友圈', exact: true }).count(), 0);
            assert(await page.locator('.moment-content').filter({ hasText: '真实动态加载完成' }).isVisible());
            await page.locator('.uni-tabbar__item').nth(0).click();
            assert(await page.locator('.conversation-row').filter({ hasText: group.title }).isVisible());
            assert.equal(await page.getByRole('status', { name: '正在加载会话列表', exact: true }).count(), 0);
            console.log('PASS: ' + mode + ' startup, lazy route, contacts, requests, groups, messages and feed skeletons; cached data stays visible');
        }
        await require('./media-picker-recovery-smoke.cjs')({ page, application, base, group, work });
        const releasePicker = await hold('**/api/contacts');
        await page.locator('.desktop-add-btn').click(); await page.locator('.quick-item').filter({ hasText: '发起群聊' }).click();
        await skeleton('正在加载联系人');
        await page.screenshot({ path: path.join(work, 'group-picker.png') });
        await page.locator('.group-dialog-cancel').click(); await releasePicker();
        assert.equal(await page.locator('.create-group-dialog').count(), 0);
        const releaseSearch = await hold('**/api/users/search?**');
        await page.locator('.desktop-add-btn').click(); await page.locator('.quick-item').filter({ hasText: '添加朋友' }).click();
        await page.locator('.dialog-search-input input').fill('骨架屏'); await page.locator('.dialog-search-button').click();
        await skeleton('正在搜索用户'); await releaseSearch();
        await page.locator('.dialog-person-name').filter({ hasText: friend.nickname }).waitFor(); await page.locator('.dialog-close').click();
        const releaseProfile = await hold('**/api/users/*/profile-card');
        await page.locator('.rail-profile').click(); await skeleton('正在加载用户资料', 'profile');
        await releaseProfile(); await page.locator('.profile-card-name').filter({ hasText: reader.nickname }).waitFor(); await page.locator('.profile-close').click();
        await page.locator('.conversation-row').filter({ hasText: group.title }).click();
        await page.locator('.more-btn').click();
        const releaseInvite = await hold('**/api/contacts');
        await page.locator('[aria-label="添加群成员"]').click();
        await skeleton('正在加载联系人');
        assert.equal(await page.locator('.group-dialog-confirm').isDisabled(), true);
        await page.locator('.group-dialog-cancel').click(); await releaseInvite();
        assert.equal(await page.locator('.invite-members-dialog').count(), 0);
        await page.keyboard.press('Escape');
        const releaseNotifications = await hold('**/api/moments/notifications?**');
        await page.locator('.uni-tabbar__item').nth(2).click(); await page.locator('[aria-label="朋友圈互动"]').click();
        await skeleton('正在加载朋友圈互动'); await releaseNotifications();
        await page.locator('[aria-label="关闭互动消息"]').click();
        console.log('PASS: group creation/invitation, friend search, profile and notification skeletons; pending invitations cannot submit or reopen after closing');
        await page.locator('.uni-tabbar__item').nth(1).click();
        const failGroups = route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, message: '群聊暂时不可用' }) });
        await page.route('**/api/conversations/groups', failGroups);
        await page.reload();
        await page.locator('.directory-group-toggle').filter({ hasText: '群聊' }).click();
        await page.locator('.directory-retry').filter({ hasText: '群聊暂时不可用' }).waitFor();
        assert.equal(await page.getByRole('status', { name: '正在加载群聊', exact: true }).count(), 0);
        await page.unroute('**/api/conversations/groups', failGroups);
        await page.locator('.directory-retry').filter({ hasText: '群聊暂时不可用' }).click();
        await page.locator('.directory-item').filter({ hasText: group.title }).waitFor();
        console.log('PASS: failed group load exits the skeleton, exposes retry and recovers to real data');
        await page.locator('.uni-tabbar__item').nth(0).click();
        const emptyGroup = await api(friend, '/api/conversations/group', { title: '空消息骨架验收', initialMembers: [reader.userId] });
        const failHistory = route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, message: '聊天记录暂时不可用' }) });
        await page.route('**/api/messages/history', failHistory);
        await page.locator('.conversation-row').filter({ hasText: emptyGroup.title }).click();
        await page.locator('.message-load-error').filter({ hasText: '聊天记录暂时不可用' }).waitFor();
        const retry = page.locator('.message-retry');
        const retryBox = await retry.boundingBox();
        assert(retryBox.height <= 28 && retryBox.width <= 90, 'Retry should be a compact action');
        await page.screenshot({ path: path.join(work, 'compact-history-retry.png') });
        assert.equal(await page.getByRole('status', { name: '正在加载聊天消息', exact: true }).count(), 0);
        assert(await page.locator('.native-scroll').evaluate(element => element.scrollHeight - element.clientHeight <= 1));
        await page.unroute('**/api/messages/history', failHistory);
        await page.locator('.message-load-error').getByText('重新加载', { exact: true }).click();
        await page.locator('.message-stack-wrap .empty-card').waitFor();
        assert.equal(await page.locator('.message-load-error').count(), 0);
        console.log('PASS: message failure has a retry without a blank scroll area; an empty history exits loading to the real empty state');
        await theme('dark');
        const mainWindow = await application.browserWindow(page);
        await mainWindow.evaluate(window => { window.setMinimumSize(320, 320); window.setSize(390, 844); });
        const releaseMobileGroups = await hold('**/api/conversations');
        await page.goto(base + '/#/pages/group/list/list'); await skeleton('正在加载群聊');
        await page.screenshot({ path: path.join(work, 'mobile-groups.png') });
        await releaseMobileGroups(); await page.locator('.group-row').filter({ hasText: group.title }).waitFor();
        const releaseMobileFriends = await hold('**/api/friend-requests');
        await page.goto(base + '/#/pages/friends/new/new'); await skeleton('正在加载好友申请');
        await releaseMobileFriends(); await page.locator('.person-name').filter({ hasText: friend.nickname }).waitFor();
        const releaseMobileHistory = await hold('**/api/messages/history');
        await page.goto(base + '/#/pages/chat/chat?id=' + group.id + '&title=' + encodeURIComponent(group.title));
        await skeleton('正在加载聊天消息', 'messages');
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        assert.equal(await page.evaluate(() => document.documentElement.dataset.imTheme), 'dark');
        await page.screenshot({ path: path.join(work, 'mobile-messages.png') });
        await releaseMobileHistory(); await page.locator('.bubble').filter({ hasText: '真实消息加载完成' }).waitFor();
        console.log('PASS: narrow-screen group, friend-request and message skeletons stay within the viewport and retain dark appearance');
        const failChunk = route => route.fulfill({ status: 503, contentType: 'text/javascript', body: '' });
        await page.route('**/assets/pages-settings-settings.*.js', failChunk);
        await page.goto(base + '/#/pages/settings/settings'); await page.locator('.uni-async-error').waitFor();
        assert.equal(await page.locator('.uni-async-error').evaluate(element => getComputedStyle(element).backgroundColor), 'rgb(30, 30, 31)');
        assert.equal(await page.locator('.uni-async-loading').count(), 0);
        await page.unroute('**/assets/pages-settings-settings.*.js', failChunk);
        await page.locator('.uni-async-error').click(); await page.locator('.settings-title').waitFor();
        console.log('PASS: a failed lazy page exits its skeleton to a dark error state and reloads successfully on retry');
        await require('./moments-options-locales-smoke.cjs')({ page, application, api, reader, friend, group, base, work });
        assert.deepEqual(warnings, []);
        console.log('Diagnostics directory: ' + work);
    } catch (error) {
        if (application) {
            const page = await application.firstWindow();
            await page.screenshot({ path: path.join(work, 'failure.png') });
            await fs.writeFile(path.join(work, 'failure.json'), JSON.stringify(await page.evaluate(() => {
                let component = document.querySelector('.chat-shell')?.__vueParentComponent;
                while (component && typeof component.proxy?.loadHistory !== 'function') component = component.parent;
                const chat = component?.proxy;
                return { url: location.href, html: document.documentElement.outerHTML, chat: chat && { hasMore: chat.hasMore, historyLoading: chat.historyLoading, historyError: chat.historyError, count: chat.messages.length, disposed: chat.disposed, initialScrollPending: chat.initialScrollPending }, backgrounds: [...document.querySelectorAll('html, body, uni-page, uni-page-body, .uni-async-loading')].map(element => ({ tag: element.tagName, background: getComputedStyle(element).backgroundColor, box: element.getBoundingClientRect().toJSON() })) };
            }), null, 2));
            console.error('Failure diagnostics: ' + work);
        }
        throw error;
    } finally {
        await Promise.allSettled([...held].map(release => release()));
        if (application) await application.close();
        web.closeAllConnections(); await new Promise(done => web.close(done));
        if (host.exitCode === null) { const ended = new Promise(done => host.once('exit', done)); host.kill(); await ended; }
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
