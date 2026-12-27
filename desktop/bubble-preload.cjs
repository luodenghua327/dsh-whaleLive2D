const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('receiveBubble', fn => {
  ipcRenderer.on('pet:bubble', (_event, packet) => fn(packet));
});
