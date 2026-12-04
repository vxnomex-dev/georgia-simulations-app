// Bridge for the notification window (top-right toasts for texts, calls and Peach while you play)
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('gsNotify', {
  onAdd: (cb) => ipcRenderer.on('nt:add', (_e, n) => cb(n)),
  open: () => ipcRenderer.send('nt:open'),
  hover: (on) => ipcRenderer.send('nt:hover', !!on),
  empty: () => ipcRenderer.send('nt:empty'),
});
