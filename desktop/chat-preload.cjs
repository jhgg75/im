const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('imDesktop', {
    notifyIncomingMessage: () => ipcRenderer.send('chat:attention')
});
