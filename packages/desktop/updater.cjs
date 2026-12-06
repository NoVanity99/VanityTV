// Downloads an installer from the project's GitHub releases and starts it.
// Checking for a new version happens in the web app (shared with Android).
const { app, ipcMain, net, shell } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');

// Installers are only ever taken from here.
const RELEASES = 'https://github.com/NoVanity99/VanityTV/releases/download/';

function installerName(url) {
  if (typeof url !== 'string' || !url.startsWith(RELEASES)) return null;
  const name = path.basename(new URL(url).pathname);
  return /^VanityTV-[\w.-]+\.(exe|dmg)$/.test(name) ? name : null;
}

async function download(url, file, onProgress) {
  const response = await net.fetch(url);
  if (!response.ok || !response.body) throw new Error(`Download failed (${response.status})`);
  const total = Number(response.headers.get('content-length')) || 0;
  let received = 0;
  const source = Readable.fromWeb(response.body);
  source.on('data', (chunk) => {
    received += chunk.length;
    if (total > 0) onProgress(Math.min(1, received / total));
  });
  const partial = `${file}.part`;
  await pipeline(source, fs.createWriteStream(partial));
  if (total > 0 && received !== total) throw new Error('Download was cut short');
  fs.renameSync(partial, file);
}

let running = false;

function installUpdaterHandlers() {
  ipcMain.handle('update:install', async (event, url) => {
    const name = installerName(url);
    if (!name) throw new Error('Not a VanityTV release download');
    if (running) throw new Error('An update is already downloading');
    running = true;
    try {
      const isWindows = process.platform === 'win32';
      const file = path.join(app.getPath(isWindows ? 'temp' : 'downloads'), name);
      let last = 0;
      await download(url, file, (fraction) => {
        // A few updates a second is plenty for a progress bar.
        const now = Date.now();
        if (fraction < 1 && now - last < 250) return;
        last = now;
        if (!event.sender.isDestroyed()) event.sender.send('update:progress', fraction);
      });

      if (isWindows) {
        // The installer replaces the app and starts it again.
        spawn(file, [], { detached: true, stdio: 'ignore' }).unref();
        setTimeout(() => app.quit(), 1500);
        return 'installing';
      }
      // macOS: open the disk image; the user drags the app into Applications.
      const failure = await shell.openPath(file);
      if (failure) shell.showItemInFolder(file);
      return 'opened';
    } finally {
      running = false;
    }
  });
}

module.exports = { installUpdaterHandlers, installerName };
