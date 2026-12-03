import { app, BrowserWindow, ipcMain, screen } from 'electron';
import path from 'node:path';

let ponyWindow: BrowserWindow | null = null;
let banerWindow: BrowserWindow | null = null;

/**
 * Вікно поні — прямокутник СТАЛОГО розміру, який лише пересувається по екрану.
 * Числа мають збігатися з WINDOW_WIDTH / WINDOW_HEIGHT у src/pony.ts; рендерер
 * підтверджує точний розмір одним викликом 'pony:set-bounds' на старті,
 * ще до того, як вікно стає видимим.
 */
const PONY_WIDTH = 468;
const PONY_HEIGHT = 492;

let pinnedWidth = PONY_WIDTH;
let pinnedHeight = PONY_HEIGHT;
let corrections = 0;

/**
 * Прибиває розмір вікна цвяхами.
 *
 * По-перше, на Linux setSize/setContentSize мовчки ігнорується, поки
 * resizable === false, тож розмір виставляється з тимчасово ввімкненим resize.
 * По-друге, мінімум і максимум роблять вікно нерозтяжним для віконного
 * менеджера, а слухач 'resize' повертає назад те, що він усе ж розтягнув.
 */
function pinPonySize() {
  const win = ponyWindow;
  if (!win || win.isDestroyed()) return;
  const resizable = win.isResizable();
  if (!resizable) win.setResizable(true);
  win.setMinimumSize(pinnedWidth, pinnedHeight);
  win.setMaximumSize(pinnedWidth, pinnedHeight);
  win.setContentSize(pinnedWidth, pinnedHeight);
  if (!resizable) win.setResizable(false);
}

function create() {
  // Аналог WindowStyle.None + AllowsTransparency + Topmost + ShowInTaskbar=false.
  ponyWindow = new BrowserWindow({
    width: PONY_WIDTH,
    height: PONY_HEIGHT,
    useContentSize: true,
    frame: false,
    transparent: true,
    // Явна прозора заливка: без неї частина платформ підставляє
    // непрозорий фон за замовчуванням, і вікно видно прямокутником.
    backgroundColor: '#00000000',
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    // Показуємо вже з кута екрана, щоб вікно не блимало там,
    // куди його спершу поставив віконний менеджер.
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  ponyWindow.setAlwaysOnTop(true, 'screen-saver');
  pinPonySize();

  ponyWindow.on('resize', () => {
    const win = ponyWindow;
    if (!win) return;
    const [width, height] = win.getContentSize();
    if (width === pinnedWidth && height === pinnedHeight) {
      corrections = 0;
      return;
    }
    // Якщо менеджер уперто не слухається — не влаштовуємо з ним пінг-понг.
    if (corrections++ < 5) pinPonySize();
  });

  // Запобіжник: якщо рендерер упав і не встиг поставити вікно на місце,
  // поні все одно має з'явитися, а не лишитися невидимою назавжди.
  ponyWindow.once('ready-to-show', () => {
    setTimeout(() => ponyWindow?.isVisible() || ponyWindow?.showInactive(), 3000);
  });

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

/** Рендерер повідомляє точний розмір полотна — один раз, на старті. */
ipcMain.on('pony:set-bounds', (_event, width: number, height: number) => {
  const w = finite(width);
  const h = finite(height);
  if (w === null || h === null) return;
  // ceil, а не round: вікно, менше за полотно бодай на піксель, обрізає спрайт.
  pinnedWidth = Math.max(1, Math.ceil(w));
  pinnedHeight = Math.max(1, Math.ceil(h));
  corrections = 0;
  pinPonySize();
});

ipcMain.on('pony:set-position', (_event, x: number, y: number) => {
  const left = finite(x);
  const top = finite(y);
  if (left === null || top === null) return;
  ponyWindow?.setPosition(Math.round(left), Math.round(top));
  if (ponyWindow && !ponyWindow.isVisible()) ponyWindow.showInactive();
});

ipcMain.on('pony:close', () => ponyWindow?.close());

ipcMain.on('baner:close', () => banerWindow?.close())

app.whenReady().then(() => {
  create();
  createBanerWindow();

  // workArea() у рендерері — синхронний IPC, тож він кешується;
  // тут ми кажемо, коли кеш застарів.
  const notify = () => ponyWindow?.webContents.send('pony:work-area-changed');
  screen.on('display-metrics-changed', notify);
  screen.on('display-added', notify);
  screen.on('display-removed', notify);
});
app.on('window-all-closed', () => app.quit());
