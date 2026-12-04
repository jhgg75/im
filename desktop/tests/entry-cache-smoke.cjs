const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');

(async () => {
    const legacyExecutable = process.env.IM_DESKTOP_TEST_LEGACY_EXECUTABLE;
    assert(legacyExecutable, 'Set IM_DESKTOP_TEST_LEGACY_EXECUTABLE to the old desktop executable');
    const profile = await fs.mkdtemp(path.resolve(__dirname, '../../.dbg/entry-cache-'));
    let build = 'old';
    const requests = [];
    const server = http.createServer((request, response) => {
        requests.push(request.url);
        // Reproduce the stronger cache policy that an older deployment could have served.
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=86400' });
        response.end(`<!doctype html><html><head><title>IM cache regression</title></head><body data-build="${build}">${build}</body></html>`);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    await fs.writeFile(path.join(profile, 'connection.json'), JSON.stringify({ serverUrl: origin }));
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    let application;
    async function launch(executable) {
        application = await electron.launch({ executablePath: executable || require('electron'),
            args: [...(executable ? [] : [path.resolve(__dirname, '..')]), `--user-data-dir=${profile}`], env });
        const page = await application.firstWindow();
        await page.locator('body[data-build]').waitFor();
        return page;
    }
    async function close() { await application.close(); application = undefined; }
    try {
        let page = await launch(legacyExecutable);
        assert.equal(await page.locator('body').getAttribute('data-build'), 'old');
        await page.evaluate(() => localStorage.setItem('cache-regression-session', 'keep-login-state'));
        await application.evaluate(async ({ session }, url) => {
            await session.defaultSession.cookies.set({ url, name: 'cache-regression', value: 'keep-cookie', expirationDate: Date.now() / 1000 + 86400 });
            await session.defaultSession.cookies.flushStore();
            session.defaultSession.flushStorageData();
        }, origin);
        await close();
        build = 'new';
        page = await launch(legacyExecutable);
        assert.equal(await page.locator('body').getAttribute('data-build'), 'old', 'Old host reproduces stale entry after restart');
        await close();
        const currentExecutable = process.env.IM_DESKTOP_TEST_EXECUTABLE;
        for (const version of ['new', 'next-release']) {
            build = version;
            page = await launch(currentExecutable);
            assert.equal(await page.locator('body').getAttribute('data-build'), version, 'Current host fetches the new entry using the same cached profile');
            assert.equal(await page.evaluate(() => localStorage.getItem('cache-regression-session')), 'keep-login-state');
            const retained = await application.evaluate(({ session }, url) => session.defaultSession.cookies.get({ url, name: 'cache-regression' }), origin);
            assert.equal(retained[0]?.value, 'keep-cookie');
            assert.equal(new URL(page.url()).origin, origin);
            assert(new URL(page.url()).searchParams.get('launch'));
            await close();
        }
        const freshEntries = requests.filter(url => new URL(url, origin).searchParams.has('launch'));
        assert.equal(freshEntries.length, 2);
        assert.notEqual(freshEntries[0], freshEntries[1], 'Repeated starts of the same version use fresh entry URLs');
        console.log('PASS: reproduced old cached entry, upgraded the same profile, refreshed again without a version change, preserved local storage/cookies and server origin');
    } finally {
        if (application) await application.close();
        await new Promise(resolve => server.close(resolve));
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
