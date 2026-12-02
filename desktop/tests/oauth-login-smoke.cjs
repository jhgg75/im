const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { _electron: electron } = require('playwright');
const { spawn } = require('node:child_process');

(async () => {
    const base = process.env.IM_TEST_API_URL;
const providerName=process.env.IM_TEST_OAUTH_PROVIDER||'github',label=providerName==='github'?'GitHub':'Gitee';
    assert(base && new URL(base).hostname === '127.0.0.1', 'Use the isolated OAuth acceptance fixture');
    const profile = await fs.mkdtemp(path.resolve('.dbg/github-desktop-'));
    await fs.writeFile(path.join(profile, 'connection.json'), JSON.stringify({ serverUrl: base }));
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const application = await electron.launch({ executablePath: process.env.IM_DESKTOP_TEST_EXECUTABLE || path.resolve('output/desktop/win-unpacked/IM.exe'), args: ['--user-data-dir=' + profile], env });
    try {
        await application.evaluate(({ app, shell }) => { app.githubUrls = []; shell.openExternal = async url => { app.githubUrls.push(url); }; });
        const page = await application.firstWindow(); page.setDefaultTimeout(30000);
        const button = page.locator(`[aria-label="${label} 登录"]`);
        await button.waitFor(); await page.waitForFunction(label => !document.querySelector(`[aria-label="${label} 登录"]`).hasAttribute('disabled'),label);
        await button.click();
        let url;
        for (let attempt = 0; attempt < 100 && !url; attempt++) { url = await application.evaluate(({ app }) => app.githubUrls[0]); if (!url) await page.waitForTimeout(50); }
        assert(url, 'GitHub popup must reach the existing external-browser handler');
        await page.locator('.oauth-cancel').click();
        await button.click();
        for (let attempt = 0; attempt < 100; attempt++) {
            const urls = await application.evaluate(({ app }) => app.githubUrls);
            if (urls.length > 1) { url = urls.at(-1); break; }
            await page.waitForTimeout(50);
        }
        assert.equal((await application.evaluate(({ app }) => app.githubUrls)).length, 2, 'Cancelled login can be started again');
        assert.equal(new URL(url).origin, base); assert.equal(new URL(url).pathname, `/api/auth/${providerName}/authorize`);
        assert.equal((await application.windows()).length, 1, 'Provider must not load in the IM main window');
        const redirect = await fetch(url, { redirect: 'manual' });
        assert.equal(redirect.status, 302); const cookie = redirect.headers.get('set-cookie').split(';')[0];
        const authorized = await fetch(redirect.headers.get('location'), { redirect: 'manual' });
        const window = await application.browserWindow(page);
        await window.evaluate(window => window.hide());
        const result = await fetch(authorized.headers.get('location'), { headers: { Cookie: cookie } });
        const html = await result.text();
        const returnLink = html.match(/href="(imapp:[^"]+)"/)?.[1].replaceAll('&amp;', '&');
        assert(returnLink, 'Desktop authorization must return a native application link');
        await page.locator('.conversation-pane').waitFor();
        assert(await window.evaluate(window => window.isVisible()), 'Successful desktop OAuth restores the client');
        async function invokeReturn(link) {
            const child = spawn(process.env.IM_DESKTOP_TEST_EXECUTABLE || path.resolve('output/desktop/win-unpacked/IM.exe'), ['--user-data-dir=' + profile, link], { env, windowsHide: true, stdio: 'ignore' });
            const code = await new Promise((resolve, reject) => {
                const timer = setTimeout(() => { child.kill(); reject(Error('OAuth return secondary process did not exit')); }, 10000);
                child.once('exit', code => { clearTimeout(timer); resolve(code); });
            });
            assert.equal(code, 0);
        }
        await window.evaluate(window => window.hide());
        await invokeReturn(returnLink.replace(/ticket=[\w-]+/, 'ticket=' + 'x'.repeat(43)));
        assert.equal(await window.evaluate(window => window.isVisible()), false, 'Unmatched return must not wake the app');
        await invokeReturn(returnLink);
        for (let attempt = 0; attempt < 30 && !await window.evaluate(window => window.isVisible()); attempt++) await page.waitForTimeout(50);
        assert(await window.evaluate(window => window.isVisible()), 'Matching return must restore the existing tray instance');
        assert.equal(new URL(page.url()).origin, base);
        assert.equal(await page.evaluate(() => sessionStorage.getItem('im-oauth-login-flow')), null);
        console.log('PASS: packaged EXE authorization restores the client; matching native return wakes the existing instance and unmatched tickets are ignored');
        const token = await page.evaluate(() => localStorage.getItem('token'));
        const current = await (await fetch(base + '/api/users/me', { headers: { Authorization: 'Bearer ' + token } })).json(); assert(current.success);
        const conversation = await (await fetch(base + '/api/conversations/private', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ targetUserId: current.data.id }) })).json();
        assert(conversation.success, conversation.message); await page.reload(); await page.locator('.conversation-row').first().waitFor();
        for (const mode of ['light', 'dark']) {
            await page.locator('.rail-menu-button').click(); await page.getByRole('menuitem', { name: '设置', exact: true }).click();
            await page.getByRole('tab', { name: '通用', exact: true }).click(); await page.getByLabel('外观', { exact: true }).selectOption(mode); await page.locator('.rail-dialog-close').click();
            await page.locator('.uni-tabbar__item').nth(0).click(); await page.locator('.conversation-row').first().click();
            const selected = await page.locator('.conversation-row.selected').evaluate(element => ({ background: getComputedStyle(element).backgroundColor, color: getComputedStyle(element).color }));
            await page.locator('.uni-tabbar__item').nth(2).click();
            const discovery = await page.locator('.desktop-discovery-item').evaluate(element => ({ background: getComputedStyle(element).backgroundColor, color: getComputedStyle(element).color }));
            assert.deepEqual(discovery, selected, mode + ' selection colors must match');
            await page.screenshot({ path: path.resolve('output/desktop/discovery-selection-' + mode + '-1.0.21.png') });
        }
        console.log('PASS: discovery and conversation selected background/text colors match in both light and dark desktop themes');
    } finally { await application.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
