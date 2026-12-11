// The only bridge between the web app and the desktop shell: what the
// updater and offline downloads need, and nothing else.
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
  // Offline downloads: files live in the app's data folder.
  downloads: {
    baseUrl: ipcRenderer.sendSync('downloads:base'),
    start: (job) => ipcRenderer.invoke('downloads:start', { id: job.id, url: job.url, fileName: job.fileName }),
    cancel: (id) => ipcRenderer.invoke('downloads:cancel', id),
    remove: (fileName) => ipcRenderer.invoke('downloads:remove', fileName),
    onProgress: (listener) => {
      const handler = (_event, id, received, total) => listener(id, received, total);
      ipcRenderer.on('downloads:progress', handler);
      return () => ipcRenderer.removeListener('downloads:progress', handler);
    },
  },
});
