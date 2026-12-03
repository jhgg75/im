const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createServer } = require('node:http');

(async () => {
    const profile = await fs.mkdtemp(path.resolve(__dirname, '../../.dbg/tray-icon-smoke-'));
    const fixture = createServer((_request, response) => {
        response.writeHead(200, { 'Content-Type': 'text/html' });
        response.end('<!doctype html><h1>Tray fixture</h1>');
    });
    await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
    const env = { ...process.env, IM_DESKTOP_SERVER_URL: 'http://127.0.0.1:' + fixture.address().port };
    delete env.ELECTRON_RUN_AS_NODE;
    const application = await electron.launch({ executablePath: require('electron'),
        args: [path.resolve(__dirname, '..'), '--user-data-dir=' + profile], env });
    try {
        const page = await application.firstWindow();
        await page.getByRole('heading', { name: 'Tray fixture' }).waitFor();
        await application.evaluate(({ app }) => {
            const controls = process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath());
            const tray = controls.getTray(), setImage = tray.setImage.bind(tray);
            process.trayIconChanges = [];
            tray.setImage = value => {
                // An installer may already have replaced the old app.asar. Path-based reads must never recur.
                if (typeof value === 'string') throw Error('A tray change tried to reload a missing package asset');
                process.trayIconChanges.push(value.isEmpty());
                setImage(value);
            };
        });
        const nativeWindow = await application.browserWindow(page);
        await nativeWindow.evaluate(window => window.hide());
        await page.evaluate(() => window.imDesktop.notifyIncomingMessage('Test', 'Unread'));
        await page.waitForTimeout(1600);
        assert.equal(await application.evaluate(({ app }) =>
            process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).isRequestingAttention()), true);
        await application.evaluate(({ app }) =>
            process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).getTray().emit('mouse-enter'));
        await application.evaluate(({ app }) =>
            process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).getTray().emit('click'));
        await page.waitForFunction(() => document.visibilityState === 'visible');
        await page.evaluate(() => { window.imDesktop.setUnreadSummary(0, '', '', []); window.imDesktop.setPendingFriends(0); });
        await page.waitForTimeout(200);
        const result = await application.evaluate(({ app }) => ({
            attention: process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).isRequestingAttention(),
            changes: process.trayIconChanges
        }));
        assert.equal(result.attention, false);
        assert(result.changes.length >= 4);
        assert(result.changes.every(empty => empty === false));
        console.log('PASS: actual Electron blink, tray hover, focus and unread/friend clear reuse decoded NativeImages without package-path reads');
    } finally {
        await application.close();
        await new Promise(resolve => fixture.close(resolve));
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
