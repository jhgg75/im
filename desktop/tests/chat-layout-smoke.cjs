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
    const sender = await actor('布局验收同伴');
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
            await page.addInitScript(baseUrl => { window.__IMAPP_CONFIG__ = { baseUrl }; }, base);
            await page.reload({ waitUntil: 'domcontentloaded' });
        }
        await page.locator('uni-input[aria-label="用户名"] input').fill(reader.username);
        await page.locator('uni-input[aria-label="密码"] input').fill(password);
        await page.locator('.submit-btn').click();
        await page.locator('.page-shell.desktop .conversation-pane').waitFor();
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
            const emoji = (await choice.textContent()).trim();
            await choice.click();
            await page.locator('.emoji-panel').waitFor({ state: 'detached' });
            assert.equal(await input.inputValue(), '先写一点' + emoji);
            assert.equal(await input.evaluate(element => document.activeElement === element && element.selectionStart === element.value.length), true);
            const afterPosition = await scroll.evaluate(element => element.scrollTop);
            assert(Math.abs(afterPosition - position) <= 1, `Choosing an emoji preserves history scroll: ${position} -> open ${openedPosition} -> ${afterPosition}; route ${new URL(page.url()).hash}`);
            assert.equal(await page.evaluate(() => document.scrollingElement.scrollTop), pagePosition);
            await page.locator('.emoji-btn').click();
            await page.locator('.recent-emoji-grid .emoji-item').first().click();
            await page.locator('.emoji-panel').waitFor({ state: 'detached' });
            assert.equal(await input.inputValue(), '先写一点' + emoji + emoji);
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
        assert.equal(await page.locator('.composer-input').inputValue(), '待发送的文字', 'Sending a file preserves the text draft');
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
        if (!executable || process.env.IM_DESKTOP_TEST_SERVER_URL) await page.evaluate(async () => {
            const { default: signalr } = await import('/utils/signalr.js');
            await signalr.start();
        });
        const window = await application.browserWindow(page); await window.evaluate(w => w.hide());
        await send(sender, groups[0].id, '后台新消息闪烁验收');
        await waitAttention(true);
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
        assert.equal(await page.locator('.conversation-row .badge').count(), 12, 'More opens the list without reading the previously active chat');
        await window.evaluate(w => w.hide());
        notice = await hoverTray();
        await notice.locator('.conversation').first().click();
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
