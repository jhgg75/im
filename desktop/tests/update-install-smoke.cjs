const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { createReadStream, statfsSync } = require('node:fs');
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
    const scope = process.env.IM_UPDATE_QA_INSTALL_SCOPE || 'currentuser';
    assert(['currentuser', 'allusers'].includes(scope), 'Installer QA scope must be currentuser or allusers');
    const previousVersion = '1.0.49', nextVersion = '1.0.50';
    const configurationFile = path.resolve(__dirname, '../build-config.json'), updaterFile = path.resolve(__dirname, '../app-update.yml');
    const originalConfiguration = await fs.readFile(configurationFile), originalUpdater = await fs.readFile(updaterFile);
    const systemTemp = process.env.TEMP;
    const isolatedTemp = path.join(work, 'temp'), localData = path.join(work, 'local'), profileRoot = path.join(work, 'profile');
    await Promise.all([isolatedTemp, localData, profileRoot].map(directory => fs.mkdir(directory, { recursive: true })));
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
        IM_DESKTOP_UPDATE_PUBLIC_KEY: publicKey.export({ type: 'spki', format: 'pem' }), IM_DESKTOP_UPDATE_CACHE_DIR_NAME: cacheName,
        TEMP: isolatedTemp, TMP: isolatedTemp, LOCALAPPDATA: localData,
        ELECTRON_BUILDER_CACHE: process.env.ELECTRON_BUILDER_CACHE || path.join(process.env.LOCALAPPDATA, 'electron-builder/Cache') };
    delete environment.ELECTRON_RUN_AS_NODE;
    async function command(program, args, options = {}) {
        const process = spawn(program, args, { cwd: path.resolve(__dirname, '..'), env: environment, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], ...options });
        let output = ''; const collect = bytes => { output = (output + bytes).slice(-5000); }; process.stdout?.on('data', collect); process.stderr?.on('data', collect);
        const code = await new Promise(done => process.once('exit', done)); assert.equal(code, 0, output);
    }
    async function build(version) {
        const output = path.join(work, 'build-' + version);
        const root = JSON.parse(await fs.readFile(path.resolve(__dirname, '../package.json'), 'utf8')).build;
        const baseline = version === previousVersion
            ? (await execute('git', ['show', 'fe90356:desktop/assets/installer.nsh'], { cwd: path.resolve(__dirname, '../..'), windowsHide: true })).stdout
            : await fs.readFile(path.resolve(__dirname, '../assets/installer.nsh'), 'utf8');
        const include = path.join(work, 'installer-' + version + '.nsh');
        await fs.writeFile(include, '!define IM_OAUTH_PROTOCOL "imapp-qa-' + suffix + '"\n' + baseline);
        const configuration = { ...root, appId: 'com.imapp.updateqa.' + suffix, productName: 'IM Update QA',
            electronDist: path.resolve(__dirname, '../node_modules/electron/dist'),
            files: [...root.files, 'tests/installer-qa-entry.cjs'], directories: { ...root.directories, output },
            extraMetadata: { name: appName, desktopAppId: 'com.imapp.updateqa.' + suffix, productName: 'IM Update QA', version,
                main: 'tests/installer-qa-entry.cjs', installerQaRoot: work },
            nsis: { ...root.nsis, include } };
        const builderFile = path.join(work, 'builder-' + version + '.json'); await fs.writeFile(builderFile, JSON.stringify(configuration));
        await command(process.execPath, ['scripts/configure.cjs']);
        await command(process.execPath, ['node_modules/electron-builder/cli.js', '--win', 'nsis', '--x64', '--config=' + builderFile]);
        const file = path.join(output, `IM-Setup-${version}-x64.exe`);
        files.set(path.basename(file), file); files.set(path.basename(file) + '.blockmap', file + '.blockmap'); return file;
    }
    let application, executable;
    const hostUpdater = app => app.evaluate(({ app }) => process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).getUpdater().state());
    async function launch(cacheRoot) {
        const profile = await fs.mkdtemp(path.join(work, 'profile-'));
        await fs.writeFile(path.join(profile, 'connection.json'), JSON.stringify({ serverUrl: origin }));
        application = await electron.launch({ executablePath: executable, args: [`--user-data-dir=${profile}`], env: { ...environment, LOCALAPPDATA: cacheRoot, TEMP: systemTemp, TMP: systemTemp } });
        const page = await application.firstWindow();
        await (await application.browserWindow(page)).evaluate(window => window.hide());
        await page.getByText('正在验证客户端更新', { exact: true }).waitFor();
        await application.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1 }); });
        return application;
    }
    try {
        console.log('Building isolated legacy ' + previousVersion + ' and fixed ' + nextVersion + ' installers; evidence ' + work);
        const previous = await build(previousVersion), next = await build(nextVersion);
        const hash = async file => { const digest = createHash('sha512'); for await (const chunk of createReadStream(file)) digest.update(chunk); return digest.digest('base64'); };
        manifest = { version: nextVersion, releaseNotes: 'Isolated updater acceptance', releaseDate: new Date().toISOString(), path: path.basename(next), sha512: await hash(next), size: (await fs.stat(next)).size,
            blockmapSha512: await hash(next + '.blockmap'), blockmapSize: (await fs.stat(next + '.blockmap')).size, feedPath: '/api/desktop-updates/windows-x64/releases/11111111-1111-1111-1111-111111111111/' };
        const directory = path.join(work, '中文 安装位置', 'IM'); executable = path.join(directory, 'IM Update QA.exe');
        await command(previous, ['/S', '/' + scope, '/D=' + directory], { windowsVerbatimArguments: true });
        await fs.access(executable); available = true;
        await launch(path.join(work, 'cold-cache'));
        await application.evaluate(({ app }) => process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).getUpdater().check({ prompt: false }));
        assert.equal((await hostUpdater(application)).status, 'available'); assert.equal(transferred, 0);
        await application.evaluate(({ app }) => process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).getUpdater().download({ prompt: false }));
        assert.equal((await hostUpdater(application)).status, 'downloaded'); assert.equal(transferred, manifest.size);
        await application.close(); application = undefined;
        const version = async () => (await execute('powershell.exe', ['-NoProfile', '-Command', `(Get-Item -LiteralPath '${executable.replace(/'/g, "''")}').VersionInfo.ProductVersion`], { windowsHide: true })).stdout.trim();
        assert((await version()).startsWith(previousVersion), 'Closing after download does not install without consent');
        const cacheRoot = path.join(work, 'warm-cache'), cache = path.join(cacheRoot, cacheName); await fs.mkdir(cache, { recursive: true });
        await fs.copyFile(previous, path.join(cache, 'installer.exe')); await fs.copyFile(previous + '.blockmap', path.join(cache, 'current.blockmap'));
        transferred = 0; ranges = 0; await launch(cacheRoot);
        await application.evaluate(({ app }) => process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).getUpdater().check({ prompt: false }));
        await application.evaluate(({ app }) => process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).getUpdater().download({ prompt: false }));
        assert.equal((await hostUpdater(application)).status, 'downloaded'); assert(ranges > 0 && transferred < manifest.size, 'A cached prior installer downloads only changed blocks');
        console.log(`Verified differential transfer ${transferred} / ${manifest.size} bytes`);
        const free = () => { const value = statfsSync(path.parse(systemTemp).root); return value.bavail * value.bsize; };
        const initialFree = free(); let lowestFree = initialFree;
        const monitor = setInterval(() => { lowestFree = Math.min(lowestFree, free()); }, 100);
        await application.evaluate(({ app }) => process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).getUpdater().install());
        application = undefined;
        try {
            for (let attempt = 0; attempt < 180; attempt++) { if (seenStarts.has(nextVersion) && (await version()).startsWith(nextVersion)) break; await new Promise(done => setTimeout(done, 500)); }
        } finally { clearInterval(monitor); }
        assert(seenStarts.has(nextVersion) && (await version()).startsWith(nextVersion), 'Silent update must complete and restart the new installed executable');
        assert(initialFree - lowestFree < 128 * 1024 * 1024, 'Replacing a D installation must not stage the old Electron files on C');
        await fs.writeFile(path.join(work, 'result.json'), JSON.stringify({ previousVersion, nextVersion, scope, installed: true, restarted: true, systemTemp, installation: directory, maximumSystemDriveGrowth: initialFree - lowestFree }));
        console.log('PASS: legacy ' + previousVersion + ' downloads, silently installs and restarts actual ' + nextVersion + ' in a Chinese/spaced D path with C temp; system-drive growth ' + (initialFree - lowestFree) + ' bytes');
    } finally {
        if (application) await application.close().catch(() => {});
        if (executable) await execute('powershell.exe', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq '${executable.replace(/'/g, "''")}' } | ForEach-Object { Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }`], { windowsHide: true });
        try {
            if (executable) {
                const uninstaller = path.join(path.dirname(executable), 'Uninstall IM Update QA.exe');
                assert(path.resolve(uninstaller).startsWith(work + path.sep), 'Cleanup must remain inside this isolated test');
                if (await fs.access(uninstaller).then(() => true, () => false)) {
                    await command(uninstaller, ['/S', '/' + scope]);
                    for (let attempt = 0; attempt < 40; attempt++) {
                        if (!await fs.access(executable).then(() => true, () => false)) break;
                        await new Promise(done => setTimeout(done, 250));
                    }
                    assert(!await fs.access(executable).then(() => true, () => false), 'The isolated QA installation must be removed');
                }
            }
        } finally {
            await fs.writeFile(configurationFile, originalConfiguration); await fs.writeFile(updaterFile, originalUpdater);
            await new Promise(done => server.close(done));
        }
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
