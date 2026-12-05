const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const { randomBytes } = require('node:crypto');
const { _electron: electron } = require('playwright');

module.exports = async ({ base, createActor, api, work, externalActors = [], admin }) => {
    const root = path.resolve('frontend/chat/dist/build/h5'), sockets = new Set();
    const web = http.createServer(async (request, response) => {
        const pathname = new URL(request.url, base).pathname;
        if (/^\/(api|hubs)\//.test(pathname)) {
            const remote = http.request(base + request.url, { method: request.method, headers: { ...request.headers, host: new URL(base).host } }, upstream => { response.writeHead(upstream.statusCode, upstream.headers); upstream.pipe(response); });
            remote.on('error', () => { if (!response.headersSent) response.writeHead(502); response.end(); }); request.pipe(remote); return;
        }
        if (pathname === '/static/runtime-config.js') {
            response.writeHead(200, { 'Content-Type': 'text/javascript' }); response.end('window.__IMAPP_CONFIG__={baseUrl:"",allowInsecureHttp:true};'); return;
        }
        const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : decodeURIComponent(pathname)));
        if (!file.startsWith(root + path.sep)) { response.writeHead(403); response.end(); return; }
        try { const content = await fs.readFile(file); response.writeHead(200, { 'Content-Type': ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' })[path.extname(file)] || 'application/octet-stream' }); response.end(content); }
        catch { response.writeHead(404); response.end(); }
    });
    web.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
    web.on('upgrade', (request, socket, head) => {
        const remote = net.connect(Number(new URL(base).port), '127.0.0.1', () => {
            const headers = { ...request.headers, host: new URL(base).host };
            remote.write(request.method + ' ' + request.url + ' HTTP/1.1\r\n' + Object.entries(headers).map(([key, value]) => key + ': ' + value).join('\r\n') + '\r\n\r\n');
            remote.write(head); socket.pipe(remote).pipe(socket);
        });
        sockets.add(remote); remote.on('close', () => sockets.delete(remote));
        remote.on('error', () => socket.destroy()); socket.on('error', () => remote.destroy());
    });
    await new Promise(done => web.listen(0, '127.0.0.1', done));
    const origin = 'http://127.0.0.1:' + web.address().port;
    const entry = path.join(work, 'client-password-shell.cjs');
    await fs.writeFile(entry, `const {app,BrowserWindow}=require('electron');app.whenReady().then(()=>{const w=new BrowserWindow({width:1180,height:800,show:false,webPreferences:{contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});w.loadURL(process.env.IM_PASSWORD_UI_ORIGIN);});`);
    const owner = await createActor('客户端密码验收'), firstPassword = 'QA!' + randomBytes(18).toString('hex'), secondPassword = 'QA!' + randomBytes(18).toString('hex');
    let application, page, mobile, requests = 0;
    const errors = [];
    async function login(target, password, account = owner) {
        await target.locator('uni-input[aria-label="用户名"] input').fill(account.username);
        await target.locator('uni-input[aria-label="密码"] input').fill(password);
        await target.locator('.submit-btn').click();
    }
    async function openSettings() {
        await page.locator('.rail-menu-button').click(); await page.getByRole('menuitem', { name: '设置', exact: true }).click();
        await page.getByRole('button', { name: '修改密码', exact: true }).click(); await page.locator('.password-form').waitFor();
    }
    async function fill(target, current, next, confirmation = next) {
        await target.locator('uni-input[aria-label="当前密码"] input').fill(current);
        await target.locator('uni-input[aria-label="新密码"] input').fill(next);
        await target.locator('uni-input[aria-label="确认新密码"] input').fill(confirmation);
    }
    async function confirm(target) {
        await target.locator('.password-submit').click();
        await target.locator('.uni-modal').filter({ hasText: owner.username }).waitFor();
        await target.locator('.uni-modal__btn_primary').click();
    }
    async function noStoredPasswords(target) {
        const stored = await target.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
        for (const secret of [owner.password, firstPassword, secondPassword]) assert(!stored.includes(secret), 'Passwords never enter browser storage');
    }
    async function checkLayout(target) {
        const state = await target.locator('.password-form').evaluate(element => ({ right: element.getBoundingClientRect().right, width: innerWidth, scroll: document.scrollingElement.scrollWidth }));
        assert(state.right <= state.width + 1 && state.scroll <= state.width + 1, 'Password form fits the viewport');
        assert.equal(await target.locator('.password-submit').evaluate(element => getComputedStyle(element).backgroundColor), 'rgb(21, 172, 112)');
        assert.equal(await target.locator('.password-form input[type="password"]').count(), 3);
    }
    try {
        const env = { ...process.env, IM_PASSWORD_UI_ORIGIN: origin }; delete env.ELECTRON_RUN_AS_NODE;
        application = await electron.launch({ executablePath: require('electron'), args: [entry, '--user-data-dir=' + path.join(work, 'client-password-profile')], env });
        page = await application.firstWindow(); page.setDefaultTimeout(20000);
        page.on('pageerror', error => errors.push(error.message));
        page.on('request', request => { if (new URL(request.url()).pathname === '/api/auth/change-password') requests++; });
        await login(page, owner.password); await page.locator('.conversation-pane').waitFor();
        if (admin) {
            const operator = await api(null, '/api/auth/login', { username: owner.username, password: owner.password, clientType: 'mobile' });
            const peer = await createActor('客户端群管提示验收');
            const group = await api(operator, '/api/conversations/group', { title: '管理员群管界面验收', initialMembers: [peer.userId] });
            await page.locator('.conversation-row').filter({ hasText: group.title }).click();
            await api(admin, '/api/admin/groups/' + group.id + '/restriction', { isRestricted: true }, 'PUT');
            await page.getByText('该群已被系统管理员封控，暂时无法发送消息', { exact: true }).waitFor();
            await api(admin, '/api/admin/groups/' + group.id + '/restriction', { isRestricted: false }, 'PUT');
            await page.getByText('该群已被系统管理员封控，暂时无法发送消息', { exact: true }).waitFor({ state: 'hidden' });
            await api(admin, '/api/admin/groups/' + group.id + '/dissolve', undefined, 'POST');
            await page.locator('.system-message').filter({ hasText: '该群已被系统管理员解散' }).waitFor();
            await page.reload(); await page.locator('.conversation-row').filter({ hasText: group.title }).click();
            await page.locator('.system-message').filter({ hasText: '该群已被系统管理员解散' }).waitFor();
            console.log('PASS: live group-owner UI reflects restriction/release and shows the administrator dissolution notice immediately and after reload');
        }
        await openSettings();
        await page.locator('.password-submit').click(); await page.getByRole('alert').filter({ hasText: '请输入当前密码' }).waitFor();
        await fill(page, owner.password, 'short'); await page.locator('.password-submit').click(); await page.getByRole('alert').filter({ hasText: '密码长度应为 6–64 位' }).waitFor();
        await fill(page, owner.password, owner.password); await page.locator('.password-submit').click(); await page.getByRole('alert').filter({ hasText: '新密码不能与原密码相同' }).waitFor();
        await fill(page, owner.password, firstPassword, secondPassword); await page.locator('.password-submit').click(); await page.getByRole('alert').filter({ hasText: '两次输入的新密码不一致' }).waitFor();
        assert.equal(requests, 0, 'Invalid forms do not reach the API');
        await fill(page, owner.password, firstPassword); await page.locator('.password-submit').click(); await page.locator('.uni-modal').filter({ hasText: owner.username }).waitFor();
        await page.locator('.uni-modal__btn').filter({ hasText: '取消' }).click(); assert.equal(requests, 0, 'Cancelling confirmation does not change the password');
        await fill(page, secondPassword, firstPassword); await confirm(page); await page.getByRole('alert').filter({ hasText: '当前密码错误' }).waitFor(); assert.equal(requests, 1);
        await page.getByRole('button', { name: '取消修改', exact: true }).click(); await page.getByRole('button', { name: '修改密码', exact: true }).click();
        assert((await page.locator('.password-form input').evaluateAll(inputs => inputs.map(input => input.value))).every(value => value === ''), 'Closing the form erases entered credentials');
        await checkLayout(page);
        await page.getByRole('tab', { name: '通用', exact: true }).click(); await page.getByLabel('外观', { exact: true }).selectOption('dark');
        await page.getByRole('tab', { name: '账号设置', exact: true }).click(); await page.getByRole('button', { name: '修改密码', exact: true }).click();
        await checkLayout(page);
        await fill(page, owner.password, firstPassword); await noStoredPasswords(page);
        await page.route('**/api/auth/change-password', async route => { await new Promise(done => setTimeout(done, 250)); await route.continue(); });
        await page.locator('.password-submit').click({ clickCount: 2 }); await page.locator('.uni-modal__btn_primary').click();
        assert.equal(await page.locator('.password-form input:disabled').count(), 3);
        await page.getByText('欢迎回来', { exact: true }).waitFor(); assert.equal(requests, 2, 'Double submission sends only one request');
        await noStoredPasswords(page); await login(page, owner.password); await page.getByRole('alert').filter({ hasText: /密码错误/ }).waitFor();
        await login(page, firstPassword); await page.locator('.conversation-pane').waitFor();
        console.log('PASS: desktop settings validate, confirm, show server errors, erase cancelled credentials, prevent duplicate changes and reauthenticate with the new password');
        const nextWindow = application.waitForEvent('window');
        await application.evaluate(({ BrowserWindow }, url) => {
            const window = new BrowserWindow({ width: 390, height: 844, show: false, webPreferences: { partition: 'client-password-mobile', contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
            window.setContentSize(390, 844); window.webContents.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'); window.loadURL(url);
        }, origin);
        mobile = await nextWindow; mobile.setDefaultTimeout(20000); mobile.on('pageerror', error => errors.push(error.message));
        await login(mobile, firstPassword); await mobile.locator('.uni-tabbar__item').nth(3).click();
        await mobile.locator('.menu-row').filter({ hasText: '设置' }).click(); await mobile.getByRole('button', { name: '修改密码', exact: true }).click();
        await checkLayout(mobile);
        await mobile.getByRole('button', { name: '深色模式', exact: true }).click(); await checkLayout(mobile);
        await fill(mobile, firstPassword, secondPassword); await noStoredPasswords(mobile); await confirm(mobile);
        await mobile.getByText('欢迎回来', { exact: true }).waitFor(); await page.getByText('欢迎回来', { exact: true }).waitFor();
        await login(mobile, secondPassword); await mobile.locator('.uni-tabbar__item').nth(3).click();
        await mobile.locator('.menu-row').filter({ hasText: '设置' }).click(); await mobile.getByRole('button', { name: '修改密码', exact: true }).click();
        assert((await mobile.locator('.password-form input').evaluateAll(inputs => inputs.map(input => input.value))).every(value => value === ''));
        await noStoredPasswords(mobile); assert.deepEqual(errors, []);
        const current = await api(null, '/api/auth/login', { username: owner.username, password: secondPassword, clientType: 'pc' }); assert.equal(current.userId, owner.userId);
        console.log('PASS: 390px mobile settings change the same account password, revoke the live desktop session, retain no passwords and work in both themes');
        for (const external of externalActors) {
            await page.goto(origin + '/#/pages/login/login');
            await login(page, external.password, external); await page.locator('.conversation-pane').waitFor();
            await page.locator('.rail-menu-button').click(); await page.getByRole('menuitem', { name: '设置', exact: true }).click();
            await page.getByText('第三方授权登录，不支持修改密码', { exact: true }).waitFor();
            assert.equal(await page.getByRole('button', { name: '修改密码', exact: true }).count(), 0);
            const providerName = external.provider === 'github' ? 'GitHub' : 'Gitee';
            await page.locator('.settings-account-name .provider-badge').filter({ hasText: providerName }).waitFor();
            await page.locator('.rail-dialog-close').click(); await page.locator('.rail-profile').click();
            await page.locator('.user-profile-popover .provider-badge').filter({ hasText: providerName }).waitFor();
            const icon = await page.locator('.user-profile-popover .provider-icon img').getAttribute('src');
            assert.equal(new URL(icon, origin).pathname, '/static/oauth/' + external.provider + '.svg');
            await page.locator('.profile-close').click(); await page.locator('.rail-menu-button').click(); await page.getByRole('menuitem', { name: '设置', exact: true }).click();
            await page.getByRole('button', { name: '退出登录', exact: true }).click(); await page.getByText('欢迎回来', { exact: true }).waitFor();
        }
        if (externalActors.length) {
            await mobile.goto(origin + '/#/pages/settings/settings');
            await mobile.locator('.logout-button').click(); await mobile.getByText('欢迎回来', { exact: true }).waitFor();
            const external = externalActors[0]; await login(mobile, external.password, external); await mobile.locator('.uni-tabbar__item').nth(3).click();
            await mobile.locator('.user-meta .provider-badge').waitFor();
            await mobile.locator('.menu-row').filter({ hasText: '设置' }).click(); await mobile.getByText('第三方授权登录，不支持修改密码', { exact: true }).waitFor();
            assert.equal(await mobile.getByRole('button', { name: '修改密码', exact: true }).count(), 0);
        }
        assert.deepEqual(errors, []);
        console.log('PASS: GitHub/Gitee identity badges use server metadata, while desktop and mobile third-party accounts have no password-change control');
    } finally {
        if (application) await application.close();
        for (const socket of sockets) socket.destroy();
        await new Promise(done => web.close(done));
    }
};
