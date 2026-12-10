const { BrowserWindow, ipcMain, dialog, net, app, nativeTheme } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

function normalizeImageSelection(value, origin) {
    if (!Array.isArray(value?.urls) || value.urls.length > 100) throw Error('图片列表无效');
    const urls = [];
    for (const item of value.urls) {
        if (typeof item !== 'string' || item.length > 16000) throw Error('图片地址无效');
        const url = new URL(item, origin);
        if (url.origin !== origin || !['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.hash ||
            !/^\/api\/(messages|moments)\/media\/[^/]+$/.test(url.pathname)) throw Error('图片地址无效');
        if (!urls.includes(url.href)) urls.push(url.href);
    }
    if (!urls.length) throw Error('没有可预览的图片');
    const current = typeof value.current === 'number' ? value.urls[value.current] : value.current;
    return { urls, index: Math.max(0, urls.indexOf(current ? new URL(current, origin).href : '')) };
}

function createImageViewer({ getOrigin }) {
    let window, selection, saving = false, opening;
    const resourceRoot = app.isPackaged ? path.join(process.resourcesPath, 'image-viewer') : __dirname;
    const viewerFile = path.join(resourceRoot, 'image-viewer.html');
    const viewerUrl = pathToFileURL(viewerFile).href;
    const trusted = event => window && !window.isDestroyed() && event.sender === window.webContents &&
        event.senderFrame === window.webContents.mainFrame && event.senderFrame.url === viewerUrl;
    const state = () => ({ ...selection, dark: nativeTheme.shouldUseDarkColors });
    const close = () => { if (window && !window.isDestroyed()) window.close(); };
    ipcMain.handle('image-viewer:state', event => trusted(event) ? state() : null);
    ipcMain.on('image-viewer:close', event => { if (trusted(event)) close(); });
    ipcMain.handle('image-viewer:save', async (event, index) => {
        if (!trusted(event) || saving || !Number.isInteger(index) || !selection?.urls[index]) return { error: '图片暂不可保存' };
        saving = true;
        try {
            const url = selection.urls[index];
            normalizeImageSelection({ urls: [url] }, getOrigin());
            const response = await net.fetch(url, { redirect: 'error', signal: AbortSignal.timeout(30000) });
            if (!response.ok) throw Error('图片下载失败，请重新打开原消息');
            const extension = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }[response.headers.get('content-type')?.split(';')[0]];
            if (!extension || Number(response.headers.get('content-length')) > 32 * 1024 * 1024) throw Error('图片格式或大小不支持');
            const content = Buffer.from(await response.arrayBuffer());
            if (content.length > 32 * 1024 * 1024) throw Error('图片太大');
            if (!window || window.isDestroyed()) return { canceled: true };
            const result = await dialog.showSaveDialog(window, {
                title: '图片另存为', defaultPath: path.join(app.getPath('pictures'), `IM-image-${Date.now()}.${extension}`),
                filters: [{ name: '图片', extensions: [extension] }]
            });
            if (result.canceled || !result.filePath) return { canceled: true };
            await fs.writeFile(result.filePath, content);
            return { saved: true };
        } catch (error) { return { error: error.message || '保存失败，请重试' }; }
        finally { saving = false; }
    });
    return {
        close,
        getWindow: () => window,
        async open(value) {
            selection = normalizeImageSelection(value, getOrigin());
            if (opening) {
                await opening;
                if (window && !window.isDestroyed()) window.webContents.send('image-viewer:selection', state());
                return;
            }
            if (window && !window.isDestroyed()) {
                window.webContents.send('image-viewer:selection', state());
                if (window.isMinimized()) window.restore();
                window.show(); window.focus(); return;
            }
            opening = (async () => {
                for (let attempt = 0; attempt < 2; attempt++) {
                    window = new BrowserWindow({
                        width: 1000, height: 780, minWidth: 480, minHeight: 360, title: '图片预览', show: false, autoHideMenuBar: true,
                        icon: path.join(__dirname, 'assets/icon.ico'), backgroundColor: nativeTheme.shouldUseDarkColors ? '#1e1e1f' : '#f5f5f5',
                        webPreferences: { preload: path.join(resourceRoot, 'image-viewer-preload.cjs'), partition: 'im-image-viewer', nodeIntegration: false, contextIsolation: true, sandbox: true }
                    });
                    const created = window;
                    let viewportTimer;
                    const updateViewport = () => {
                        clearTimeout(viewportTimer);
                        if (created.isDestroyed()) return;
                        created.webContents.send('image-viewer:viewport');
                        // Windows finishes its native maximize/snap animation later.
                        viewportTimer = setTimeout(() => {
                            if (!created.isDestroyed()) created.webContents.send('image-viewer:viewport');
                        }, 180);
                    };
                    for (const event of ['resize', 'maximize', 'unmaximize', 'restore', 'show', 'focus']) created.on(event, updateViewport);
                    created.on('closed', () => clearTimeout(viewportTimer));
                    created.setMenu(null);
                    created.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
                    created.webContents.on('will-navigate', event => event.preventDefault());
                    created.on('closed', () => { if (window === created) { window = null; if (!opening) selection = null; } });
                    try { await created.loadFile(viewerFile); }
                    catch (error) {
                        if (!created.isDestroyed()) created.destroy();
                        if (attempt === 0 && (error.code === 'ERR_FAILED' || error.errno === -2)) continue;
                        throw Error('图片预览窗口未能打开，请重试');
                    }
                    if (!created.isDestroyed()) { created.show(); created.focus(); }
                    return;
                }
            })();
            try { await opening; } finally { opening = null; if (!window) selection = null; }
        }
    };
}

module.exports = { normalizeImageSelection, createImageViewer };
