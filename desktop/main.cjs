const { app, BrowserWindow, Menu, Tray, nativeImage, nativeTheme, ipcMain, shell, dialog, net, safeStorage, screen, clipboard, ClipboardItem, protocol } = require('electron');
const { createFileClipboard, writeChatImage } = require('./file-clipboard.cjs');
const fileClipboard = createFileClipboard(clipboard);
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { configuredServer, isSameOrigin } = require('./server-url.cjs');
const { configureSessionPermissions } = require('./session-permissions.cjs');
const { createTrayNotice, normalizeItems } = require('./tray-notice.cjs');
const { createDesktopUpdater } = require('./updates.cjs');
const { createImageViewer } = require('./image-viewer.cjs');
const { createDesktopChatCache } = require('./local-chat-cache.cjs');
const { scheme: videoScheme } = require('./video-playback.cjs');
const { createCacheStorage } = require('./cache-storage.cjs');
const { createUpdateWindow } = require('./update-window.cjs');
const { createUpdatePresenter } = require('./update-presenter.cjs');
const { scheme: oauthScheme, createOAuthReturn } = require('./oauth-return.cjs');
const { desktopAppId = 'com.imapp.desktop', desktopProxyMode, productName = 'IM' } = require('./package.json');

if (desktopProxyMode === 'direct') app.commandLine.appendSwitch('no-proxy-server');
protocol.registerSchemesAsPrivileged([{ scheme: videoScheme, privileges: { standard: true, secure: true, stream: true } }]);
const hasWindowMaterial = process.platform === 'win32' && Number(os.release().split('.')[2]) >= 22621;

let window;
let connectionWindow;
let activeOrigin = '';
let connecting = false;
let connectionError = '';
let sessionConfigured = false;
let tray;
let trayMenu;
let quitting = false;
let attentionTimer;
let attentionSummaryTimer;
let attentionPendingUntil = 0;
let trayHovered = false;
let trayIcon;
let blankTrayIcon;
let unreadCount = 0;
let unreadSender = '';
let unreadPreview = '';
let unreadItems = [];
let pendingFriendCount = 0;
let trayNotice;
let trayActionRevision = 0;
let pendingTrayAction;
let desktopUpdater;
let updateWindow;
let imageViewer;
let oauthReturn;
let pendingOAuthLaunch;
let localChatCache;
let trayActionTimer;
let activeAppearance;
const iconPath = path.join(__dirname, 'assets/icon.ico');
const connectionUrl = pathToFileURL(path.join(__dirname, 'connection.html')).href;
function readConfiguration() {
    let packaged = {};
    try { packaged = JSON.parse(fs.readFileSync(path.join(__dirname, 'build-config.json'), 'utf8')); } catch { /* Missing configuration is shown without offering a server editor. */ }
    return packaged;
}

function serverConfiguration() {
    return configuredServer(readConfiguration(), app.isPackaged ? undefined : process.env);
}

function showConnection(error = '') {
    connectionError = error;
    if (connectionWindow && !connectionWindow.isDestroyed()) { restoreWindow(connectionWindow); return; }
    connectionWindow = new BrowserWindow({
        width: 520, height: 410, resizable: false, title: 'IM', autoHideMenuBar: true, icon: path.join(__dirname, 'assets/icon.ico'),
        backgroundColor: nativeTheme.shouldUseDarkColors ? '#1e1e1f' : '#f5f5f5',
        webPreferences: { preload: path.join(__dirname, 'preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true }
    });
    connectionWindow.setMenu(null);
    hideOnClose(connectionWindow);
    connectionWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    connectionWindow.webContents.on('will-navigate', event => event.preventDefault());
    connectionWindow.on('closed', () => { connectionWindow = null; quitIfFinished(); });
    connectionWindow.loadFile('connection.html');
}

function pasteChatClipboard(contents, url) {
    const isTarget = () => !contents.isDestroyed() && window?.webContents === contents && window.isFocused() &&
        contents.focusedFrame === contents.mainFrame && contents.getURL() === url && isSameOrigin(url, activeOrigin);
    if (!isTarget()) return;
    void fileClipboard.read().catch(() => null).then(selection => {
        if (!isTarget()) {
            selection?.files?.forEach(file => fileClipboard.release(file.id));
            return;
        }
        if (selection) contents.send('chat:paste-files', selection);
        else contents.paste();
    });
}

function createChatWindow() {
    if (window && !window.isDestroyed()) return;
    activeAppearance = undefined;
    window = new BrowserWindow({
        width: 1180, height: 800, minWidth: 960, minHeight: 640, show: false,
        title: '', backgroundColor: hasWindowMaterial ? '#00000000' : nativeTheme.shouldUseDarkColors ? '#1e1e1f' : '#ededed', icon: path.join(__dirname, 'assets/icon.ico'),
        ...(hasWindowMaterial ? { backgroundMaterial: 'mica' } : {}),
        ...(process.platform === 'win32' ? { titleBarStyle: 'hidden', titleBarOverlay: {
            color: hasWindowMaterial ? '#00000000' : nativeTheme.shouldUseDarkColors ? '#252526' : '#dcdde3', symbolColor: nativeTheme.shouldUseDarkColors ? '#ddd' : '#333', height: 30
        } } : {}),
        webPreferences: { preload: path.join(__dirname, 'chat-preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true, spellcheck: false,
            autoplayPolicy: 'no-user-gesture-required', additionalArguments: hasWindowMaterial ? ['--im-window-material'] : [] }
    });
    window.setMenu(null);
    hideOnClose(window);
    window.on('focus', () => {
        trayNotice?.hide();
        stopAttention();
        window.webContents.send('chat:focused');
    });
    const contents = window.webContents;
    contents.on('before-input-event', (event, input) => {
        const paste = input.type === 'keyDown' && !input.isAutoRepeat &&
            ((input.control && !input.alt && input.key.toLowerCase() === 'v') || (input.shift && input.key === 'Insert'));
        if (!paste || !window?.isFocused() || contents.focusedFrame !== contents.mainFrame || !isSameOrigin(contents.getURL(), activeOrigin)) return;
        event.preventDefault();
        pasteChatClipboard(contents, contents.getURL());
    });
    contents.on('page-title-updated', event => { event.preventDefault(); BrowserWindow.fromWebContents(contents)?.setTitle(''); });
    contents.setWindowOpenHandler(({ url }) => {
        // Only web links may leave the isolated IM window. Never launch custom protocols.
        let oauthTrial = false;
        try {
            const target = new URL(url);
            oauthTrial = isSameOrigin(url, activeOrigin) && target.protocol === 'http:' && !target.username && !target.password &&
                /^\/api\/auth\/(github|gitee)\/authorize$/.test(target.pathname) && /^[\w-]{43}$/.test(target.searchParams.get('ticket') || '');
        } catch { /* Non-web popup requests remain denied. */ }
        let webLink = false;
        try { const target = new URL(url); webLink = ['http:', 'https:'].includes(target.protocol) && !!target.hostname && !target.username && !target.password && !/[\u0000-\u0020]/.test(url); } catch { /* Invalid links remain inside neither the app nor the browser. */ }
        if (webLink || oauthTrial) shell.openExternal(url).catch(() => {});
        return { action: 'deny' };
    });
    for (const eventName of ['will-navigate', 'will-redirect', 'will-frame-navigate']) {
        contents.on(eventName, event => {
            if (!isSameOrigin(event.url, activeOrigin)) event.preventDefault();
        });
    }
    contents.on('render-process-gone', () => showConnection('页面已停止响应，请重新连接'));
    if (!sessionConfigured) {
        configureSessionPermissions({ session: contents.session, dialog,
            getWindow: () => window, getOrigin: () => activeOrigin, development: !app.isPackaged });
        contents.session.protocol.handle(videoScheme, request => localChatCache.serveVideo(request));
        contents.session.on('will-download', (event, item, requester) => {
            if (requester !== window?.webContents) { event.preventDefault(); return; }
            item.setSaveDialogOptions({ title: '保存聊天文件' });
        });
        sessionConfigured = true;
    }
    window.on('closed', () => { window = null; quitIfFinished(); });
}

function quitIfFinished() {
    if (!tray && !connecting && !window && !connectionWindow) app.quit();
}

function hideOnClose(target) {
    target.on('close', event => {
        if (!quitting && tray && !tray.isDestroyed()) {
            event.preventDefault();
            target.hide();
        }
    });
}

function restoreWindow(target = connectionWindow || window) {
    trayNotice?.hide();
    if (!target || target.isDestroyed()) { showConnection(); return; }
    if (target.isMinimized()) target.restore();
    target.show();
    target.focus();
}

function createTray() {
    const image = nativeImage.createFromPath(iconPath);
    // Keep the decoded image alive: installers can replace app.asar while the old process is closing.
    trayIcon = image;
    const smallIcon = image.resize({ width: 24 });
    const bitmap = Buffer.alloc(smallIcon.toBitmap().length);
    blankTrayIcon = nativeImage.createFromBitmap(bitmap, smallIcon.getSize());
    tray = new Tray(image);
    tray.setToolTip(productName);
    const menu = Menu.buildFromTemplate([
        { label: `打开 ${productName}`, click: () => restoreWindow() },
        { label: '重新加载', click: () => connect() },
        { label: `检查更新（${app.getVersion()}）`, id: 'check-updates', click: () => { restoreWindow(); void desktopUpdater?.check({ manual: true }); } },
        { label: `关于 ${productName}`, click: () => dialog.showMessageBox({ type: 'info', title: `关于 ${productName}`, message: `${productName} ${app.getVersion()}` }) },
        { type: 'separator' },
        { label: `退出 ${productName}`, click: () => app.quit() }
    ]);
    trayMenu = menu;
    tray.setContextMenu(menu);
    tray.on('click', () => restoreWindow());
    tray.on('double-click', () => restoreWindow());
    tray.on('mouse-enter', () => {
        trayHovered = true;
        if (attentionTimer && !tray.isDestroyed()) tray.setImage(trayIcon);
        trayNotice?.show(tray.getBounds()).catch(error => console.error('无法显示未读消息窗口', error));
    });
    tray.on('mouse-leave', () => { trayHovered = false; });
    return menu;
}

function tooltipLine(value, maxLength) {
    if (typeof value !== 'string') return '';
    const line = value.slice(0, 512).replace(/[\s\0]+/g, ' ').trim();
    return line.length <= maxLength ? line : line.slice(0, maxLength - 1).replace(/[\uD800-\uDBFF]$/, '') + '…';
}

function setUnreadMessage(sender, preview) {
    unreadSender = tooltipLine(sender, 26);
    unreadPreview = tooltipLine(preview, 49);
}

function updateTrayTooltip() {
    const count = unreadCount > 0 ? `${productName} · ${unreadCount} 条未读` : productName;
    const sender = unreadSender ? `最近发送者 ${unreadSender}` : '';
    // Native tooltips otherwise cover the clickable unread window.
    tray?.setToolTip(noticeItems().length ? '' : [count, sender, unreadPreview].filter(Boolean).join('\n'));
}

function noticeItems() {
    return pendingFriendCount > 0
        ? [{ id: 'new-friends', kind: 'friends', title: '新的朋友', unreadCount: pendingFriendCount }, ...unreadItems]
        : unreadItems;
}

function refreshTrayNotice() {
    trayNotice?.refresh();
    if (trayHovered && noticeItems().length && !trayNotice?.getWindow()?.isVisible()) {
        trayNotice?.show(tray.getBounds()).catch(error => console.error('无法显示未读消息窗口', error));
    }
}

function setUnreadSummary(count, sender, preview, items) {
    if (!Number.isSafeInteger(count) || count < 0) return;
    unreadCount = count;
    setUnreadMessage(count ? sender : '', count ? preview : '');
    unreadItems = normalizeItems(items, activeOrigin);
    updateTrayTooltip();
    refreshTrayNotice();
    stopAttentionIfRead();
}

function stopAttentionIfRead() {
    clearTimeout(attentionSummaryTimer);
    if (unreadCount || pendingFriendCount) { attentionPendingUntil = 0; return; }
    // A realtime alert can arrive before its conversation appears in the next
    // unread summary. An older zero-count refresh must not cancel that alert.
    const remaining = attentionPendingUntil - Date.now();
    if (attentionTimer && remaining > 0) { attentionSummaryTimer = setTimeout(stopAttentionIfRead, remaining); return; }
    stopAttention();
}

function stopAttention() {
    clearTimeout(attentionSummaryTimer);
    attentionPendingUntil = 0;
    clearInterval(attentionTimer);
    attentionTimer = null;
    if (window && !window.isDestroyed()) window.flashFrame(false);
    if (tray && !tray.isDestroyed()) tray.setImage(trayIcon);
}

function requestAttention(sender, preview) {
    if (!window || window.isDestroyed() || (window.isVisible() && window.isFocused())) return;
    attentionPendingUntil = Date.now() + 10000;
    if (sender || preview) setUnreadMessage(sender, preview);
    updateTrayTooltip();
    window.flashFrame(true);
    if (attentionTimer || !tray || tray.isDestroyed()) return;
    let visible = true;
    attentionTimer = setInterval(() => {
        if (!tray || tray.isDestroyed()) { stopAttention(); return; }
        if (trayHovered) {
            const point = screen.getCursorScreenPoint(), bounds = tray.getBounds();
            trayHovered = point.x >= bounds.x && point.x < bounds.x + bounds.width && point.y >= bounds.y && point.y < bounds.y + bounds.height;
            if (trayHovered) { visible = true; return; }
        }
        visible = !visible;
        tray.setImage(visible ? trayIcon : blankTrayIcon);
    }, 600);
}

async function connect() {
    localChatCache?.reset();
    if (connecting) return { error: '正在连接，请稍候' };
    let origin;
    try { origin = serverConfiguration().serverUrl; }
    catch (error) { showConnection(error.message); return { error: error.message }; }
    connecting = true;
    try {
        // A new build may migrate the service origin; it is never selected by the renderer.
        if (window && activeOrigin !== origin) {
            imageViewer?.close();
            stopAttention();
            pendingFriendCount = 0;
            setUnreadSummary(0);
            window.destroy();
            window = null;
        }
        activeOrigin = origin;
        createChatWindow();
        // Older deployments allowed the entry document to remain fresh in Chromium's disk cache.
        // Fetch a fresh entry on each connection; hashed assets and login storage remain reusable.
        const entryUrl = new URL('/', origin);
        entryUrl.searchParams.set('desktop', app.getVersion());
        entryUrl.searchParams.set('launch', String(Date.now()));
        await window.loadURL(entryUrl.href);
        window.show();
        window.focus();
        desktopUpdater?.schedule();
        updateWindow?.showInstalledRelease().catch(error => console.error('无法显示更新说明', error.message));
        connectionWindow?.destroy();
        return { ok: true };
    } catch {
        if (window && !window.isVisible()) { window.destroy(); window = null; }
        const error = '暂时无法连接 IM，请检查网络后重试';
        showConnection(error);
        return { error };
    } finally { connecting = false; }
}

function trustedConnectionSender(event) {
    return connectionWindow && event.sender === connectionWindow.webContents &&
        event.senderFrame === connectionWindow.webContents.mainFrame && event.senderFrame.url === connectionUrl;
}

function trustedChatSender(event) {
    return window && event.sender === window.webContents && event.senderFrame === window.webContents.mainFrame &&
        isSameOrigin(event.senderFrame.url, activeOrigin);
}

async function handleOAuthLaunch(value) {
    if (!oauthReturn || !activeOrigin) { pendingOAuthLaunch = value; return; }
    const action = await oauthReturn.accept(value);
    if (!action) return;
    restoreWindow();
    window?.webContents.send('chat:oauth-return', action);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
    app.setAppUserModelId(desktopAppId);
    app.on('second-instance', (_event, argv) => {
        const link = argv.find(value => /^imapp:/i.test(value));
        if (link) handleOAuthLaunch(link).catch(() => {});
        else restoreWindow();
    });
    app.on('open-url', (event, value) => { event.preventDefault(); handleOAuthLaunch(value).catch(() => {}); });
    app.on('before-quit', () => { quitting = true; });
    app.on('will-quit', () => { clearTimeout(trayActionTimer); updateWindow?.close(); trayNotice?.destroy(); stopAttention(); tray?.destroy(); tray = null; });
    app.on('activate', () => restoreWindow());
    app.whenReady().then(async () => {
        // Isolated review profiles must never replace the user's installed protocol handler.
        if (app.isPackaged && !process.argv.some(value => value.startsWith('--user-data-dir'))) app.setAsDefaultProtocolClient(oauthScheme);
        oauthReturn = createOAuthReturn({ file: path.join(app.getPath('userData'), 'pending-oauth.dat'), safeStorage, getOrigin: () => activeOrigin });
        const cacheStorage = createCacheStorage({ defaultRoot: path.join(app.getPath('userData'), 'chat-cache'), settingsFile: path.join(app.getPath('userData'), 'cache-settings.json') });
        await cacheStorage.ready;
        localChatCache = createDesktopChatCache({ root: path.join(app.getPath('userData'), 'chat-cache'), safeStorage,
            fetch: (...args) => net.fetch(...args), getOrigin: () => activeOrigin, nativeImage, storage: cacheStorage });
        Menu.setApplicationMenu(null);
        createTray();
        imageViewer = createImageViewer({ getOrigin: () => activeOrigin });
        const { autoUpdater } = require('electron-updater');
        updateWindow = createUpdatePresenter({ ipcMain, getWindow: () => window, getUpdater: () => desktopUpdater, trusted: trustedChatSender,
            fallback: createUpdateWindow({ getUpdater: () => desktopUpdater, getMainWindow: () => window, onStart: () => restoreWindow() }) });
        desktopUpdater = createDesktopUpdater({ app, dialog, net, updater: autoUpdater,
            ui: updateWindow,
            getOrigin: () => activeOrigin, getPublicKey: () => readConfiguration().updatePublicKey || '', getWindow: () => window,
            beforeInstall: () => stopAttention(),
            onState: state => {
                if (window && !window.isDestroyed()) window.webContents.send('chat:update-state', state);
                const item = trayMenu?.getMenuItemById('check-updates');
                if (item) {
                    item.label = state.status === 'downloading' ? `正在下载更新 ${state.percent || 0}%` : state.status === 'downloaded' ? '重启并更新…' : `检查更新（${app.getVersion()}）`;
                    item.enabled = !['checking', 'downloading', 'installing'].includes(state.status);
                    tray?.setContextMenu(trayMenu);
                }
            }
        });
        const sendTrayAction = action => {
            if (!window || window.isDestroyed()) return;
            const ticket = ++trayActionRevision;
            pendingTrayAction = ticket;
            // Navigate before focusing so the previous active chat cannot become read accidentally.
            window.webContents.send('chat:tray-action', { ...action, ticket });
            clearTimeout(trayActionTimer);
            trayActionTimer = setTimeout(() => {
                if (pendingTrayAction === ticket) { pendingTrayAction = null; restoreWindow(window); }
            }, 10000);
        };
        trayNotice = createTrayNotice({ getItems: noticeItems,
            onOpen: item => sendTrayAction({ kind: item.kind, id: item.id }),
            onMore: () => sendTrayAction({ kind: 'list' }), onDismiss: stopAttention });
        ipcMain.on('chat:attention', (event, sender, preview) => {
            if (trustedChatSender(event)) requestAttention(sender, preview);
        });
        ipcMain.on('chat:unread', (event, count, sender, preview, items) => {
            if (trustedChatSender(event)) setUnreadSummary(count, sender, preview, items);
        });
        ipcMain.on('chat:friends', (event, count) => {
            if (!trustedChatSender(event) || !Number.isSafeInteger(count) || count < 0) return;
            pendingFriendCount = Math.min(count, 999999);
            updateTrayTooltip(); refreshTrayNotice();
            stopAttentionIfRead();
        });
        ipcMain.on('chat:tray-ready', (event, ticket) => {
            if (!trustedChatSender(event) || ticket !== pendingTrayAction) return;
            pendingTrayAction = null; clearTimeout(trayActionTimer); restoreWindow(window);
        });
        ipcMain.on('chat:appearance', (event, mode) => {
            if (!trustedChatSender(event) || !['light', 'dark', 'wecom'].includes(mode) || activeAppearance === mode) return;
            activeAppearance = mode;
            const dark = mode === 'dark';
            nativeTheme.themeSource = dark ? 'dark' : 'light';
            window.setBackgroundColor(hasWindowMaterial ? '#00000000' : dark ? '#1e1e1f' : mode === 'wecom' ? '#f5f7fa' : '#ededed');
            if (process.platform === 'win32') window.setTitleBarOverlay({ color: hasWindowMaterial ? '#00000000' : dark ? '#252526' : mode === 'wecom' ? '#f5f7fa' : '#dcdde3', symbolColor: dark ? '#ddd' : '#333', height: 30 });
            connectionWindow?.setBackgroundColor(dark ? '#1e1e1f' : '#f5f5f5');
        });
        ipcMain.on('chat:composer-paste-menu', (event, language, x, y) => {
            if (!trustedChatSender(event) || !window.isFocused() || !Number.isFinite(x) || !Number.isFinite(y)) return;
            const contents = event.sender;
            const url = contents.getURL();
            const label = language === 'en' ? 'Paste' : language === 'zh-Hant' ? '貼上' : '粘贴';
            const menu = Menu.buildFromTemplate([{ label, click: () => pasteChatClipboard(contents, url) }]);
            const zoom = contents.getZoomFactor();
            menu.popup({ window, frame: event.senderFrame, x: Math.round(x * zoom), y: Math.round(y * zoom) });
        });
        ipcMain.handle('chat:can-read', (event) => !!trustedChatSender(event) && window.isVisible() && window.isFocused());
        ipcMain.handle('chat:copied-file-part', (event, id, start, end) => {
            if (!trustedChatSender(event)) throw Error('无效的文件请求');
            return fileClipboard.part(id, start, end);
        });
        ipcMain.on('chat:release-copied-file', (event, id) => { if (trustedChatSender(event)) fileClipboard.release(id); });
        ipcMain.handle('chat:copy-image', (event, png, dataUrl) => {
            if (!trustedChatSender(event) || !window.isFocused() || event.sender.focusedFrame !== event.sender.mainFrame) throw Error('复制失败，请重试');
            return writeChatImage(clipboard, ClipboardItem, png, dataUrl);
        });
        ipcMain.handle('chat:copy-video-reference', async (event, value) => {
            if (!trustedChatSender(event) || !window.isFocused() || !value ||
                typeof value.reference !== 'string' || !/^media1\.[\w-]{1,2048}$/.test(value.reference) ||
                typeof value.userId !== 'string' || !/^[a-f0-9-]{36}$/i.test(value.userId)) throw Error('无法复制视频');
            const data = { origin: new URL(event.sender.getURL()).origin, reference: value.reference, userId: value.userId,
                duration: Math.max(0, Math.min(86400, Number(value.duration) || 0)) };
            const html = '<span data-im-video="' + encodeURIComponent(JSON.stringify(data)) + '">[视频]</span>';
            if (ClipboardItem) await clipboard.write([new ClipboardItem({ 'text/plain': '[视频]', 'text/html': html })]);
            else clipboard.write({ text: '[视频]', html });
        });
        ipcMain.handle('chat:oauth-register', (event, flow) => {
            if (!trustedChatSender(event)) throw Error('无效授权请求');
            return oauthReturn.register(flow);
        });
        ipcMain.handle('chat:oauth-pending', event => {
            if (!trustedChatSender(event)) throw Error('无效授权请求');
            return oauthReturn.pending();
        });
        ipcMain.handle('chat:oauth-clear', async (event, flow) => {
            if (!trustedChatSender(event)) throw Error('无效授权请求');
            await oauthReturn.clear(flow);
            if (flow?.completed === true) restoreWindow();
        });
        ipcMain.handle('chat:update-state', event => {
            if (!trustedChatSender(event)) throw new Error('无效请求');
            return desktopUpdater?.state();
        });
        ipcMain.handle('chat:preview-images', async (event, value) => {
            if (!trustedChatSender(event)) throw new Error('无效请求');
            await imageViewer.open(value);
            return { opened: true };
        });
        const cacheHandler = (name, action) => ipcMain.handle('chat:cache-' + name, (event, ...args) => {
            if (!trustedChatSender(event)) throw new Error('无效缓存请求');
            return action(...args);
        });
        cacheHandler('open', token => localChatCache.open(token));
        cacheHandler('reset', () => localChatCache.reset());
        cacheHandler('get-page', (handle, query) => localChatCache.getPage(handle, query));
        cacheHandler('put-page', (handle, query, page, revision) => localChatCache.putPage(handle, query, page, revision));
        cacheHandler('invalidate', (handle, id) => localChatCache.invalidate(handle, id));
        cacheHandler('image', (handle, image) => localChatCache.image(handle, image));
        cacheHandler('clear', handle => localChatCache.clear(handle));
        cacheHandler('stats', handle => localChatCache.stats(handle));
        cacheHandler('file', (handle, descriptor) => localChatCache.file(handle, descriptor));
        ipcMain.handle('chat:cache-video', (event, handle, id, descriptor) => {
            if (!trustedChatSender(event)) throw Error('无效的视频请求');
            return localChatCache.video(handle, id, descriptor, (percent, received, total) => {
                if (trustedChatSender(event)) event.sender.send('chat:video-download-progress', id, percent, received, total);
            });
        });
        cacheHandler('cancel-video', (id, keepForPlayback) => localChatCache.cancelVideo(id, keepForPlayback));
        cacheHandler('storage', handle => localChatCache.storage(handle));
        cacheHandler('configure-storage', (handle, value) => localChatCache.configureStorage(handle, value));
        let directoryPickerOpen = false;
        cacheHandler('choose-directory', async handle => {
            if (directoryPickerOpen) throw Error('请选择目录或取消当前窗口');
            directoryPickerOpen = true;
            try {
                const settings = await localChatCache.storage(handle);
                const choice = await dialog.showOpenDialog(window, { title: '更改缓存存储位置', defaultPath: settings.directory, properties: ['openDirectory', 'createDirectory'] });
                if (choice.canceled || !choice.filePaths.length) return { canceled: true };
                return await localChatCache.moveStorage(handle, choice.filePaths[0]);
            } finally { directoryPickerOpen = false; }
        });
        cacheHandler('open-directory', async handle => {
            const settings = await localChatCache.storage(handle);
            await fs.promises.mkdir(settings.directory, { recursive: true });
            const error = await shell.openPath(settings.directory); if (error) throw Error('无法打开缓存目录');
        });
        cacheHandler('save-file', async (handle, descriptor) => {
            await localChatCache.storage(handle);
            const fileName = typeof descriptor?.fileName === 'string' ? path.basename(descriptor.fileName).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 180) : '';
            if (!fileName || fileName === '.' || fileName === '..') throw Error('文件名称无效');
            const choice = await dialog.showSaveDialog(window, { title: '保存聊天文件', defaultPath: fileName });
            if (choice.canceled || !choice.filePath) return { canceled: true };
            const result = await localChatCache.file(handle, { ...descriptor, automatic: false });
            await fs.promises.writeFile(choice.filePath, result.bytes);
            return { saved: true, cacheHit: result.cacheHit };
        });
        ipcMain.on('chat:close-image-viewer', event => { if (trustedChatSender(event)) imageViewer?.close(); });
        ipcMain.handle('chat:check-updates', event => {
            if (!trustedChatSender(event)) throw new Error('无效请求');
            restoreWindow();
            return desktopUpdater?.check({ manual: true });
        });
        ipcMain.handle('connection:read', event => {
            if (!trustedConnectionSender(event)) throw new Error('无效请求');
            let canRetry = true;
            try { serverConfiguration(); } catch { canRetry = false; }
            return { canRetry, error: connectionError };
        });
        ipcMain.handle('connection:retry', event => {
            if (!trustedConnectionSender(event)) throw new Error('无效请求');
            return connect();
        });
        await connect();
        const launch = pendingOAuthLaunch || process.argv.find(value => /^imapp:/i.test(value));
        pendingOAuthLaunch = null;
        if (launch) await handleOAuthLaunch(launch);
    });
    // A connection retry replacing a window must not terminate the application.
    app.on('window-all-closed', quitIfFinished);
}

// Main-process controls are never exposed to either renderer.
module.exports.getTray = () => tray;
module.exports.getTrayMenu = () => trayMenu;
module.exports.isRequestingAttention = () => !!attentionTimer;
module.exports.getNoticeWindow = () => trayNotice?.getWindow();
module.exports.getImageViewerWindow = () => imageViewer?.getWindow();
module.exports.getUpdater = () => desktopUpdater;
module.exports.getUpdateWindow = () => updateWindow;
