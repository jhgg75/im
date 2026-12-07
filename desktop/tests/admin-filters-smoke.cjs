const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { _electron: electron } = require('playwright');

module.exports = async ({ base, manager, password, prefix, api, work, connect, normal }) => {
    const root = path.resolve('frontend/admin/dist'), sockets = new Set();
    const web = http.createServer(async (request, response) => {
        const pathname = new URL(request.url, 'http://localhost').pathname;
        if (pathname.startsWith('/api/')) {
            const upstream = http.request(base + request.url, { method: request.method, headers: { ...request.headers, host: new URL(base).host } }, remote => { response.writeHead(remote.statusCode, remote.headers); remote.pipe(response); });
            upstream.on('error', () => { if (!response.headersSent) response.writeHead(502); response.end(); }); request.pipe(upstream); return;
        }
        let file = path.resolve(root, decodeURIComponent(pathname.replace(/^\/admin\/?/, '')) || 'index.html');
        if (!file.startsWith(root + path.sep)) { response.writeHead(403); response.end(); return; }
        if (!path.extname(file)) file = path.join(root, 'index.html');
        try { const bytes = await fs.readFile(file); response.setHeader('Content-Type', ({ '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' })[path.extname(file)] || 'application/octet-stream'); response.end(bytes); }
        catch { response.writeHead(404); response.end(); }
    });
    web.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
    await new Promise(done => web.listen(0, '127.0.0.1', done)); const webBase = 'http://127.0.0.1:' + web.address().port;
    const entry = path.join(work, 'admin-filter-shell.cjs');
    await fs.writeFile(entry, "const {app,BrowserWindow}=require('electron');app.whenReady().then(()=>{const window=new BrowserWindow({width:1440,height:1000,show:false,webPreferences:{contextIsolation:true,nodeIntegration:false,backgroundThrottling:false,offscreen:true}});window.loadURL(process.env.IM_ADMIN_TEST_URL);});");
    const env = { ...process.env, IM_ADMIN_TEST_URL: webBase + '/admin/login' }; delete env.ELECTRON_RUN_AS_NODE;
    let application, releaseNavigation;
    try {
        application = await electron.launch({ executablePath: require('electron'), args: [entry, '--user-data-dir=' + path.join(work, 'admin-profile')], env });
        const page = await application.firstWindow(); page.setDefaultTimeout(25000);
        const errors = []; page.on('pageerror', error => errors.push(error.message));
        const account = page.getByLabel('管理员账号', { exact: true }), secret = page.getByLabel('密码', { exact: true }), login = page.getByRole('button', { name: 'login', exact: true });
        let calls = 0; page.on('request', request => { if (new URL(request.url()).pathname === '/api/admin/auth/login') calls++; });
        await login.click(); await page.getByText('请输入密码', { exact: true }).waitFor(); assert.equal(calls, 0);
        await account.fill(manager.username); await secret.fill('incorrect-password'); await login.click();
        await page.getByText(/账号或密码错误/).waitFor(); assert.equal(calls, 1);
        await page.evaluate(() => {
            const router = document.querySelector('#app').__vue_app__.config.globalProperties.$router;
            const gate = new Promise(resolve => { window.__releaseAdminNavigation = resolve; });
            window.__removeAdminNavigation = router.beforeResolve(async to => {
                if (to.path === '/overview') { window.__adminNavigationHeld = true; await gate; }
            });
        });
        releaseNavigation = () => page.evaluate(() => { window.__releaseAdminNavigation?.(); window.__removeAdminNavigation?.(); });
        await secret.fill(password); await login.click();
        await page.waitForFunction(() => window.__adminNavigationHeld === true);
        await page.waitForFunction(() => document.querySelector('input[autocomplete="current-password"]').value === '');
        assert.equal(await page.getByText('请输入密码', { exact: true }).count(), 0);
        await page.getByRole('checkbox', { name: '记住账号', exact: true }).press('Enter');
        await page.waitForTimeout(150); assert.equal(calls, 2);
        assert.equal(await page.getByText('请输入密码', { exact: true }).count(), 0);
        await page.screenshot({ path: path.join(work, 'admin-login-pending-success.png'), animations: 'disabled' });
        await releaseNavigation(); await page.getByRole('heading', { name: '近期趋势', exact: true }).waitFor();
        assert.equal(await page.evaluate(value => [...Object.values(localStorage), ...Object.values(sessionStorage)].some(text => text.includes(value)), password), false);
        console.log('PASS UI: successful slow navigation clears the password without required-field errors; Enter cannot resubmit; empty/wrong credentials still fail');
        await page.goto(webBase + '/admin/users');
        await page.getByLabel('用户名 / 昵称', { exact: true }).fill(prefix);
        async function run(name = '查询') {
            const wait = page.waitForResponse(response => response.request().method() === 'GET' && new URL(response.url()).pathname === '/api/admin/users');
            await page.getByRole('button', { name, exact: true }).click(); const response = await wait;
            assert.equal(response.status(), 200); return { url: new URL(response.url()), data: (await response.json()).data };
        }
        async function select(label, option) {
            await page.locator('.search-field').filter({has:page.getByLabel(label,{exact:true})}).locator('.ant-select-selector').click();
            await page.locator('.ant-select-dropdown:visible').getByText(option,{exact:true}).click();
        }
        let result = await run(); assert.equal(result.data.pageSize, 10); assert.equal(result.data.totalCount, 18);
        await page.locator('.ant-pagination-item-2').click(); await page.locator('.ant-pagination-item-active[title="2"]').waitFor();
        await select('在线状态', '未在线'); await select('账号状态', '正常'); await select('注册来源', 'Gitee');
        result = await run(); assert.equal(result.data.pageNumber, 1); assert.equal(result.data.totalCount, 1);
        assert.equal(result.url.searchParams.get('isOnline'), 'false'); assert.equal(result.url.searchParams.get('accountStatus'), 'normal'); assert.equal(result.url.searchParams.get('registrationSource'), 'gitee');
        await page.locator('.ant-table-tbody tr.ant-table-row').getByText('Gitee', { exact: true }).waitFor();
        await select('在线状态', '在线'); result = await run('刷新');
        assert.equal(result.url.searchParams.get('isOnline'), 'false', 'Refresh uses the applied filters until Query is clicked');
        result = await run(); assert.equal(result.data.totalCount, 0); await page.getByText('没有匹配的记录', { exact: true }).waitFor();
        result = await run('重置'); assert.equal(result.data.pageNumber, 1); assert.equal(result.data.totalCount, 18);
        for (const name of ['isOnline', 'accountStatus', 'registrationSource']) assert.equal(result.url.searchParams.has(name), false);
        assert.equal(await page.getByLabel('用户名 / 昵称', { exact: true }).inputValue(), '');
        console.log('PASS UI: keyword/online/state/source filters combine on the server; Query and Reset return to page one; refresh preserves applied conditions');
        const person = await api(null, '/api/auth/login', { username: normal.username, password, clientType: 'pc' });
        const connection = await connect(person);
        await select('在线状态', '在线'); result = await run(); assert.equal(result.data.totalCount, 1); assert(result.data.items[0].isOnline);
        await connection.stop();
        await page.getByText('没有匹配的记录', { exact: true }).waitFor({ timeout: 22000 });
        console.log('PASS UI: the online-filtered list quietly updates after the real chat connection closes');
        await run('重置');
        await page.screenshot({ path: path.join(work, 'admin-user-filters-desktop.png'), animations: 'disabled' });
        await page.setViewportSize({ width: 390, height: 844 });
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        for (const label of ['在线状态', '账号状态', '注册来源']) {
            const box = await page.getByLabel(label, { exact: true }).boundingBox(); assert(box.x >= 0 && box.x + box.width <= 390);
        }
        await page.screenshot({ path: path.join(work, 'admin-user-filters-mobile.png'), animations: 'disabled' });
        assert.deepEqual(errors, []); console.log('PASS UI: Vben user filters fit 1440px and 390px without document overflow');
    } finally {
        await releaseNavigation?.().catch(() => {}); await application?.close(); for (const socket of sockets) socket.destroy(); await new Promise(done => web.close(done));
    }
};
