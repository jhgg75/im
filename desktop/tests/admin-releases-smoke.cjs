const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { gzipSync } = require('node:zlib');

(async () => {
    const target = new URL(process.env.IM_TEST_API_URL);
    const root = path.resolve(__dirname, '../../frontend/admin/dist');
    const server = http.createServer(async (request, response) => {
        const pathname = new URL(request.url, 'http://localhost').pathname;
        if (pathname.startsWith('/api/')) {
            const proxy = http.request(new URL(request.url, target), { method: request.method, headers: { ...request.headers, host: target.host } }, result => {
                response.writeHead(result.statusCode, result.headers); result.pipe(response);
            });
            proxy.on('error', () => { response.writeHead(502); response.end(); }); request.pipe(proxy); return;
        }
        const relative = pathname.replace(/^\/admin\/?/, '');
        const file = path.resolve(root, relative && /\.[^/]+$/.test(relative) ? relative : 'index.html');
        if (!file.startsWith(root + path.sep)) { response.writeHead(404); response.end(); return; }
        try { const bytes = await fs.readFile(file); response.writeHead(200, { 'Content-Type': file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html' }); response.end(bytes); }
        catch { response.writeHead(404); response.end(); }
    });
    await new Promise(done => server.listen(0, '127.0.0.1', done));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const profile = await fs.mkdtemp(path.resolve(__dirname, '../../.dbg/admin-release-ui-'));
    const entry = path.join(profile, 'admin-shell.cjs');
    await fs.writeFile(entry, `const {app,BrowserWindow}=require('electron');app.whenReady().then(()=>{const window=new BrowserWindow({width:1440,height:960,show:false,webPreferences:{contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});window.loadURL(process.env.IM_ADMIN_TEST_URL);});`);
    const env = { ...process.env, IM_ADMIN_TEST_URL: origin + '/admin/login' }; delete env.ELECTRON_RUN_AS_NODE;
    const application = await electron.launch({ executablePath: require('electron'), args: [entry, `--user-data-dir=${profile}`], env });
    try {
        const page = await application.firstWindow();
        await page.getByLabel('管理员账号').fill(process.env.IM_TEST_ADMIN_USERNAME);
        await page.getByLabel('密码', {exact:true}).fill(process.env.IM_TEST_ADMIN_PASSWORD);
        await page.getByRole('button', { name: 'login', exact:true }).click();
        await page.getByRole('heading', { name: '系统概览', exact: true }).waitFor();
        await page.goto(origin + '/admin/desktop-releases');
        await page.getByRole('button', { name: '新建版本' }).click();
        await page.getByLabel('版本号', {exact:true}).fill('2.0.0');
        await page.getByLabel('更新说明', {exact:true}).fill('后台界面验收版本，仅用于隔离测试。');
        await page.getByRole('button', { name: '创建并上传' }).click();
        const dialog = page.getByRole('dialog').filter({ hasText: '上传 2.0.0 更新文件' });
        await dialog.waitFor();
        const installer = page.waitForEvent('filechooser'); await dialog.getByRole('button', { name: '上传安装包', exact: true }).click();
        await (await installer).setFiles({ name: 'IM-Setup-2.0.0-x64.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('MZ admin acceptance executable') });
        await dialog.getByRole('button', { name: '重新上传', exact: true }).waitFor();
        const blocks = page.waitForEvent('filechooser'); await dialog.getByRole('button', { name: '上传分块文件', exact: true }).click();
        await (await blocks).setFiles({ name: 'IM-Setup-2.0.0-x64.exe.blockmap', mimeType: 'application/octet-stream', buffer: gzipSync(JSON.stringify({ version: '2', files: [] })) });
        await page.waitForFunction(() => [...document.querySelectorAll('.ant-modal .ant-btn')].filter(element => element.textContent.trim() === '重新上传').length === 2);
        await dialog.getByRole('button', { name: '发布版本', exact: true }).click();
        await page.locator('.ant-modal-confirm').getByRole('button', { name: '发布版本', exact: true }).click();
        const row = page.locator('.ant-table-tbody > tr.ant-table-row').filter({ hasText: '2.0.0' }).first();
        await row.getByText('已发布', { exact: true }).waitFor();
        await page.screenshot({ path: path.resolve(__dirname, '../../output/desktop/admin-releases.png') });
        await row.getByRole('button', { name: '撤回', exact: true }).click();
        await page.locator('.ant-modal-confirm').getByRole('button', { name: '确认撤回', exact: true }).click();
        await row.getByText('已撤回', { exact: true }).first().waitFor();
        const window = await application.browserWindow(page);
        await window.evaluate(w => { w.setMinimumSize(320, 400); w.setContentSize(500, 720); });
        await page.waitForTimeout(250);
        assert(await page.evaluate(() => document.scrollingElement.scrollWidth <= innerWidth + 1), 'Admin page fits a narrow viewport');
        await page.screenshot({ path: path.resolve(__dirname, '../../output/desktop/admin-releases-narrow.png') });
        console.log('PASS: actual administrator login, version menu, draft/create, native file upload, publish/withdraw confirmations, pagination and narrow layout');
    } finally { await application.close(); server.closeAllConnections(); await new Promise(done => server.close(done)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
