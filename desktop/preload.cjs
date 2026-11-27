const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('manager', Object.freeze({
  run: (action, data) => ipcRenderer.invoke('manager:run', action, data),
  watch: (callback) => {
    const receive = (_event, value) => callback(value);
    ipcRenderer.on('manager:state', receive);
    return () => ipcRenderer.removeListener('manager:state', receive);
  },
  navigate: (callback) => {
    const receive = (_event, value) => callback(value);
    ipcRenderer.on('manager:navigate', receive);
    return () => ipcRenderer.removeListener('manager:navigate', receive);
  },
}));
