const { app, BrowserWindow, Menu, Tray, nativeImage, nativeTheme, ipcMain, shell, dialog, net, safeStorage, screen } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { normalizeServerUrl, isSameOrigin } = require('./server-url.cjs');
const { createTrayNotice, normalizeItems } = require('./tray-notice.cjs');
const { createDesktopUpdater } = require('./updates.cjs');
const { createImageViewer } = require('./image-viewer.cjs');
const { createDesktopChatCache } = require('./local-chat-cache.cjs');
const { createUpdateWindow } = require('./update-window.cjs');
const { scheme: oauthScheme, createOAuthReturn } = require('./oauth-return.cjs');
const { desktopAppId = 'com.imapp.desktop', desktopProxyMode, productName = 'IM' } = require('./package.json');

if (desktopProxyMode === 'direct') app.commandLine.appendSwitch('no-proxy-server');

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
const iconPath = path.join(__dirname, 'assets/icon.ico');
const connectionUrl = pathToFileURL(path.join(__dirname, 'connection.html')).href;
const configPath = () => path.join(app.getPath('userData'), 'connection.json');

function readConfiguration() {
    let packaged = {};
    if (app.isPackaged) {
        try { packaged = JSON.parse(fs.readFileSync(path.join(__dirname, 'build-config.json'), 'utf8')); } catch { /* Unconfigured build. */ }
    }
    try {
        return { ...packaged, serverUrl: JSON.parse(fs.readFileSync(configPath(), 'utf8')).serverUrl || packaged.serverUrl };
    } catch { return packaged; }
}

function showConnection(error = '') {
    connectionError = error;
    if (connectionWindow && !connectionWindow.isDestroyed()) { restoreWindow(connectionWindow); return; }
    connectionWindow = new BrowserWindow({
        width: 520, height: 530, resizable: false, title: '连接 IM', autoHideMenuBar: true, icon: path.join(__dirname, 'assets/icon.ico'),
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

function createChatWindow() {
    if (window && !window.isDestroyed()) return;
    window = new BrowserWindow({
        width: 1180, height: 800, minWidth: 960, minHeight: 640, show: false,
        title: '', backgroundColor: nativeTheme.shouldUseDarkColors ? '#1e1e1f' : '#ededed', icon: path.join(__dirname, 'assets/icon.ico'),
        ...(process.platform === 'win32' ? { titleBarStyle: 'hidden', titleBarOverlay: {
            color: nativeTheme.shouldUseDarkColors ? '#252526' : '#e0e0e0', symbolColor: nativeTheme.shouldUseDarkColors ? '#ddd' : '#333', height: 30
        } } : {}),
        webPreferences: { preload: path.join(__dirname, 'chat-preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true, spellcheck: false }
    });
    window.setMenu(null);
    hideOnClose(window);
    window.on('focus', () => {
        trayNotice?.hide();
        stopAttention();
        window.webContents.send('chat:focused');
    });
    const contents = window.webContents;
    contents.on('page-title-updated', event => { event.preventDefault(); BrowserWindow.fromWebContents(contents)?.setTitle(''); });
    contents.setWindowOpenHandler(({ url }) => {
        // Only web links may leave the isolated IM window. Never launch custom protocols.
        let oauthTrial = false;
        try {
            const target = new URL(url);
            oauthTrial = isSameOrigin(url, activeOrigin) && target.protocol === 'http:' && !target.username && !target.password &&
                /^\/api\/auth\/(github|gitee)\/authorize$/.test(target.pathname) && /^[\w-]{43}$/.test(target.searchParams.get('ticket') || '');
        } catch { /* Non-web popup requests remain denied. */ }
        if (/^https:\/\//i.test(url) || oauthTrial) shell.openExternal(url).catch(() => {});
        return { action: 'deny' };
    });
    for (const eventName of ['will-navigate', 'will-redirect', 'will-frame-navigate']) {
        contents.on(eventName, event => {
            if (!isSameOrigin(event.url, activeOrigin)) event.preventDefault();
        });
    }
    contents.on('render-process-gone', () => showConnection('页面已停止响应，请重新连接'));
    if (!sessionConfigured) {
        contents.session.setPermissionRequestHandler((requester, permission, callback, details) => {
            callback(requester === window?.webContents && permission === 'notifications' && isSameOrigin(details.requestingUrl, activeOrigin));
        });
        contents.session.setPermissionCheckHandler((requester, permission, origin) =>
            requester === window?.webContents && permission === 'notifications' && isSameOrigin(origin, activeOrigin));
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
    const smallIcon = image.resize({ width: 24 });
    const bitmap = Buffer.alloc(smallIcon.toBitmap().length);
    blankTrayIcon = nativeImage.createFromBitmap(bitmap, smallIcon.getSize());
    tray = new Tray(image);
    tray.setToolTip(productName);
    const menu = Menu.buildFromTemplate([
        { label: `打开 ${productName}`, click: () => restoreWindow() },
        { label: '连接服务器…', click: () => showConnection() },
        { label: '重新加载', click: () => { if (activeOrigin) connect(activeOrigin); } },
        { label: `检查更新（${app.getVersion()}）`, id: 'check-updates', click: () => desktopUpdater?.check({ manual: true }) },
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
        if (attentionTimer) tray.setImage(iconPath);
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
    if (tray && !tray.isDestroyed()) tray.setImage(iconPath);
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
        tray.setImage(visible ? iconPath : blankTrayIcon);
    }, 600);
}

async function connect(value) {
    localChatCache?.reset();
    if (connecting) return { error: '正在连接，请稍候' };
    let origin;
    try { origin = normalizeServerUrl(value, !app.isPackaged, readConfiguration().allowInsecureHttp === true); } catch (error) { return { error: error.message }; }
    connecting = true;
    try {
        // Changing sites closes the old page before any new origin is trusted.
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
        fs.mkdirSync(path.dirname(configPath()), { recursive: true });
        fs.writeFileSync(configPath(), JSON.stringify({ serverUrl: origin }));
        window.show();
        window.focus();
        desktopUpdater?.schedule();
        updateWindow?.showInstalledRelease().catch(error => console.error('无法显示更新说明', error.message));
        connectionWindow?.destroy();
        return { ok: true };
    } catch {
        if (window && !window.isVisible()) { window.destroy(); window = null; }
        const error = '连接失败，请检查服务器地址、网络和 HTTPS 证书后重试';
        showConnection(error);
        return { error };
    } finally { connecting = false; }
}

function trustedConnectionSender(event) {
    return connectionWindow && event.sender === connectionWindow.webContents && event.senderFrame?.url === connectionUrl;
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
        localChatCache = createDesktopChatCache({ root: path.join(app.getPath('userData'), 'chat-cache'), safeStorage,
            fetch: (...args) => net.fetch(...args), getOrigin: () => activeOrigin, nativeImage });
        Menu.setApplicationMenu(null);
        createTray();
        imageViewer = createImageViewer({ getOrigin: () => activeOrigin });
        const { autoUpdater } = require('electron-updater');
        updateWindow = createUpdateWindow({ getUpdater: () => desktopUpdater, getMainWindow: () => window, onStart: () => restoreWindow() });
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
            if (trustedChatSender(event) && (mode === 'light' || mode === 'dark') && nativeTheme.themeSource !== mode) {
                nativeTheme.themeSource = mode;
                window.setBackgroundColor(mode === 'dark' ? '#1e1e1f' : '#ededed');
                if (process.platform === 'win32') window.setTitleBarOverlay({ color: mode === 'dark' ? '#252526' : '#e0e0e0', symbolColor: mode === 'dark' ? '#ddd' : '#333', height: 30 });
                connectionWindow?.setBackgroundColor(mode === 'dark' ? '#1e1e1f' : '#f5f5f5');
            }
        });
        ipcMain.handle('chat:can-read', (event) => !!trustedChatSender(event) && window.isVisible() && window.isFocused());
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
        ipcMain.on('chat:close-image-viewer', event => { if (trustedChatSender(event)) imageViewer?.close(); });
        ipcMain.handle('chat:check-updates', event => {
            if (!trustedChatSender(event)) throw new Error('无效请求');
            return desktopUpdater?.check({ manual: true });
        });
        ipcMain.handle('connection:read', event => {
            if (!trustedConnectionSender(event)) throw new Error('无效请求');
            const config = readConfiguration();
            return { serverUrl: config.serverUrl || '', allowInsecureHttp: config.allowInsecureHttp === true, error: connectionError };
        });
        ipcMain.handle('connection:open', (event, value) => {
            if (!trustedConnectionSender(event)) throw new Error('无效请求');
            return connect(value);
        });
        const config = readConfiguration();
        if (config.serverUrl) await connect(config.serverUrl);
        else showConnection();
        const launch = pendingOAuthLaunch || process.argv.find(value => /^imapp:/i.test(value));
        pendingOAuthLaunch = null;
        if (launch) await handleOAuthLaunch(launch);
    });
    // Window replacement while switching servers must not terminate the application.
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
