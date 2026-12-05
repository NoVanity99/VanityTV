// The only bridge between the web app and the desktop shell: what the
// updater needs, and nothing else.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vanityDesktop', {
  platform: process.platform,
  arch: process.arch,
  installUpdate: (url) => ipcRenderer.invoke('update:install', url),
  onUpdateProgress: (listener) => {
    const handler = (_event, fraction) => listener(fraction);
    ipcRenderer.on('update:progress', handler);
    return () => ipcRenderer.removeListener('update:progress', handler);
  },
});
