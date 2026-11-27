const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

(async () => {
    const profile = await fs.mkdtemp(path.resolve(__dirname, '../../.dbg/tray-smoke-'));
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const executable = process.env.IM_DESKTOP_TEST_EXECUTABLE;
    const application = await electron.launch({ executablePath: executable || require('electron'),
        args: [...(executable ? [] : [path.resolve(__dirname, '..')]), `--user-data-dir=${profile}`], env });
    let exited = false;
    try {
        const connection = await application.firstWindow();
        let page = connection;
        if (!executable) {
            await connection.locator('#server').fill(process.env.IM_DESKTOP_TEST_SERVER_URL || 'http://localhost:3000');
            const next = application.waitForEvent('window');
            await connection.getByRole('button', { name: '连接', exact: true }).click();
            page = await next;
        }
        await page.getByText('欢迎回来', { exact: true }).waitFor();
        const state = await application.evaluate(({ app, Menu, BrowserWindow }) => ({
            tray: !process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).getTray().isDestroyed(), menu: Menu.getApplicationMenu(),
            visible: BrowserWindow.getAllWindows()[0].isMenuBarVisible(),
            actions: process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).getTrayMenu().items.map(item => item.label)
        }));
        assert.equal(state.tray, true);
        assert.equal(state.menu, null);
        assert.equal(state.visible, false);
        assert(state.actions.includes('退出 IM') && state.actions.includes('连接服务器…'));
        const nativeWindow = await application.browserWindow(page);
        await nativeWindow.evaluate(window => window.close());
        assert.equal(await nativeWindow.evaluate(window => window.isVisible()), false);
        assert.equal(page.isClosed(), false, 'Close hides without destroying the chat page');
        await page.evaluate(() => window.imDesktop.notifyIncomingMessage());
        await new Promise(resolve => setTimeout(resolve, 150));
        assert.equal(await application.evaluate(({ app }) => process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).isRequestingAttention()), true);
        await application.evaluate(({ app }) => process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).getTray().emit('click'));
        await page.waitForFunction(() => document.visibilityState === 'visible');
        assert.equal(await nativeWindow.evaluate(window => window.isVisible()), true);
        assert.equal(await application.evaluate(({ app }) => process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).isRequestingAttention()), false);
        const closing = application.waitForEvent('close');
        await application.evaluate(({ app }) => process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).getTrayMenu().items.find(item => item.label === '退出 IM').click()).catch(() => {});
        await closing;
        exited = true;
        console.log('PASS: no menu bar, tray close/restore, incoming message attention, focus clears attention, tray exit terminates');
    } finally { if (!exited) await application.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
