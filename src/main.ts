import { createHost } from './host.js';
import { clamp } from './math.js';
import { Pony } from './pony.js';
import { loadAtlas, placeholderAtlas, type Atlas } from './sprites.js';

async function atlasOrPlaceholder(url: string, flight: boolean): Promise<Atlas> {
  try {
    return await loadAtlas(url);
  } catch {
    console.warn(`${url} не знайдено — використовую запасний спрайт.`);
    return placeholderAtlas(flight);
  }
}

function buildMenu(pony: Pony, root: HTMLElement) {
  const menu = document.createElement('div');
  menu.className = 'pony-menu';
  menu.hidden = true;
  for (const item of pony.menuItems()) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = item.label;
    button.addEventListener('click', () => {
      hide();
      item.action();
    });
    menu.appendChild(button);
  }
  document.body.appendChild(menu);

  const hide = () => {
    menu.hidden = true;
    pony.menuOpen = false;
  };

  root.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    menu.hidden = false;
    pony.menuOpen = true;
    const rect = menu.getBoundingClientRect();
    menu.style.left = `${clamp(event.clientX, 0, window.innerWidth - rect.width)}px`;
    menu.style.top = `${clamp(event.clientY, 0, window.innerHeight - rect.height)}px`;
  });
  window.addEventListener('pointerdown', (event) => {
    if (!menu.hidden && !menu.contains(event.target as Node)) hide();
  }, true);
}

function wireInput(pony: Pony, root: HTMLElement) {
  let dragStart = { x: 0, y: 0 };
  let windowStart = { x: 0, y: 0 };

  root.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    pony.cancelMotion();
    pony.dragging = true;
    dragStart = { x: event.screenX, y: event.screenY };
    windowStart = { x: pony.left, y: pony.top };
    root.setPointerCapture(event.pointerId);
  });

  root.addEventListener('pointermove', (event) => {
    if (!pony.dragging) return;
    pony.place(windowStart.x + event.screenX - dragStart.x, windowStart.y + event.screenY - dragStart.y);
  });

  root.addEventListener('pointerup', (event) => {
    if (!pony.dragging) return;
    pony.dragging = false;
    root.releasePointerCapture(event.pointerId);
    // Клік без помітного перетягування — це «погладити».
    if (Math.abs(pony.left - windowStart.x) + Math.abs(pony.top - windowStart.y) < 5) {
      pony.react(Math.random() < 0.5 ? 5 : 7);
    }
    pony.clampToScreen();
    pony.worldX = pony.left;
  });

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      pony.stop();
      pony.menuItems().at(-1)?.action();
    }
  });
}

async function main() {
  // У браузері потрібен фон, щоб було видно, що саме намальовано;
  // у прозорому вікні Electron будь-який фон — це видимий прямокутник.
  if (!window.ponyBridge) document.body.classList.add('demo');

  const [ground, flight] = await Promise.all([
    atlasOrPlaceholder('pony.png', false),
    atlasOrPlaceholder('flight.png', true),
  ]);

  if (new URLSearchParams(location.search).has('self-test')) {
    const { runSelfTest } = await import('./selftest.js');
    const output = document.createElement('pre');
    output.className = 'pony-report';
    try {
      output.textContent = runSelfTest(ground, flight);
    } catch (error) {
      output.textContent = `FAIL: ${(error as Error).message}`;
      output.classList.add('failed');
    }
    document.body.appendChild(output);
    return;
  }

  const root = document.createElement('div');
  root.className = 'pony-root';
  const canvas = document.createElement('canvas');
  root.appendChild(canvas);
  document.body.appendChild(root);

  const host = createHost(root);
  const pony = new Pony({ host, canvas, ground, flight });
  buildMenu(pony, root);
  wireInput(pony, root);
  window.addEventListener('resize', () => pony.clampToScreen());
  pony.start();

  (window as unknown as { pony: Pony }).pony = pony;
}

main().catch((error) => {
  document.body.textContent = `Pony Companion: ${(error as Error).message}`;
});
