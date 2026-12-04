const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('imConnectionStatus', {
    read: () => ipcRenderer.invoke('connection:read'),
    retry: () => ipcRenderer.invoke('connection:retry')
});
