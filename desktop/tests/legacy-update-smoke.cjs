const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { _electron: electron } = require('playwright');

(async () => {
    assert(process.env.IM_DESKTOP_TEST_LEGACY_EXECUTABLE && process.env.IM_TEST_API_URL);
    const profile = await fs.mkdtemp(path.resolve('.dbg/legacy-update-'));
    await fs.writeFile(path.join(profile, 'connection.json'), JSON.stringify({ serverUrl: process.env.IM_TEST_API_URL }));
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const application = await electron.launch({ executablePath: process.env.IM_DESKTOP_TEST_LEGACY_EXECUTABLE, args: ['--user-data-dir=' + profile], env });
    try {
        await application.evaluate(({ app, dialog }) => {
            app.qaDialogs = [];
            dialog.showMessageBox = async (...args) => { app.qaDialogs.push(args.at(-1).title); return { response: 1 }; };
        });
        const page = await application.firstWindow();
        await page.locator('uni-input[aria-label="用户名"] input').waitFor();
        const result = await application.evaluate(async ({ app }) => {
            const manager = process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).getUpdater();
            manager.dispose();
            return { version: app.getVersion(), state: await manager.check({ manual: true }), dialogs: app.qaDialogs };
        });
        assert.equal(result.state.status, 'available', JSON.stringify(result));
        assert(result.state.availableVersion);
        console.log('PASS: actual legacy ' + result.version + ' verifies and discovers production ' + result.state.availableVersion + '; presentation was ' + (result.dialogs.includes('发现新版本') ? 'the legacy native discovery dialog' : 'the existing custom window') + '; no download or install forced');
    } finally { await application.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
