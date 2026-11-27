const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('imDesktop', {
    notifyIncomingMessage: (sender) => ipcRenderer.send('chat:attention', sender),
    setUnreadSummary: (count, sender) => ipcRenderer.send('chat:unread', count, sender),
    setAppearance: (mode) => ipcRenderer.send('chat:appearance', mode),
    canReadMessages: () => ipcRenderer.invoke('chat:can-read'),
    onWindowFocused: (callback) => {
        const listener = () => callback();
        ipcRenderer.on('chat:focused', listener);
        return () => ipcRenderer.removeListener('chat:focused', listener);
    }
});
