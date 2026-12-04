const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createServer } = require('node:http');

(async () => {
    const work = path.resolve(__dirname, '../../.dbg');
    await fs.mkdir(work, { recursive: true });
    const profile = await fs.mkdtemp(path.join(work, 'electron-smoke-'));
    const fixture = createServer((_request, response) => {
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        response.end('<!doctype html><html lang="zh-CN"><title>IM</title><h1>欢迎回来</h1></html>');
    });
    await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
    const port = fixture.address().port;
    await new Promise(resolve => fixture.close(resolve));
    const origin = 'http://127.0.0.1:' + port;
    const env = { ...process.env, IM_DESKTOP_SERVER_URL: origin };
    delete env.ELECTRON_RUN_AS_NODE;
    const application = await electron.launch({ executablePath: require('electron'),
        args: [path.resolve(__dirname, '..'), '--user-data-dir=' + profile], env });
    try {
        let connection;
        for (let attempt = 0; attempt < 100 && !connection; attempt++) {
            connection = (await application.windows()).find(page => page.url().endsWith('/connection.html'));
            if (!connection) await new Promise(resolve => setTimeout(resolve, 100));
        }
        assert(connection);
        await connection.getByRole('heading', { name: '暂时无法连接', exact: true }).waitFor();
        assert.equal(await connection.locator('input,select,textarea').count(), 0);
        assert.equal(await connection.getByRole('button', { name: '重新连接', exact: true }).isEnabled(), true);
        await new Promise(resolve => fixture.listen(port, '127.0.0.1', resolve));
        const nextWindow = application.waitForEvent('window');
        await connection.getByRole('button', { name: '重新连接', exact: true }).click();
        const chat = await nextWindow;
        await chat.getByText('欢迎回来', { exact: true }).waitFor();
        assert.equal(new URL(chat.url()).origin, origin);
        assert.equal(await chat.evaluate(() => typeof window.require), 'undefined');
        assert.equal(await chat.evaluate(() => typeof window.imConnectionStatus), 'undefined');
        const preferences = await application.evaluate(({ BrowserWindow }) => {
            const target = BrowserWindow.getAllWindows().find(window => window.webContents.getURL().startsWith('http'));
            const value = target.webContents.getLastWebPreferences();
            return { node: value.nodeIntegration, isolation: value.contextIsolation, sandbox: value.sandbox, secure: value.webSecurity };
        });
        assert.deepEqual(preferences, { node: false, isolation: true, sandbox: true, secure: true });
        console.log('PASS: no server editor, failed connection retry to the configured origin, renderer isolation and sandbox');
    } finally {
        await application.close();
        if (fixture.listening) await new Promise(resolve => fixture.close(resolve));
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
