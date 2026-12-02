import { app, BrowserWindow, ipcMain, screen } from 'electron';
import path from 'node:path';

let window: BrowserWindow | null = null;

function create() {
  // Аналог WindowStyle.None + AllowsTransparency + Topmost + ShowInTaskbar=false.
  window = new BrowserWindow({
    width: 420,
    height: 460,
    frame: false,
    transparent: true,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  window.setAlwaysOnTop(true, 'screen-saver');
  window.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  window.on('closed', () => { window = null });
}

function createBanerWindow() {
  window = new BrowserWindow({
    width: 720,
    height: 1080
  })
  window.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  window.on('closed', () => { window = null })
}

ipcMain.on('pony:work-area', (event) => {
  const { x, y, width, height } = screen.getPrimaryDisplay().workArea;
  event.returnValue = { left: x, top: y, width, height };
});

ipcMain.on('pony:set-bounds', (_event, width: number, height: number) => {
  window?.setSize(Math.ceil(width), Math.ceil(height));
});

ipcMain.on('pony:set-position', (_event, x: number, y: number) => {
  // ElectronHost уже прив'язав координату до цілого ПРИСТРОЄВОГО пікселя,
  // тож тут значення передається як є — заокруглення тільки зіпсувало б його на HiDPI.
  window?.setPosition(x, y);
});

ipcMain.on('pony:close', () => window?.close());

app.whenReady().then(create);
app.whenReady().then(createBanerWindow)
app.on('window-all-closed', () => app.quit());
