// Preload of the command palette window (the global key). It can only ask the main process for the rows, run one, close itself and resize.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('palette', {
  theme: () => ipcRenderer.invoke('pal:theme'),
  search: (q) => ipcRenderer.invoke('pal:search', String(q || '').slice(0, 200)),
  run: (i, typed) => ipcRenderer.invoke('pal:run', Number(i) || 0, String(typed || '').slice(0, 200)),
  close: () => ipcRenderer.send('pal:close'),
  resize: (h) => ipcRenderer.send('pal:resize', Number(h) || 0),
  onShow: (cb) => ipcRenderer.on('pal:show', () => cb()),
});
