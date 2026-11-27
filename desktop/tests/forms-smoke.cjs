const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

(async () => {
    const profile = await fs.mkdtemp(path.resolve(__dirname, '../../.dbg/forms-smoke-'));
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const executable = process.env.IM_DESKTOP_TEST_EXECUTABLE;
    const application = await electron.launch({ executablePath: executable || require('electron'),
        args: [...(executable ? [] : [path.resolve(__dirname, '..')]), `--user-data-dir=${profile}`], env });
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
        const window = await application.browserWindow(page);
        for (const [width, height] of [[1180, 740], [1280, 640], [1440, 900]]) {
            await window.evaluate((w, size) => w.setContentSize(...size), [width, height]);
            await page.waitForTimeout(100);
            const dimensions = await page.evaluate(() => ({ width: innerWidth, height: innerHeight,
                scrollWidth: document.scrollingElement.scrollWidth, scrollHeight: document.scrollingElement.scrollHeight }));
            assert(dimensions.scrollWidth <= dimensions.width + 1, JSON.stringify(dimensions));
            assert(dimensions.scrollHeight <= dimensions.height + 1, JSON.stringify(dimensions));
        }
        await page.screenshot({ path: path.resolve(__dirname, '../../output/desktop/login-layout-1.0.1.png') });
        await page.getByText('去注册', { exact: true }).click();
        const username = page.locator('uni-input[aria-label="用户名"] input');
        const password = page.locator('uni-input[aria-label="密码"] input');
        const email = page.locator('uni-input[aria-label="邮箱"] input');
        let requests = 0;
        await page.route('**/api/auth/register', async route => {
            requests++;
            await route.fulfill({ status: 400, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' },
                body: JSON.stringify({ success: false, message: '注册请求检查' }) });
        });
        await page.locator('.submit-btn').click();
        await page.getByRole('alert').filter({ hasText: '请输入用户名' }).waitFor();
        await username.fill('ab');
        await password.fill('123');
        await page.getByRole('alert').filter({ hasText: '用户名长度应为 3–32 位' }).waitFor();
        await page.getByRole('alert').filter({ hasText: '密码长度应为 6–64 位' }).waitFor();
        await username.fill('valid_user'); await password.fill('valid_password'); await email.fill('wrong@');
        await page.locator('.submit-btn').click();
        await page.getByRole('alert').filter({ hasText: '请输入正确的邮箱地址' }).waitFor();
        assert.equal(requests, 0, 'Invalid forms never reach the API');
        await page.screenshot({ path: path.resolve(__dirname, '../../output/desktop/register-validation-1.0.1.png') });
        await email.fill(''); await page.locator('.submit-btn').click();
        await page.waitForTimeout(150);
        assert.equal(requests, 1, 'Email remains optional');
        console.log('PASS: login has no document overflow at three PC sizes; username/password/email feedback; invalid requests blocked; optional email accepted');
    } finally { await application.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
