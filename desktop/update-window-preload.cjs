const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('imUpdateWindow',{
    state:()=>ipcRenderer.invoke('update-window:state'),
    action:action=>ipcRenderer.invoke('update-window:action',action),
    onState:callback=>{const listener=(_event,state)=>callback(state);ipcRenderer.on('update-window:state',listener);return()=>ipcRenderer.removeListener('update-window:state',listener);}
});
