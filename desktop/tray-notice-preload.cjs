const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('imTrayNotice', {
    read: () => ipcRenderer.invoke('tray-notice:read'),
    open: id => ipcRenderer.send('tray-notice:action', 'open', id),
    more: () => ipcRenderer.send('tray-notice:action', 'more'),
    dismiss: () => ipcRenderer.send('tray-notice:action', 'dismiss'),
    onUpdate: callback => ipcRenderer.on('tray-notice:update', (_event, state) => callback(state))
});
