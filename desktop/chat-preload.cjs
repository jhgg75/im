const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('imDesktop', {
    notifyIncomingMessage: (sender, preview) => ipcRenderer.send('chat:attention', sender, preview),
    setUnreadSummary: (count, sender, preview, items) => ipcRenderer.send('chat:unread', count, sender, preview, items),
    setPendingFriends: count => ipcRenderer.send('chat:friends', count),
    setAppearance: (mode) => ipcRenderer.send('chat:appearance', mode),
    canReadMessages: () => ipcRenderer.invoke('chat:can-read'),
    getUpdateState: () => ipcRenderer.invoke('chat:update-state'),
    checkForUpdates: () => ipcRenderer.invoke('chat:check-updates'),
    previewImages: selection => ipcRenderer.invoke('chat:preview-images', selection),
    closeImageViewer: () => ipcRenderer.send('chat:close-image-viewer'),
    onUpdateState: callback => {
        const listener = (_event, state) => callback(state);
        ipcRenderer.on('chat:update-state', listener);
        return () => ipcRenderer.removeListener('chat:update-state', listener);
    },
    onWindowFocused: (callback) => {
        const listener = () => callback();
        ipcRenderer.on('chat:focused', listener);
        return () => ipcRenderer.removeListener('chat:focused', listener);
    },
    onTrayAction: callback => {
        const listener = (_event, action) => Promise.resolve().then(() => callback(action))
            .finally(() => ipcRenderer.send('chat:tray-ready', action.ticket)).catch(error => console.error('打开未读消息失败', error));
        ipcRenderer.on('chat:tray-action', listener);
        return () => ipcRenderer.removeListener('chat:tray-action', listener);
    }
});
