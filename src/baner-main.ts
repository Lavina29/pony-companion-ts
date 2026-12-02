/**
 * Заготовка вікна банера.
 *
 * Поки що лише доводить, що ланцюжок працює:
 * tsc → dist/ → loadFile → preload → цей скрипт.
 * Логіка ґачі (Pull, Character, drop) приїде в src/gacha/ і підключиться сюди.
 */

interface BanerBridge {
  close(): void;
}

declare global {
  interface Window { banerBridge?: BanerBridge }
}

const status = document.getElementById('status');
const closeButton = document.getElementById('close');

if (status) {
  status.textContent = window.banerBridge
    ? 'banerBridge підключено — вікно готове приймати логіку ґачі.'
    : 'banerBridge недоступний: сторінку відкрито без preload (браузерне демо).';
}

closeButton?.addEventListener('click', () => {
  // У браузерному демо моста немає — там вікном розпоряджається сам браузер.
  if (window.banerBridge) window.banerBridge.close();
  else window.close();
});

export {};
