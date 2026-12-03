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
  const { height: workHeight } = screen.getPrimaryDisplay().workArea
  banerWindow = new BrowserWindow({
    width: 720,
    height: Math.min(900, workHeight - 40),
    webPreferences: { preload: path.join(__dirname, 'baner-preload.js') }
  });
  banerWindow.loadFile(path.join(__dirname, '..', 'dist', 'baner.html'))
  banerWindow.on('closed', () => { banerWindow = null })
}

ipcMain.on('pony:work-area', (event) => {
  const { x, y, width, height } = screen.getPrimaryDisplay().workArea;
  event.returnValue = { left: x, top: y, width, height };
});

/**
 * Геометричні API Electron приймають лише цілі числа: дробове або NaN вони
 * відхиляють винятком "conversion failure", який у головному процесі нічим
 * не перехоплений і вбиває застосунок. Рендерер уже округлює значення, але
 * межа IPC — чужі дані, тож тут вони перевіряються ще раз.
 */
function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

ipcMain.on('pony:set-bounds', (_event, width: number, height: number) => {
  const w = finite(width);
  const h = finite(height);
  if (w === null || h === null) return;
  // ceil, а не round: вікно, менше за полотно бодай на піксель, обрізає спрайт.
  ponyWindow?.setSize(Math.max(1, Math.ceil(w)), Math.max(1, Math.ceil(h)));
});

ipcMain.on('pony:set-position', (_event, x: number, y: number) => {
  const left = finite(x);
  const top = finite(y);
  if (left === null || top === null) return;
  ponyWindow?.setPosition(Math.round(left), Math.round(top));
});

ipcMain.on('pony:close', () => ponyWindow?.close());

ipcMain.on('baner:close', () => banerWindow?.close())

app.whenReady().then(() => {
  create();
  createBanerWindow();
});
app.on('window-all-closed', () => app.quit());
