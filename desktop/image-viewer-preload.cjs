const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('imImageViewer', {
    state: () => ipcRenderer.invoke('image-viewer:state'),
    save: index => ipcRenderer.invoke('image-viewer:save', index),
    close: () => ipcRenderer.send('image-viewer:close'),
    onSelection: callback => {
        const listener = (_event, state) => callback(state);
        ipcRenderer.on('image-viewer:selection', listener);
        return () => ipcRenderer.removeListener('image-viewer:selection', listener);
    }
});
