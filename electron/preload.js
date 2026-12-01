const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mirraDesktop', {
  isDesktopApp: true,
  getCaptureSources: () => ipcRenderer.invoke('mirra:get-capture-sources'),
  selectCaptureSource: (payload) => ipcRenderer.invoke('mirra:select-capture-source', payload)
});
