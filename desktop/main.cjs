const { app, BrowserWindow, Menu, Tray, nativeImage, ipcMain, shell, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { normalizeServerUrl, isSameOrigin } = require('./server-url.cjs');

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
        backgroundColor: '#f5f5f5',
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
        title: 'IM', backgroundColor: '#ededed', icon: path.join(__dirname, 'assets/icon.ico'),
        webPreferences: { preload: path.join(__dirname, 'chat-preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true, spellcheck: false }
    });
    window.setMenu(null);
    hideOnClose(window);
    window.on('focus', stopAttention);
    const contents = window.webContents;
    contents.setWindowOpenHandler(({ url }) => {
        // Only web links may leave the isolated IM window. Never launch custom protocols.
        if (/^https:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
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
    if (!target || target.isDestroyed()) { showConnection(); return; }
    if (target.isMinimized()) target.restore();
    target.show();
    target.focus();
}

function createTray() {
    tray = new Tray(iconPath);
    tray.setToolTip('IM');
    const menu = Menu.buildFromTemplate([
        { label: '打开 IM', click: () => restoreWindow() },
        { label: '连接服务器…', click: () => showConnection() },
        { label: '重新加载', click: () => { if (activeOrigin) connect(activeOrigin); } },
        { label: '关于 IM', click: () => dialog.showMessageBox({ type: 'info', title: '关于 IM', message: `IM ${app.getVersion()}` }) },
        { type: 'separator' },
        { label: '退出 IM', click: () => app.quit() }
    ]);
    trayMenu = menu;
    tray.setContextMenu(menu);
    tray.on('click', () => restoreWindow());
    tray.on('double-click', () => restoreWindow());
    return menu;
}

function stopAttention() {
    clearInterval(attentionTimer);
    attentionTimer = null;
    if (window && !window.isDestroyed()) window.flashFrame(false);
    if (tray && !tray.isDestroyed()) tray.setImage(iconPath);
}

function requestAttention() {
    if (!window || window.isDestroyed() || window.isFocused()) return;
    window.flashFrame(true);
    if (attentionTimer || !tray || tray.isDestroyed()) return;
    let visible = true;
    attentionTimer = setInterval(() => {
        if (!tray || tray.isDestroyed()) { stopAttention(); return; }
        visible = !visible;
        tray.setImage(visible ? iconPath : nativeImage.createEmpty());
    }, 600);
}

async function connect(value) {
    if (connecting) return { error: '正在连接，请稍候' };
    let origin;
    try { origin = normalizeServerUrl(value, !app.isPackaged, readConfiguration().allowInsecureHttp === true); } catch (error) { return { error: error.message }; }
    connecting = true;
    try {
        // Changing sites closes the old page before any new origin is trusted.
        if (window && activeOrigin !== origin) { window.destroy(); window = null; }
        activeOrigin = origin;
        createChatWindow();
        await window.loadURL(`${origin}/`);
        fs.mkdirSync(path.dirname(configPath()), { recursive: true });
        fs.writeFileSync(configPath(), JSON.stringify({ serverUrl: origin }));
        window.show();
        window.focus();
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

if (!app.requestSingleInstanceLock()) app.quit();
else {
    app.setAppUserModelId('com.imapp.desktop');
    app.on('second-instance', () => {
        restoreWindow();
    });
    app.on('before-quit', () => { quitting = true; });
    app.on('will-quit', () => { stopAttention(); tray?.destroy(); tray = null; });
    app.on('activate', () => restoreWindow());
    app.whenReady().then(async () => {
        Menu.setApplicationMenu(null);
        createTray();
        ipcMain.on('chat:attention', event => {
            if (window && event.sender === window.webContents && event.senderFrame === window.webContents.mainFrame &&
                isSameOrigin(event.senderFrame.url, activeOrigin)) requestAttention();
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
    });
    // Window replacement while switching servers must not terminate the application.
    app.on('window-all-closed', quitIfFinished);
}

// Main-process controls are never exposed to either renderer.
module.exports.getTray = () => tray;
module.exports.getTrayMenu = () => trayMenu;
module.exports.isRequestingAttention = () => !!attentionTimer;
