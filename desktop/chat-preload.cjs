const { contextBridge, ipcRenderer } = require('electron');

document.addEventListener('contextmenu', event => {
    const editor = event.target.closest?.('.chat-composer-editor, textarea.composer-input');
    if (!event.isTrusted || event.defaultPrevented || !editor ||
        !(editor.isContentEditable || (editor instanceof HTMLTextAreaElement && !editor.disabled && !editor.readOnly))) return;
    event.preventDefault();
    editor.focus({ preventScroll: true });
    ipcRenderer.send('chat:composer-paste-menu', document.documentElement.lang, event.clientX, event.clientY);
});

contextBridge.exposeInMainWorld('imDesktop', {
    hasTitleBarOverlay: process.platform === 'win32',
    hasWindowMaterial: process.argv.includes('--im-window-material'),
    notifyIncomingMessage: (sender, preview) => ipcRenderer.send('chat:attention', sender, preview),
    setUnreadSummary: (count, sender, preview, items) => ipcRenderer.send('chat:unread', count, sender, preview, items),
    setPendingFriends: count => ipcRenderer.send('chat:friends', count),
    setAppearance: (mode) => ipcRenderer.send('chat:appearance', mode),
    canReadMessages: () => ipcRenderer.invoke('chat:can-read'),
    getUpdateState: () => ipcRenderer.invoke('chat:update-state'),
    checkForUpdates: () => ipcRenderer.invoke('chat:check-updates'),
    updateUI: {
        ready: () => ipcRenderer.invoke('chat:update-ui-ready'),
        acknowledge: ticket => ipcRenderer.send('chat:update-ui-shown', ticket),
        action: action => ipcRenderer.invoke('chat:update-ui-action', action),
        onShow: callback => {
            const listener = (_event, request) => callback(request);
            ipcRenderer.on('chat:show-update', listener);
            return () => ipcRenderer.removeListener('chat:show-update', listener);
        }
    },
    oauthReturn: {
        register: flow => ipcRenderer.invoke('chat:oauth-register', flow),
        pending: () => ipcRenderer.invoke('chat:oauth-pending'),
        clear: flow => ipcRenderer.invoke('chat:oauth-clear', flow),
        onWake: callback => {
            const listener = (_event, value) => callback(value);
            ipcRenderer.on('chat:oauth-return', listener);
            return () => ipcRenderer.removeListener('chat:oauth-return', listener);
        }
    },
    previewImages: selection => ipcRenderer.invoke('chat:preview-images', selection),
    closeImageViewer: () => ipcRenderer.send('chat:close-image-viewer'),
    copyChatImage: (png, dataUrl) => ipcRenderer.invoke('chat:copy-image', png, dataUrl),
    copyVideoReference: value => ipcRenderer.invoke('chat:copy-video-reference', value),
    copiedFilePart: (id, start, end) => ipcRenderer.invoke('chat:copied-file-part', id, start, end),
    releaseCopiedFile: id => ipcRenderer.send('chat:release-copied-file', id),
    onPasteFiles: callback => {
        const listener = (_event, value) => callback(value);
        ipcRenderer.on('chat:paste-files', listener);
        return () => ipcRenderer.removeListener('chat:paste-files', listener);
    },
    chatCache: {
        open: token => ipcRenderer.invoke('chat:cache-open', token),
        reset: () => ipcRenderer.invoke('chat:cache-reset'),
        getPage: (handle, query) => ipcRenderer.invoke('chat:cache-get-page', handle, query),
        putPage: (handle, query, page, revision) => ipcRenderer.invoke('chat:cache-put-page', handle, query, page, revision),
        invalidate: (handle, id) => ipcRenderer.invoke('chat:cache-invalidate', handle, id),
        image: (handle, image) => ipcRenderer.invoke('chat:cache-image', handle, image),
        clear: handle => ipcRenderer.invoke('chat:cache-clear', handle),
        stats: handle => ipcRenderer.invoke('chat:cache-stats', handle),
        file: (handle, descriptor) => ipcRenderer.invoke('chat:cache-file', handle, descriptor),
        video: (handle, id, descriptor) => ipcRenderer.invoke('chat:cache-video', handle, id, descriptor),
        cancelVideo: (id, keepForPlayback = false) => ipcRenderer.invoke('chat:cache-cancel-video', id, keepForPlayback),
        onVideoProgress: (id, callback) => {
            const listener = (_event, requestId, percent, received, total) => { if (id === requestId) callback(percent, received, total); };
            ipcRenderer.on('chat:video-download-progress', listener);
            return () => ipcRenderer.removeListener('chat:video-download-progress', listener);
        },
        storage: handle => ipcRenderer.invoke('chat:cache-storage', handle),
        configureStorage: (handle, value) => ipcRenderer.invoke('chat:cache-configure-storage', handle, value),
        chooseDirectory: handle => ipcRenderer.invoke('chat:cache-choose-directory', handle),
        openDirectory: handle => ipcRenderer.invoke('chat:cache-open-directory', handle),
        saveFile: (handle, descriptor) => ipcRenderer.invoke('chat:cache-save-file', handle, descriptor)
    },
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
