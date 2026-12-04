// Run through: node tests/acceptance/stickers-upload-acceptance.mjs --ui
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { _electron: electron } = require('playwright');
module.exports = async ({ base, owner, peer, password, api, wire, work }) => {
    const webRoot = path.resolve('frontend/chat/dist/build/h5');
    const sockets = new Set();
    const web = http.createServer(async (request, response) => {
        const pathname = new URL(request.url, 'http://localhost').pathname;
        if (pathname.startsWith('/api/') || pathname.startsWith('/hubs/')) {
            const upstream = http.request(base + request.url, { method: request.method, headers: { ...request.headers, host: new URL(base).host } }, remote => { response.writeHead(remote.statusCode, remote.headers); remote.pipe(response); });
            upstream.on('error', () => { if (!response.headersSent) response.writeHead(502); response.end(); }); request.pipe(upstream); return;
        }
        if (pathname === '/static/runtime-config.js') { response.setHeader('Content-Type', 'text/javascript'); response.end('window.__IMAPP_CONFIG__=' + JSON.stringify({ baseUrl: '', allowInsecureHttp: true })); return; }
        const file = path.resolve(webRoot, '.' + (pathname === '/' ? '/index.html' : decodeURIComponent(pathname)));
        if (!file.startsWith(webRoot + path.sep)) { response.writeHead(403); response.end(); return; }
        try { const bytes = await fs.readFile(file); response.setHeader('Content-Type', ({ '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.json': 'application/json' })[path.extname(file)] || 'application/octet-stream'); response.end(bytes); }
        catch { response.writeHead(404); response.end(); }
    });
    web.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
    web.on('upgrade', (request, socket, head) => {
        const upstream = http.request(base + request.url, { headers: { ...request.headers, host: new URL(base).host } });
        upstream.on('upgrade', (response, remote, remoteHead) => {
            socket.write('HTTP/1.1 101 Switching Protocols\r\n' + Object.entries(response.headers).map(([key, value]) => key + ': ' + value).join('\r\n') + '\r\n\r\n');
            if (head.length) remote.write(head); if (remoteHead.length) socket.write(remoteHead);
            socket.pipe(remote); remote.pipe(socket); socket.on('error', () => remote.destroy()); remote.on('error', () => socket.destroy());
        });
        upstream.on('error', () => socket.destroy()); upstream.on('response', () => socket.destroy()); upstream.end();
    });
    await new Promise(done => web.listen(0, '127.0.0.1', done));
    const webBase = 'http://127.0.0.1:' + web.address().port;
    let application, page;
    try {
        const selection = await api(owner, '/api/stickers/mine'); await api(owner, '/api/stickers/mine', { revision: selection.revision, groups: [] }, 'PUT');
        peer.wire = await api(peer, '/api/messages/session');
        const group = await api(owner, '/api/conversations/group', { title: '表情与秒传界面验收', initialMembers: [peer.userId] });
        for (const person of [owner, peer]) await wire(person, '/api/messages', 'send', { conversationId: group.id, messageType: 1, content: 'https://github.com/zhaoolee/ChineseBQB' });
        const env = { ...process.env, IM_DESKTOP_SERVER_URL: webBase }; delete env.ELECTRON_RUN_AS_NODE;
        application = await electron.launch({ executablePath: process.env.IM_DESKTOP_TEST_EXECUTABLE || require('electron'), args: process.env.IM_DESKTOP_TEST_EXECUTABLE ? ['--user-data-dir=' + path.join(work, 'profile')] : [path.resolve('desktop'), '--user-data-dir=' + path.join(work, 'profile')], env });
        page = await application.firstWindow(); page.setDefaultTimeout(20000);
        const errors = []; page.on('pageerror', error => errors.push(error.message));
        await page.locator('uni-input[aria-label="用户名"] input').fill(owner.username); await page.locator('uni-input[aria-label="密码"] input').fill(password); await page.locator('.submit-btn').click();
        await page.locator('.conversation-row').filter({ hasText: group.title }).click();
        await page.waitForFunction(() => document.querySelectorAll('.message-link').length === 2);
        assert.deepEqual(await page.locator('.message-link').evaluateAll(links => links.map(link => getComputedStyle(link).color)), ['rgb(87, 107, 149)', 'rgb(87, 107, 149)']);
        console.log('PASS UI: both received and sent hyperlinks match the reference blue');
        await page.locator('.emoji-btn').click(); await page.locator('.emoji-library-button').click();
        const dialog = page.locator('.sticker-library-dialog'); await dialog.waitFor();
        await page.locator('.library-grid .library-image').first().waitFor();
        assert.equal(await page.locator('.library-grid .library-image').count(), 48);
        assert.equal(await page.locator('.library-nav').count(),115);
        await page.locator('.library-nav').filter({hasText:'白色小人'}).click();
        await page.locator('.library-count').filter({hasText:'839 张'}).waitFor();
        await page.waitForFunction(()=>document.querySelectorAll('.library-grid .library-image').length===48);
        await page.locator('.library-load-more').click();
        await page.waitForFunction(()=>document.querySelectorAll('.library-grid .library-image').length===96);
        console.log('PASS UI: every source category is reachable and the 839-item pack loads additional pages');
        await page.locator('.library-nav').filter({ hasText: '汪星人' }).click();
        const saved = page.waitForResponse(response => new URL(response.url()).pathname === '/api/stickers/mine' && response.request().method() === 'PUT');
        await page.locator('.library-heading .library-action').click(); assert.equal((await saved).status(), 200);
        await page.locator('.library-heading .library-action').filter({ hasText: '已添加' }).waitFor();
        assert.equal((await api(owner, '/api/stickers/mine')).groups[0].stickerIds.length, 52);
        await page.locator('.library-nav').filter({ hasText: /^开心鸭$/ }).click();
        await page.locator('.library-caption uni-button').first().click();
        await page.locator('.library-sub-dialog input').fill('我的开心分组');
        await page.locator('.library-sub-actions .library-action').filter({ hasText: '新建并添加' }).click();
        await page.locator('.library-sub-dialog').waitFor({ state: 'hidden' });
        assert((await api(owner, '/api/stickers/mine')).groups.some(group => group.name === '我的开心分组' && group.stickerIds.length === 1));
        await page.locator('.library-nav').filter({ hasText: '我的开心分组' }).click();
        await page.locator('.library-icon-action[aria-label="重命名分组"]').click();
        await page.locator('.library-sub-dialog input').fill('我的快乐'); await page.locator('.library-sub-actions .library-action').click(); await page.locator('.library-sub-dialog').waitFor({ state: 'hidden' });
        assert((await api(owner, '/api/stickers/mine')).groups.some(group => group.name === '我的快乐'));
        await page.screenshot({ path: path.join(work, 'library-light.png') });
        await page.locator('.library-top uni-button').first().click(); await page.locator('.emoji-panel-tabs uni-button[aria-label="我的表情"]').click();
        await page.locator('.sticker-group-track uni-button').filter({ hasText: '我的快乐' }).click();
        let uploadCalls = 0, preflightCalls = 0;
        page.on('request', request => { const pathname = new URL(request.url()).pathname; if (pathname === '/api/messages/upload') uploadCalls++; if (pathname === '/api/messages/upload/check') preflightCalls++; });
        const count = await page.locator('.message-image').count();
        await page.locator('.sticker-cell').first().click(); await page.waitForFunction(count => document.querySelectorAll('.message-image').length === count + 1, count);
        assert.equal(uploadCalls, 1); assert.equal(preflightCalls, 1);
        await page.locator('.emoji-btn').click(); await page.locator('.emoji-panel-tabs uni-button[aria-label="我的表情"]').click(); await page.locator('.sticker-group-track uni-button').filter({ hasText: '我的快乐' }).click(); await page.locator('.sticker-cell').first().click();
        await page.waitForFunction(count => document.querySelectorAll('.message-image').length === count + 2, count);
        assert.equal(uploadCalls, 1); assert.equal(preflightCalls, 2);
        console.log('PASS UI: browse, add pack, create collection, add one sticker, rename and send; second send skips the multipart upload');
        const catalog = await api(owner, '/api/stickers/catalog'); const item = catalog.packs[0].items.find(item => item.url.startsWith('/static/') && item.url.endsWith('.jpg'));
        const image = await fs.readFile(path.resolve('frontend/chat', item.url.slice(1))), payload = { name: 'picker-image.jpg', mimeType: 'image/jpeg', buffer: image };
        const picker = page.waitForEvent('filechooser'); await page.locator('.attach-btn').click(); await (await picker).setFiles(payload);
        await page.waitForFunction(count => document.querySelectorAll('.message-image').length === count + 3, count);
        const afterPicker = uploadCalls;
        await page.locator('.composer-input').evaluate((target, bytes) => { const transfer = new DataTransfer(); transfer.items.add(new File([new Uint8Array(bytes)], 'dropped-image.jpg', { type: 'image/jpeg' })); target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer })); }, [...image]);
        await page.locator('.file-drop-send').click(); await page.locator('.file-drop-dialog').waitFor({ state: 'hidden' });
        await page.waitForFunction(count => document.querySelectorAll('.message-image').length === count + 4, count); assert.equal(uploadCalls, afterPicker);
        await page.locator('.composer-input').click();
        await page.evaluate(bytes => { const transfer = new DataTransfer(); transfer.items.add(new File([new Uint8Array(bytes)], 'pasted-image.jpg', { type: 'image/jpeg' })); window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true })); }, [...image]);
        await page.locator('.pasted-image').waitFor(); assert.equal(await page.locator('.message-image').count(), count + 4);
        await page.locator('.send-btn').click(); await page.waitForFunction(count => document.querySelectorAll('.message-image').length === count + 5, count); assert.equal(uploadCalls, afterPicker);
        console.log('PASS UI: picker, drag/drop and staged paste use the same hash lookup; renamed identical images render without retransmission');
        await page.locator('.rail-menu-button').click(); await page.getByRole('menuitem', { name: '设置', exact: true }).click();
        await page.getByRole('tab', { name: '通用', exact: true }).click(); await page.getByLabel('外观', { exact: true }).selectOption('dark'); await page.locator('.rail-dialog-close').click(); await page.reload();
        await page.locator('.conversation-row').filter({ hasText: group.title }).click(); await page.locator('.message-link').first().waitFor();
        assert.equal(await page.locator('.message-link').first().evaluate(link => getComputedStyle(link).color), 'rgb(145, 166, 205)');
        await page.locator('.emoji-btn').click(); await page.locator('.emoji-library-button').click();
        await page.locator('.library-nav').filter({ hasText: '我的快乐' }).click(); assert.equal(await page.locator('.library-grid .library-image').count(), 1);
        await page.screenshot({ path: path.join(work, 'library-dark.png') });
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForFunction(() => innerWidth === 390);
        if (await page.locator('.library-top uni-button').count()) await page.locator('.library-top uni-button').first().click();
        await page.goto(webBase + '/#/pages/index/index'); await page.locator('.conversation-item, .conversation-row').filter({ hasText: group.title }).first().click();
        await page.locator('.emoji-btn').click(); await page.locator('.emoji-library-button').click(); await dialog.waitFor();
        const box = await dialog.boundingBox(); assert(box.x >= 0 && box.x + box.width <= 390);
        await page.locator('.library-nav').filter({ hasText: '我的快乐' }).click(); assert.equal(await page.locator('.library-grid .library-image').count(), 1);
        await page.screenshot({ path: path.join(work, 'library-mobile.png') });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        assert.deepEqual(errors, []);
        console.log('PASS UI: collections survive reload and remain usable at 390px in dark mode without page overflow or JS errors');
    } catch (error) { if (page) await page.screenshot({ path: path.join(work, 'ui-failure.png') }).catch(() => {}); console.error('UI diagnostics: ' + work); throw error;
    } finally {
        if (application) await application.close();
        for (const socket of sockets) socket.destroy();
        web.closeAllConnections(); await new Promise(done => web.close(done));
    }
};
