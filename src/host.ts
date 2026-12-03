import type { Pt, Rect } from './math.js';

/**
 * Усе, що у WPF-версії робили Window + SetWindowPos.
 * Два втілення: вікно браузера (демо) і справжнє вікно Electron (поні на робочому столі).
 */
export interface Host {
  /** Робоча область екрана. */
  readonly workArea: Rect;
  /** Поточна позиція вікна (аналог Window.Left / Window.Top). */
  readonly position: Pt;
  /** Розмір вікна. */
  resize(width: number, height: number): void;
  /** Пряме переміщення (аналог присвоєння Left/Top). */
  place(x: number, y: number): void;
  /**
   * Плавне переміщення. Повертає дробовий залишок, який викликач має
   * компенсувати зсувом усередині полотна — щоб рух не «клацав» по піксельній сітці.
   */
  moveSmooth(point: Pt): Pt;
  /** Скинути кеш останньої цілочисельної позиції (C#: nativeX = nativeY = int.MinValue). */
  resetMotionCache(): void;
  close(): void;
}

/** Хост для звичайної вебсторінки: «вікно» — це абсолютно позиційований контейнер. */
export class BrowserHost implements Host {
  readonly position: Pt = { x: 0, y: 0 };

  constructor(private readonly element: HTMLElement) {
    element.style.position = 'fixed';
    element.style.left = '0';
    element.style.top = '0';
    element.style.willChange = 'transform';
  }

  get workArea(): Rect {
    return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
  }

  resize(width: number, height: number) {
    this.element.style.width = `${width}px`;
    this.element.style.height = `${height}px`;
  }

  place(x: number, y: number) {
    this.position.x = x;
    this.position.y = y;
    this.element.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  }

  /** У браузері CSS-трансформи й так дробові, тож залишку немає. */
  moveSmooth(point: Pt): Pt {
    this.place(point.x, point.y);
    return { x: 0, y: 0 };
  }

  resetMotionCache() {}

  close() {
    this.element.remove();
  }
}

/** Міст, який preload Electron кладе у window. */
export interface PonyBridge {
  workArea(): Rect;
  /** Повідомляє, що робоча область змінилася (інший монітор, панель, роздільність). */
  onWorkAreaChanged?(listener: () => void): void;
  /** Виставляє сталий розмір вікна. Викликається один раз, на старті. */
  setBounds(width: number, height: number): void;
  setPosition(x: number, y: number): void;
  close(): void;
}

declare global {
  interface Window { ponyBridge?: PonyBridge }
}

/**
 * Хост Electron: точний аналог трюку з SetWindowPos.
 * Вікно має сталий розмір і лише пересувається — цілими пристроєвими
 * пікселями одним викликом, а дробовий залишок лишається у візуалі.
 */
export class ElectronHost implements Host {
  readonly position: Pt = { x: 0, y: 0 };
  private lastX = Number.NaN;
  private lastY = Number.NaN;
  private cachedWorkArea: Rect | null = null;

  constructor(private readonly bridge: PonyBridge) {
    // workArea() — синхронний IPC, а цикл рендера питає робочу область по
    // кілька разів на кадр. Тому вона кешується, а головний процес каже,
    // коли кеш застарів.
    bridge.onWorkAreaChanged?.(() => { this.cachedWorkArea = null });
  }

  get workArea(): Rect {
    return (this.cachedWorkArea ??= this.bridge.workArea());
  }

  /** Розмір вікна сталий, тож це разовий виклик зі старту. */
  resize(width: number, height: number) {
    this.bridge.setBounds(Math.ceil(width), Math.ceil(height));
  }

  place(x: number, y: number) {
    const snappedX = Math.round(x);
    const snappedY = Math.round(y);
    this.position.x = snappedX;
    this.position.y = snappedY;
    this.bridge.setPosition(snappedX, snappedY);
  }

  moveSmooth(point: Pt): Pt {
    // setPosition приймає ЛИШЕ цілі логічні пікселі: дробове значення Electron
    // відхиляє з "conversion failure", а не округлює. Тому крок вікна — цілий
    // логічний піксель, а дробовий залишок повертається і домальовується
    // зсувом усередині canvas, тож рух лишається плавним.
    const snappedX = Math.round(point.x);
    const snappedY = Math.round(point.y);
    if (snappedX !== this.lastX || snappedY !== this.lastY) {
      this.bridge.setPosition(snappedX, snappedY);
      this.lastX = snappedX;
      this.lastY = snappedY;
      this.position.x = snappedX;
      this.position.y = snappedY;
    }
    return { x: point.x - snappedX, y: point.y - snappedY };
  }

  resetMotionCache() {
    this.lastX = Number.NaN;
    this.lastY = Number.NaN;
  }

  close() {
    this.bridge.close();
  }
}

export function createHost(element: HTMLElement): Host {
  return window.ponyBridge ? new ElectronHost(window.ponyBridge) : new BrowserHost(element);
}
