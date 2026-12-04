const { BrowserWindow, ipcMain, screen, nativeTheme } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const MAX_ROWS = 10;
const ROW_HEIGHT = 56;
const FOOTER_HEIGHT = 40;
const WIDTH = 260;

function cleanText(value, length) {
    return typeof value === 'string' ? Array.from(value.replace(/[\s\0]+/g, ' ').trim()).slice(0, length).join('') : '';
}

function avatarUrl(value, origin) {
    if (typeof value !== 'string' || value.length > 200000) return '';
    if (/^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(value)) return value;
    try {
        const url = new URL(value, origin);
        return !url.username && !url.password && (url.protocol === 'https:' || (url.protocol === 'http:' && url.origin === origin)) ? url.href : '';
    } catch { return ''; }
}

function normalizeItems(values, origin) {
    if (!Array.isArray(values)) return [];
    const result = [], seen = new Set();
    // Keep the same one-row-per-conversation contract as the server list.
    for (const item of values.slice(0, 5000)) {
        if (!item || typeof item.id !== 'string' || !/^[a-z0-9-]{1,80}$/i.test(item.id) || seen.has(item.id) ||
            !Number.isSafeInteger(item.unreadCount) || item.unreadCount <= 0 || (item.isMuted && !item.hasUnreadMention)) continue;
        seen.add(item.id);
        result.push({ id: item.id, kind: 'conversation', title: cleanText(item.title, 80) || '未命名会话',
            unreadCount: Math.min(item.unreadCount, 999999), avatar: avatarUrl(item.avatar, origin),
            members: (Array.isArray(item.avatarMembers) ? item.avatarMembers : []).slice(0, 9).map(person => ({
                name: cleanText(person?.displayName || person?.nickname || person?.username, 20), avatar: avatarUrl(person?.avatar, origin)
            })), group: Number(item.type) === 2 });
    }
    return result;
}

function popupBounds(anchor, area, count) {
    const capacity = Math.max(1, Math.min(MAX_ROWS, Math.floor((area.height - 20 - FOOTER_HEIGHT - 2) / ROW_HEIGHT)));
    const rows = Math.min(count, capacity), width = Math.min(WIDTH, area.width - 16);
    const height = rows * ROW_HEIGHT + FOOTER_HEIGHT + 2;
    const x = Math.round(Math.max(area.x + 8, Math.min(anchor.x + anchor.width / 2 - width / 2, area.x + area.width - width - 8)));
    const below = anchor.y + anchor.height + 6;
    const y = Math.round(Math.max(area.y + 8, Math.min(anchor.y >= area.y + area.height / 2 ? anchor.y - height - 6 : below, area.y + area.height - height - 8)));
    return { bounds: { x, y, width, height }, capacity };
}

function createTrayNotice({ getItems, onOpen, onMore, onDismiss }) {
    let popup, timer, anchor, outsideSince = 0, openedAt = 0;
    const url = pathToFileURL(path.join(__dirname, 'tray-notice.html')).href;
    const trusted = event => popup && event.sender === popup.webContents && event.senderFrame === popup.webContents.mainFrame && event.senderFrame.url === url;
    const hide = () => { clearInterval(timer); timer = null; popup?.hide(); };
    const state = () => {
        const items = getItems();
        const { bounds, capacity } = popupBounds(anchor, screen.getDisplayMatching(anchor).workArea, items.length);
        return { items: items.slice(0, capacity), total: items.length, hasMore: items.length > capacity, dark: nativeTheme.shouldUseDarkColors, bounds };
    };
    function refresh() {
        if (!popup || popup.isDestroyed() || !popup.isVisible()) return;
        if (!getItems().length) { hide(); return; }
        const value = state();
        popup.setBounds(value.bounds);
        popup.webContents.send('tray-notice:update', value);
    }
    async function show(trayBounds) {
        if (!getItems().length) return;
        anchor = trayBounds;
        if (!popup || popup.isDestroyed()) {
            popup = new BrowserWindow({ width: WIDTH, height: 98, show: false, frame: false, transparent: true,
                resizable: false, movable: false, maximizable: false, minimizable: false, fullscreenable: false,
                skipTaskbar: true, alwaysOnTop: true, hasShadow: true, title: '未读消息',
                webPreferences: { preload: path.join(__dirname, 'tray-notice-preload.cjs'), partition: 'tray-notice', nodeIntegration: false, contextIsolation: true, sandbox: true } });
            popup.setMenu(null);
            popup.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
            popup.webContents.on('will-navigate', event => event.preventDefault());
            popup.on('blur', hide);
            popup.on('closed', () => { clearInterval(timer); timer = null; popup = null; });
            await popup.loadFile('tray-notice.html');
        }
        if (!getItems().length) return;
        const value = state();
        popup.setBounds(value.bounds);
        popup.webContents.send('tray-notice:update', value);
        popup.showInactive();
        openedAt = Date.now(); outsideSince = 0;
        clearInterval(timer);
        timer = setInterval(() => {
            if (!popup || popup.isDestroyed() || !popup.isVisible()) { hide(); return; }
            const point = screen.getCursorScreenPoint(), bounds = popup.getBounds();
            const contains = rect => point.x >= rect.x - 4 && point.x <= rect.x + rect.width + 4 && point.y >= rect.y - 8 && point.y <= rect.y + rect.height + 8;
            if (contains(anchor) || contains(bounds)) outsideSince = 0;
            else if (Date.now() - openedAt > 600) {
                outsideSince ||= Date.now();
                if (Date.now() - outsideSince > 350) hide();
            }
        }, 100);
    }
    ipcMain.handle('tray-notice:read', event => trusted(event) && anchor ? state() : null);
    ipcMain.on('tray-notice:action', (event, action, id) => {
        if (!trusted(event)) return;
        if (action === 'open') {
            const item = getItems().find(item => item.id === id);
            if (!item) return;
            hide(); onOpen(item);
        } else if (action === 'more') { hide(); onMore(); }
        else if (action === 'dismiss') { hide(); onDismiss(); }
    });
    nativeTheme.on('updated', refresh);
    return { show, hide, refresh, getWindow: () => popup, destroy() {
        hide(); popup?.destroy(); nativeTheme.removeListener('updated', refresh);
        ipcMain.removeHandler('tray-notice:read'); ipcMain.removeAllListeners('tray-notice:action');
    } };
}

module.exports = { createTrayNotice, normalizeItems, popupBounds, MAX_ROWS };
