// Bridge for the overlay windows (laptop CAD + handheld radio): state in, move/resize/hide out.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('gsOverlay', {
  onState: (cb) => ipcRenderer.on('ov:state', (_e, s) => cb(s)),     // radio state from the CAD
  onMode: (cb) => ipcRenderer.on('ov:mode', (_e, m) => cb(m)),       // { edit, opacity, scale, hash }
  resize: (w, h) => ipcRenderer.send('ov:resize', { w: Math.round(w), h: Math.round(h) }),
  resizeStart: () => ipcRenderer.send('ov:resize-start'),
  resizeEnd: () => ipcRenderer.send('ov:resize-end'),
  hide: () => ipcRenderer.send('ov:hide'),
  done: () => ipcRenderer.send('ov:done'),
  saveHash: (hash) => ipcRenderer.send('ov:hash', String(hash || '').slice(0, 80)),
  ready: () => ipcRenderer.send('ov:ready'),
});
