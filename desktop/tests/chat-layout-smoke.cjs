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
    const testServer = process.env.IM_DESKTOP_TEST_SERVER_URL;
    if (executable && testServer) {
        await fs.writeFile(path.join(profile, 'connection.json'), JSON.stringify({ serverUrl: testServer }));
    }
    const application = await electron.launch({ executablePath: executable || require('electron'), args: [...(executable ? [] : [path.resolve(__dirname, '..')]), `--user-data-dir=${profile}`], env });
    try {
        const connection = await application.firstWindow();
        let page = connection;
        if (!executable) {
            await connection.locator('#server').fill(testServer || 'http://localhost:3000');
            const next = application.waitForEvent('window');
            await connection.getByRole('button', { name: '连接', exact: true }).click(); page = await next;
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
        const trayTitle = await application.evaluate(({ app }) => {
            const appRequire = process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json');
            const host = appRequire(app.getAppPath());
            const tray = host.getTray();
            const setToolTip = tray.setToolTip.bind(tray);
            tray.setToolTip = (text) => {
                tray.observedToolTip = text;
                setToolTip(text);
            };
            return appRequire('./package.json').productName || 'IM';
        });
        const readTooltip = () => application.evaluate(({ app }) =>
            process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).getTray().observedToolTip);
        async function waitForTooltip(expected) {
            const deadline = Date.now() + 5000;
            let actual;
            do {
                actual = await readTooltip();
                if (actual === expected) return;
                await new Promise(resolve => setTimeout(resolve, 100));
            } while (Date.now() < deadline);
            assert.equal(actual, expected);
        }
        if (!executable) await page.evaluate(async () => {
            const { default: signalr } = await import('/utils/signalr.js');
            await signalr.start();
        });
        const window = await application.browserWindow(page); await window.evaluate(w => w.hide());
        await send(sender, groups[0].id, '后台新消息闪烁验收');
        await waitForTooltip(`${trayTitle} · 1 条未读\n最近发送者 布局验收同伴\n后台新消息闪烁验收`);
        assert.equal(await application.evaluate(({ app }) => process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).isRequestingAttention()), true);
        await application.evaluate(({ app }) => process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).getTray().emit('mouse-enter'));
        await send(sender, groups[0].id, '第二条托盘预览消息');
        await waitForTooltip(`${trayTitle} · 2 条未读\n最近发送者 布局验收同伴\n第二条托盘预览消息`);
        await application.evaluate(({ app }) => process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).getTray().emit('mouse-leave'));
        await application.evaluate(({ app }) => process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).getTray().emit('click'));
        await waitForTooltip(trayTitle);
        assert.equal(await application.evaluate(({ app }) => process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).isRequestingAttention()), false);
        await window.evaluate(w => w.hide());
        const request = await api(sender, '/api/friend-requests', { receiverId: reader.userId, message: '好友申请闪烁验收' });
        await page.waitForTimeout(500);
        assert.equal(await application.evaluate(({ app }) => process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).isRequestingAttention()), true, 'Real friend request triggers attention');
        await application.evaluate(({ app }) => process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')(app.getAppPath()).getTray().emit('click'));
        await api(reader, '/api/friend-requests/reject', { requestId: request.id });
        await page.screenshot({ path: path.resolve(__dirname, '../../output/desktop/chat-resize-1.0.1.png') });
        console.log('PASS: stable conversation and history positions, persisted sizes, unread tray tooltip and real message/friend-request attention');
    } finally { await application.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
