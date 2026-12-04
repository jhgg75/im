const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { _electron: electron } = require('playwright');

(async () => {
    assert(process.env.IM_DESKTOP_TEST_EXECUTABLE && process.env.IM_TEST_API_URL);
    const profile = await fs.mkdtemp(path.resolve('.dbg/update-ui-'));
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const application = await electron.launch({ executablePath: process.env.IM_DESKTOP_TEST_EXECUTABLE, args: ['--user-data-dir=' + profile], env });
    try {
        await application.evaluate(({ app, dialog }) => {
            app.qaDialogs = [];
            dialog.showMessageBox = async (...args) => { app.qaDialogs.push(args.at(-1).title); return { response: 1 }; };
        });
        const page = await application.firstWindow();
        page.setDefaultTimeout(20000);
        await page.locator('uni-input[aria-label="用户名"] input').waitFor();
        const errors = []; page.on('pageerror', error => { errors.push(error.message); console.error('Renderer:', error.message); });
        if (process.env.IM_UPDATE_WEB_ROOT) {
            const root = path.resolve(process.env.IM_UPDATE_WEB_ROOT), origin = new URL(process.env.IM_TEST_API_URL).origin;
            await page.route(origin + '/**', async route => {
                const url = new URL(route.request().url());
                const relative = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
                const file = path.resolve(root, '.' + relative);
                if (file.startsWith(root + path.sep) && !url.pathname.startsWith('/api/')) {
                    try { await route.fulfill({ path: file }); return; } catch { /* Non-static requests use the real API. */ }
                }
                await route.continue();
            });
            await page.reload();
        }
        await page.locator('uni-input[aria-label="用户名"] input').waitFor();
        await page.locator('#im-desktop-updates').waitFor({ state: 'attached' }).catch(async error => {
            console.error(await page.evaluate(() => ({ url: location.href, bridge: Object.keys(window.imDesktop || {}), scripts: [...document.scripts].map(script => script.src).slice(-4) })));
            throw error;
        });
        await page.evaluate(() => window.imDesktop.updateUI.ready());
        const host = async (method, state) => application.evaluate(async ({ app }, { method, state }) => {
            const manager = process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath());
            manager.getUpdater().dispose();
            return manager.getUpdateWindow()[method](state);
        }, { method, state });
        const version = await application.evaluate(({ app }) => app.getVersion());
        const available = { status: 'available', version, availableVersion: '1.0.27', notes: '内置更新界面验收\n下载期间可以继续聊天。' };
        for (const theme of ['light', 'dark']) {
            await application.evaluate(({ nativeTheme }, theme) => { nativeTheme.themeSource = theme; }, theme);
            await page.evaluate(theme => { document.documentElement.dataset.imTheme = theme; }, theme);
            await host('show', available);
            const dialog = page.getByRole('dialog', { name: '发现新版本', exact: true });
            await dialog.waitFor(); assert((await dialog.innerText()).includes('IM 1.0.27'));
            const colors = await dialog.evaluate(element => ({ background: getComputedStyle(element).backgroundColor, overflow: element.scrollWidth > element.clientWidth }));
            assert.equal(colors.background, theme === 'dark' ? 'rgb(43, 43, 44)' : 'rgb(255, 255, 255)');
            assert.equal(colors.overflow, false);
            assert.equal(application.windows().filter(window => window.url().includes('/update-window/')).length, 0);
            await page.screenshot({ path: path.resolve('output/desktop/update-dialog-' + theme + '-' + version + '.png') });
            await dialog.getByRole('button', { name: '稍后', exact: true }).click(); await dialog.waitFor({ state: 'hidden' });
        }
        await page.evaluate(() => window.imDesktop.checkForUpdates());
        await page.getByRole('dialog', { name: '当前已是最新版本', exact: true }).waitFor();
        await page.getByRole('button', { name: '关闭更新提示' }).click();
        const preview = async state => { await host('show', { ...available, ...state }); };
        await preview({ status: 'downloading', percent: 37 });
        await page.getByRole('progressbar', { name: '更新下载进度' }).waitFor();
        assert.equal(await page.getByRole('progressbar', { name: '更新下载进度' }).getAttribute('aria-valuenow'), '37');
        await page.getByRole('button', { name: '后台下载', exact: true }).click();
        await page.locator('.desktop-update-dialog').waitFor({ state: 'hidden' });
        await preview({ status: 'downloaded' }); await page.getByRole('button', { name: '重启并更新', exact: true }).waitFor();
        await page.getByRole('button', { name: '稍后', exact: true }).click();
        await preview({ status: 'error', error: '签名校验失败测试' }); await page.getByRole('alert').filter({ hasText: '签名校验失败测试' }).waitFor();
        await page.getByRole('button', { name: '关闭更新提示' }).click();
        await page.reload(); await page.locator('#im-desktop-updates').waitFor({ state: 'attached' });
        await page.evaluate(() => window.imDesktop.updateUI.ready());
        await preview({}); await page.getByRole('dialog', { name: '发现新版本', exact: true }).waitFor();
        await page.keyboard.press('Escape'); await page.locator('.desktop-update-dialog').waitFor({ state: 'hidden' });
        assert.deepEqual(await application.evaluate(({ app }) => app.qaDialogs), []);
        assert.deepEqual(errors, []);
        console.log('PASS: actual packaged EXE uses in-page light/dark update prompts, real current-version check, progress, later/restart/error presentation and navigation recovery; no native dialogs or extra windows');
        // A page without the new bridge listener must still receive an actionable themed local window.
        await page.goto(process.env.IM_TEST_API_URL + '/static/runtime-config.js');
        await application.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'dark'; });
        await preview({});
        const fallback = application.windows().find(window => window.url().includes('/update-window/'));
        assert(fallback); await fallback.getByRole('button', { name: '下载更新', exact: true }).waitFor();
        await fallback.waitForFunction(() => getComputedStyle(document.body).backgroundColor === 'rgb(43, 43, 44)', null, { timeout: 5000 }).catch(async error => {
            console.error('Theme diagnostic:', await application.evaluate(({ nativeTheme }) => ({ source: nativeTheme.themeSource, dark: nativeTheme.shouldUseDarkColors })), await fallback.evaluate(() => ({ media: matchMedia('(prefers-color-scheme: dark)').matches, background: getComputedStyle(document.body).backgroundColor })));
            throw error;
        });
        await application.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'light'; });
        await fallback.waitForFunction(() => getComputedStyle(document.body).backgroundColor === 'rgb(250, 250, 250)');
        console.log('PASS: renderer loading/unavailable uses the packaged fallback; it follows theme changes while open');
    } finally { await application.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
