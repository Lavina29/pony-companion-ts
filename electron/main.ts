import { app, BrowserWindow, ipcMain, screen } from 'electron';
import path from 'node:path';

let ponyWindow: BrowserWindow | null = null;
let banerWindow: BrowserWindow | null = null;

function create() {
  // Аналог WindowStyle.None + AllowsTransparency + Topmost + ShowInTaskbar=false.
  ponyWindow = new BrowserWindow({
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
  ponyWindow.setAlwaysOnTop(true, 'screen-saver');
  ponyWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  ponyWindow.on('closed', () => { ponyWindow = null });
}

function createBanerWindow() {
  // На відміну від вікна поні — звичайне: з рамкою, у панелі задач, із власним
  // вужчим мостом. Висота підганяється під робочу область, бо 1080 не влізає
  // в більшість екранів разом із панеллю задач.
  const { height: workHeight } = screen.getPrimaryDisplay().workArea;
  banerWindow = new BrowserWindow({
    width: 720,
    height: Math.min(900, workHeight - 40),
    webPreferences: { preload: path.join(__dirname, 'baner-preload.js') },
  });
  banerWindow.loadFile(path.join(__dirname, '..', 'dist', 'baner.html'));
  banerWindow.on('closed', () => { banerWindow = null });
}

ipcMain.on('pony:work-area', (event) => {
  const { x, y, width, height } = screen.getPrimaryDisplay().workArea;
  event.returnValue = { left: x, top: y, width, height };
});

ipcMain.on('pony:set-bounds', (_event, width: number, height: number) => {
  ponyWindow?.setSize(Math.ceil(width), Math.ceil(height));
});

ipcMain.on('pony:set-position', (_event, x: number, y: number) => {
  // ElectronHost уже прив'язав координату до цілого ПРИСТРОЄВОГО пікселя,
  // тож тут значення передається як є — заокруглення тільки зіпсувало б його на HiDPI.
  ponyWindow?.setPosition(x, y);
});

ipcMain.on('pony:close', () => ponyWindow?.close());

ipcMain.on('baner:close', () => banerWindow?.close());

app.whenReady().then(() => {
  create();
  createBanerWindow();
});
app.on('window-all-closed', () => app.quit());
