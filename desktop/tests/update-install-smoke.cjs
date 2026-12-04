const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const path = require('node:path');
const http = require('node:http');
const { generateKeyPairSync, sign, constants, createHash } = require('node:crypto');
const execute = promisify(execFile);

(async () => {
    assert.equal(process.env.IM_UPDATE_INSTALL_ACCEPTANCE, 'true', 'Explicitly opt into isolated update installer acceptance');
    const work = await fs.mkdtemp(path.resolve(__dirname, '../../.dbg/update-install-'));
    const suffix = path.basename(work).replace(/[^a-zA-Z0-9]/g, '').slice(-12).toLowerCase();
    const appName = 'im-update-qa-' + suffix, cacheName = appName + '-updater';
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 3072 });
    const files = new Map(), seenStarts = new Set(); let manifest, available = false, transferred = 0, ranges = 0;
    const server = http.createServer(async (request, response) => {
        try {
            const url = new URL(request.url, 'http://localhost');
            if (url.pathname === '/') { seenStarts.add(url.searchParams.get('desktop')); response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); response.end('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>body{margin:0;display:grid;place-items:center;min-height:100vh;background:#fafafa;color:#161616;font:14px "Microsoft YaHei",sans-serif}main{text-align:center}h1{font-size:20px;font-weight:500}p{color:#777}</style><main><h1>正在验证客户端更新</h1><p>更新完成后此测试窗口将自动关闭</p></main></html>'); return; }
            if (url.pathname.endsWith('/latest')) {
                let data = null;
                if (available) { const payload = Buffer.from(JSON.stringify(manifest)); data = { payload: payload.toString('base64'), signature: sign('sha256', payload, { key: privateKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }).toString('base64') }; }
                response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify({ success: true, data })); return;
            }
            if (url.pathname.endsWith('/latest.yml')) { response.end(JSON.stringify({ version: manifest.version, path: manifest.path, sha512: manifest.sha512, releaseDate: manifest.releaseDate, releaseNotes: manifest.releaseNotes, files: [{ url: manifest.path, sha512: manifest.sha512, size: manifest.size }] })); return; }
            const file = files.get(path.basename(url.pathname));
            if (!file) { response.writeHead(404); response.end(); return; }
            const size = (await fs.stat(file)).size; let start = 0, end = size - 1;
            if (request.headers.range) {
                const match = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range);
                if (!match) { response.writeHead(416); response.end(); return; }
                start = Number(match[1]); end = match[2] ? Number(match[2]) : end; ranges++;
                response.statusCode = 206; response.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
            }
            response.setHeader('Accept-Ranges', 'bytes'); response.setHeader('Content-Length', end - start + 1);
            response.setHeader('Content-Type', 'application/octet-stream');
            if (file.endsWith('.exe')) transferred += end - start + 1;
            createReadStream(file, { start, end }).pipe(response);
        } catch { response.writeHead(500); response.end(); }
    });
    await new Promise(done => server.listen(0, '127.0.0.1', done));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const environment = { ...process.env, IM_DESKTOP_SERVER_URL: origin, IM_DESKTOP_ALLOW_HTTP: 'true',
        IM_DESKTOP_UPDATE_PUBLIC_KEY: publicKey.export({ type: 'spki', format: 'pem' }), IM_DESKTOP_UPDATE_CACHE_DIR_NAME: cacheName };
    delete environment.ELECTRON_RUN_AS_NODE;
    async function command(program, args, options = {}) {
        const process = spawn(program, args, { cwd: path.resolve(__dirname, '..'), env: environment, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], ...options });
        let output = ''; const collect = bytes => { output = (output + bytes).slice(-5000); }; process.stdout?.on('data', collect); process.stderr?.on('data', collect);
        const code = await new Promise(done => process.once('exit', done)); assert.equal(code, 0, output);
    }
    async function build(version) {
        const output = path.join(work, 'build-' + version);
        await command(process.execPath, ['scripts/configure.cjs']);
        await command(process.execPath, ['node_modules/electron-builder/cli.js', '--win', 'nsis', '--x64',
            '--config.appId=com.imapp.updateqa.' + suffix, '--config.productName=IM Update QA',
            '--config.extraMetadata.name=' + appName, '--config.extraMetadata.desktopAppId=com.imapp.updateqa.' + suffix,
            '--config.extraMetadata.productName=IM Update QA', '--config.extraMetadata.version=' + version, '--config.directories.output=' + output]);
        const file = path.join(output, `IM-Setup-${version}-x64.exe`);
        files.set(path.basename(file), file); files.set(path.basename(file) + '.blockmap', file + '.blockmap'); return file;
    }
    let application, executable;
    const hostUpdater = app => app.evaluate(({ app }) => process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).getUpdater().state());
    async function launch(cacheRoot) {
        const profile = await fs.mkdtemp(path.join(work, 'profile-'));
        await fs.writeFile(path.join(profile, 'connection.json'), JSON.stringify({ serverUrl: origin }));
        application = await electron.launch({ executablePath: executable, args: [`--user-data-dir=${profile}`], env: { ...environment, LOCALAPPDATA: cacheRoot } });
        const page = await application.firstWindow();
        await (await application.browserWindow(page)).evaluate(window => window.hide());
        await page.getByText('正在验证客户端更新', { exact: true }).waitFor();
        await application.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1 }); });
        return application;
    }
    try {
        console.log('Building isolated 1.0.11 and 1.0.12 installers');
        const previous = await build('1.0.11'), next = await build('1.0.12');
        const hash = async file => { const digest = createHash('sha512'); for await (const chunk of createReadStream(file)) digest.update(chunk); return digest.digest('base64'); };
        manifest = { version: '1.0.12', releaseNotes: 'Isolated updater acceptance', releaseDate: new Date().toISOString(), path: path.basename(next), sha512: await hash(next), size: (await fs.stat(next)).size,
            blockmapSha512: await hash(next + '.blockmap'), blockmapSize: (await fs.stat(next + '.blockmap')).size, feedPath: '/api/desktop-updates/windows-x64/releases/11111111-1111-1111-1111-111111111111/' };
        const directory = path.join(work, 'install', 'IM'); executable = path.join(directory, 'IM Update QA.exe');
        await command(previous, ['/S', '/D=' + directory]);
        await fs.access(executable); available = true;
        await launch(path.join(work, 'cold-cache'));
        await application.evaluate(({ app }) => process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).getUpdater().check({ prompt: false }));
        assert.equal((await hostUpdater(application)).status, 'available'); assert.equal(transferred, 0);
        await application.evaluate(({ app }) => process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).getUpdater().download({ prompt: false }));
        assert.equal((await hostUpdater(application)).status, 'downloaded'); assert.equal(transferred, manifest.size);
        await application.close(); application = undefined;
        const version = async () => (await execute('powershell.exe', ['-NoProfile', '-Command', `(Get-Item -LiteralPath '${executable.replace(/'/g, "''")}').VersionInfo.ProductVersion`], { windowsHide: true })).stdout.trim();
        assert((await version()).startsWith('1.0.11'), 'Closing after download does not install without consent');
        const cacheRoot = path.join(work, 'warm-cache'), cache = path.join(cacheRoot, cacheName); await fs.mkdir(cache, { recursive: true });
        await fs.copyFile(previous, path.join(cache, 'installer.exe')); await fs.copyFile(previous + '.blockmap', path.join(cache, 'current.blockmap'));
        transferred = 0; ranges = 0; await launch(cacheRoot);
        await application.evaluate(({ app }) => process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).getUpdater().check({ prompt: false }));
        await application.evaluate(({ app }) => process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).getUpdater().download({ prompt: false }));
        assert.equal((await hostUpdater(application)).status, 'downloaded'); assert(ranges > 0 && transferred < manifest.size, 'A cached prior installer downloads only changed blocks');
        console.log(`Verified differential transfer ${transferred} / ${manifest.size} bytes`);
        await application.evaluate(({ app }) => process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).getUpdater().install());
        application = undefined;
        for (let attempt = 0; attempt < 120; attempt++) { if (seenStarts.has('1.0.12') && (await version()).startsWith('1.0.12')) break; await new Promise(done => setTimeout(done, 500)); }
        assert(seenStarts.has('1.0.12') && (await version()).startsWith('1.0.12'), 'Silent update completes and restarts the new installed executable');
        console.log('PASS: signed real packaged update, cold-cache full fallback, warm-cache differential bytes, no install on close, explicit silent install and actual 1.0.12 restart in an isolated directory');
    } finally {
        if (application) await application.close().catch(() => {});
        if (executable) await execute('powershell.exe', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq '${executable.replace(/'/g, "''")}' } | ForEach-Object { Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }`], { windowsHide: true });
        await new Promise(done => server.close(done));
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
