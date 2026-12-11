// Saves videos for offline viewing into the app's own data folder and tells
// the web app where they are. What to download is decided by the web app.
const { app, ipcMain, net } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { pathToFileURL } = require('node:url');

const folder = () => path.join(app.getPath('userData'), 'downloads');

// File names come from the page; keep them inside the downloads folder.
function filePath(fileName) {
  if (typeof fileName !== 'string' || !/^[\w-]+\.[a-z0-9]{2,6}$/i.test(fileName)) throw new Error('Bad file name');
  return path.join(folder(), fileName);
}

const active = new Map();

function installDownloadHandlers() {
  fs.mkdirSync(folder(), { recursive: true });

  ipcMain.on('downloads:base', (event) => {
    event.returnValue = pathToFileURL(folder()).href + '/';
  });

  ipcMain.handle('downloads:start', async (event, job) => {
    const file = filePath(job.fileName);
    if (typeof job.url !== 'string' || !/^https?:\/\//i.test(job.url)) throw new Error('Bad download address');
    if (active.has(job.id)) throw new Error('Already downloading');
    const controller = new AbortController();
    active.set(job.id, controller);
    const partial = `${file}.part`;
    try {
      const response = await net.fetch(job.url, { signal: controller.signal });
      if (!response.ok || !response.body) throw new Error(`The server answered ${response.status}.`);
      const total = Number(response.headers.get('content-length')) || 0;
      let received = 0;
      let last = 0;
      const source = Readable.fromWeb(response.body);
      source.on('data', (chunk) => {
        received += chunk.length;
        const now = Date.now();
        if (now - last < 500) return;
        last = now;
        if (!event.sender.isDestroyed()) event.sender.send('downloads:progress', job.id, received, total || null);
      });
      await pipeline(source, fs.createWriteStream(partial), { signal: controller.signal });
      if (total > 0 && received !== total) throw new Error('The download was cut short.');
      if (received === 0) throw new Error('The server sent an empty file.');
      fs.renameSync(partial, file);
      return received;
    } catch (error) {
      fs.rmSync(partial, { force: true });
      if (controller.signal.aborted) throw new Error('Cancelled');
      if (error && error.code === 'ENOSPC') throw new Error('This device is out of storage space.');
      throw error;
    } finally {
      active.delete(job.id);
    }
  });

  ipcMain.handle('downloads:cancel', (_event, id) => {
    const controller = active.get(id);
    if (controller) controller.abort();
  });

  ipcMain.handle('downloads:remove', (_event, fileName) => {
    const file = filePath(fileName);
    fs.rmSync(file, { force: true });
    fs.rmSync(`${file}.part`, { force: true });
  });
}

module.exports = { installDownloadHandlers };
