const { BrowserWindow, ipcMain, app, nativeTheme } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

function createUpdateWindow({ getUpdater, getMainWindow, onStart }) {
    const root = app.isPackaged ? path.join(process.resourcesPath, 'update-window') : __dirname;
    const file = path.join(root, 'update-window.html'), url = pathToFileURL(file).href;
    const receipt = path.join(app.getPath('userData'), 'installed-release.json');
    let window, opening, displayState, showingRelease = false, releaseAcknowledged = false;
    const trusted = event => window && !window.isDestroyed() && event.sender === window.webContents &&
        event.senderFrame === window.webContents.mainFrame && event.senderFrame.url === url;
    async function acknowledgeRelease() { showingRelease = false; releaseAcknowledged = true; await fs.rm(receipt, { force: true }); }
    ipcMain.handle('update-window:state', event => trusted(event) ? displayState : null);
    ipcMain.handle('update-window:action', async (event, action) => {
        if (!trusted(event)) throw Error('无效请求');
        const manager = getUpdater();
        if (action === 'download') { void manager.download(); return; }
        if (action === 'cancel') return manager.cancel();
        if (action === 'install') return manager.install();
        if (action === 'check') { void manager.check({ manual: true }); return; }
        if (action === 'notes' && showingRelease) { displayState = { ...displayState, status: 'release-notes' }; update(displayState, true); return; }
        if (action === 'start' || action === 'close') {
            if (showingRelease) await acknowledgeRelease();
            window?.close(); if (action === 'start') onStart();
        }
    });
    function update(state, force = false) {
        if (showingRelease && !force) return;
        displayState = { ...state };
        if (window && !window.isDestroyed()) window.webContents.send('update-window:state', displayState);
    }
    async function show(state) {
        update(state, showingRelease);
        if (opening) { await opening; return; }
        if (window && !window.isDestroyed()) { window.show(); window.focus(); return; }
        opening = (async () => {
            const parent = getMainWindow();
            window = new BrowserWindow({ width: 550, height: 410, resizable: false, maximizable: false, show: false,
                title: '新版本', autoHideMenuBar: true, backgroundColor: '#f7f7f7',
                ...(parent && !parent.isDestroyed() ? { parent } : {}),
                ...(process.platform === 'win32' ? { titleBarStyle: 'hidden', titleBarOverlay: { color:'#f7f7f7',symbolColor:'#777',height:32 } } : {}),
                webPreferences: { preload:path.join(root,'update-window-preload.cjs'),partition:'im-update-window',nodeIntegration:false,contextIsolation:true,sandbox:true } });
            const created = window; created.setMenu(null);
            created.webContents.setWindowOpenHandler(() => ({ action:'deny' }));
            created.webContents.on('will-navigate', event => event.preventDefault());
            created.on('closed', () => { if (window === created) { window = null; if (showingRelease) acknowledgeRelease().catch(()=>{}); } });
            try { await created.loadFile(file); }
            catch { created.destroy(); throw Error('更新窗口无法打开，请稍后重试'); }
            if (!created.isDestroyed()) { created.show(); created.focus(); }
        })();
        try { await opening; } finally { opening = null; }
    }
    return { show, update, getWindow: () => window,
        async recordRelease(state) {
            await fs.writeFile(receipt, JSON.stringify({ version:state.version,notes:state.notes }), { mode:0o600 });
        },
        async showInstalledRelease() {
            if (releaseAcknowledged || showingRelease) return;
            let value;
            try { value = JSON.parse(await fs.readFile(receipt,'utf8')); }
            catch {
                if (!process.argv.includes('--updated')) return;
                const notes = require('./package.json').desktopReleaseNotes;
                value = { version:app.getVersion(),notes:Array.isArray(notes) ? notes.map(note => String(note)).join('\n') : '' };
            }
            if (value.version !== app.getVersion() || typeof value.notes !== 'string' || value.notes.length > 8000) return;
            showingRelease = true;
            await show({ status:'installed',version:app.getVersion(),notes:value.notes });
        },
        close: () => window?.destroy()
    };
}
module.exports = { createUpdateWindow };
