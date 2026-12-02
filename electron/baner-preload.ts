import { contextBridge, ipcRenderer } from 'electron';

/**
 * Міст вікна банера.
 *
 * Навмисно вужчий за ponyBridge: звідси не можна ні рухати, ні закривати
 * вікно поні. Коли приїде логіка ґачі, сюди додасться рівно один канал —
 * передача результату пулу (PullResult) у вікно поні.
 */
contextBridge.exposeInMainWorld('banerBridge', {
  close: () => ipcRenderer.send('baner:close'),
});
