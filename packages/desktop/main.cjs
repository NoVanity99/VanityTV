// Desktop shell: a window that shows the built web app. All Jellyfin logic
// lives in the web app; this file only owns the window.
const { app, BrowserWindow, Menu, shell } = require('electron');
const path = require('node:path');
const { installDownloadHandlers } = require('./downloads.cjs');
const { installUpdaterHandlers } = require('./updater.cjs');

const isMac = process.platform === 'darwin';
// Set VANITYTV_DEV_URL=http://localhost:5173 to point the window at `pnpm dev`.
const devUrl = process.env.VANITYTV_DEV_URL;

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 420,
    minHeight: 320,
    backgroundColor: '#0b0b0f',
    title: 'VanityTV',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      // The page is plain web content: no Node.js access beyond the updater bridge.
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      // Lets the next episode start without a click.
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  win.once('ready-to-show', () => win.show());

  // Links to other sites open in the real browser; the window never leaves the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    const allowed = devUrl ? url.startsWith(devUrl) : url.startsWith('file://');
    if (!allowed) event.preventDefault();
  });

  if (devUrl) void win.loadURL(devUrl);
  else void win.loadFile(path.join(__dirname, 'web', 'index.html'));
}

function buildMenu() {
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    // Edit keeps copy/paste working in the sign-in fields.
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [{ role: 'reload' }, { role: 'togglefullscreen' }, { type: 'separator' }, { role: 'toggleDevTools' }],
    },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows();
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app.whenReady().then(() => {
    buildMenu();
    installUpdaterHandlers();
    installDownloadHandlers();
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
  app.on('window-all-closed', () => {
    if (!isMac) app.quit();
  });
}
