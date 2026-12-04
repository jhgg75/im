const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { createWriteStream } = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { randomBytes, createCipheriv, createDecipheriv } = require('node:crypto');
const { _electron: electron } = require('playwright');

(async () => {
    const work = await fs.mkdtemp(path.resolve('.dbg/chat-stability-'));
    const reservation = net.createServer(); await new Promise(done => reservation.listen(0, '127.0.0.1', done));
    const apiBase = 'http://127.0.0.1:' + reservation.address().port; await new Promise(done => reservation.close(done));
    const dll = path.resolve(process.env.IM_TEST_API_DLL || 'backend/IMApp/src/IMApp.HttpApi.Host/bin/Release/net8.0/IMApp.HttpApi.Host.dll');
    const host = spawn('dotnet', [dll], { cwd: work, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env,
        ASPNETCORE_ENVIRONMENT: 'Production', ASPNETCORE_URLS: apiBase, DatabaseProvider: 'SQLite', Networking__InsecureHttpOrigin: apiBase,
        ConnectionStrings__DefaultConnection: 'Data Source=' + path.join(work, 'test.db'), ChatEncryption__MediaPath: path.join(work, 'media'),
        ChatEncryption__Key: randomBytes(32).toString('base64'), Jwt__Key: randomBytes(48).toString('base64') } });
    const hostLog = createWriteStream(path.join(work, 'api.log')); host.stdout.pipe(hostLog); host.stderr.pipe(hostLog);
    const webRoot = path.resolve(process.env.IM_TEST_WEB_ROOT || 'frontend/chat/dist/build/h5');
    const web = http.createServer(async (request, response) => {
        const pathname = new URL(request.url, 'http://localhost').pathname;
        if (pathname.startsWith('/api/') || pathname.startsWith('/hubs/')) {
            const upstream = http.request(apiBase + request.url, { method: request.method, headers: { ...request.headers, host: new URL(apiBase).host } }, remote => { response.writeHead(remote.statusCode, remote.headers); remote.pipe(response); });
            upstream.on('error', () => { if (!response.headersSent) response.writeHead(502); response.end(); }); request.pipe(upstream); return;
        }
        if (pathname === '/static/runtime-config.js') { response.setHeader('Content-Type', 'text/javascript'); response.end('window.__IMAPP_CONFIG__=' + JSON.stringify({ baseUrl: '', allowInsecureHttp: true })); return; }
        const file = path.resolve(webRoot, '.' + (pathname === '/' ? '/index.html' : decodeURIComponent(pathname)));
        if (!file.startsWith(webRoot + path.sep)) { response.writeHead(403); response.end(); return; }
        try { const bytes = await fs.readFile(file); response.setHeader('Content-Type', ({ '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' })[path.extname(file)] || 'application/octet-stream'); response.end(bytes); }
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
    const webBase = 'http://127.0.0.1:' + web.address().port;
    let application;
    const failures = [];
    const check = async (name, action) => { try { await action(); console.log('PASS: ' + name); } catch (error) { failures.push(name); console.error('FAIL: ' + name + ': ' + error.message); } };
    try {
        for (let i = 0; i < 160; i++) { if (host.exitCode !== null) throw Error('Isolated API exited: ' + (await fs.readFile(path.join(work, 'api.log'), 'utf8')).slice(-1200)); try { await fetch(apiBase); break; } catch { await new Promise(done => setTimeout(done, 100)); } }
        async function api(actor, route, body, method = body ? 'POST' : 'GET') {
            const response = await fetch(apiBase + route, { method, headers: { 'Content-Type': 'application/json', ...(actor ? { Authorization: 'Bearer ' + actor.token } : {}) }, body: body ? JSON.stringify(body) : undefined });
            const value = await response.json(); assert(response.ok && value.success, route + ': ' + value.message); return value.data;
        }
        const password = randomBytes(24).toString('base64url');
        async function actor(nickname) { const user = await api(null, '/api/auth/register', { username: 'stable_' + randomBytes(8).toString('hex'), password, nickname, clientType: 'pc' }); user.wire = await api(user, '/api/messages/session'); return user; }
        async function send(user, conversationId, content) {
            const nonce = randomBytes(12), cipher = createCipheriv('aes-256-gcm', Buffer.from(user.wire.sendKey, 'base64'), nonce); cipher.setAAD(Buffer.from('send'));
            const encrypted = Buffer.concat([cipher.update(JSON.stringify({ conversationId, messageType: 1, content })), cipher.final()]);
            return api(user, '/api/messages', { session: user.wire.id, payload: Buffer.concat([nonce, encrypted, cipher.getAuthTag()]).toString('base64') });
        }
        const reader = await actor('滚动验收'), sender = await actor('Thread.Sleep(86400000) 很长的群成员昵称');
        const group = await api(reader, '/api/conversations/group', { title: '分页与表情回归', initialMembers: [sender.userId] });
        for (let i = 1; i <= 75; i++) await send(reader, group.id, '分页消息 ' + String(i).padStart(3, '0'));
        const env = { ...process.env, IM_DESKTOP_SERVER_URL: webBase }; delete env.ELECTRON_RUN_AS_NODE;
        application = await electron.launch({ executablePath: require('electron'), args: [path.resolve('desktop'), '--user-data-dir=' + path.join(work, 'profile')], env });
        const page = await application.firstWindow(); page.setDefaultTimeout(20000);
        await page.locator('uni-input[aria-label="用户名"] input').fill(reader.username);
        await page.locator('uni-input[aria-label="密码"] input').fill(password); await page.locator('.submit-btn').click();
        await page.locator('.conversation-row').filter({ hasText: group.title }).click().catch(async error => {
            console.error('UI diagnosis:', page.url(), await page.locator('body').innerText()); throw error;
        });
        await page.locator('.message-stack-wrap:not(.initial-positioning)').waitFor();
        await page.waitForTimeout(300);
        const scroll = page.locator('.native-scroll'), box = await scroll.boundingBox();
        let release, calls = 0; const gate = new Promise(done => { release = done; });
        const delay = async route => { calls++; const response = await route.fetch(); await gate; await route.fulfill({ response }); };
        await page.route('**/api/messages/history', delay);
        const request = page.waitForRequest(request => new URL(request.url()).pathname === '/api/messages/history');
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.wheel(0, -10000); await request;
        await page.waitForFunction(() => document.querySelector('.native-scroll').scrollTop < 2);
        await page.mouse.wheel(0, 120); await page.waitForFunction(() => document.querySelector('.native-scroll').scrollTop > 100);
        await send(sender, group.id, '请求等待期间的新消息');
        await page.locator('.message-row').filter({ hasText: '请求等待期间的新消息' }).waitFor();
        const anchor = await scroll.evaluate(element => { const top = element.getBoundingClientRect().top; const row = [...element.querySelectorAll('.message-row')].find(row => row.getBoundingClientRect().bottom > top); return { id: row.id, top: row.getBoundingClientRect().top }; });
        release(); await page.waitForFunction(() => document.querySelectorAll('.message-row').length === 61);
        await check('pagination preserves the CURRENT visible row after scrolling and realtime append during a slow request', async () => {
            const after = await page.locator('[id="' + anchor.id + '"]').boundingBox();
            assert(Math.abs(after.y - anchor.top) <= 1, `Visible row jumped ${after.y - anchor.top}px`);
        });
        await page.mouse.wheel(0, -28);
        await page.waitForTimeout(35);
        const position = await scroll.evaluate(element => element.scrollTop);
        await page.waitForTimeout(230);
        await check('pagination never rewinds a wheel movement after the DOM prepend', async () => assert(Math.abs(await scroll.evaluate(element => element.scrollTop) - position) <= 1, 'A delayed restoration overwrote the user scroll'));
        assert.equal(calls, 1); await page.unroute('**/api/messages/history', delay);
        await send(sender, group.id, '[微笑][捂脸]');
        const window = await application.browserWindow(page); await window.evaluate(window => { window.setMinimumSize(320, 320); window.setSize(390, 844); });
        await page.goto(webBase + '/#/pages/index/index');
        await page.locator('.conversation-item, .conversation-row').filter({ hasText: group.title }).first().click();
        const emoji = page.locator('.bubble:not(.mine) [data-emoji-text="[微笑][捂脸]"]'); await emoji.waitFor();
        await check('mobile incoming emoji bubble hugs its content despite a long sender name', async () => {
            const shape = await emoji.evaluate(element => { const bubble = element.closest('.bubble'), bounds = bubble.getBoundingClientRect(), style = getComputedStyle(bubble), glyphs = [...element.querySelectorAll('.emoji-asset')].map(e => e.getBoundingClientRect()); return { width: bounds.width, glyphWidth: glyphs.at(-1).right - glyphs[0].left, padding: parseFloat(style.paddingLeft) + parseFloat(style.paddingRight), nodes: [...bubble.childNodes].filter(e => e.nodeType === 3).map(e => e.textContent) }; });
            assert(shape.width - shape.glyphWidth - shape.padding <= 2, JSON.stringify(shape));
        });
        if (!process.argv.includes('--baseline')) {
            await window.evaluate(window => window.setSize(1180, 800));
            await page.goto(webBase + '/#/pages/index/index');
            const appearance = locator => locator.evaluate(async element => {
                await new Promise(requestAnimationFrame);
                const style = getComputedStyle(element);
                return { background: style.backgroundColor, color: style.color };
            });
            async function assertMenuItem(item, selected) {
                const actual = await appearance(item);
                assert.deepEqual(actual, selected, await item.evaluate(element => JSON.stringify({
                    label: element.textContent, hover: element.matches(':hover'), focused: element === document.activeElement,
                    panel: element.closest('.context-menu-panel')?.className
                })));
                const icon = item.locator('.ui-icon');
                if (await icon.count()) assert.equal(await icon.evaluate(element => getComputedStyle(element).filter), 'brightness(0) invert(1)');
                assert.equal(await item.evaluate(element => getComputedStyle(element).outlineStyle), 'none');
            }
            async function assertSingleHighlight(selected) {
                const highlighted = await page.locator('.context-menu-action').evaluateAll((elements, background) => elements.filter(element => getComputedStyle(element).backgroundColor === background).length, selected.background);
                assert.equal(highlighted, 1);
            }
            for (const theme of ['light', 'dark']) {
                await page.locator('.rail-menu-button').click(); await page.getByRole('menuitem', { name: '设置', exact: true }).click();
                await page.getByRole('tab', { name: '通用', exact: true }).click(); await page.getByLabel('外观', { exact: true }).selectOption(theme);
                await page.locator('.rail-dialog-close').click();
                const row = page.locator('.conversation-row').filter({ hasText: group.title }); await row.click();
                const selected = await row.evaluate(element => ({ background: getComputedStyle(element).backgroundColor, color: getComputedStyle(element.querySelector('.name')).color }));
                await check(theme + ' context menu hover and keyboard colors equal the selected conversation without double highlighting', async () => {
                    await row.click({ button: 'right' });
                    const actions = page.locator('.context-menu-action:not([disabled])');
                    for (let i = 0; i < await actions.count(); i++) {
                        await actions.nth(i).hover();
                        await assertMenuItem(actions.nth(i), selected);
                        await assertSingleHighlight(selected);
                    }
                    await page.keyboard.press('Home');
                    await assertMenuItem(page.locator('.context-menu-action:focus'), selected);
                    await assertSingleHighlight(selected);
                    await page.keyboard.press('ArrowDown');
                    await assertMenuItem(page.locator('.context-menu-action:focus'), selected);
                    await assertSingleHighlight(selected);
                    await actions.first().hover();
                    await assertMenuItem(actions.first(), selected);
                    await assertSingleHighlight(selected);
                    await page.screenshot({ path: path.join(work, 'context-menu-' + theme + '.png') });
                    await page.keyboard.press('Escape');
                    await page.locator('.bubble').last().click({ button: 'right' });
                    const messageActions = page.locator('.context-menu-action:not([disabled])');
                    for (let i = 0; i < await messageActions.count(); i++) {
                        await messageActions.nth(i).hover();
                        await assertMenuItem(messageActions.nth(i), selected);
                    }
                    await page.getByRole('menuitem', { name: '收藏', exact: true }).click();
                    await page.locator('.favorites-btn').click();
                    await page.locator('.favorite-row').first().click({ button: 'right' });
                    const favoriteActions = page.locator('.context-menu-action:not([disabled])');
                    for (let i = 0; i < await favoriteActions.count(); i++) {
                        await favoriteActions.nth(i).hover();
                        await assertMenuItem(favoriteActions.nth(i), selected);
                    }
                    await page.keyboard.press('Escape');
                    await page.locator('.collection-footer [role="button"]').last().click();
                    await page.locator('.rail-menu-button').click();
                    const settingsAction = page.getByRole('menuitem', { name: '设置', exact: true });
                    await settingsAction.hover(); await assertMenuItem(settingsAction, selected);
                    await page.keyboard.press('Escape');
                    await page.locator('.desktop-add-btn').click();
                    const quickActions = page.locator('.quick-item');
                    for (let i = 0; i < await quickActions.count(); i++) {
                        await quickActions.nth(i).hover();
                        await assertMenuItem(quickActions.nth(i), selected);
                    }
                    await page.locator('.quick-menu-mask').click({ position: { x: 400, y: 300 } });
                    await page.locator('.message-row .avatar').last().click({ button: 'right' });
                    const memberActions = page.locator('.context-menu-action:not([disabled])');
                    for (let i = 0; i < await memberActions.count(); i++) {
                        await memberActions.nth(i).hover();
                        await assertMenuItem(memberActions.nth(i), selected);
                    }
                    await page.keyboard.press('Escape');
                    await page.locator('.more-btn').click();
                    await page.locator('#detail-member-' + sender.userId).click({ button: 'right' });
                    const sheetItems = page.locator('uni-actionsheet .uni-actionsheet__cell').filter({ visible: true });
                    await sheetItems.first().waitFor();
                    for (let i = 0; i < await sheetItems.count(); i++) {
                        await sheetItems.nth(i).hover();
                        await assertMenuItem(sheetItems.nth(i), selected);
                    }
                    await page.locator('.uni-actionsheet__mask').click({ position: { x: 400, y: 300 } });
                    await page.keyboard.press('Escape');
                });
            }
            const lifecycle = await api(sender, '/api/conversations/group', { title: '入群与解散回归' });
            let releaseGroups, directoryCalls = 0, directoryReleased;
            const groupGate = new Promise(done => { releaseGroups = done; });
            const directoryDone = new Promise(done => { directoryReleased = done; });
            const delayDirectory = async route => {
                const first = directoryCalls++ === 0;
                const response = await route.fetch();
                if (first) await groupGate;
                await route.fulfill({ response });
                if (first) directoryReleased();
            };
            await page.route('**/api/conversations/groups', delayDirectory);
            const directoryRequest = page.waitForRequest(request => new URL(request.url()).pathname === '/api/conversations/groups');
            await page.locator('.uni-tabbar__item').nth(1).click(); await directoryRequest;
            await api(sender, '/api/conversations/' + lifecycle.id + '/members', { userId: reader.userId });
            const section = page.locator('.directory-group-toggle').filter({ hasText: '群聊' });
            if (await section.getAttribute('aria-expanded') !== 'true') await section.click();
            await page.locator('.directory-item').filter({ hasText: lifecycle.title }).waitFor();
            releaseGroups(); await directoryDone;
            await page.unroute('**/api/conversations/groups', delayDirectory); await page.waitForTimeout(120);
            await check('a newly invited member sees the group without a message, including a stale directory response race', async () => {
                assert(directoryCalls >= 2); assert(await page.locator('.directory-item').filter({ hasText: lifecycle.title }).isVisible());
            });
            await page.locator('.uni-tabbar__item').nth(0).click();
            await page.locator('.conversation-row').filter({ hasText: lifecycle.title }).click();
            await send(sender, lifecycle.id, '解散前的回归消息'); await page.locator('.bubble').filter({ hasText: '解散前的回归消息' }).waitFor();
            await api(sender, '/api/conversations/' + lifecycle.id + '?dissolveGroup=true', null, 'DELETE');
            await check('online dissolution clears old content and replaces the composer with the persisted read-only notice', async () => {
                await page.locator('.system-message').filter({ hasText: '群主已解散该群聊' }).waitFor();
                await page.locator('.composer-restricted').filter({ hasText: '群聊已解散' }).waitFor();
                assert.equal(await page.locator('.message-row').count(), 0); assert.equal(await page.locator('.composer-input').count(), 0);
                assert.equal(await page.locator('.more-btn').count(), 0); assert((await page.locator('.chat-title').textContent()).includes('已解散'));
            });
            const missed = await api(sender, '/api/conversations/group', { title: '离线解散回归', initialMembers: [reader.userId] });
            await page.goto(webBase + '/static/runtime-config.js');
            await api(sender, '/api/conversations/' + missed.id + '?dissolveGroup=true', null, 'DELETE');
            await page.goto(webBase + '/#/pages/index/index');
            await page.locator('.conversation-row').filter({ hasText: missed.title }).click();
            await check('a client absent during dissolution sees the notice after returning to IM', async () => {
                await page.locator('.system-message').filter({ hasText: '群主已解散该群聊' }).waitFor();
                await page.locator('.composer-restricted').filter({ hasText: '群聊已解散' }).waitFor();
                assert.equal(await page.locator('.message-row').count(), 0);
            });
            await page.locator('.uni-tabbar__item').nth(1).click();
            if (await section.getAttribute('aria-expanded') !== 'true') await section.click();
            await check('dissolved notices remain in chat but are absent from the joined-group directory', async () => {
                await page.locator('.directory-item').filter({ hasText: group.title }).waitFor();
                assert.equal(await page.locator('.directory-item').filter({ hasText: missed.title }).count(), 0);
            });
            const ownerMobile = await api(null, '/api/auth/login', { username: reader.username, password, clientType: 'mobile' });
            const owned = await api(ownerMobile, '/api/conversations/group', { title: '群主按钮解散回归', initialMembers: [sender.userId] });
            await page.locator('.uni-tabbar__item').nth(0).click();
            await page.locator('.conversation-row').filter({ hasText: owned.title }).click();
            await page.locator('.more-btn').click();
            const dissolveButton = page.locator('.detail-danger-btn');
            assert.equal((await dissolveButton.textContent()).trim(), '解散群聊');
            await dissolveButton.click();
            await page.locator('.uni-modal').waitFor();
            const [deleteResponse] = await Promise.all([
                page.waitForResponse(response => new URL(response.url()).pathname === '/api/conversations/' + owned.id && response.request().method() === 'DELETE'),
                page.locator('.uni-modal__btn_primary').click()
            ]);
            await check('the real owner confirmation sends the dissolve query and removes the group for both members', async () => {
                assert.equal(new URL(deleteResponse.url()).searchParams.get('dissolveGroup'), 'true');
                assert.equal((await deleteResponse.json()).data.message, '群聊已解散');
                for (const member of [ownerMobile, sender]) assert(!(await api(member, '/api/conversations/groups')).some(item => item.id === owned.id));
                assert((await api(sender, '/api/conversations/' + owned.id)).isDissolved);
                await assert.rejects(() => send(sender, owned.id, '解散后不允许发送'));
            });
            const ownerRemote = await api(ownerMobile, '/api/conversations/group', { title: '群主跨端解散回归', initialMembers: [sender.userId] });
            await window.evaluate(window => window.setSize(390, 844));
            await page.goto(webBase + '/#/pages/chat/chat?id=' + ownerRemote.id);
            await page.locator('.more-btn').waitFor();
            await api(ownerMobile, '/api/conversations/' + ownerRemote.id, { dissolveGroup: true }, 'DELETE');
            await check('the owner other session also becomes read-only when a legacy client dissolves the group', async () => {
                await page.locator('.composer-restricted').filter({ hasText: '群聊已解散' }).waitFor();
                assert.equal(await page.locator('.composer-input').count(), 0);
                assert.equal(await page.locator('.more-btn').count(), 0);
            });
            await page.goto(webBase + '/#/pages/group/list/list');
            await check('the mobile joined-group directory excludes every dissolution notice', async () => {
                await page.locator('.group-row').filter({ hasText: group.title }).waitFor();
                for (const deletedGroup of [lifecycle, missed, owned, ownerRemote]) assert.equal(await page.locator('.group-row').filter({ hasText: deletedGroup.title }).count(), 0);
            });
        }
        console.log('Diagnostics directory: ' + work);
        if (process.argv.includes('--baseline')) assert(failures.length >= 2, 'Expected the reported regressions in the baseline');
        else assert.deepEqual(failures, []);
    } finally {
        if (application) await application.close();
        web.closeAllConnections(); await new Promise(done => web.close(done));
        if (host.exitCode === null) { const ended = new Promise(done => host.once('exit', done)); host.kill(); await ended; }
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
