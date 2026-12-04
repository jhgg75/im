const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { _electron: electron } = require('playwright');

(async () => {
    const base = process.env.IM_TEST_API_URL;
    assert(base && process.env.IM_DESKTOP_TEST_EXECUTABLE);
    const password = randomBytes(24).toString('base64url');
    async function api(actor, route, body, method = body ? 'POST' : 'GET') {
        const response = await fetch(base + route, { method, headers: { 'Content-Type': 'application/json', ...(actor ? { Authorization: 'Bearer ' + actor.token } : {}) }, body: body ? JSON.stringify(body) : undefined });
        assert.equal(response.status, 200, route);
        const result = await response.json(); assert(result.success, result.message); return result.data;
    }
    const username = 'profile_' + randomBytes(12).toString('hex');
    const owner = await api(null, '/api/auth/register', { username, password, nickname: '资料编辑验收', clientType: 'pc' });
    const friend = await api(null, '/api/auth/register', { username: 'friend_' + randomBytes(10).toString('hex'), password, nickname: '资料展示验收', clientType: 'pc' });
    await api(friend, '/api/users/me', { country: '日本', region: '东京' }, 'PUT');
    const request = await api(owner, '/api/friend-requests', { receiverId: friend.userId });
    await api(friend, '/api/friend-requests/accept', { requestId: request.id });
    const profile = await fs.mkdtemp(path.resolve('.dbg/profile-location-ui-'));
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const application = await electron.launch({ executablePath: process.env.IM_DESKTOP_TEST_EXECUTABLE, args: ['--user-data-dir=' + profile], env });
    try {
        await application.evaluate(async ({ app, clipboard, dialog }) => {
            app.qaClipboardSnapshot = await clipboard.read();
            dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false });
        });
        const page = await application.firstWindow(); page.setDefaultTimeout(30000);
        await page.locator('uni-input[aria-label="用户名"] input').fill(username);
        await page.locator('uni-input[aria-label="密码"] input').fill(password);
        await page.locator('.submit-btn').click();
        await page.locator('.conversation-pane').waitFor();
        owner.token = await page.evaluate(() => localStorage.getItem('token'));
        async function settings() {
            await page.locator('.rail-menu-button').click(); await page.getByRole('menuitem', { name: '设置', exact: true }).click();
            await page.locator('.desktop-settings').waitFor();
        }
        await settings();
        await page.getByRole('button', { name: '编辑资料', exact: true }).click();
        await page.locator('uni-input[aria-label="国家或地区"] input').fill('中国');
        await page.locator('uni-input[aria-label="所在地区"] input').fill('浙江 杭州');
        await page.locator('.settings-save').click(); await page.getByText('资料已保存', { exact: true }).waitFor();
        const updated = await api(owner, '/api/users/me'); assert.equal(updated.country, '中国'); assert.equal(updated.region, '浙江 杭州');
        await page.locator('.rail-dialog-close').click();
        await page.reload(); await page.locator('.conversation-pane').waitFor();
        await page.locator('.rail-profile').click();
        const card = page.locator('.user-profile-popover');
        await card.locator('.profile-card-region').filter({ hasText: '中国 · 浙江 杭州' }).waitFor();
        const scroll = await page.evaluate(() => ({ x: scrollX, y: scrollY }));
        await card.getByRole('button', { name: '复制账号 ' + username, exact: true }).click();
        assert.equal(await application.evaluate(({ clipboard }) => clipboard.readText()), username);
        assert.deepEqual(await page.evaluate(() => ({ x: scrollX, y: scrollY })), scroll);
        await card.locator('.profile-close').click();
        console.log('PASS: real EXE edits and persists country/region; refreshed profile card displays it and copies the entire account without scrolling');
        await page.locator('.uni-tabbar__item').nth(1).click();
        const contactSection = page.locator('.directory-group-toggle').filter({ hasText: '联系人' });
        if (await contactSection.getAttribute('aria-expanded') !== 'true') await contactSection.click();
        await page.locator('.directory-item').filter({ hasText: '资料展示验收' }).click();
        await page.locator('.desktop-detail-content').getByText('日本 · 东京', { exact: true }).waitFor();
        await page.locator('.detail-profile-main').getByRole('button', { name: /复制账号/ }).click();
        assert.equal(await application.evaluate(({ clipboard }) => clipboard.readText()), friend.username);
        console.log('PASS: friend detail displays the server profile region and its full account can be copied');
        for (const theme of ['light', 'dark']) {
            await settings(); await page.getByRole('tab', { name: '通用', exact: true }).click();
            await page.getByLabel('外观', { exact: true }).selectOption(theme); await page.locator('.rail-dialog-close').click();
            await page.locator('.uni-tabbar__item').nth(0).click(); await page.locator('.conversation-row').first().click();
            const selected = await page.locator('.conversation-row.selected').evaluate(element => ({ background: getComputedStyle(element).backgroundColor, color: getComputedStyle(element.querySelector('.name')).color }));
            await settings(); await page.getByRole('button', { name: '编辑资料', exact: true }).click();
            const save = page.locator('.settings-save'); await save.hover();
            const saveColors = await save.evaluate(element => ({ background: getComputedStyle(element).backgroundColor, color: getComputedStyle(element).color }));
            assert.deepEqual(saveColors, selected, theme + ' profile save button matches the conversation selection, including hover');
            await page.screenshot({ path: path.resolve('output/desktop/profile-save-' + theme + '-1.0.26.png') });
            await page.locator('.rail-dialog-close').click();
            await page.locator('.uni-tabbar__item').nth(2).click();
            const button = page.locator('.empty-publish-action'); await button.waitFor();
            const actual = await button.evaluate(element => ({ background: getComputedStyle(element).backgroundColor, color: getComputedStyle(element).color }));
            assert.deepEqual(actual, selected, theme + ' empty publish button matches the conversation selection');
            await page.screenshot({ path: path.resolve('output/desktop/moments-publish-' + theme + '-1.0.25.png') });
            await page.locator('.rail-profile').click(); await card.locator('.profile-card-region').waitFor();
            const bounds = await card.boundingBox(); const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
            assert(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= viewport.width && bounds.y + bounds.height <= viewport.height);
            await page.screenshot({ path: path.resolve('output/desktop/profile-location-' + theme + '-1.0.25.png') });
            await card.locator('.profile-close').click();
        }
        console.log('PASS: light/dark publish and profile save button colors exactly match conversation selection; profile card stays inside the window');
    } finally {
        await application.evaluate(async ({ app, clipboard }) => { if (app.qaClipboardSnapshot) await clipboard.write(app.qaClipboardSnapshot); }).catch(() => {});
        await application.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
