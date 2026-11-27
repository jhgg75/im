const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { spawn } = require('node:child_process');

(async () => {
    const executablePath = process.env.IM_DESKTOP_TEST_EXECUTABLE;
    const base = process.env.IM_TEST_API_URL;
    assert(executablePath && base, 'Set IM_DESKTOP_TEST_EXECUTABLE and IM_TEST_API_URL');
    const profile = await fs.mkdtemp(path.resolve(__dirname, '../../.dbg/installed-smoke-'));
    const username = `desktop_${randomBytes(6).toString('hex')}`;
    const password = randomBytes(18).toString('base64url');
    const response = await fetch(`${base}/api/auth/register`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, nickname: '桌面安装验收', clientType: 'pc' })
    });
    assert(response.ok && (await response.json()).success, 'Create isolated desktop acceptance account');
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const application = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`], env });
    try {
        const page = await application.firstWindow();
        await page.getByText('欢迎回来', { exact: true }).waitFor();
        assert.equal(new URL(page.url()).origin, new URL(base).origin);
        assert.equal(await application.evaluate(({ app }) => app.isPackaged), true);
        assert.equal(await page.evaluate(() => typeof window.require), 'undefined');
        assert.equal(await page.evaluate(() => typeof window.imConnection), 'undefined');
        await page.screenshot({ path: path.resolve(__dirname, '../../output/desktop/installed-login.png') });
        await page.locator('uni-input[aria-label="用户名"] input').fill(username);
        await page.locator('uni-input[aria-label="密码"] input').fill(password);
        await page.locator('.submit-btn').click();
        await page.locator('.page-shell.desktop .conversation-pane').waitFor({ timeout: 20000 });
        await page.screenshot({ path: path.resolve(__dirname, '../../output/desktop/installed-chat.png') });
        const second = spawn(executablePath, [`--user-data-dir=${profile}`], { env, windowsHide: true, stdio: 'ignore' });
        await new Promise((resolve, reject) => {
            const timer = setTimeout(() => { second.kill(); reject(new Error('Second instance did not exit')); }, 10000);
            second.once('exit', code => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error(`Second instance exit ${code}`)); });
        });
        assert.equal(application.windows().length, 1, 'Only one application window');
        const preferences = await application.evaluate(({ BrowserWindow }) => {
            const p = BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences();
            return { node: p.nodeIntegration, isolation: p.contextIsolation, sandbox: p.sandbox, security: p.webSecurity };
        });
        assert.deepEqual(preferences, { node: false, isolation: true, sandbox: true, security: true });
        console.log('PASS: installed EXE, configured public server, real login, desktop chat, single instance, sandbox and renderer isolation');
    } finally { await application.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
