const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createServer } = require('node:http');

(async () => {
    const executablePath = process.env.IM_DESKTOP_TEST_EXECUTABLE;
    const origin = new URL(process.env.IM_TEST_API_URL).origin;
    assert(executablePath, 'Set IM_DESKTOP_TEST_EXECUTABLE to the actual packaged EXE');
    let foreignRequests = 0;
    const foreign = createServer((_request, response) => { foreignRequests++; response.end('Unexpected origin'); });
    await new Promise(resolve => foreign.listen(0, '127.0.0.1', resolve));
    const foreignOrigin = 'http://127.0.0.1:' + foreign.address().port;
    const profile = await fs.mkdtemp(path.resolve('.dbg/fixed-server-'));
    const legacy = JSON.stringify({ serverUrl: foreignOrigin });
    await fs.writeFile(path.join(profile, 'connection.json'), legacy);
    const env = { ...process.env, IM_DESKTOP_SERVER_URL: foreignOrigin, IM_DESKTOP_ALLOW_HTTP: 'true' };
    delete env.ELECTRON_RUN_AS_NODE;
    let application;
    try {
        application = await electron.launch({ executablePath, args: ['--user-data-dir=' + profile], env });
        const chat = await application.firstWindow();
        await chat.getByText('欢迎回来', { exact: true }).waitFor({ timeout: 30000 });
        assert.equal(new URL(chat.url()).origin, origin);
        assert.equal(foreignRequests, 0, 'Neither legacy configuration nor environment redirects a packaged client');
        assert.equal(await fs.readFile(path.join(profile, 'connection.json'), 'utf8'), legacy, 'Old configuration is ignored without deleting user data');
        const state = await application.evaluate(({ app, ipcMain }) => {
            const host = process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath());
            return { packaged: app.isPackaged, menu: host.getTrayMenu().items.map(item => item.label), oldHandler: ipcMain._invokeHandlers.has('connection:open') };
        });
        assert(state.packaged); assert(!state.menu.some(label => label.includes('连接服务器'))); assert.equal(state.oldHandler, false);
        assert.equal(await chat.evaluate(() => typeof window.imConnectionStatus), 'undefined');
        console.log('PASS: packaged IM pins its origin, ignores a foreign legacy file/environment, and removes the server menu and address IPC');
        await application.evaluate(({ app, BrowserWindow }, origin) => {
            const host = process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath());
            BrowserWindow.getAllWindows().find(window => window.webContents.getURL().startsWith(origin)).webContents.session
                .webRequest.onBeforeRequest({ urls: [origin + '/*'] }, (_details, callback) => callback({ cancel: true }));
            host.getTrayMenu().items.find(item => item.label === '重新加载').click();
        }, origin);
        let offline;
        for (let attempt = 0; attempt < 100 && !offline; attempt++) {
            offline = (await application.windows()).find(page => page.url().startsWith('file:') && page.url().endsWith('/connection.html'));
            if (!offline) await new Promise(resolve => setTimeout(resolve, 100));
        }
        assert(offline, 'Failed connection opens the retry page');
        await offline.getByRole('heading', { name: '暂时无法连接', exact: true }).waitFor();
        assert.equal(await offline.locator('input,select,textarea').count(), 0);
        assert.equal(await offline.evaluate(() => typeof window.imConnection), 'undefined');
        const status = await offline.evaluate(() => window.imConnectionStatus.read());
        assert(!Object.hasOwn(status, 'serverUrl')); assert(status.canRetry);
        for (const theme of ['light', 'dark']) {
            await application.evaluate(({ nativeTheme }, theme) => { nativeTheme.themeSource = theme; }, theme);
            await offline.emulateMedia({ colorScheme: theme });
            assert(await offline.evaluate(() => document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth));
            await offline.screenshot({ path: path.resolve('output/desktop/fixed-server-offline-' + theme + '.png') });
        }
        await application.evaluate(({ BrowserWindow }) => {
            for (const window of BrowserWindow.getAllWindows()) window.webContents.session.webRequest.onBeforeRequest(null);
        });
        await offline.evaluate(url => { void window.imConnectionStatus.retry(url); }, foreignOrigin);
        const restored = chat;
        await restored.getByText('欢迎回来', { exact: true }).waitFor({ timeout: 30000 });
        assert.equal(new URL(restored.url()).origin, origin); assert.equal(foreignRequests, 0);
        console.log('PASS: offline UI has no server editor or address disclosure; retry payload cannot change the destination and reconnects to the pinned origin');
    } finally {
        if (application) await application.close();
        await new Promise(resolve => foreign.close(resolve));
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
