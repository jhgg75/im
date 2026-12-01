import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('../../desktop/node_modules/playwright');

const base = process.env.IM_TEST_API_URL;
const providerName=process.env.IM_TEST_OAUTH_PROVIDER||'github',label=providerName==='github'?'GitHub':'Gitee';
assert(base && new URL(base).hostname === '127.0.0.1', 'Use the isolated OAuth acceptance fixture');
const browser = await chromium.launch({ headless: true });
try {
    for (const mobile of [false, true]) {
        const context = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 },
            ...(mobile ? { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1', isMobile: true, hasTouch: true } : {}) });
        const page = await context.newPage(); page.setDefaultTimeout(30000); const errors = []; page.on('pageerror', error => errors.push(error.message));
        if (mobile) await page.addInitScript(() => { window.open = () => null; });
        await page.goto(base); const button = page.locator(`[aria-label="${label} 登录"]`);
        await button.waitFor(); await page.waitForFunction(label => !document.querySelector(`[aria-label="${label} 登录"]`).hasAttribute('disabled'),label);
        await button.click();
        if (mobile) {
            await page.getByRole('heading', { name: label+' 授权完成', exact: true }).waitFor();
            await page.getByRole('link', { name: '返回 IM', exact: true }).click();
            await page.locator('.page-shell.mobile-conversations .conversation-pane').waitFor();
        } else await page.locator('.conversation-pane').waitFor();
        assert.equal(await page.evaluate(() => sessionStorage.getItem('im-oauth-login-flow')), null);
        const platform = await page.evaluate(() => JSON.parse(atob(localStorage.getItem('token').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).im_client_type);
        assert.equal(platform, mobile ? 'mobile' : 'pc');
        assert.deepEqual(errors, []);
        console.log('PASS: ' + (mobile ? 'mobile popup-blocked same-tab authorization returns and logs in with the mobile session slot' : 'Web popup authorization and browser correlation cookie automatically complete login'));
        await context.close();
    }
} finally { await browser.close(); }
