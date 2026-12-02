const test = require('node:test');
const assert = require('node:assert/strict');
const { generateKeyPairSync, sign, constants, createHash } = require('node:crypto');
const { EventEmitter } = require('node:events');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { compareVersions, verifyManifest, assertUpdateInfo, createDesktopUpdater } = require('../updates.cjs');
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const publicPem = publicKey.export({ type: 'spki', format: 'pem' });
const bytes = Buffer.from('MZ signed update fixture');
const manifest = { version: '1.0.12', releaseNotes: '更新说明\n支持中文', releaseDate: new Date().toISOString(), path: 'IM-Setup-1.0.12-x64.exe',
    sha512: createHash('sha512').update(bytes).digest('base64'), size: bytes.length,
    blockmapSha512: createHash('sha512').update('blocks').digest('base64'), blockmapSize: 10,
    feedPath: '/api/desktop-updates/windows-x64/releases/11111111-1111-1111-1111-111111111111/' };
function envelope(value) {
    const data = Buffer.from(JSON.stringify(value));
    return { payload: data.toString('base64'), signature: sign('sha256', data, { key: privateKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }).toString('base64') };
}
const info = value => ({ version: value.version, path: value.path, sha512: value.sha512, files: [{ url: value.path, sha512: value.sha512, size: value.size }] });

test('Semantic ordering and signed release restrict executable names, hashes, feed paths and package source', () => {
    assert(compareVersions('1.0.12', '1.0.9') > 0); assert.equal(compareVersions('1.0.12', '1.0.12'), 0);
    assert.throws(() => compareVersions('1.2.3-beta', '1.2.3'));
    const release = verifyManifest(envelope(manifest), publicPem, 'https://im.example');
    assert.equal(release.feedUrl, 'https://im.example' + manifest.feedPath);
    const tampered = envelope(manifest); tampered.payload = Buffer.from(JSON.stringify({ ...manifest, version: '9.9.9' })).toString('base64');
    assert.throws(() => verifyManifest(tampered, publicPem, 'https://im.example'), /签名/);
    for (const invalid of [{ path: 'https://other.example/install.exe' }, { feedPath: '//other.example/' }, { sha512: 'wrong' }, { size: -1 }])
        assert.throws(() => verifyManifest(envelope({ ...manifest, ...invalid }), publicPem, 'https://im.example'));
    assertUpdateInfo(info(manifest), release);
    assert.throws(() => assertUpdateInfo({ ...info(manifest), packages: { x64: { path: 'evil.7z' } } }, release));
    assert.throws(() => assertUpdateInfo({ ...info(manifest), files: [{ ...info(manifest).files[0], url: 'https://other.example/file.exe' }] }, release));
});

test('User-driven download and install verify actual bytes, reject tampering and preserve install-on-quit opt-out', async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'im-update-test-'));
    const file = path.join(directory, 'update.exe'); await fs.writeFile(file, bytes);
    const updater = new EventEmitter(); let downloads = 0, installs = 0, beforeInstall = 0;
    updater.setFeedURL = value => { assert(value.url.startsWith('https://im.example/api/desktop-updates/')); };
    updater.checkForUpdates = async () => ({ updateInfo: info(manifest) });
    updater.downloadUpdate = async () => { downloads++; return [file]; };
    updater.quitAndInstall = (silent, run) => { assert(silent && run); installs++; };
    const dialog = { showMessageBox: async () => ({ response: 1 }) };
    const manager = createDesktopUpdater({ app: { isPackaged: true, getVersion: () => '1.0.11' }, dialog,
        net: { fetch: async () => new Response(JSON.stringify({ success: true, data: envelope(manifest) })) }, updater,
        getOrigin: () => 'https://im.example', getPublicKey: () => publicPem, getWindow: () => null, beforeInstall: () => beforeInstall++ });
    await manager.check({ prompt: false }); assert.equal(manager.state().status, 'available'); assert.equal(downloads, 0);
    assert.equal(updater.autoDownload, false); assert.equal(updater.autoInstallOnAppQuit, false); assert.equal(updater.allowDowngrade, false); assert.equal(updater.disableWebInstaller, true);
    await manager.download({ prompt: false }); assert.equal(manager.state().status, 'downloaded'); assert.equal(downloads, 1); assert.equal(installs, 0);
    await fs.writeFile(file, 'tampered after download'); await manager.install(); assert.equal(installs, 0); assert.equal(manager.state().status, 'error');
    await fs.writeFile(file, bytes); await manager.check({ prompt: false }); await manager.download({ prompt: false }); await manager.install();
    assert.equal(installs, 1); assert.equal(beforeInstall, 1); manager.dispose();
});

test('No release, older versions and invalid signatures cannot trigger an update', async () => {
    let data = null, checks = 0;
    const updater = new EventEmitter(); updater.setFeedURL = () => checks++;
    const manager = createDesktopUpdater({ app: { isPackaged: true, getVersion: () => '1.0.12' }, dialog: { showMessageBox: async () => ({ response: 1 }) },
        net: { fetch: async () => new Response(JSON.stringify({ success: true, data })) }, updater, getOrigin: () => 'https://im.example', getPublicKey: () => publicPem,
        getWindow: () => null, beforeInstall: () => assert.fail('must not install') });
    await manager.check({ prompt: false }); assert.equal(manager.state().status, 'current');
    data = envelope(manifest); await manager.check({ prompt: false }); assert.equal(manager.state().status, 'current');
    data.signature = 'AAAA'; await manager.check({ prompt: false }); assert.equal(manager.state().status, 'error'); assert.equal(checks, 0); manager.dispose();
});

test('The custom update window receives verified state, cancellation is recoverable and install records signed notes', async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'im-ui-update-'));
    const file = path.join(directory, manifest.path); await fs.writeFile(file, bytes);
    const updater = new EventEmitter(), shown = [], recorded = [];
    let installs = 0;
    updater.setFeedURL = () => {};
    updater.checkForUpdates = async () => ({ updateInfo: info(manifest) });
    updater.downloadUpdate = token => new Promise((resolve, reject) => { token.onCancel(() => reject(Error('cancelled'))); });
    updater.quitAndInstall = () => installs++;
    const manager = createDesktopUpdater({ app: { isPackaged: true, getVersion: () => '1.0.11' },
        dialog: { showMessageBox: () => assert.fail('Verified update states should use the custom window') },
        net: { fetch: async () => Response.json({ success:true,data:envelope(manifest) }) }, updater,
        getOrigin: () => 'https://im.example', getPublicKey: () => publicPem, getWindow: () => null, beforeInstall: () => {},
        ui: { update: () => {}, show: async state => shown.push(state.status), recordRelease: async release => recorded.push(release) } });
    await manager.check({ manual:true }); assert(shown.includes('checking') && shown.includes('available'));
    const download = manager.download(); await new Promise(resolve => setImmediate(resolve));
    manager.cancel(); await download; assert.equal(manager.state().status, 'available'); assert.equal(installs, 0);
    updater.downloadUpdate = async () => [file]; await manager.download(); assert.equal(manager.state().status, 'downloaded');
    await manager.install(); assert.equal(installs, 1); assert.deepEqual(recorded, [{ version:manifest.version,notes:manifest.releaseNotes }]);
});

test('Presentation failure never falls back to a native download or restart confirmation', async () => {
    const dialogs = [], updater = new EventEmitter();
    updater.setFeedURL = () => {};
    updater.checkForUpdates = async () => ({ updateInfo: info(manifest) });
    updater.downloadUpdate = () => assert.fail('A failed UI must not download');
    const manager = createDesktopUpdater({ app: { isPackaged: true, getVersion: () => '1.0.11' },
        dialog: { showMessageBox: async (...args) => { dialogs.push(args.at(-1)); return { response: 0 }; } },
        net: { fetch: async () => Response.json({ success: true, data: envelope(manifest) }) }, updater,
        getOrigin: () => 'https://im.example', getPublicKey: () => publicPem, getWindow: () => null, beforeInstall: () => assert.fail('Must not install'),
        ui: { update: () => {}, show: async () => { throw Error('Simulated unavailable presentation'); } } });
    await manager.check({ manual: true });
    assert.equal(manager.state().status, 'error');
    assert(dialogs.every(dialog => dialog.type === 'error' && dialog.buttons.join() === '关闭'));
    manager.dispose();
});
