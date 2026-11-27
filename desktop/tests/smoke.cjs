const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

(async () => {
    const profile = await fs.mkdtemp(path.join(path.resolve(__dirname, '../../.dbg'), 'electron-smoke-'));
    const launchEnvironment = { ...process.env };
    delete launchEnvironment.ELECTRON_RUN_AS_NODE;
    const application = await electron.launch({
        executablePath: require('electron'),
        args: [path.resolve(__dirname, '..'), `--user-data-dir=${profile}`],
        env: launchEnvironment
    });
    try {
        const connection = await application.firstWindow();
        await connection.getByRole('heading', { name: '连接 IM', exact: true }).waitFor();
        await connection.locator('#server').fill('http://example.com');
        await connection.getByRole('button', { name: '连接', exact: true }).click();
        await connection.getByRole('alert').filter({ hasText: '必须使用 HTTPS' }).waitFor();
        await connection.locator('#server').fill('https://localhost:1');
        await connection.getByRole('button', { name: '连接', exact: true }).click();
        await connection.getByRole('alert').filter({ hasText: '连接失败' }).waitFor();
        assert.equal(await connection.getByRole('button', { name: '连接', exact: true }).isEnabled(), true);
        await connection.screenshot({ path: path.resolve(__dirname, '../../output/desktop/connection.png') });
        await connection.locator('#server').fill(process.env.IM_DESKTOP_TEST_SERVER_URL || 'http://localhost:3000');
        const nextWindow = application.waitForEvent('window');
        await connection.getByRole('button', { name: '连接', exact: true }).click();
        const chat = await nextWindow;
        await chat.getByText('欢迎回来', { exact: true }).waitFor();
        assert.equal(await chat.evaluate(() => typeof window.require), 'undefined');
        assert.equal(await chat.evaluate(() => typeof window.imConnection), 'undefined');
        const preferences = await application.evaluate(({ BrowserWindow }) => {
            const target = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().startsWith('http'));
            const p = target.webContents.getLastWebPreferences();
            return { node: p.nodeIntegration, isolation: p.contextIsolation, sandbox: p.sandbox, secure: p.webSecurity };
        });
        assert.deepEqual(preferences, { node: false, isolation: true, sandbox: true, secure: true });
        await chat.screenshot({ path: path.resolve(__dirname, '../../output/desktop/login.png') });
        console.log('PASS: HTTPS validation, failed connection retry, PC login page, renderer isolation and sandbox');
    } finally { await application.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
