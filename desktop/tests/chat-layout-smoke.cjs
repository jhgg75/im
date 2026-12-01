const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const { randomBytes, createCipheriv } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

(async () => {
    const base = process.env.IM_TEST_API_URL || 'http://localhost:58034';
    const password = randomBytes(18).toString('base64url');
    async function api(actor, route, body, method = body ? 'POST' : 'GET') {
        const response = await fetch(base + route, { method, headers: { 'Content-Type': 'application/json', ...(actor ? { Authorization: `Bearer ${actor.token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
        const value = await response.json(); assert(response.ok && value.success, `${route}: ${value.message}`); return value.data;
    }
    async function actor(name, clientType = 'pc') {
        const username = `layout_${randomBytes(6).toString('hex')}`;
        const user = await api(null, '/api/auth/register', { username, password, nickname: name, clientType });
        user.username = username; user.wire = await api(user, '/api/messages/session'); return user;
    }
    const reader = await actor('聊天布局验收', 'mobile');
    const sender = await actor('Thread.Sleep(86400000)');
    async function wirePost(actor, route, purpose, data) {
        const nonce = randomBytes(12), cipher = createCipheriv('aes-256-gcm', Buffer.from(actor.wire.sendKey, 'base64'), nonce);
        cipher.setAAD(Buffer.from(purpose));
        const payload = Buffer.concat([cipher.update(JSON.stringify(data)), cipher.final()]);
        return api(actor, route, { session: actor.wire.id, payload: Buffer.concat([nonce, payload, cipher.getAuthTag()]).toString('base64') });
    }
    function send(actor, id, content) {
        return wirePost(actor, '/api/messages', 'send', { conversationId: id, messageType: 1, content });
    }
    const titles = ['历史定位验收 A', '历史定位验收 B'];
    const groups = [];
    for (const title of titles) {
        const group = await api(reader, '/api/conversations/group', { title, initialMembers: [sender.userId] }); groups.push(group);
        for (let index = 0; index < 24; index++) await send(reader, group.id, `第 ${index + 1} 条历史定位消息`);
        await wirePost(reader, '/api/messages/read', 'read', { conversationId: group.id, messageIds: [] });
    }
    const profile = await fs.mkdtemp(path.resolve(__dirname, '../../.dbg/layout-smoke-'));
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const executable = process.env.IM_DESKTOP_TEST_EXECUTABLE;
    if (executable && process.env.IM_DESKTOP_TEST_SERVER_URL) {
        await fs.writeFile(path.join(profile, 'connection.json'), JSON.stringify({ serverUrl: process.env.IM_DESKTOP_TEST_SERVER_URL }));
    }
    const application = await electron.launch({ executablePath: executable || require('electron'), args: [...(executable ? [] : [path.resolve(__dirname, '..')]), `--user-data-dir=${profile}`], env });
    try {
        const connection = await application.firstWindow();
        let page = connection;
        if (!executable) {
            await connection.locator('#server').fill(process.env.IM_DESKTOP_TEST_SERVER_URL || 'http://localhost:3000');
            const next = application.waitForEvent('window');
            await connection.getByRole('button', { name: '连接', exact: true }).click(); page = await next;
        }
        if (!executable || process.env.IM_DESKTOP_TEST_SERVER_URL) {
            await page.getByText('欢迎回来', { exact: true }).waitFor();
            await page.addInitScript(baseUrl => { window.__IMAPP_CONFIG__ = { baseUrl, allowInsecureHttp: new URL(baseUrl).protocol === 'http:' }; }, base);
            await page.reload({ waitUntil: 'domcontentloaded' });
        }
        await page.locator('uni-input[aria-label="用户名"] input').fill(reader.username);
        await page.locator('uni-input[aria-label="密码"] input').fill(password);
        await page.locator('.submit-btn').click();
        await page.locator('.page-shell.desktop .conversation-pane').waitFor();
        page.on('pageerror', error => console.error('Renderer error:', error.message));
        const testWindow = await application.browserWindow(page);
        await testWindow.evaluate(window => window.webContents.setBackgroundThrottling(false));
        if (process.env.IM_DESKTOP_TEST_SKIP_PAGE_SCREENSHOTS === 'true') {
            const screenshot = page.screenshot.bind(page);
            page.screenshot = options => options?.path ? Promise.resolve(Buffer.alloc(0)) : screenshot(options);
            console.log('Optional page screenshot exports disabled; emoji pixel assertions remain enabled');
        }
        await require('./settings-smoke.cjs')({ page, application, api, reader, title: titles[0] });
        if (process.env.IM_DESKTOP_VERIFY_UPDATES === 'true') {
            const version = await application.evaluate(({ app }) => app.getVersion());
            await application.evaluate(({ app, dialog }) => {
                app.testUpdateDialogs = [];
                app.testOriginalMessageBox = dialog.showMessageBox;
                dialog.showMessageBox = async (...args) => {
                    app.testUpdateDialogs.push(args.at(-1));
                    return { response: 0, checkboxChecked: false };
                };
            });
            await page.locator('.rail-menu-button').click();
            await page.getByRole('menuitem', { name: '设置', exact: true }).click();
            await page.getByRole('tab', { name: '关于 IM', exact: true }).click();
            await page.locator('.rail-update-version').filter({ hasText: version }).waitFor();
            await page.locator('.rail-check-update').click();
            await page.locator('.rail-update-status').filter({ hasText: '当前已是最新可用版本' }).waitFor();
            assert(await application.evaluate(({ app }) => app.testUpdateDialogs.some(item => item.title === '检查更新')), 'Settings invokes the native verified updater');
            await application.evaluate(({ app, dialog }) => { dialog.showMessageBox = app.testOriginalMessageBox; });
            await page.screenshot({ path: path.resolve(__dirname, `../../output/desktop/settings-check-update-${version}.png`) });
            await page.locator('.rail-dialog-close').click();
            console.log(`PASS: packaged settings shows ${version} and checks the production signed release through native IPC`);
        }
        const firstRow = page.locator('.conversation-row').filter({ hasText: titles[0] });
        await firstRow.waitFor();
        const before = await firstRow.boundingBox();
        for (const title of [...titles, ...titles]) {
            await page.locator('.conversation-row').filter({ hasText: title }).click();
            await page.locator('.message-stack-wrap:not(.initial-positioning)').waitFor();
            await page.waitForTimeout(220);
            const gap = await page.locator('.native-scroll').evaluate(e => e.scrollHeight - e.clientHeight - e.scrollTop);
            assert(gap <= 2, `History starts at the final position: gap ${gap}`);
            const current = await firstRow.boundingBox(); assert(Math.abs(current.y - before.y) <= 1, 'Opening/reading does not move the conversation row');
        }
        await require('./composer-smoke.cjs')({ page });
        await require('./history-pagination-smoke.cjs')({ page, api, reader, sender, send, wirePost, returnTitle: titles[1] });
        async function checkEmojiPicker() {
            const input = page.locator('.composer-input');
            await input.fill('先写一点');
            await page.waitForTimeout(160);
            const scroll = page.locator('.native-scroll');
            await scroll.evaluate(element => { element.scrollTop = Math.max(0, element.scrollHeight - element.clientHeight - 100); });
            await page.waitForTimeout(50);
            const position = await scroll.evaluate(element => element.scrollTop);
            const pagePosition = await page.evaluate(() => document.scrollingElement.scrollTop);
            await page.locator('.emoji-btn').click();
            const openedPosition = await scroll.evaluate(element => element.scrollTop);
            const choice = page.locator('.emoji-panel .emoji-grid:not(.recent-emoji-grid) .emoji-item').first();
            const emoji = await choice.locator('.emoji-text').getAttribute('data-emoji-text');
            await choice.click();
            await page.locator('.emoji-panel').waitFor({ state: 'detached' });
            assert.equal(await input.evaluate(element => element.value), '先写一点' + emoji);
            assert.equal(await input.evaluate(element => document.activeElement === element && element.selectionStart === element.value.length), true);
            const afterPosition = await scroll.evaluate(element => element.scrollTop);
            assert(Math.abs(afterPosition - position) <= 1, `Choosing an emoji preserves history scroll: ${position} -> open ${openedPosition} -> ${afterPosition}; route ${new URL(page.url()).hash}`);
            assert.equal(await page.evaluate(() => document.scrollingElement.scrollTop), pagePosition);
            await page.locator('.emoji-btn').click();
            await page.locator('.recent-emoji-grid .emoji-item').first().click();
            await page.locator('.emoji-panel').waitFor({ state: 'detached' });
            assert.equal(await input.evaluate(element => element.value), '先写一点' + emoji + emoji);
            await page.locator('.emoji-btn').click();
            await page.locator('.emoji-btn').click();
            await page.locator('.emoji-panel').waitFor({ state: 'detached' });
            await page.locator('.emoji-btn').click();
            await page.locator('.chat-title').click();
            await page.locator('.emoji-panel').waitFor({ state: 'detached' });
            await input.fill('');
        }
        await checkEmojiPicker();
        const webOrigin = new URL(page.url()).origin;
        await page.goto(`${webOrigin}/#/pages/chat/chat?id=${groups[0].id}&title=${encodeURIComponent(titles[0])}`);
        await page.locator('.desktop-chat .composer-input').waitFor();
        await page.locator('.message-stack-wrap:not(.initial-positioning)').waitFor();
        await page.waitForTimeout(300);
        await checkEmojiPicker();
        await page.goto(`${webOrigin}/#/`);
        await page.locator('.conversation-row').filter({ hasText: titles[1] }).click();
        await page.locator('.message-stack-wrap:not(.initial-positioning)').waitFor();
        async function drag(label, dx, dy) {
            const separator = page.getByRole('separator', { name: label }); const box = await separator.boundingBox();
            await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
            await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 8 }); await page.mouse.up();
            return Number(await separator.getAttribute('aria-valuenow'));
        }
        const width = await drag('调整会话列表宽度', 90, 0); assert.equal(width, 330);
        const initialHeight = Number(await page.getByRole('separator', { name: '调整聊天输入区高度' }).getAttribute('aria-valuenow'));
        assert.equal(initialHeight, 144);
        const height = await drag('调整聊天输入区高度', 0, -70); assert.equal(height, initialHeight + 70);
        await page.reload(); await page.locator('.conversation-pane').waitFor();
        assert.equal(Number(await page.getByRole('separator', { name: '调整会话列表宽度' }).getAttribute('aria-valuenow')), width);
        await page.locator('.conversation-row').filter({ hasText: titles[0] }).click();
        await page.getByRole('separator', { name: '调整聊天输入区高度' }).waitFor();
        assert.equal(Number(await page.getByRole('separator', { name: '调整聊天输入区高度' }).getAttribute('aria-valuenow')), height);
        const attachmentButton = page.getByRole('button', { name: '发送文件', exact: true });
        assert.equal(await attachmentButton.getAttribute('title'), '发送文件');
        assert((await attachmentButton.locator('img').getAttribute('src')).includes('/folder.svg'));
        let uploadCount = 0;
        page.on('request', request => { if (request.url().includes('/api/messages/upload?asFile=true')) uploadCount++; });
        const cancelledChooser = page.waitForEvent('filechooser'); await attachmentButton.click();
        assert.equal((await cancelledChooser).isMultiple(), false);
        await (await cancelledChooser).setFiles([]);
        await page.waitForTimeout(100); assert.equal(uploadCount, 0);
        assert.equal(await attachmentButton.isEnabled(), true);
        const emptyChooser = page.waitForEvent('filechooser'); await attachmentButton.click();
        await (await emptyChooser).setFiles({ name: 'empty.txt', mimeType: 'text/plain', buffer: Buffer.alloc(0) });
        await page.getByText('不能发送空文件', { exact: true }).waitFor(); assert.equal(uploadCount, 0);

        const pattern = '**/api/messages/upload?asFile=true';
        let releaseUpload; const uploadGate = new Promise(resolve => { releaseUpload = resolve; });
        const holdUpload = async route => { await uploadGate; await route.continue(); };
        await page.route(pattern, holdUpload);
        const fileName = '文件发送验收.txt', fileBytes = Buffer.from('这是通过系统文件选择入口发送的测试内容。\n');
        await page.locator('.composer-input').fill('待发送的文字');
        const choose = page.waitForEvent('filechooser'); await attachmentButton.click();
        const uploading = page.waitForRequest(request => request.url().includes('/api/messages/upload?asFile=true'));
        await (await choose).setFiles({ name: fileName, mimeType: 'text/plain', buffer: fileBytes });
        await uploading;
        await page.waitForFunction(() => document.querySelector('.attach-btn').getAttribute('aria-disabled') === 'true');
        assert.equal(await attachmentButton.isDisabled(), true);
        releaseUpload();
        const fileCard = page.locator('.file-message').filter({ hasText: fileName }); await fileCard.waitFor();
        await page.unroute(pattern, holdUpload);
        assert.equal(await page.locator('.composer-input').evaluate(element => element.value), '待发送的文字', 'Sending a file preserves the text draft');
        assert.equal(uploadCount, 1); assert.equal(await page.locator('.uni-actionsheet').isVisible(), false);
        await page.locator('.composer-input').fill('');
        const downloadPath = path.join(profile, 'received-file.txt');
        await application.evaluate(({ app, session }, savePath) => {
            session.defaultSession.once('will-download', (_event, item) => {
                app.attachmentFileName = item.getFilename();
                item.setSavePath(savePath);
                item.once('done', (_itemEvent, state) => { app.attachmentDownloadState = state; });
            });
        }, downloadPath);
        await fileCard.click();
        for (let i = 0; i < 80; i++) {
            if (await application.evaluate(({ app }) => app.attachmentDownloadState) === 'completed') break;
            await page.waitForTimeout(100);
        }
        assert.equal(await application.evaluate(({ app }) => app.attachmentDownloadState), 'completed');
        assert.equal(await application.evaluate(({ app }) => app.attachmentFileName), fileName);
        assert.deepEqual(await fs.readFile(downloadPath), fileBytes, 'Downloaded bytes match the selected file');
        await page.screenshot({ path: path.resolve(__dirname, '../../output/desktop/file-attachment-1.0.7.png') });
        const failedUpload = async route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, message: '附件服务暂不可用' }) });
        await page.route(pattern, failedUpload);
        const failing = page.waitForEvent('filechooser'); await attachmentButton.click();
        await (await failing).setFiles({ name: 'retry.txt', mimeType: 'text/plain', buffer: fileBytes });
        await page.getByText('附件服务暂不可用', { exact: true }).waitFor();
        assert.equal(await attachmentButton.isEnabled(), true);
        assert.equal(await page.locator('.file-message').count(), 1, 'Failed upload creates no message');
        await page.unroute(pattern, failedUpload);
        console.log('PASS: native file chooser, folder tooltip, cancel/empty, pending guard, file card, unchanged draft, real binary download and upload failure recovery');
        async function dropFiles(names) {
            await page.evaluate(names => {
                const transfer = new DataTransfer();
                for (const name of names) transfer.items.add(new File([`拖拽文件内容：${name}`], name, { type: 'text/plain' }));
                const target = document.querySelector('.chat-shell');
                target.dispatchEvent(new DragEvent('dragenter', { dataTransfer: transfer, bubbles: true, cancelable: true }));
                target.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
            }, names);
            await page.locator('.file-drop-dialog').waitFor();
        }
        const navigationBeforeDrop = page.url();
        await page.locator('.composer-input').fill('拖拽后保留的草稿');
        await dropFiles(['取消发送.txt']);
        await page.locator('.file-drop-actions').getByText('取消', { exact: true }).click();
        await page.locator('.file-drop-dialog').waitFor({ state: 'detached' });
        assert.equal(await page.locator('.file-message').count(), 1);
        await dropFiles(['拖拽一.txt', '拖拽二.txt']);
        assert((await page.locator('.file-drop-recipient').textContent()).includes(titles[0]));
        await page.screenshot({ path: path.resolve(__dirname, '../../output/desktop/drop-files-confirm.png') });
        await page.locator('.file-drop-send').click();
        await page.locator('.file-drop-dialog').waitFor({ state: 'detached' });
        await page.locator('.file-message').filter({ hasText: '拖拽二.txt' }).waitFor();
        assert.equal(await page.locator('.composer-input').evaluate(element => element.value), '拖拽后保留的草稿');
        assert.equal(page.url(), navigationBeforeDrop, 'Dropping does not navigate to a local file');
        let rejectDrop = true;
        const onceFailure = async route => { if (rejectDrop) { rejectDrop = false; await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, message: '拖拽上传暂不可用' }) }); } else await route.continue(); };
        await page.route(pattern, onceFailure);
        await dropFiles(['重试拖拽.txt']); await page.locator('.file-drop-send').click();
        await page.locator('.file-drop-error').waitFor();
        await page.locator('.file-drop-send').click(); await page.locator('.file-drop-dialog').waitFor({ state: 'detached' });
        assert.equal(await page.locator('.file-message').filter({ hasText: '重试拖拽.txt' }).count(), 1);
        await page.unroute(pattern, onceFailure);
        await page.locator('.composer-input').fill('');
        console.log('PASS: drag-drop confirmation/cancel, batch send, real uploads, retry without duplicates, stable recipient/URL and preserved text draft');
        await require('./media-entry-smoke.cjs')({ page, base, sender, group: { ...groups[0], title: titles[0] }, wirePost });
        let pastedUploads = 0;
        page.on('request', request => { if (request.url().includes('/api/messages/upload') && !request.url().includes('asFile=true')) pastedUploads++; });
        async function pasteScreenshot() {
            await page.locator('.composer-input').focus();
            await page.evaluate(() => {
                const transfer = new DataTransfer();
                const canvas = document.createElement('canvas'); canvas.width = 800; canvas.height = 300;
                const context = canvas.getContext('2d'); context.fillStyle = '#15ac70'; context.fillRect(0, 0, 800, 300);
                context.fillStyle = '#fff'; context.font = '32px sans-serif'; context.fillText('图片按原始比例显示', 40, 150);
                const png = Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]), character => character.charCodeAt(0));
                transfer.items.add(new File([png], 'clipboard.png', { type: 'image/png' }));
                document.querySelector('.composer-input').dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
            });
            await page.locator('.pasted-image-list').waitFor();
        }
        await page.locator('.composer-input').fill('截图发送草稿');
        await pasteScreenshot(); await page.waitForTimeout(150); assert.equal(pastedUploads, 0, 'Pasting never uploads or sends');
        await page.screenshot({ path: path.resolve(__dirname, '../../output/desktop/pasted-image-draft.png') });
        await page.getByRole('button', { name: '移除待发送图片 1', exact: true }).click(); await page.locator('.pasted-image-list').waitFor({ state: 'detached' });
        assert.equal(pastedUploads, 0);
        await pasteScreenshot(); await page.locator('.composer-input').press('Shift+Enter');
        assert.equal(pastedUploads, 0);
        let releaseImage;
        const imageGate = new Promise(resolve => { releaseImage = resolve; });
        const delayedImage = async route => { if (route.request().resourceType() === 'image') await imageGate; await route.continue(); };
        await page.route('**/api/messages/media/**', delayedImage);
        const nativeImageCache = await page.evaluate(() => !!window.imDesktop?.chatCache);
        if (nativeImageCache) await application.evaluate(({ app, net }) => {
            app.testOriginalMediaFetch = net.fetch;
            const pending = new Promise(resolve => { app.testReleaseMediaGate = resolve; });
            net.fetch = async (...args) => {
                if (String(args[0]).includes('/api/messages/media/')) await pending;
                return app.testOriginalMediaFetch.apply(net, args);
            };
        });
        await page.locator('.composer-input').press('Enter');
        await page.locator('.pasted-image-list').waitFor({ state: 'detached' });
        await page.locator('.message-image').last().waitFor(); assert.equal(pastedUploads, 1);
        await page.waitForTimeout(250); // Let sending clear the draft and settle the composer before releasing image bytes.
        const imageFrame = page.locator('.message-image').last();
        const beforeImage = await imageFrame.boundingBox();
        const imageScroll = await page.locator('.native-scroll').evaluate(element => element.scrollTop);
        assert(Math.abs(beforeImage.width / beforeImage.height - 800 / 300) < .02, 'Dimensions reserve the final image ratio before the network response');
        const imageResponse = nativeImageCache ? null : page.waitForResponse(response => response.url().includes('/api/messages/media/') && response.request().resourceType() === 'image');
        releaseImage();
        if (nativeImageCache) {
            await application.evaluate(({ app, net }) => { app.testReleaseMediaGate(); net.fetch = app.testOriginalMediaFetch; });
            await imageFrame.locator('img').evaluate(async image => { await image.decode(); });
            await page.waitForFunction(() => [...document.querySelectorAll('.message-image')].at(-1)?.classList.contains('is-loaded'));
        } else await (await imageResponse).finished();
        await page.waitForTimeout(200);
        const afterImage = await imageFrame.boundingBox();
        assert(Math.abs(afterImage.height - beforeImage.height) <= 1 && Math.abs(afterImage.y - beforeImage.y) <= 1, `Loading the image does not change its frame: ${JSON.stringify({ beforeImage, afterImage })}`);
        assert(Math.abs(await page.locator('.native-scroll').evaluate(element => element.scrollTop) - imageScroll) <= 1, 'Delayed images do not shift the history scrollbar');
        assert.equal(await imageFrame.evaluate(element => getComputedStyle(element).backgroundColor), 'rgba(0, 0, 0, 0)', 'No extra background behind images');
        await page.unroute('**/api/messages/media/**', delayedImage);
        await page.screenshot({ path: path.resolve(__dirname, '../../output/desktop/image-ratio-stable.png') });
        if (await page.evaluate(() => typeof window.imDesktop?.previewImages === 'function')) {
            await require('./image-viewer-smoke.cjs')({ application, page, profile });
        } else {
        await page.locator('.message-image').last().click();
        const closeImage = page.getByRole('button', { name: '关闭图片', exact: true }); await closeImage.waitFor();
        const closeBounds = await closeImage.boundingBox();
        assert(closeBounds.x > (await page.evaluate(() => innerWidth)) - 65 && closeBounds.y < 65, 'Image close is at the top right');
        await page.screenshot({ path: path.resolve(__dirname, '../../output/desktop/image-preview-close-right.png') });
        await closeImage.click(); await closeImage.waitFor({ state: 'detached' });
        assert.equal(await page.evaluate(() => document.visibilityState), 'visible');
        await page.locator('.message-image').last().click(); await closeImage.waitFor(); await closeImage.press('Escape'); await closeImage.waitFor({ state: 'detached' });
        await page.waitForTimeout(650);
        }
        let conversationLoads = 0;
        page.on('request', request => { if (new URL(request.url()).pathname === '/api/conversations' && request.method() === 'GET') conversationLoads++; });
        const beforeTab = conversationLoads;
        for (let i = 0; i < 2; i++) {
            await page.locator('.uni-tabbar__item').nth(2).click(); await page.waitForTimeout(180);
            await page.locator('.uni-tabbar__item').nth(0).click();
            await page.locator('.conversation-row').filter({ hasText: titles[0] }).waitFor();
            assert.equal(await page.getByText('正在加载会话...', { exact: true }).count(), 0);
        }
        assert.equal(conversationLoads, beforeTab, 'Switching tabs reuses conversation summaries without GET requests');
        await page.locator('.uni-tabbar__item').nth(2).click();
        await send(sender, groups[1].id, '切换页面期间收到的消息'); await page.waitForTimeout(650);
        const loadsAfterMessage = conversationLoads;
        await page.locator('.uni-tabbar__item').nth(0).click();
        await page.locator('.conversation-row').filter({ hasText: '切换页面期间收到的消息' }).waitFor();
        assert.equal(conversationLoads, loadsAfterMessage, 'Hidden-page realtime changes remain available without a tab-return reload');
        await page.locator('.uni-tabbar__item').nth(2).click();
        const refreshMoments = page.getByRole('button', { name: '刷新朋友圈', exact: true });
        await refreshMoments.waitFor();
        await page.waitForFunction(() => !document.querySelector('[aria-label="刷新朋友圈"]').hasAttribute('disabled'));
        let finishRefresh;
        const pendingRefresh = new Promise(resolve => { finishRefresh = resolve; });
        let refreshCalls = 0;
        const slowRefresh = async route => {
            refreshCalls++;
            const response = await route.fetch();
            await pendingRefresh;
            await route.fulfill({ response });
        };
        await page.route('**/api/moments?*', slowRefresh);
        const startedRefresh = Date.now();
        await refreshMoments.click();
        const rotating = page.locator('.refresh-icon.rotating');
        await rotating.waitFor();
        assert.equal(await refreshMoments.getAttribute('aria-busy'), 'true');
        const firstTransform = await rotating.evaluate(element => getComputedStyle(element).transform);
        await page.waitForTimeout(120);
        assert.notEqual(await rotating.evaluate(element => getComputedStyle(element).transform), firstTransform, 'Refresh icon actually rotates during the pending request');
        assert.equal(await refreshMoments.isDisabled(), true);
        finishRefresh();
        await rotating.waitFor({ state: 'detached' });
        assert(Date.now() - startedRefresh >= 1550, 'Even fast refreshes complete at least two turns');
        assert.equal(refreshCalls, 1);
        assert.equal(await refreshMoments.isDisabled(), false);
        await page.unroute('**/api/moments?*', slowRefresh);
        const failedRefresh = route => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ success: false, message: '刷新失败验收' }) });
        await page.route('**/api/moments?*', failedRefresh);
        await refreshMoments.click();
        await page.waitForFunction(() => document.querySelector('[aria-label="刷新朋友圈"]').getAttribute('aria-busy') === 'false');
        assert.equal(await page.locator('.refresh-icon.rotating').count(), 0);
        assert.equal(await refreshMoments.isDisabled(), false);
        await page.unroute('**/api/moments?*', failedRefresh);
        await page.locator('.uni-tabbar__item').nth(0).click();
        console.log('PASS: moments refresh rotates while pending and stops on success or failure');
        await page.locator('.conversation-row').filter({ hasText: titles[1] }).click();
        await page.locator('.message-stack-wrap:not(.initial-positioning)').waitFor();
        await page.waitForTimeout(300);
        console.log('PASS: clipboard draft/remove/explicit Enter send, top-right image close/Escape, tab cache reuse and realtime refresh while hidden');
        const holdingBackTears = '\u{1F979}';
        async function assertPainted(samples) {
            const counts = await application.evaluate(({ nativeImage }, items) => items.map(item => {
                const picture = nativeImage.createFromBuffer(Buffer.from(item.png, 'base64'));
                const pixels = picture.toBitmap();
                let changed = 0;
                for (let offset = 0; offset < pixels.length; offset += 4) {
                    const difference = Math.max(Math.abs(pixels[offset] - pixels[0]), Math.abs(pixels[offset + 1] - pixels[1]), Math.abs(pixels[offset + 2] - pixels[2]));
                    if (difference > 35) changed++;
                }
                return { emoji: item.emoji, changed };
            }), samples);
            for (const item of counts) assert(item.changed > 20, 'Emoji must paint actual pixels: ' + JSON.stringify(item));
        }
        async function emojiScreenshot(element) {
            const assets = await element.locator('.emoji-asset').all();
            for (const asset of assets) {
                const image = asset.locator('img');
                await image.waitFor({ state: 'attached' });
                await image.evaluate(image => image.decode());
            }
            // Crop image glyphs themselves so a colored message bubble cannot satisfy the pixel check.
            const target = assets.length === 1 ? assets[0] : element;
            await target.evaluate(element => element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }));
            const bounds = await target.boundingBox();
            assert(bounds && bounds.width > 0 && bounds.height > 0, 'Emoji glyph has visible bounds');
            // Capture the rendered pixels directly; locator screenshot stability polling
            // can stall on the chat scroller while Windows composites a background window.
            return testWindow.evaluate(async (window, bounds) => (await window.webContents.capturePage({
                x: Math.floor(bounds.x), y: Math.floor(bounds.y),
                width: Math.ceil(bounds.width), height: Math.ceil(bounds.height)
            })).toPNG().toString('base64'), bounds);
        }
        await page.locator('.emoji-btn').click();
        const allEmoji = page.locator('.emoji-panel .emoji-grid:not(.recent-emoji-grid) .emoji-item');
        assert.equal(await allEmoji.count(), 109);
        const samples = [];
        for (const choice of await allEmoji.all()) {
            const emoji = await choice.locator('.emoji-text').getAttribute('data-emoji-text');
            samples.push({ emoji, png: await emojiScreenshot(choice) });
        }
        await assertPainted(samples);
        const emojiButton = allEmoji.filter({ has: page.locator('[data-emoji-text="[捂脸]"]') });
        await emojiButton.scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.resolve(__dirname, '../../output/desktop/emoji-picker-all-visible.png') });
        await emojiButton.click();
        assert.equal(await page.locator('.composer-input').evaluate(element => element.value), '[捂脸]');
        await page.locator('.composer-input').press('Enter');
        await page.locator('.bubble.mine [data-emoji-text="[捂脸]"] .emoji-asset').waitFor();
        await send(sender, groups[1].id, '[微笑][捂脸][旺柴][裂开]');
        await page.locator('.bubble:not(.mine) [data-emoji-text="[微笑][捂脸][旺柴][裂开]"] .emoji-asset').last().waitFor();
        await page.locator('.composer-input').fill(holdingBackTears);
        await page.locator('.composer-input').press('Enter');
        const rawSelector = '.emoji-text[data-emoji-text="' + holdingBackTears + '"]';
        const sentEmoji = page.locator('.bubble.mine').filter({ has: page.locator(rawSelector) });
        await sentEmoji.waitFor();
        await send(sender, groups[1].id, holdingBackTears);
        const receivedEmoji = page.locator('.bubble:not(.mine)').filter({ has: page.locator(rawSelector) });
        await receivedEmoji.waitFor();
        for (const bubble of [sentEmoji, receivedEmoji]) {
            await bubble.locator('.emoji-asset').waitFor();
            await assertPainted([{ emoji: holdingBackTears, png: await emojiScreenshot(bubble) }]);
        }
        await page.screenshot({ path: path.resolve(__dirname, '../../output/desktop/holding-back-tears-emoji.png') });
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.locator('.conversation-row').filter({ hasText: titles[1] }).click();
        await page.locator('.message-stack-wrap:not(.initial-positioning)').waitFor();
        await receivedEmoji.waitFor();
        await assertPainted([{ emoji: holdingBackTears, png: await emojiScreenshot(receivedEmoji) }]);
        console.log('PASS: all 109 WeChat emoji paint pixels, named-token send/receive, U+1F979 selection/send/receive/history and native text input');
        await send(sender, groups[1].id, '😄👍');
        const shortReply = page.locator('.bubble:not(.mine)').filter({ has: page.locator('[data-emoji-text="😄👍"]') }); await shortReply.waitFor();
        assert.equal(await shortReply.locator('.emoji-text').getAttribute('data-emoji-text'), '😄👍');
        assert((await shortReply.boundingBox()).width < 90, 'A long sender name never stretches a short incoming bubble');
        for (const content of ['廖', '没解开出来情是吧', '第一行\n第二行', '保留  原始空格']) {
            await send(sender, groups[1].id, content);
            const incoming = page.locator('.bubble:not(.mine)').filter({ hasText: content.split(/\s+/)[0] }).last();
            await incoming.waitFor();
            assert.equal(await incoming.innerText(), content, 'Received content is unchanged, including intentional whitespace');
            const geometry = await incoming.evaluate(element => {
                const range = document.createRange(); range.selectNodeContents(element);
                const text = range.getBoundingClientRect(), bubble = element.getBoundingClientRect();
                return { textWidth: text.width, textHeight: text.height, width: bubble.width, height: bubble.height,
                    inside: text.left >= bubble.left && text.right <= bubble.right && text.top >= bubble.top && text.bottom <= bubble.bottom,
                    color: getComputedStyle(element).color, background: getComputedStyle(element).backgroundColor };
            });
            assert(geometry.textWidth > 0 && geometry.textHeight > 0 && geometry.inside, 'Incoming text stays visible inside its bubble');
            assert(geometry.width < 170 && geometry.height < 65, 'Short text never leaves a sender-sized blank bubble');
            assert.notEqual(geometry.color, geometry.background);
        }
        await page.screenshot({ path: path.resolve(__dirname, '../../output/desktop/incoming-short-text.png') });
        await send(sender, groups[1].id, '长消息自动换行'.repeat(45));
        const longReply = page.locator('.bubble:not(.mine)').filter({ hasText: '长消息自动换行' }).last(); await longReply.waitFor();
        const longBounds = await longReply.boundingBox();
        assert(longBounds.height > 50 && longBounds.x + longBounds.width < await page.evaluate(() => innerWidth), 'Long messages wrap within the chat');
        await page.screenshot({ path: path.resolve(__dirname, '../../output/desktop/incoming-bubble-width.png') });
        // The user can focus another app during this long check. Explicitly settle this
        // fixture before testing that only the next hidden-window message enters the tray.
        for (const group of groups) await wirePost(reader, '/api/messages/read', 'read', { conversationId: group.id, messageIds: [] });
        await page.waitForTimeout(350);
        // DevTools mouse events do not move the Windows cursor. Keep the native hover probe inside
        // the popup during interactions, then explicitly move it outside to verify dismissal.
        await application.evaluate(({ app, screen }) => {
            const host = process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath());
            const original = screen.getCursorScreenPoint.bind(screen);
            screen.getCursorScreenPoint = () => {
                if (app.testNoticeCursorOutside) return { x: -100000, y: -100000 };
                const popup = host.getNoticeWindow();
                if (!popup?.isVisible()) return original();
                const bounds = popup.getBounds();
                return { x: bounds.x + 20, y: bounds.y + 20 };
            };
        });
        const attention = () => application.evaluate(({ app }) => process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).isRequestingAttention());
        async function waitAttention(value) {
            for (let i = 0; i < 60; i++) { if (await attention() === value) return; await page.waitForTimeout(50); }
            assert.equal(await attention(), value);
        }
        async function hoverTray() {
            await application.evaluate(({ app }) => process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).getTray().emit('mouse-enter'));
            for (let i = 0; i < 60; i++) {
                const popup = application.windows().find(w => w.url().endsWith('/tray-notice.html'));
                const visible = await application.evaluate(({ app }) => process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).getNoticeWindow()?.isVisible());
                if (popup && visible && await popup.locator('.conversation').count()) return popup;
                await page.waitForTimeout(50);
            }
            console.error('Popup diagnostic', application.windows().map(w => w.url()),
                await page.locator('.conversation-row').allTextContents(),
                await application.evaluate(({ app }) => {
                    const popup = process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).getNoticeWindow();
                    return popup ? { url: popup.webContents.getURL(), visible: popup.isVisible() } : 'not created';
                }));
            throw Error('Unread popup did not appear');
        }
        // Verify the connection started by the actual page lifecycle, including production bundles.
        await application.evaluate(({ app, nativeImage }) => {
            const host = process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath());
            const tray = host.getTray(), setImage = tray.setImage.bind(tray);
            app.attentionImageKinds = [];
            tray.setImage = value => {
                const bitmap = (typeof value === 'string' ? nativeImage.createFromPath(value) : value).toBitmap();
                app.attentionImageKinds.push(bitmap.every(byte => byte === 0) ? 'empty' : 'visible');
                return setImage(value);
            };
        });
        const window = await application.browserWindow(page); await window.evaluate(w => w.hide());
        await send(sender, groups[0].id, '后台新消息闪烁验收');
        await waitAttention(true);
        await page.waitForTimeout(1350);
        const flashes = await application.evaluate(({ app }) => app.attentionImageKinds);
        assert(flashes.includes('empty') && flashes.includes('visible'), 'Unread icon alternates between fully transparent and visible images');
        let notice = await hoverTray();
        await notice.locator('.conversation').filter({ hasText: titles[0] }).waitFor();
        assert.equal(await notice.locator('.conversation').count(), 1);
        assert.equal(await window.evaluate(w => w.isVisible()), false, 'Hover does not focus or show the chat');
        assert.equal(await notice.evaluate(() => typeof window.require), 'undefined');
        assert.equal(await notice.evaluate(() => typeof window.imDesktop), 'undefined');
        assert.equal(await notice.locator('#more').isVisible(), false);
        await notice.screenshot({ path: path.resolve(__dirname, '../../output/desktop/tray-notice-single.png') });
        await send(sender, groups[0].id, '第二条托盘预览消息');
        await notice.locator('.badge').filter({ hasText: /^2$/ }).waitFor();
        assert.equal(await notice.locator('.conversation').count(), 1, 'Messages from one conversation share one row');
        await notice.locator('#dismiss').click(); await waitAttention(false);
        notice = await hoverTray();
        assert.equal(await notice.locator('.badge').textContent(), '2', 'Dismiss preserves unread messages');

        for (let i = 0; i < 11; i++) {
            const group = await api(reader, '/api/conversations/group', { title: `托盘会话 ${i + 1}`, initialMembers: [sender.userId] });
            await send(sender, group.id, '未读会话展示验收');
        }
        await page.waitForTimeout(650);
        notice = await hoverTray();
        assert.equal(await notice.locator('.conversation').count(), 10);
        assert.equal(await notice.locator('#more').isVisible(), true);
        assert.equal(await notice.evaluate(() => document.documentElement.scrollHeight <= innerHeight), true);
        await notice.screenshot({ path: path.resolve(__dirname, '../../output/desktop/tray-notice-ten.png') });
        await application.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'dark'; });
        await notice.locator('html.dark').waitFor();
        await notice.screenshot({ path: path.resolve(__dirname, '../../output/desktop/tray-notice-dark.png') });
        await application.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'light'; });
        await application.evaluate(({ app }) => { app.testNoticeCursorOutside = true; });
        for (let i = 0; i < 30; i++) {
            const visible = await application.evaluate(({ app }) => process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).getNoticeWindow().isVisible());
            if (!visible) break;
            await page.waitForTimeout(100);
        }
        assert.equal(await application.evaluate(({ app }) => process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).getNoticeWindow().isVisible()), false, 'Leaving both tray and popup hides it');
        await application.evaluate(({ app }) => { app.testNoticeCursorOutside = false; });
        notice = await hoverTray();
        await notice.locator('#more').click();
        await page.waitForFunction(() => document.visibilityState === 'visible');
        await page.locator('.chat-title').waitFor({ state: 'detached' });
        await page.waitForFunction(() => document.querySelectorAll('.conversation-row .badge').length === 12);
        assert.equal(await page.locator('.conversation-row .badge').count(), 12, 'More opens the list without reading the previously active chat');
        await window.evaluate(w => w.hide());
        notice = await hoverTray();
        const wholeRow = notice.locator('.conversation').first(), rowBounds = await wholeRow.boundingBox();
        await wholeRow.click({ position: { x: rowBounds.width - 7, y: rowBounds.height / 2 } });
        await page.waitForFunction(() => document.visibilityState === 'visible');
        await page.locator('.chat-title').filter({ hasText: '托盘会话' }).waitFor();
        await waitAttention(false);
        await window.evaluate(w => w.hide());
        const request = await api(sender, '/api/friend-requests', { receiverId: reader.userId, message: '好友申请闪烁验收' });
        await waitAttention(true);
        // Clear chat summaries only in the host to make the separate friend-request entry visible.
        await page.evaluate(() => window.imDesktop.setUnreadSummary(0, '', '', []));
        notice = await hoverTray();
        await notice.locator('.conversation').filter({ hasText: '新的朋友' }).click();
        await page.waitForURL(/pages\/friends\/new\/new/);
        await api(reader, '/api/friend-requests/reject', { requestId: request.id });
        await page.screenshot({ path: path.resolve(__dirname, '../../output/desktop/chat-resize-1.0.1.png') });
        console.log('PASS: stable chat, embedded/detail emoji select/recent/toggle/outside dismissal without scroll, saved sizes, real incoming events, unread tray rows and navigation');
    } finally { await application.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
