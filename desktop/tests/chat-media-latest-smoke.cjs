const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { Transform } = require('node:stream');
const { spawn, execFile, execFileSync } = require('node:child_process');
const { promisify } = require('node:util');
const { randomBytes, createCipheriv, createDecipheriv, createHash } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { _electron: electron } = require('playwright');

async function pasteFromMenu(application, editor, position) {
    const processId = await application.evaluate(() => process.pid);
    const choose = promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive',
        '-File', path.join(__dirname, 'choose-paste-menu.ps1'), String(processId), '粘贴'], { windowsHide: true, timeout: 20000 });
    await Promise.all([choose, editor.click({ button: 'right', position })]);
}

(async () => {
    // MDN CC0 flower sample, pinned so the decoder test always uses the same bytes.
    const fixturePath = path.resolve(__dirname, '../../.dbg/video-fixtures/flower.mp4');
    let videoSample = await fs.readFile(fixturePath).catch(() => null);
    if (!videoSample) {
        const response = await fetch('https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4'); assert(response.ok);
        videoSample = Buffer.from(await response.arrayBuffer()); await fs.mkdir(path.dirname(fixturePath), { recursive: true }); await fs.writeFile(fixturePath, videoSample);
    }
    assert.equal(require('node:crypto').createHash('sha256').update(videoSample).digest('hex'), '0cd83d944a6ca7822b4a8306cecc60a36e859b041f6702c6a1ad9ead78924451');
    const work = await fs.mkdtemp(path.resolve(__dirname, '../../.dbg/chat-media-latest-'));
    const reserve = http.createServer(); await new Promise(resolve => reserve.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + reserve.address().port; await new Promise(resolve => reserve.close(resolve));
    const password = randomBytes(24).toString('base64url');
    const env = { ...process.env, ASPNETCORE_ENVIRONMENT: 'Production', ASPNETCORE_URLS: base, DatabaseProvider: 'SQLite',
        Networking__InsecureHttpOrigin: base, ConnectionStrings__DefaultConnection: 'Data Source=' + path.join(work, 'test.db'),
        ChatEncryption__MediaPath: path.join(work, 'media'), ChatEncryption__Key: randomBytes(32).toString('base64'), Jwt__Key: randomBytes(48).toString('base64') };
    const apiDll = process.env.IM_TEST_API_DLL || path.resolve(__dirname, '../../backend/IMApp/src/IMApp.HttpApi.Host/bin/Release/net8.0/IMApp.HttpApi.Host.dll');
    const host = spawn('dotnet', [apiDll],
        { cwd: work, env, windowsHide: true, stdio: 'ignore' });
    let application, browser, web;
    const sockets = new Set();
    const videoRequests = [];
    const posterResponses = [];
    let nextDownload;
    function holdNextDownload(afterBytes = 32000) {
        const gate = Promise.withResolvers();
        nextDownload = { ...gate, afterBytes };
        return gate.resolve;
    }
    async function api(actor, route, body, method = body ? 'POST' : 'GET') {
        const response = await fetch(base + route, { method, signal: AbortSignal.timeout(20000), headers: {
            'Content-Type': 'application/json', ...(actor ? { Authorization: 'Bearer ' + actor.token } : {}) }, body: body ? JSON.stringify(body) : undefined });
        const result = await response.json(); assert(response.ok && result.success, route + ': ' + response.status + ' ' + result.message); return result.data;
    }
    function open(actor, purpose, result) {
        const bytes = Buffer.from(result.payload, 'base64'), decipher = createDecipheriv('aes-256-gcm', Buffer.from(actor.wire.receiveKey, 'base64'), bytes.subarray(0, 12));
        decipher.setAAD(Buffer.from(purpose)); decipher.setAuthTag(bytes.subarray(-16));
        return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]).toString());
    }
    async function wire(actor, route, purpose, body) {
        const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', Buffer.from(actor.wire.sendKey, 'base64'), iv); cipher.setAAD(Buffer.from(purpose));
        const bytes = Buffer.concat([cipher.update(JSON.stringify(body)), cipher.final()]);
        return open(actor, purpose, await api(actor, route, { session: actor.wire.id, payload: Buffer.concat([iv, bytes, cipher.getAuthTag()]).toString('base64') }));
    }
    try {
        for (let i = 0; ; i++) {
            if (host.exitCode !== null) throw Error('Isolated API exited');
            try { if ((await fetch(base + '/api/auth/github/status')).ok) break; } catch {}
            assert(i < 120, 'API startup timeout'); await new Promise(resolve => setTimeout(resolve, 100));
        }
        const owner = await api(null, '/api/auth/register', { username: 'img_' + randomBytes(6).toString('hex'), password, nickname: '媒体验收', clientType: 'pc' });
        const peer = await api(null, '/api/auth/register', { username: 'img_' + randomBytes(6).toString('hex'), password, nickname: '🥚🥚', clientType: 'pc' });
        const ownerName = (await api(owner, '/api/users/me')).username;
        const peerName = (await api(peer, '/api/users/me')).username;
        peer.wire = await api(peer, '/api/messages/session');
        const group = await api(owner, '/api/conversations/group', { title: 'GIF 与最新消息验收', initialMembers: [peer.userId] });
        const second = await api(owner, '/api/conversations/group', { title: '切换会话验收', initialMembers: [peer.userId] });
        await wire(peer, '/api/messages', 'send', { conversationId: second.id, messageType: 1, content: '会话切换' });
        const root = path.resolve(process.env.IM_TEST_CHAT_WEB_ROOT || path.resolve(__dirname, '../../frontend/chat/dist/build/h5'));
        web = http.createServer(async (request, response) => {
            const name = new URL(request.url, base).pathname;
            if (name === '/__qa/video.mp4') { response.setHeader('Content-Type', 'video/mp4'); response.end(videoSample); return; }
            if (name.startsWith('/api/') || name.startsWith('/hubs/')) {
                const upstream = http.request(base + request.url, { method: request.method, headers: { ...request.headers, host: new URL(base).host } }, remote => {
                    if (name.startsWith('/api/messages/media/') && name.endsWith('/poster')) {
                        posterResponses.push({ status: remote.statusCode, type: remote.headers['content-type'] });
                    }
                    if (name.startsWith('/api/messages/media/') && remote.headers['content-type']?.startsWith('video/')) {
                        videoRequests.push({ method: request.method, range: request.headers.range, status: remote.statusCode });
                        if (nextDownload && request.method === 'GET' && !request.headers.range) {
                            const gate = nextDownload;
                            nextDownload = null;
                            let sent = 0;
                            const throttle = new Transform({ transform(chunk, encoding, done) {
                                sent += chunk.length;
                                this.push(chunk);
                                if (sent >= gate.afterBytes) gate.promise.then(() => done(), done);
                                else done();
                            } });
                            response.writeHead(remote.statusCode, remote.headers);
                            response.once('close', () => { gate.resolve(); remote.destroy(); throttle.destroy(); });
                            remote.on('error', () => response.destroy());
                            remote.pipe(throttle).pipe(response);
                            return;
                        }
                    }
                    response.writeHead(remote.statusCode, remote.headers);
                    remote.pipe(response);
                });
                upstream.on('error', () => { if (!response.headersSent) response.writeHead(502); if (!response.destroyed) response.end(); }); request.pipe(upstream); return;
            }
            if (name === '/static/runtime-config.js') { response.setHeader('Content-Type', 'text/javascript'); response.end('window.__IMAPP_CONFIG__={baseUrl:"",allowInsecureHttp:true}'); return; }
            const file = path.resolve(root, name === '/' ? 'index.html' : '.' + decodeURIComponent(name));
            if (!file.startsWith(root + path.sep)) { response.writeHead(403); response.end(); return; }
            try { const bytes = await fs.readFile(file); response.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.gif': 'image/gif', '.json': 'application/json' })[path.extname(file)] || 'application/octet-stream'); response.end(bytes); }
            catch { response.writeHead(404); response.end(); }
        });
        web.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
        web.on('upgrade', (request, socket, head) => {
            const upstream = http.request(base + request.url, { headers: { ...request.headers, host: new URL(base).host } });
            upstream.on('upgrade', (response, remote, data) => {
                socket.write('HTTP/1.1 101 Switching Protocols\r\n' + Object.entries(response.headers).map(([key, value]) => key + ': ' + value).join('\r\n') + '\r\n\r\n');
                if (head.length) remote.write(head); if (data.length) socket.write(data); socket.pipe(remote); remote.pipe(socket);
                socket.on('error', () => remote.destroy()); remote.on('error', () => socket.destroy());
            });
            upstream.on('error', () => socket.destroy()); upstream.end();
        });
        await new Promise(resolve => web.listen(0, '127.0.0.1', resolve));
        const appEnv = { ...process.env, IM_DESKTOP_SERVER_URL: 'http://127.0.0.1:' + web.address().port }; delete appEnv.ELECTRON_RUN_AS_NODE;
        application = await electron.launch({ executablePath: require('electron'), args: [path.resolve(__dirname, '..'), '--user-data-dir=' + path.join(work, 'profile')], env: appEnv });
        await application.evaluate(async ({ clipboard, ClipboardItem }) => {
            process.__qaClipboard = [];
            for (const item of await clipboard.read()) { const data = {}; for (const type of item.types) data[type] = await item.getType(type); process.__qaClipboard.push(new ClipboardItem(data)); }
        });
        let page = await application.firstWindow();
        if (process.argv.includes('--browser-image-clipboard')) {
            await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(window => window.hide()));
            browser = await require('playwright').chromium.launch({ channel: 'chrome', headless: false });
            page = await browser.newPage();
            await page.goto(appEnv.IM_DESKTOP_SERVER_URL);
        }
        page.setDefaultTimeout(20000);
        page.on('console', message => { if (message.type() === 'error') console.log('ISOLATED UI ERROR: ' + message.text().slice(0, 220)); });
        await page.locator('uni-input[aria-label="用户名"] input').waitFor();
        await page.evaluate(() => localStorage.setItem('im-appearance', 'dark'));
        await page.reload();
        await page.waitForFunction(() => document.documentElement.dataset.imTheme === 'dark');
        const generated = await page.evaluate(() => {
            const canvas = document.createElement('canvas'); canvas.width = 240; canvas.height = 120; const context = canvas.getContext('2d');
            context.fillStyle = '#2055cc'; context.fillRect(0, 0, 240, 120); context.fillStyle = '#ea8c22'; context.fillRect(24, 24, 180, 60);
            return ['image/png', 'image/jpeg', 'image/webp'].map(type => ({ type, data: canvas.toDataURL(type).split(',')[1] }));
        });
        const gif = await fs.readFile(path.resolve(__dirname, '../../frontend/chat/static/stickers/2340617ab6ab7b26896249ec755ae5fbb49df59b.gif'));
        const samples = [...generated.map(({ type, data }) => ({ type, bytes: Buffer.from(data, 'base64') })),
            { type: 'image/gif', bytes: gif }, { type: 'image/gif', bytes: Buffer.concat([gif, Buffer.from([0, 0])]) }];
        for (let i = 0; i < 32; i++) await wire(peer, '/api/messages', 'send', { conversationId: group.id, messageType: 1, content: '布局与历史 ' + i });
        const pictures = [];
        for (const [index, sample] of samples.entries()) {
            const form = new FormData(); form.append('file', new Blob([sample.bytes], { type: sample.type }), 'image-' + index + '.' + sample.type.split('/')[1]);
            const response = await fetch(base + '/api/messages/upload', { method: 'POST', headers: { Authorization: 'Bearer ' + peer.token }, body: form });
            const envelope = await response.json(); assert(envelope.success); const media = open(peer, 'upload', envelope.data);
            pictures.push(await wire(peer, '/api/messages', 'send', { conversationId: group.id, messageType: 2, content: media.mediaReference }));
        }
        await wire(peer, '/api/messages', 'send', { conversationId: group.id, messageType: 1, content: '这是最新消息' });
        await page.locator('uni-input[aria-label="用户名"] input').fill(ownerName);
        await page.locator('uni-input[aria-label="密码"] input').fill(password); await page.locator('.submit-btn').click();
        await page.locator('.conversation-row').filter({ hasText: group.title }).click();
        await page.setViewportSize({ width: 1180, height: 2000 });
        await page.waitForFunction(() => document.querySelectorAll('.message-image.is-loaded').length === 5);
        await page.setViewportSize({ width: 1180, height: 780 });
        console.log('PASS UI: native cache renders PNG, JPEG, WebP, animated GIF and GIF with trailing data');
        const firstAvatar = page.locator('#message-' + pictures[0].id + ' .avatar');
        assert.equal((await firstAvatar.innerText()).trim(), '🥚');
        await firstAvatar.click();
        await page.locator('.profile-card-avatar').getByText('🥚', { exact: true }).waitFor();
        await page.locator('.profile-card-layer .profile-close').click();
        const editor = page.locator('.chat-composer-editor');
        const copyAction = page.getByRole('menuitem', { name: '复制', exact: true });
        for (let i = 0; i < 4; i++) {
            await application.evaluate(({ clipboard }) => clipboard.writeText('clipboard-test'));
            await page.locator('#message-' + pictures[i].id + ' .message-image').click({ button: 'right' });
            await copyAction.click();
            for (let attempt = 0; ; attempt++) {
                if (await application.evaluate(({ clipboard }) => clipboard.has('image/png'))) break;
                assert(attempt < 60, 'No bitmap on system clipboard: ' + await page.locator('uni-toast').allTextContents());
                await new Promise(resolve => setTimeout(resolve, 100));
            }
            if (i === 0 && process.platform === 'win32') {
                const probe = 'Add-Type -AssemblyName System.Windows.Forms; $img=[Windows.Forms.Clipboard]::GetImage(); if ($null -eq $img) {exit 2}; try { $p=$img.GetPixel(4,4); Write-Output "$($img.Width) $($img.Height) $($p.R) $($p.G) $($p.B)" } finally { $img.Dispose() }';
                const read = await promisify(execFile)('powershell.exe', ['-NoProfile', '-STA', '-Command', probe], { windowsHide: true });
                assert.equal(read.stdout.trim(), '240 120 32 85 204');
            }
            await editor.press('Control+v');
            const preview = page.locator('.pasted-image');
            await preview.waitFor();
            await page.waitForFunction(() => {
                const view = document.querySelector('.pasted-image uni-image > div');
                return view && getComputedStyle(view).backgroundImage.includes('blob:');
            });
            const original = await preview.evaluate(async node => {
                const image = node.querySelector('uni-image');
                const source = getComputedStyle(image.firstElementChild).backgroundImage.match(/url\(["']?(blob:[^"')]+)/)[1];
                const blob = await (await fetch(source)).blob();
                const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
                return { type: blob.type, hash: [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, '0')).join('') };
            });
            assert.equal(original.type, samples[i].type);
            assert.equal(original.hash, createHash('sha256').update(samples[i].bytes).digest('hex'));
            assert.equal(await page.locator('.message-image').count(), 5, 'Pasting waits for Send');
            await preview.getByRole('button').click();
        }
        console.log('PASS UI: egg avatar agrees with profile; PNG/JPEG/WebP/animated GIF copy from the message menu and paste intact, external Windows reader verifies bitmap pixels');
        await application.evaluate(({ clipboard }) => clipboard.writeText('keep-clipboard-on-error'));
        await page.route('**/api/messages/media', route => route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, message: '附件已撤回或不可用' }) }), { times: 1 });
        await page.locator('#message-' + pictures[0].id + ' .message-image').click({ button: 'right' });
        await copyAction.click();
        await page.getByText('附件已撤回或不可用', { exact: true }).waitFor();
        assert.equal(await application.evaluate(({ clipboard }) => clipboard.readText()), 'keep-clipboard-on-error');
        if (browser || process.argv.includes('--image-clipboard')) {
            const delayed = Promise.withResolvers(), resume = Promise.withResolvers();
            await page.route('**/api/messages/media', async route => { delayed.resolve(); await resume.promise; await route.continue(); }, { times: 1 });
            await page.locator('#message-' + pictures[0].id + ' .message-image').click({ button: 'right' });
            await copyAction.click();
            await delayed.promise;
            await page.locator('#message-' + pictures[3].id + ' .message-image').click({ button: 'right' });
            await copyAction.click();
            await page.getByText('已复制', { exact: true }).waitFor();
            const earlierImage = page.waitForResponse(response => response.request().method() === 'GET' &&
                response.url().includes('/api/messages/media/') && response.headers()['content-type']?.startsWith('image/'));
            resume.resolve();
            await (await earlierImage).finished();
            await editor.press('Control+v');
            await page.locator('.pasted-image').waitFor();
            await page.locator('.send-btn').click();
            await page.locator('.message-row.mine .message-image').waitFor();
            const history = await wire(peer, '/api/messages/history', 'history', { conversationId: group.id, count: 5 });
            const sent = history.messages.find(message => message.senderId === owner.userId && message.type === 2);
            assert(sent, 'The other member receives the explicitly sent copy');
            const link = await wire(peer, '/api/messages/media', 'media', { reference: sent.mediaReference });
            const received = await fetch(new URL(link.url, base));
            assert(received.ok && Buffer.from(await received.arrayBuffer()).equals(gif), 'The recipient receives the original GIF bytes');
            await wire(peer, '/api/messages/recall', 'recall', { messageId: pictures[0].id });
            const row = page.locator('#message-' + pictures[0].id);
            await row.getByText('对方撤回了一条消息', { exact: true }).waitFor();
            await row.locator('.bubble').click({ button: 'right' });
            assert.equal(await copyAction.count(), 0);
            console.log('PASS UI: latest copy wins, confirmed GIF arrives byte-for-byte, failed and recalled images do not replace the clipboard');
            return;
        }
        const opening = application.waitForEvent('window'); await page.locator('.message-image').last().click();
        const viewer = await opening; await viewer.waitForFunction(() => !document.querySelector('#picture').hidden && document.querySelector('#picture').naturalWidth > 0);
        const native = await application.browserWindow(viewer); await native.evaluate(window => window.maximize());
        await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange')); });
        await page.waitForTimeout(350); assert(!viewer.isClosed(), 'Native maximize occlusion must not close the protected preview');
        await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
        await page.waitForTimeout(350); assert(!viewer.isClosed(), 'Revalidating the foreground main window must not close a still-authorized preview');
        const closed = viewer.waitForEvent('close'); await native.evaluate(window => window.close()); await closed;
        console.log('PASS UI: native maximize plus real App visibility/retention handlers keep the image preview open');
        await application.evaluate(({ ipcMain }) => { ipcMain.removeHandler('chat:cache-image'); ipcMain.handle('chat:cache-image', () => { throw Error('Legacy cache decoder unavailable'); }); });
        await page.locator('.conversation-row').filter({ hasText: second.title }).click();
        await page.locator('.conversation-row').filter({ hasText: group.title }).click();
        await page.setViewportSize({ width: 1180, height: 2000 });
        await page.waitForFunction(() => document.querySelectorAll('.message-image.is-loaded').length === 5);
        await page.setViewportSize({ width: 1180, height: 780 });
        console.log('PASS UI: legacy-client cache failures fall back to currently authorized server images');
        await page.waitForFunction(() => { const el = document.querySelector('.native-scroll'); return el && el.scrollHeight - el.clientHeight - el.scrollTop <= 2; });
        await page.addStyleTag({ content: '.message-row:last-child { min-height: 900px !important; }' });
        await page.waitForFunction(() => { const el = document.querySelector('.native-scroll'); return el.scrollHeight - el.clientHeight - el.scrollTop <= 2; });
        await page.waitForTimeout(250);
        assert(await page.locator('.message-row').last().getByText('这是最新消息').isVisible());
        const scroll = await page.locator('.native-scroll').boundingBox(); await page.mouse.move(scroll.x + scroll.width / 2, scroll.y + scroll.height / 2); await page.mouse.wheel(0, -650); await page.waitForTimeout(180);
        const before = await page.locator('.native-scroll').evaluate(el => el.scrollTop);
        await page.addStyleTag({ content: '.message-row:last-child { min-height: 1250px !important; }' }); await page.waitForTimeout(180);
        const after = await page.locator('.native-scroll').evaluate(el => el.scrollTop);
        assert(Math.abs(before - after) <= 2, 'Delayed content growth must not pull a history reader back to the bottom');
        console.log('PASS UI: delayed content stays pinned to latest on entry; deliberate history scrolling stops following');
        await page.screenshot({ path: path.join(work, 'chat-media-latest.png'), animations: 'disabled' });
        const peerWindow = application.waitForEvent('window');
        await application.evaluate(async ({ BrowserWindow }, url) => {
            const window = new BrowserWindow({ width: 1180, height: 800, webPreferences: { partition: 'video-progress-test', contextIsolation: true, nodeIntegration: false } });
            await window.loadURL(url);
        }, new URL(page.url()).origin);
        const peerPage = await peerWindow;
        await peerPage.locator('uni-input[aria-label="用户名"] input').fill(peerName);
        await peerPage.locator('uni-input[aria-label="密码"] input').fill(password); await peerPage.locator('.submit-btn').click();
        await peerPage.locator('.conversation-row').filter({ hasText: group.title }).click();
        if (await page.locator('.new-message-pill').isVisible()) await page.locator('.new-message-pill').click();
        const draft = page.locator('.chat-composer-editor');
        await (await application.browserWindow(page)).evaluate(window => { window.show(); window.focus(); });
        await draft.fill('替换');
        await draft.press('Control+A');
        await application.evaluate(async ({ clipboard, ClipboardItem }) => clipboard.write([new ClipboardItem({ 'text/plain': '右键粘贴\r\n🥹' })]));
        await pasteFromMenu(application, draft, { x: 12, y: 12 });
        await page.waitForFunction(() => document.querySelector('.chat-composer-editor')?.value === '右键粘贴\n🥹');
        assert.equal(await peerPage.getByText('右键粘贴', { exact: false }).count(), 0);
        await page.locator('.send-btn').click();
        await peerPage.locator('.message-row').getByText('右键粘贴', { exact: false }).waitFor();
        const peerImages = await peerPage.locator('.message-image').count();
        await application.evaluate(async ({ clipboard, ClipboardItem }, base64) => clipboard.write([new ClipboardItem({
            'image/png': new Blob([Buffer.from(base64, 'base64')], { type: 'image/png' })
        })]), generated[0].data);
        await pasteFromMenu(application, draft);
        await page.locator('.pasted-image').waitFor();
        assert.equal(await peerPage.locator('.message-image').count(), peerImages);
        await page.locator('.send-btn').click();
        await peerPage.waitForFunction(count => document.querySelectorAll('.message-image').length === count + 1, peerImages);
        console.log('PASS UI: native right-click Paste replaces the selection and previews a screenshot; both wait for Send');
        await draft.focus();
        await page.evaluate(async () => {
            const sample = await (await fetch('/__qa/video.mp4')).arrayBuffer();
            const data = new DataTransfer(); data.items.add(new File([sample], 'pasted-video.mp4', { type: 'video/mp4' }));
            window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
            window.__qaVideo = new Blob([sample], { type: 'video/mp4' });

        });
        await page.locator('.pending-video-card').waitFor();
        assert.equal(await page.locator('.message-video').count(), 0, 'Pasting video must wait for explicit send');
        const cdp = await page.context().newCDPSession(page); await cdp.send('Network.enable');
        await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 10, downloadThroughput: -1, uploadThroughput: 262144 });
        await page.locator('.send-btn').click();
        await peerPage.locator('.video-upload-row').waitFor();
        for (const target of [page, peerPage]) {
            await target.waitForFunction(() => [...document.querySelectorAll('.video-upload-row .transfer-percent')].some(node => {
                const value = parseInt(node.textContent);
                return value > 0 && value < 100 && node.textContent.trim() === value + '%';
            }));
            const card = target.locator('.video-upload-row .video-transfer').last();
            assert(await card.evaluate(el => el.scrollWidth <= el.clientWidth && el.clientHeight < 115));
            await card.screenshot({ path: path.join(work, target === page ? 'upload-dark.png' : 'upload-light.png') });
        }
        await peerPage.screenshot({ path: path.join(work, 'recipient-video-progress.png'), animations: 'disabled' });
        await page.locator('.message-video').waitFor({ timeout: 30000 }); await peerPage.locator('.message-video').waitFor({ timeout: 30000 });
        await page.waitForFunction(() => !document.querySelector('.video-upload-row') && !document.querySelector('.pending-video-card'));
        await peerPage.waitForFunction(() => !document.querySelector('.video-upload-row'));
        await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
        console.log('PASS UI: dark and light upload cards show real numeric progress and fit without clipping');
        for (const target of [page, peerPage]) {
            const cover = target.locator('.message-video .video-card.with-poster').last();
            await target.locator('.message-video').last().getByRole('button', { name: '播放视频', exact: true }).scrollIntoViewIfNeeded();
            await cover.waitFor({ timeout: 20000 });
            const dimensions = await cover.locator('img').evaluate(img => [img.naturalWidth, img.naturalHeight]);
            assert(Math.min(...dimensions) > 0 && Math.max(...dimensions) <= 480);
            await cover.screenshot({ path: path.join(work, target === page ? 'poster-dark.png' : 'poster-light.png') });
        }
        assert(posterResponses.filter(item => item.status === 200 && item.type === 'image/jpeg').length >= 2);
        assert.equal(videoRequests.length, 0, 'Seeing posters on both accounts must transfer zero video bytes');
        console.log('PASS UI: both accounts see real JPEG frames before playback, with zero video requests');
        await (await application.browserWindow(page)).evaluate(window => { window.show(); window.focus(); });
        const voice = page.locator('.message-video'); await voice.click({ button: 'right' });
        await page.getByText('复制', { exact: true }).last().click();
        await draft.focus(); await page.keyboard.press('Control+V');
        await page.locator('.pending-video-card').waitFor(); await page.locator('.send-btn').click();
        await page.waitForFunction(() => document.querySelectorAll('.message-video').length === 2);
        await peerPage.waitForFunction(() => document.querySelectorAll('.message-video').length === 2);
        console.log('PASS UI: right-click video copy, paste and confirmed resend produce a playable video message for both accounts');
        await (await application.browserWindow(page)).evaluate(window => { window.show(); window.focus(); });
        const player = page.locator('.message-video').last();
        assert.equal(await page.locator('.message-video video[src]').count(), 0, 'Chat history must not preload videos');
        assert.equal(videoRequests.length, 0, 'Unread and unplayed videos must not request media');
        const waitForTransfer = () => page.waitForFunction(() => {
            const element = [...document.querySelectorAll('.message-video .video-transfer')].at(-1);
            const percent = Number(element?.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow'));
            return percent > 0 && percent < 100 && element.querySelector('.transfer-percent').textContent.trim() === percent + '%' &&
                element.querySelector('.transfer-bytes').textContent.includes('/');
        });
        async function checkDownloadLayout(card, before, screenshotName) {
            await card.locator('.video-card.with-poster').waitFor();
            await card.scrollIntoViewIfNeeded();
            await card.screenshot({ path: path.join(work, screenshotName), animations: 'disabled' });
            const bounds = await card.evaluate(root => {
                const cover = root.querySelector('.video-card').getBoundingClientRect();
                const bubble = root.closest('.bubble').getBoundingClientRect();
                const controls = [...root.querySelectorAll('.video-transfer, .transfer-label, .transfer-percent, .transfer-track, .transfer-bytes, .transfer-cancel')];
                const fits = (inner, outer) => inner.width > 0 && inner.height > 0 && inner.left >= outer.left - 1 &&
                    inner.right <= outer.right + 1 && inner.top >= outer.top - 1 && inner.bottom <= outer.bottom + 1;
                const cancel = root.querySelector('.transfer-cancel');
                const box = cancel.getBoundingClientRect();
                return { width: cover.width, height: cover.height, inside: fits(cover, bubble) && controls.every(el => fits(el.getBoundingClientRect(), cover)),
                    cancelReachable: cancel.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)) };
            });
            assert(bounds.inside && bounds.cancelReachable, 'Download progress and cancel must be visible and clickable inside the poster');
            assert(Math.abs(bounds.width - before.width) <= 1 && Math.abs(bounds.height - before.height) <= 1,
                'Starting a download must preserve the poster dimensions');
        }
        const cacheRoot = path.join(work, 'profile', 'chat-cache');
        async function waitForCache(complete) {
            for (let attempt = 0; attempt < 150; attempt++) {
                const names = await fs.readdir(cacheRoot, { recursive: true });
                if (!names.some(name => name.endsWith('.enc.part')) && names.some(name => /Video_[a-f0-9]+\.enc$/.test(name)) === complete) return;
                await new Promise(resolve => setTimeout(resolve, 100));
            }
            throw Error('Encrypted video did not reach expected on-disk state');
        }
        const releaseCanceled = holdNextDownload();
        const landscapeSize = await player.locator('.video-card.with-poster').boundingBox();
        await player.getByRole('button', { name: '播放视频', exact: true }).click();
        await waitForTransfer();
        await checkDownloadLayout(player, landscapeSize, 'download-on-landscape.png');
        await player.getByRole('button', { name: '取消下载', exact: true }).click();
        releaseCanceled();
        await player.getByRole('button', { name: '播放视频', exact: true }).waitFor();
        await waitForCache(false);
        const releaseBackground = holdNextDownload();
        await player.getByRole('button', { name: '播放视频', exact: true }).click();
        await waitForTransfer();
        await page.locator('.conversation-row').filter({ hasText: second.title }).click();
        await page.route('**/api/messages/media/*/poster', route => route.fulfill({ status: 404, body: '' }));
        await page.locator('.conversation-row').filter({ hasText: group.title }).click();
        await waitForTransfer();
        assert(await player.locator('.video-transfer').evaluate(card => {
            const box = card.getBoundingClientRect(), bubble = card.closest('.bubble').getBoundingClientRect();
            return !card.classList.contains('on-poster') && box.bottom <= bubble.bottom + 1 && box.right <= bubble.right + 1;
        }), 'A background download without a poster must have a fully visible progress card');
        await page.unroute('**/api/messages/media/*/poster');
        await player.locator('.video-transfer').screenshot({ path: path.join(work, 'download-dark.png') });
        const mainWindow = await application.browserWindow(page);
        await mainWindow.evaluate(window => window.close());
        assert.equal(await mainWindow.evaluate(window => window.isVisible()), false);
        releaseBackground();
        await waitForCache(true);
        assert.equal(await page.locator('.message-video video[src]').count(), 0, 'A tray download must not autoplay');
        await mainWindow.evaluate(window => { window.show(); window.focus(); });
        console.log('PASS UI: explicit cancel cleans partial bytes; switching chats and closing the real window to tray preserves the download until encrypted commit');
        await player.getByRole('button', { name: '播放视频', exact: true }).click();
        await page.waitForFunction(() => [...document.querySelectorAll('.message-video video')].at(-1).videoWidth > 0);
        assert.match(await player.locator('video').getAttribute('src'), /^im-video:\/\/local\//);
        assert.deepEqual(videoRequests.filter(request => request.method === 'GET'), Array.from({ length: 2 }, () => ({ method: 'GET', range: undefined, status: 200 })));
        await player.getByRole('button', { name: '全屏', exact: true }).click();
        await page.waitForFunction(() => !!document.fullscreenElement);
        assert(await (await application.browserWindow(page)).evaluate(window => window.isFullScreen()));
        assert(await player.evaluate(element => element.clientWidth === innerWidth && element.clientHeight === innerHeight));
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !document.fullscreenElement);
        await page.locator('.conversation-row').filter({ hasText: second.title }).click();
        await page.locator('.conversation-row').filter({ hasText: group.title }).click();
        const replay = page.locator('.message-video:visible').last();
        await replay.getByRole('button', { name: '播放视频', exact: true }).click();
        await page.waitForFunction(() => [...document.querySelectorAll('.message-video video')].some(video => video.videoWidth > 0));
        assert.equal(videoRequests.filter(request => request.method === 'GET').length, 2, 'Reopening a cached video must not download its body again');
        assert(videoRequests.filter(request => request.method === 'HEAD').length >= 2, 'Reuse must verify the media link');
        console.log('PASS UI: desktop downloads once, enters native fullscreen, and cache replay verifies permission without another video download');

        const copyFile = file => application.evaluate(async ({ clipboard, ClipboardItem }, uri) => {
            await clipboard.write([new ClipboardItem({ 'text/uri-list': uri })]);
        }, pathToFileURL(file).href);
        const ordinaryFile = path.join(work, '复制 文件.txt');
        const ordinaryContents = Buffer.from('Explorer 文件粘贴验收');
        await fs.writeFile(ordinaryFile, ordinaryContents);
        await copyFile(ordinaryFile);
        await draft.focus();
        await pasteFromMenu(application, draft);
        const confirmation = page.getByRole('dialog', { name: '发送文件', exact: true });
        await confirmation.getByText(path.basename(ordinaryFile), { exact: true }).waitFor();
        assert.equal(await peerPage.locator('.file-message').count(), 0, 'Pasting a file must not send it');
        await confirmation.locator('.file-drop-send').click();
        await peerPage.locator('.file-message-name').filter({ hasText: path.basename(ordinaryFile) }).waitFor();
        const mobilePeer = await api(null, '/api/auth/login', { username: peerName, password, clientType: 'mobile' });
        mobilePeer.wire = await api(mobilePeer, '/api/messages/session');
        const history = await wire(mobilePeer, '/api/messages/history', 'history', { conversationId: group.id, count: 10 });
        const ordinaryMessage = history.messages.find(item => Number(item.type) === 3);
        const ordinaryDownload = await fetch(new URL(ordinaryMessage.content, base));
        assert.equal(ordinaryDownload.status, 200);
        assert.deepEqual(Buffer.from(await ordinaryDownload.arrayBuffer()), ordinaryContents);
        console.log('PASS UI: native Windows file copy and right-click Paste queue a file, confirm the recipient, and preserve its bytes');
        if (!process.env.IM_TEST_SKIP_LARGE_VIDEO) {
        const sample = Buffer.from(await page.evaluate(async () => {
            const data = new Uint8Array(await window.__qaVideo.arrayBuffer()); let text = ''; for (const byte of data) text += String.fromCharCode(byte); return btoa(text);
        }), 'base64');
        const largeFile = process.env.IM_TEST_LARGE_VIDEO || path.join(work, 'large-video.mp4');
        if (!process.env.IM_TEST_LARGE_VIDEO) {
            const paddingSize = 106 * 1024 * 1024;
            const voidHeader = Buffer.alloc(8); voidHeader.writeUInt32BE(paddingSize + 8, 0); voidHeader.write('free', 4, 'ascii');
            await fs.writeFile(largeFile, Buffer.concat([sample, voidHeader]));
            await fs.truncate(largeFile, sample.length + voidHeader.length + paddingSize);
        }
        await copyFile(largeFile);
        await pasteFromMenu(application, draft); await page.locator('.pending-video-card').waitFor();
        assert.equal(await page.locator('.message-video').count(), 2);
        let interrupted = false;
        await page.route('**/api/messages/upload/chunks/*/1', async route => { if (!interrupted) { interrupted = true; await route.abort('failed'); } else await route.continue(); });
        await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: 8 * 1024 * 1024 });
        await page.locator('.send-btn').click();
        await peerPage.locator('.video-upload-row').waitFor();
        await peerPage.waitForFunction(() => [...document.querySelectorAll('.video-upload-row .transfer-percent')].some(node => parseInt(node.textContent) > 0));
        await page.waitForFunction(() => document.querySelectorAll('.message-video').length === 3, undefined, { timeout: 120000 });
        await peerPage.waitForFunction(() => document.querySelectorAll('.message-video').length === 3, undefined, { timeout: 120000 });
        assert(interrupted, 'Large video must use the real chunk upload path and retry a failed part');
        await page.unroute('**/api/messages/upload/chunks/*/1');
        await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
        const localVideo = page.locator('.message-video:visible').last();
        await localVideo.scrollIntoViewIfNeeded();
        await localVideo.locator('.video-card.with-poster').waitFor();
        const largePreview = await localVideo.locator('.video-card.with-poster').boundingBox();
        const releaseLarge = holdNextDownload(4 * 1024 * 1024);
        await localVideo.getByRole('button', { name: '播放视频', exact: true }).click();
        await waitForTransfer();
        await checkDownloadLayout(localVideo, largePreview, 'download-large-video.png');
        releaseLarge();
        await page.waitForFunction(() => [...document.querySelectorAll('.message-video video')].at(-1).videoWidth > 0);
        const localSeek = await localVideo.locator('video').evaluate(async video => {
            video.pause();
            const target = video.duration * 0.8;
            const seek = new Promise((resolve, reject) => {
                const timeout = setTimeout(() => reject(Error('Local video seek did not complete')), 12000);
                video.addEventListener('seeked', () => { clearTimeout(timeout); resolve(); }, { once: true });
            });
            video.currentTime = target;
            await seek;
            return { src: video.currentSrc, position: video.currentTime, target, width: video.videoWidth, height: video.videoHeight };
        });
        assert.match(localSeek.src, /^im-video:\/\/local\//);
        assert(Math.abs(localSeek.position - localSeek.target) < 0.2);
        console.log('PASS UI: local ' + localSeek.width + 'x' + localSeek.height + ' playback and seek to ' + localSeek.position.toFixed(2) + 's');
        const streamed = peerPage.locator('.message-video').last();
        const beforeWebPlayback = videoRequests.length;
        await streamed.getByRole('button', { name: '播放视频', exact: true }).click();
        await peerPage.waitForFunction(() => {
            const video = [...document.querySelectorAll('.message-video video')].at(-1);
            return video.videoWidth > 0 && Number.isFinite(video.duration);
        });
        const streamInfo = await streamed.locator('video').evaluate(async video => {
            video.pause();
            const target = video.duration * 0.8;
            const sought = new Promise(resolve => video.addEventListener('seeked', resolve, { once: true }));
            video.currentTime = target;
            await sought;
            return { url: video.currentSrc, width: video.videoWidth, height: video.videoHeight, duration: video.duration, position: video.currentTime, target };
        });
        assert(Math.abs(streamInfo.position - streamInfo.target) < 0.2);
        assert(videoRequests.slice(beforeWebPlayback).some(request => request.method === 'GET' && request.status === 206 && request.range),
            'The browser keeps playing by requesting protected byte ranges');
        const url = streamInfo.url;
        const localFile = await fs.open(largeFile, 'r');
        try {
            const size = (await localFile.stat()).size;
            const start = 4 * 1024 * 1024 - 513, end = start + 8191;
            const partial = await fetch(url, { headers: { Range: 'bytes=' + start + '-' + end } });
            assert.equal(partial.status, 206);
            assert.equal(partial.headers.get('content-range'), 'bytes ' + start + '-' + end + '/' + size);
            const expected = Buffer.alloc(end - start + 1);
            assert.equal((await localFile.read(expected, 0, expected.length, start)).bytesRead, expected.length);
            assert.deepEqual(Buffer.from(await partial.arrayBuffer()), expected);
            const invalid = await fetch(url, { headers: { Range: 'bytes=' + size + '-' } });
            assert.equal(invalid.status, 416);
        } finally { await localFile.close(); }
        const response = await fetch(new URL(url, peerPage.url()), { signal: AbortSignal.timeout(30000) }); assert.equal(response.status, 200);
        const remoteHash = createHash('sha256'), localHash = createHash('sha256');
        for await (const chunk of response.body) remoteHash.update(chunk);
        for await (const chunk of require('node:fs').createReadStream(largeFile)) localHash.update(chunk);
        assert.equal(remoteHash.digest('hex'), localHash.digest('hex'));
        console.log('PASS UI: native video clipboard, retried chunk upload, ' + streamInfo.width + 'x' + streamInfo.height +
            ' playback, seek to ' + streamInfo.position.toFixed(2) + 's, and byte-identical partial/full downloads');
        }
        await page.evaluate(() => { const data = new DataTransfer(); data.items.add(new File([window.__qaVideo], 'drag-video.mp4', { type: 'video/mp4' })); document.querySelector('.chat-shell').dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true })); });
        await page.locator('.file-drop-send').click();
        const expectedBeforeRetry = process.env.IM_TEST_SKIP_LARGE_VIDEO ? 3 : 4;
        await peerPage.waitForFunction(count => document.querySelectorAll('.message-video').length === count, expectedBeforeRetry);
        console.log('PASS UI: dropping a video, confirming send and receiving an inline video');
        await draft.focus();
        await page.evaluate(() => {
            const size = 1024 * 1024, header = new Uint8Array(8); new DataView(header.buffer).setUint32(0, size + 8); header.set([102, 114, 101, 101], 4);
            const data = new DataTransfer(); data.items.add(new File([window.__qaVideo, header, new Uint8Array(size)], 'cancel-and-retry.mp4', { type: 'video/mp4' }));
            window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
        });
        await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: 4096 });
        await page.locator('.send-btn').click(); await page.locator('.video-upload-row').getByRole('button', { name: '取消上传' }).click();
        await page.waitForFunction(() => !document.querySelector('.video-upload-row'));
        await peerPage.waitForFunction(() => !document.querySelector('.video-upload-row'));
        assert.equal(await peerPage.locator('.message-video').count(), expectedBeforeRetry);
        assert(await page.locator('.pending-video-card').isVisible(), 'Cancel must preserve the selected file for explicit retry');
        await page.waitForFunction(() => document.querySelector('.send-btn')?.textContent.trim() === '发送');
        await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
        await page.locator('.send-btn').click(); await peerPage.waitForFunction(count => document.querySelectorAll('.message-video').length === count, expectedBeforeRetry + 1);
        await peerPage.locator('.message-video').last().getByRole('button', { name: '播放视频', exact: true }).click();
        await peerPage.waitForFunction(() => { const video = [...document.querySelectorAll('.message-video video')].at(-1); return video.videoWidth > 0 && video.currentTime > 0; });
        console.log('PASS UI: cancellation clears both progress cards without a message; explicit retry creates one decodable video');
        await page.waitForFunction(() => [...document.querySelectorAll('.message-video video, video.message-video')].some(video => video.readyState >= 1));
        const legacyForm = new FormData();
        const portraitPath = path.join(work, 'portrait.mp4');
        execFileSync(process.env.VideoPosters__FfmpegPath || 'ffmpeg',
            ['-nostdin', '-loglevel', 'error', '-i', fixturePath, '-an', '-vf', 'transpose=clock', '-t', '0.5', '-c:v', 'mpeg4', portraitPath],
            { windowsHide: true });
        legacyForm.append('file', new Blob([await fs.readFile(portraitPath)], { type: 'video/mp4' }), 'old-video.mp4');
        const upload = await fetch(base + '/api/messages/upload', { method: 'POST', headers: { Authorization: 'Bearer ' + mobilePeer.token }, body: legacyForm });
        const legacyUpload = await upload.json();
        assert(upload.ok && legacyUpload.success, 'History fixture upload failed: ' + upload.status);
        const legacyAsset = open(mobilePeer, 'upload', legacyUpload.data);
        const legacy = await wire(mobilePeer, '/api/messages', 'send', { conversationId: second.id, messageType: 5, content: legacyAsset.mediaReference });
        const beforeHistory = videoRequests.length;
        await page.evaluate(() => localStorage.setItem('im-appearance', 'light'));
        await page.reload();
        await page.waitForFunction(() => document.documentElement.dataset.imTheme === 'light');
        await page.setViewportSize({ width: 390, height: 800 });
        await page.locator('.conversation-row').filter({ hasText: second.title }).click();
        const historic = page.locator('.message-video .video-card.with-poster img').last();
        await historic.waitFor();
        assert(await historic.evaluate(img => img.naturalHeight > img.naturalWidth && img.clientHeight > img.clientWidth));
        const historicUrl = new URL(await historic.getAttribute('src'), page.url());
        const response = await fetch(historicUrl);
        assert.equal(response.status, 200);
        assert.match(response.headers.get('cache-control'), /no-store/);
        const posterBytes = Buffer.from(await response.arrayBuffer());
        assert(posterBytes.length < 128 * 1024 && posterBytes.subarray(0, 2).equals(Buffer.from([255, 216])));
        const disk = path.join(work, 'media', 'video-posters');
        const stored = await fs.readdir(disk);
        assert(stored.length >= 1);
        for (const file of stored) assert(!(await fs.readFile(path.join(disk, file))).includes(posterBytes.subarray(0, 96)));
        assert.equal(videoRequests.length, beforeHistory);
        assert.equal((await fetch(base + '/api/messages/media/not-a-ticket/poster')).status, 404);
        const portrait = page.locator('.message-video:visible').last();
        const portraitSize = await portrait.locator('.video-card.with-poster').boundingBox();
        const releasePortrait = holdNextDownload();
        await portrait.getByRole('button', { name: '播放视频', exact: true }).click();
        await portrait.getByRole('button', { name: '取消下载', exact: true }).waitFor();
        await checkDownloadLayout(portrait, portraitSize, 'download-on-portrait.png');
        await portrait.getByRole('button', { name: '取消下载', exact: true }).click();
        releasePortrait();
        await portrait.getByRole('button', { name: '播放视频', exact: true }).waitFor();
        await wire(mobilePeer, '/api/messages/recall', 'recall', { messageId: legacy.id });
        assert.equal((await fetch(historicUrl)).status, 404);
        console.log('PASS UI: history with no cover metadata loads only a thumbnail; encrypted storage, invalid tickets and recall verified');
        console.log('PASS: isolated chat media/latest/native preview acceptance; evidence ' + work);
    } catch (error) {
        const page = application?.windows().find(page => page.url().startsWith('http'));
        if (page && !page.isClosed()) {
            await page.screenshot({ path: path.join(work, 'failure.png') }).catch(() => {});
            console.error('Media diagnostics:', JSON.stringify(await page.locator('.message-image').evaluateAll(elements => elements.map(element => ({
                className: element.className, width: element.getBoundingClientRect().width, height: element.getBoundingClientRect().height,
                decoded: element.querySelector('img')?.naturalWidth, error: element.querySelector('.progressive-retry')?.textContent
            }))).catch(() => [])));
        }
        console.error('Evidence: ' + work); throw error;
    } finally {
        if (browser) await browser.close().catch(() => {});
        if (application) await application.evaluate(async ({ clipboard }) => { if (process.__qaClipboard) await clipboard.write(process.__qaClipboard); delete process.__qaClipboard; }).catch(() => {});
        if (application) await application.close().catch(() => {});
        for (const socket of sockets) socket.destroy();
        if (web) await new Promise(resolve => web.close(resolve));
        if (host.exitCode === null) { const ended = new Promise(resolve => host.once('exit', resolve)); host.kill(); await ended; }
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
