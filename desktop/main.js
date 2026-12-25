// Runs the portal as a desktop app: starts the server inside the app and shows it in its own window.
import { app, BrowserWindow, Menu, dialog, shell } from 'electron';
import path from 'node:path';
import { createApp } from '../server.js';

const dataDir = path.join(app.getPath('userData'), 'data');
let win;

// A second launch brings the open window forward instead of opening the database twice.
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(start).catch((e) => { dialog.showErrorBox('Stock Portal could not start', e.message); app.exit(1); });
}

async function start() {
  const server = createApp({ dataDir });
  await new Promise((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', ok); }); // any free port, this computer only
  const home = `http://127.0.0.1:${server.address().port}`;
  app.on('will-quit', () => { server.close(); server.closeAllConnections(); });

  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'File', submenu: [
      { label: 'Print…', accelerator: 'Ctrl+P', click: () => win.webContents.print() },
      { label: 'Open data folder (for backup)', click: () => shell.openPath(dataDir) },
      { type: 'separator' }, { role: 'quit', label: 'Exit' }] },
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'reload' }, { type: 'separator' }, { role: 'zoomIn', accelerator: 'Ctrl+=' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
  ]));

  win = new BrowserWindow({ width: 1360, height: 860, minWidth: 380, minHeight: 500, show: false, backgroundColor: '#f8f5ed', title: 'Stock Portal' });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => { if (new URL(e.url).origin !== home) e.preventDefault(); });
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  await win.loadURL(home);
}
