const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('imDesktop', {
    notifyIncomingMessage: (sender, preview) => ipcRenderer.send('chat:attention', sender, preview),
    setUnreadSummary: (count, sender, preview) => ipcRenderer.send('chat:unread', count, sender, preview),
    setAppearance: (mode) => ipcRenderer.send('chat:appearance', mode),
    canReadMessages: () => ipcRenderer.invoke('chat:can-read'),
    onWindowFocused: (callback) => {
        const listener = () => callback();
        ipcRenderer.on('chat:focused', listener);
        return () => ipcRenderer.removeListener('chat:focused', listener);
    }
});
