import { contextBridge, ipcRenderer } from 'electron';

/**
 * Міст між рендерером і головним процесом.
 * Усе, що у WPF робив SetWindowPos, тут робить win.setPosition.
 */
contextBridge.exposeInMainWorld('ponyBridge', {
  workArea: () => ipcRenderer.sendSync('pony:work-area'),
  onWorkAreaChanged: (listener: () => void) =>
    ipcRenderer.on('pony:work-area-changed', () => listener()),
  setBounds: (width: number, height: number) => ipcRenderer.send('pony:set-bounds', width, height),
  setPosition: (x: number, y: number) => ipcRenderer.send('pony:set-position', x, y),
  close: () => ipcRenderer.send('pony:close'),
});
