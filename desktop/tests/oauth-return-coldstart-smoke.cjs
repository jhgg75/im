const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { _electron: electron } = require('playwright');

(async () => {
    const base = process.env.IM_TEST_API_URL, provider = process.env.IM_TEST_OAUTH_PROVIDER || 'github';
    const label = provider === 'github' ? 'GitHub' : 'Gitee';
    assert(new URL(base).hostname === '127.0.0.1');
    const profile = await fs.mkdtemp(path.resolve('.dbg/oauth-coldstart-'));
    await fs.writeFile(path.join(profile, 'connection.json'), JSON.stringify({ serverUrl: base }));
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const executablePath = process.env.IM_DESKTOP_TEST_EXECUTABLE || path.resolve('output/desktop/win-unpacked/IM.exe');
    let application;
    const launch = async link => {
        application = await electron.launch({ executablePath, args: ['--user-data-dir=' + profile, ...(link ? [link] : [])], env });
        return application.firstWindow();
    };
    try {
        let page = await launch();
        await application.evaluate(({ app, shell }) => { app.oauthUrl = ''; shell.openExternal = async url => { app.oauthUrl = url; }; });
        await page.locator(`[aria-label="${label} 登录"]`).waitFor();
        await page.waitForFunction(label => !document.querySelector(`[aria-label="${label} 登录"]`).hasAttribute('disabled'), label);
        await page.locator(`[aria-label="${label} 登录"]`).click();
        let url;
        for (let attempt = 0; attempt < 100 && !url; attempt++) { url = await application.evaluate(({ app }) => app.oauthUrl); if (!url) await page.waitForTimeout(50); }
        assert(url);
        const pending = await page.evaluate(() => window.imDesktop.oauthReturn.pending());
        assert(pending);
        assert(!(await fs.readFile(path.join(profile, 'pending-oauth.dat'))).includes(Buffer.from(pending.secret)));
        await page.evaluate(() => sessionStorage.clear());
        await application.close(); application = null;
        const redirect = await fetch(url, { redirect: 'manual' });
        const authorized = await fetch(redirect.headers.get('location'), { redirect: 'manual' });
        const callback = await fetch(authorized.headers.get('location'), { headers: { Cookie: redirect.headers.get('set-cookie').split(';')[0] } });
        const html = await callback.text(), link = html.match(/href="(imapp:[^"]+)"/)?.[1].replaceAll('&amp;', '&');
        assert(link && !link.includes(pending.secret));
        page = await launch(link);
        await page.locator('.conversation-pane').waitFor({ timeout: 30000 });
        assert.equal(await page.evaluate(() => window.imDesktop.oauthReturn.pending()), null);
        assert(!(await fs.readFile(path.join(profile, 'pending-oauth.dat'))).includes(Buffer.from(pending.secret)));
        assert(await (await application.browserWindow(page)).evaluate(window => window.isVisible()));
        console.log('PASS: actual packaged cold-start URI restores DPAPI-protected pending authorization without browser session storage and completes login');
    } finally { if (application) await application.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
