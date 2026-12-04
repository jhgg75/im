const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomBytes, createCipheriv, createDecipheriv } = require('node:crypto');

module.exports = async function verifyStorageAndLinks({ page, application, api, friend, group, base, work, restart }) {
    const native = await application.browserWindow(page); await native.evaluate(window => window.setSize(1180, 800));
    await page.goto(base + '/#/pages/index/index'); await page.locator('.conversation-row').filter({ hasText: group.title }).click();
    const directory = path.join(work, 'relocated'), saved = path.join(work, 'saved-file.txt');
    async function setupNative() {
        await application.evaluate(({ app, shell, dialog, net }, options) => {
            app.storageQA = { links: [], folders: [], choices: [], full: 0, ranges: 0 };
            shell.openExternal = async url => { app.storageQA.links.push(url); };
            shell.openPath = async folder => { app.storageQA.folders.push(folder); return ''; };
            dialog.showOpenDialog = async () => app.storageQA.choices.shift() || { canceled: true, filePaths: [] };
            dialog.showSaveDialog = async () => ({ canceled: false, filePath: options.saved });
            const original = net.fetch;
            net.fetch = (...args) => {
                if (String(args[0]).includes('/api/messages/media/')) app.storageQA[args[1]?.headers?.Range ? 'ranges' : 'full']++;
                return original(...args);
            };
        }, { saved });
    }
    await setupNative();
    async function poll(action, check, description) {
        for (let attempt = 0; attempt < 100; attempt++) { const result = await action(); if (check(result)) return result; await new Promise(resolve => setTimeout(resolve, 50)); }
        assert.fail(description);
    }
    const stats = () => page.evaluate(async () => { const api = window.imDesktop.chatCache, handle = await api.open(localStorage.getItem('token')); return api.storage(handle); });
    async function settings() { await page.locator('.rail-menu-button').click(); await page.getByRole('menuitem', { name: '设置', exact: true }).click(); await page.getByRole('tab', { name: '通用', exact: true }).click(); await page.locator('.storage-path').waitFor(); }
    const wire = await api(friend, '/api/messages/session');
    function decode(purpose, envelope) {
        const bytes = Buffer.from(envelope.payload, 'base64'), cipher = createDecipheriv('aes-256-gcm', Buffer.from(wire.receiveKey, 'base64'), bytes.subarray(0, 12));
        cipher.setAAD(Buffer.from(purpose)); cipher.setAuthTag(bytes.subarray(-16)); return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString());
    }
    async function encrypted(route, purpose, body) {
        const nonce = randomBytes(12), cipher = createCipheriv('aes-256-gcm', Buffer.from(wire.sendKey, 'base64'), nonce); cipher.setAAD(Buffer.from(purpose));
        const bytes = Buffer.concat([cipher.update(JSON.stringify(body)), cipher.final()]);
        return decode(purpose, await api(friend, route, { session: wire.id, payload: Buffer.concat([nonce, bytes, cipher.getAuthTag()]).toString('base64') }));
    }
    async function sendFile(name, bytes) {
        const form = new FormData(); form.append('file', new Blob([bytes]), name);
        const response = await fetch(base + '/api/messages/upload?asFile=true', { method: 'POST', headers: { Authorization: 'Bearer ' + friend.token }, body: form });
        assert.equal(response.status, 200); const uploaded = decode('upload', (await response.json()).data);
        const message = await encrypted('/api/messages', 'send', { conversationId: group.id, messageType: 3, content: uploaded.mediaReference, extraData: JSON.stringify({ fileName: name, fileSize: bytes.length }) });
        await page.locator('.file-message-name').filter({ hasText: name }).waitFor(); return message;
    }

    const text = '网址 https://likuu.co/ 🥹\nhttp://example.test/path?q=1';
    await page.locator('.composer-input').fill(text); await page.locator('.send-btn').click();
    const bubble = page.locator('.bubble').filter({ hasText: '网址 https://likuu.co/' }).last(); await bubble.waitFor();
    assert.equal(await bubble.locator('a.message-link').count(), 2);
    await bubble.locator('a.message-link').first().click();
    await poll(() => application.evaluate(({ app }) => app.storageQA.links), links => links.includes('https://likuu.co/'), 'A URL click must open the default browser');
    const previousClipboard = await application.evaluate(({ clipboard }) => clipboard.readText());
    try {
        await bubble.locator('a.message-link').first().dblclick(); await page.keyboard.press('Control+C');
        assert.equal((await application.evaluate(({ clipboard }) => clipboard.readText())) === text, true);
        await new Promise(resolve => setTimeout(resolve, 550));
        assert.equal(await application.evaluate(({ app }) => app.storageQA.links.length), 1, 'Double-click selection must not navigate');
    } finally { await application.evaluate(({ clipboard }, value) => clipboard.writeText(value), previousClipboard); }
    await bubble.locator('a.message-link').nth(1).click();
    await poll(() => application.evaluate(({ app }) => app.storageQA.links), links => links.includes('http://example.test/path?q=1'), 'HTTP links must also open externally');
    console.log('PASS: text URLs open the system browser and double-click still selects/copies the complete message without opening a link');

    const bytes = Buffer.from('Storage UI real file bytes\n文件缓存验收');
    const first = await sendFile('storage-first.txt', bytes);
    await poll(stats, value => value.categories.files.entries >= 1, 'An incoming small file must be cached without a save dialog');
    const originalRoot = (await stats()).directory;
    await settings();
    await page.locator('.desktop-settings #im-language').selectOption('en');
    await page.getByText('Storage location', { exact: true }).waitFor();
    await page.screenshot({ path: path.join(work, 'storage-english.png') });
    await page.locator('.desktop-settings #im-language').selectOption('zh-Hans');
    await page.getByLabel('外观', { exact: true }).selectOption('dark');
    const limit = page.getByLabel('自动下载文件大小上限（MB）', { exact: true }).locator('input');
    await limit.fill('0'); await limit.press('Tab'); await page.getByRole('alert').filter({ hasText: '1 至 100' }).waitFor();
    await limit.fill('5'); await limit.press('Tab'); await poll(stats, value => value.autoDownloadMB === 5, 'The download limit must persist');
    await page.getByRole('switch', { name: '自动下载文件', exact: true }).click();
    await poll(stats, value => !value.autoDownload, 'The automatic download switch must be effective');
    await page.locator('.storage-settings').getByRole('button', { name: '管理', exact: true }).click();
    await page.locator('.storage-dialog .storage-total').waitFor(); await page.screenshot({ path: path.join(work, 'storage-dark.png') });
    await page.keyboard.press('Tab'); assert.equal(await page.locator('.storage-close').evaluate(button => button === document.activeElement), true);
    await page.keyboard.press('Escape'); await page.locator('.storage-dialog').waitFor({ state: 'detached' });
    assert.equal(await page.locator('.desktop-settings').count(), 1);
    await page.locator('.storage-settings').getByRole('button', { name: '更改', exact: true }).click();
    await page.getByRole('button', { name: '更改', exact: true }).waitFor(); assert.equal((await stats()).directory, originalRoot);
    await application.evaluate(({ app }, selected) => app.storageQA.choices.push({ canceled: false, filePaths: [selected] }), directory);
    await page.locator('.storage-settings').getByRole('button', { name: '更改', exact: true }).click();
    await poll(stats, value => value.directory === path.join(directory, 'IM Files'), 'Changing directory must move the real cache');
    await assert.rejects(fs.access(originalRoot)); assert.equal((await stats()).categories.files.entries, 1);
    await page.locator('.storage-path').click(); assert.equal(await application.evaluate(({ app }) => app.storageQA.folders.at(-1)), path.join(directory, 'IM Files'));
    await page.getByLabel('外观', { exact: true }).selectOption('light');
    await page.screenshot({ path: path.join(work, 'storage-light.png') });
    await page.locator('.rail-dialog-close').click();
    const before = await application.evaluate(({ app }) => app.storageQA.full);
    await sendFile('storage-disabled.txt', bytes);
    assert.equal((await stats()).categories.files.entries, 1); assert.equal(await application.evaluate(({ app }) => app.storageQA.full), before);
    await page.locator('.file-message').filter({ hasText: 'storage-first.txt' }).click();
    await poll(() => fs.readFile(saved).catch(() => null), value => value?.equals(bytes), 'Manual save must export the original cached bytes');
    assert.equal(await application.evaluate(({ app }) => app.storageQA.full), before, 'Manual save must reuse local bytes after a Range permission check');
    console.log('PASS: storage manager, size validation, automatic download switch, canceled selection, verified directory move and cached manual save work in real Electron');

    if (restart) {
        ({ page, application } = await restart()); await setupNative();
        await page.locator('.conversation-row').filter({ hasText: group.title }).click();
        const persisted = await stats(); assert.equal(persisted.directory, path.join(directory, 'IM Files')); assert.equal(persisted.autoDownloadMB, 5); assert.equal(persisted.autoDownload, false);
        await page.locator('.file-message').filter({ hasText: 'storage-first.txt' }).click();
        await poll(() => application.evaluate(({ app }) => app.storageQA.ranges), value => value > 0, 'A restarted app must validate and reuse its relocated cache');
        assert.equal(await application.evaluate(({ app }) => app.storageQA.full), 0);
    }
    await encrypted('/api/messages/recall', 'recall', { messageId: first.id });
    await poll(stats, value => value.categories.files.entries === 0, 'Recall must invalidate a cached file');
    await page.locator('.conversation-row:not(.selected)').filter({ hasText: friend.nickname }).click();
    await page.locator('.conversation-row').filter({ hasText: group.title }).click();
    await poll(stats, value => value.bytes > 0, 'Reopening a chat should refresh its validated message cache');
    await settings(); await page.locator('.storage-settings').getByRole('button', { name: '管理', exact: true }).click();
    await page.locator('.storage-dialog .storage-total').waitFor();
    await page.locator('.storage-dialog').getByText('清理缓存', { exact: true }).click();
    await page.locator('.uni-modal__btn_primary').click();
    await poll(stats, value => value.bytes === 0, 'Storage management must actually clear the current account cache');
    console.log('PASS: a restarted app preserves the selected folder and preferences; recall removes file bytes and storage cleanup retains server history');
};
