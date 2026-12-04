const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { _electron: electron } = require('playwright');

module.exports = async ({ base, owner, peer, password, api, wire, work }) => {
    const webRoot = path.resolve('frontend/chat/dist/build/h5'), sockets = new Set();
    const web = http.createServer(async (request, response) => {
        if (request.url.startsWith('/api/') || request.url.startsWith('/hubs/')) {
            const upstream = http.request(base + request.url, { method: request.method, headers: { ...request.headers, host: new URL(base).host } }, remote => {
                response.writeHead(remote.statusCode, remote.headers); remote.pipe(response);
            });
            upstream.on('error', () => { if (!response.headersSent) response.writeHead(502); response.end(); });
            request.pipe(upstream); return;
        }
        if (request.url === '/static/runtime-config.js') {
            response.setHeader('Content-Type', 'text/javascript');
            response.end('window.__IMAPP_CONFIG__={baseUrl:"",allowInsecureHttp:true}'); return;
        }
        const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
        const file = path.resolve(webRoot, '.' + (pathname === '/' ? '/index.html' : pathname));
        if (!file.startsWith(webRoot + path.sep)) { response.writeHead(403); response.end(); return; }
        try {
            const bytes = await fs.readFile(file);
            response.setHeader('Content-Type', ({ '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' })[path.extname(file)] || 'application/octet-stream');
            response.end(bytes);
        } catch { response.writeHead(404); response.end(); }
    });
    web.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
    web.on('upgrade', (request, socket, head) => {
        const upstream = http.request(base + request.url, { headers: { ...request.headers, host: new URL(base).host } });
        upstream.on('upgrade', (response, remote, remoteHead) => {
            socket.write('HTTP/1.1 101 Switching Protocols\r\n' + Object.entries(response.headers).map(([key, value]) => key + ': ' + value).join('\r\n') + '\r\n\r\n');
            if (head.length) remote.write(head); if (remoteHead.length) socket.write(remoteHead);
            socket.pipe(remote); remote.pipe(socket);
            socket.on('error', () => remote.destroy()); remote.on('error', () => socket.destroy());
        });
        upstream.on('error', () => socket.destroy()); upstream.on('response', () => socket.destroy()); upstream.end();
    });
    await new Promise(done => web.listen(0, '127.0.0.1', done));
    const webBase = 'http://127.0.0.1:' + web.address().port;
    let application;
    try {
        const group = await api(owner, '/api/conversations/group', { title: '企业微信主题验收', initialMembers: [peer.userId] });
        await wire(peer, '/api/messages', 'send', { conversationId: group.id, messageType: 1, content: '收到的真实消息' });
        await wire(owner, '/api/messages', 'send', { conversationId: group.id, messageType: 1, content: '自己发送的真实消息' });
        const env = { ...process.env, IM_DESKTOP_SERVER_URL: webBase }; delete env.ELECTRON_RUN_AS_NODE;
        application = await electron.launch({ executablePath: require('electron'), args: [path.resolve('desktop'), '--user-data-dir=' + path.join(work, 'theme-profile')], env });
        const page = await application.firstWindow(); page.setDefaultTimeout(20000);
        const errors = []; page.on('pageerror', error => errors.push(error.message));
        await page.locator('uni-input[aria-label="用户名"] input').fill(owner.username);
        await page.locator('uni-input[aria-label="密码"] input').fill(password);
        await page.locator('.submit-btn').click();
        await page.locator('.conversation-row').filter({ hasText: group.title }).click();
        await page.locator('.bubble.mine').filter({ hasText: '自己发送的真实消息' }).waitFor();
        await page.getByText('登录成功', { exact: true }).waitFor({ state: 'hidden' });
        const nativeWindow = await application.browserWindow(page);
        await nativeWindow.evaluate(window => {
            window.webContents.setBackgroundThrottling(false); window.themeOverlays = [];
            const original = window.setTitleBarOverlay.bind(window);
            window.setTitleBarOverlay = value => { window.themeOverlays.push(value); return original(value); };
        });
        async function settings() {
            await page.locator('.rail-menu-button').click();
            await page.getByRole('menuitem', { name: '设置', exact: true }).click();
            await page.getByRole('tab', { name: '通用', exact: true }).click();
        }
        async function mode(value) {
            await page.getByLabel('外观', { exact: true }).selectOption(value);
            await page.waitForFunction(expected => document.documentElement.dataset.imTheme === expected, value);
        }
        await settings(); await mode('wecom');
        await page.locator('.rail-settings-dialog').screenshot({ path: path.resolve('output/desktop/wecom-settings-1.0.41.png'), animations: 'disabled' });
        await page.locator('.rail-dialog-close').click();
        const colors = await page.evaluate(() => ({
            rail: getComputedStyle(document.documentElement).getPropertyValue('--wx-rail').trim(),
            selected: getComputedStyle(document.querySelector('.conversation-row.selected')).backgroundColor,
            chat: getComputedStyle(document.querySelector('.chat-shell')).backgroundColor,
            mine: getComputedStyle(document.querySelector('.bubble.mine')).backgroundColor,
            incoming: getComputedStyle(document.querySelector('.bubble:not(.mine)')).backgroundColor,
            composer: getComputedStyle(document.querySelector('.composer')).backgroundColor
        }));
        assert.equal(colors.rail, '#dbeaf7'); assert.equal(colors.selected, 'rgb(72, 144, 249)');
        assert.equal(colors.chat, 'rgb(245, 247, 250)');
        assert.equal(colors.mine, 'rgb(215, 234, 255)'); assert.equal(colors.incoming, 'rgb(232, 236, 241)');
        assert.equal(colors.composer, 'rgb(255, 255, 255)');
        assert.equal((await nativeWindow.evaluate(window => window.themeOverlays.at(-1))).color, '#f5f7fa');
        const icon = page.locator('.uni-tabbar__icon img[src*="-selected-blue.svg"]');
        await icon.waitFor(); assert(await icon.evaluate(async image => { await image.decode(); return image.naturalWidth > 0; }));
        await page.screenshot({ path: path.resolve('output/desktop/wecom-chat-1.0.41.png'), animations: 'disabled' });
        for (const [index, selector] of [[1, '.desktop-directory'], [2, '.desktop-discovery'], [0, '.conversation-pane']]) {
            await page.locator('.uni-tabbar__item').nth(index).click(); await page.locator(selector).waitFor();
            assert.equal(await page.evaluate(() => document.documentElement.dataset.imTheme), 'wecom');
        }
        await page.reload(); await page.locator('.conversation-pane').waitFor();
        assert.equal(await page.evaluate(() => document.documentElement.dataset.imTheme), 'wecom');
        await settings(); assert.equal(await page.getByLabel('外观', { exact: true }).inputValue(), 'wecom');
        await mode('dark'); await mode('light');
        await page.getByLabel('外观', { exact: true }).selectOption('system');
        await page.emulateMedia({ colorScheme: 'dark' });
        await page.waitForFunction(() => document.documentElement.dataset.imTheme === 'dark');
        await page.emulateMedia({ colorScheme: 'light' });
        await page.waitForFunction(() => document.documentElement.dataset.imTheme === 'light');
        await mode('wecom'); await page.locator('.rail-dialog-close').click();
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(webBase + '/#/pages/settings/settings');
        await page.locator('.appearance-row[data-mode="wecom"][aria-pressed="true"]').waitFor();
        await page.locator('.appearance-row[data-mode="dark"]').click();
        await page.waitForFunction(() => document.documentElement.dataset.imTheme === 'dark');
        await page.locator('.appearance-row[data-mode="wecom"]').click();
        await page.waitForFunction(() => document.documentElement.dataset.imTheme === 'wecom');
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await page.screenshot({ path: path.resolve('output/desktop/wecom-mobile-settings-1.0.41.png'), animations: 'disabled' });
        assert.deepEqual(errors, []);
        console.log('PASS: actual WeCom desktop colors, parsed blue icons, native caption, contacts/moments, reload persistence, light/dark/system recovery and narrow settings');
    } finally {
        await application?.close();
        for (const socket of sockets) socket.destroy();
        await new Promise(done => web.close(done));
    }
};
