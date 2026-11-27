const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('imConnection', {
    read: () => ipcRenderer.invoke('connection:read'),
    open: value => ipcRenderer.invoke('connection:open', value)
});
