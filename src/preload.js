// Exposes a tiny, safe bridge to the CAD page: global push-to-talk events in, binding + radio state out,
// and the streamer overlay controls (laptop CAD + handheld radio).
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('gsDesktop', {
  isDesktop: true,
  onPTT: (cb) => ipcRenderer.on('gs:ptt', (_e, state) => cb(state)),
  setBinding: (code) => ipcRenderer.send('gs:binding', String(code || '')),
  radioState: (state) => ipcRenderer.send('gs:radio', state),
  info: () => ipcRenderer.invoke('gs:info'),
  overlays: {
    get: () => ipcRenderer.invoke('gs:ov:get'),
    set: (patch) => ipcRenderer.send('gs:ov:set', patch),
    onState: (cb) => ipcRenderer.on('gs:overlays', (_e, s) => cb(s)),
  },
});
