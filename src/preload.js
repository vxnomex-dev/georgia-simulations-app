// Exposes a tiny, safe bridge to the CAD page: global push-to-talk events in, binding + radio state out.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('gsDesktop', {
  isDesktop: true,
  onPTT: (cb) => ipcRenderer.on('gs:ptt', (_e, state) => cb(state)),
  setBinding: (code) => ipcRenderer.send('gs:binding', String(code || '')),
  radioState: (state) => ipcRenderer.send('gs:radio', state),
  info: () => ipcRenderer.invoke('gs:info'),
});
