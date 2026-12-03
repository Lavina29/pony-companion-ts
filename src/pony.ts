import { MagicFire } from './fire.js';
import { DetailedGlow, GlowFrame } from './glow.js';
import type { Host } from './host.js';
import {
  clamp, distance, lerp, rectBottom, rectRight, rotateAbout, scaleAbout, smooth,
  type Ctx2D, type Pt,
} from './math.js';
import type { Atlas } from './sprites.js';

export type Layer = 'pet' | 'previousPet' | 'eyeGlow' | 'maneGlow' | 'light' | 'fire' | 'sparks';

export interface MenuItem { label: string; action: () => void }

export interface PonyOptions {
  host: Host;
  canvas: HTMLCanvasElement;
  ground: Atlas;
  flight: Atlas;
  /** Для тестів зручно мати 1:1 із пікселями полотна. */
  pixelRatio?: number;
}

const EYE_BLUR = 4;
const MANE_BLUR = 3;

/**
 * Вікно поні — прямокутник сталого розміру, який лише пересувається по екрану.
 * Розмір порахований під найбільшу поні з меню, тож зміна розміру більше не
 * чіпає вікно: міняється тільки те, як тіло розкладене всередині нього.
 */
export const MAX_PONY_SIZE = 280;

/** Поля навколо тіла (успадковані від WPF-версії): там у них жив вогонь. */
const MARGIN_SIDE = 32;
const MARGIN_TOP = 56;
const MARGIN_BOTTOM = 32;

/** Запас, щоб поні не обрізалася, коли обертається на 360°. */
const ROTATION_PADDING = Math.ceil((MAX_PONY_SIZE * (Math.SQRT2 - 1)) / 2) + 4;

export const WINDOW_WIDTH = MAX_PONY_SIZE + 2 * MARGIN_SIDE + 2 * ROTATION_PADDING;
export const WINDOW_HEIGHT = MAX_PONY_SIZE + MARGIN_TOP + MARGIN_BOTTOM + 2 * ROTATION_PADDING;

/**
 * Стан-машина поведінки + рендер усіх шарів в одне полотно.
 *
 * state: 0 — ходьба, 4 — спокій, 5/7 — реакції, 6 — сон.
 * Поверх нього — незалежні режими charging / flying / idleKind.
 */
export class Pony {
  readonly fire = new MagicFire(false);
  readonly sparks = new MagicFire(true);
  readonly light = new DetailedGlow();

  readonly frames: HTMLCanvasElement[];
  readonly flyingFrames: HTMLCanvasElement[];
  readonly eyeMasks: HTMLCanvasElement[] = [];
  readonly maneMasks: HTMLCanvasElement[] = [];

  /** Для self-test: тимчасово прибрати шари з рендера. */
  readonly hidden = new Set<Layer>();

  size = 210;
  /** Розмір вікна — константа на весь час роботи. */
  readonly width = WINDOW_WIDTH;
  readonly height = WINDOW_HEIGHT;
  /** Лівий верхній кут тіла всередині вікна. */
  baseX = 0;
  baseY = 0;

  paused = false;
  dragging = false;
  menuOpen = false;
  autoFlight = true;
  eyesEnabled = true;
  maneEnabled = true;

  direction = 1;
  state = 4;
  shownFrame = -1;
  animationTime = 0;
  remainingSeconds = 4;
  worldX = 0;

  charging = false;
  chargeTime = 0;
  flying = false;
  flightTime = 0;
  flightDuration = 0;
  nextFlight = 12;
  flightStart: Pt = { x: 0, y: 0 };
  flightEnd: Pt = { x: 0, y: 0 };

  idleKind = 0;
  idleTime = 0;
  idleDuration = 0;
  nextIdle = 5;
  idleOrigin: Pt = { x: 0, y: 0 };
  loopFacing = 1;

  // Візуальний стан (аналог властивостей елементів у WPF).
  petSource: HTMLCanvasElement | null = null;
  previousSource: HTMLCanvasElement | null = null;
  petOpacity = 1;
  previousOpacity = 0;
  eyeSource: HTMLCanvasElement | null = null;
  maneSource: HTMLCanvasElement | null = null;
  eyeOpacity = 0;
  maneOpacity = 0;

  registration: Pt = { x: 0, y: 0 };
  previousRegistration: Pt = { x: 0, y: 0 };
  subpixel: Pt = { x: 0, y: 0 };
  bobY = 0;
  facing: Pt = { x: 1, y: 1 };
  glowFacing: Pt = { x: 1, y: 1 };
  aerialAngle = 0;

  fadeElapsed = 1;
  fadeDuration = 0.065;
  private lastRenderingTime = -1;
  private rafHandle = 0;

  private readonly host: Host;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: Ctx2D;
  private readonly pixelRatio: number;

  constructor(options: PonyOptions) {
    this.host = options.host;
    this.canvas = options.canvas;
    this.pixelRatio = options.pixelRatio ?? (window.devicePixelRatio || 1);
    const ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('2D context unavailable');
    this.ctx = ctx;

    this.frames = options.ground.frames;
    this.flyingFrames = options.flight.frames;

    // Один раз на старті аналізуємо всі 16 поз.
    for (let i = 0; i < 16; i++) {
      const source = i < 8 ? options.ground.pixels[i] : options.flight.pixels[i - 8];
      const data = new GlowFrame(source, i >= 8);
      this.light.frames[i] = data;
      this.eyeMasks.push(data.eyeHalo);
      this.maneMasks.push(data.maneRim);
    }

    this.petSource = this.frames[4];
    this.resizePet();
    // Єдиний раз за весь час роботи: далі вікно тільки пересувається.
    this.host.resize(this.width, this.height);

    const area = this.host.workArea;
    this.place(rectRight(area) - this.size - 30, rectBottom(area) - this.size);
    this.worldX = this.left;
  }

  /**
   * Позиція ТІЛА поні на екрані, а не вікна. Вікно більше за тіло на поля для
   * вогню й на запас для обертання, і якби логіка руху рахувала межі по вікну,
   * поні зупинялася б за сотню порожніх пікселів від краю екрана.
   */
  get left() { return this.host.position.x + this.baseX }
  get top() { return this.host.position.y + this.baseY }

  /** Пряме переміщення — аналог присвоєння Window.Left / Window.Top. */
  place(x: number, y: number) {
    this.host.place(x - this.baseX, y - this.baseY);
  }

  /** Плавне переміщення тіла; повертає дробовий залишок для полотна. */
  private moveBody(point: Pt): Pt {
    return this.host.moveSmooth({ x: point.x - this.baseX, y: point.y - this.baseY });
  }

  // ---------------------------------------------------------------- геометрія

  /**
   * Розкладає тіло всередині вікна сталого розміру.
   * Вікна не торкається: по центру, трохи нижче середини, бо згори потрібно
   * більше місця під вогонь (ті самі поля 56 / 32, що й у WPF-версії).
   */
  resizePet() {
    this.baseX = Math.round((this.width - this.size) / 2);
    this.baseY = Math.round((this.height - this.size + MARGIN_TOP - MARGIN_BOTTOM) / 2);

    this.canvas.width = Math.round(this.width * this.pixelRatio);
    this.canvas.height = Math.round(this.height * this.pixelRatio);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;

    for (const fx of [this.fire, this.sparks]) fx.ponySize = this.size;
  }

  clampToScreen() {
    const area = this.host.workArea;
    this.place(
      clamp(this.left, area.left, rectRight(area) - this.size),
      clamp(this.top, area.top, rectBottom(area) - this.size),
    );
  }

  /** Квадратична крива Безьє з «горбом» угору, згладжена по часу. */
  flightPosition(t: number): Pt {
    const u = smooth(t);
    const v = 1 - u;
    const a = this.host.workArea;
    const controlY = clamp(
      (this.flightStart.y + this.flightEnd.y) / 2 - Math.min(140, a.height * 0.16),
      a.top,
      rectBottom(a) - this.size,
    );
    return {
      x: this.flightStart.x + (this.flightEnd.x - this.flightStart.x) * u,
      y: v * v * this.flightStart.y + 2 * u * v * controlY + u * u * this.flightEnd.y,
    };
  }

  /** Мертва петля: підліт → переворот 360° → еліпс → повернення. */
  loopPose(t: number, origin: Pt): { point: Pt; angle: number } {
    const area = this.host.workArea;
    const availableX = Math.max(0, area.width - this.size);
    const availableY = Math.max(0, area.height - this.size);
    const rx = Math.min(this.size * 0.4, availableX * 0.3);
    const ry = Math.min(this.size * 0.43, availableY * 0.35);
    // Спершу вийти в безпечну точку, а не обрізати петлю об край екрана.
    const anchor: Pt = {
      x: clamp(origin.x, area.left + rx, rectRight(area) - this.size - rx),
      y: clamp(origin.y, area.top + 2 * ry, rectBottom(area) - this.size),
    };

    if (t < 0.16) {
      const u = t / 0.16;
      return {
        point: lerp(origin, anchor, smooth(u)),
        angle: -this.loopFacing * 10 * Math.pow(Math.sin(Math.PI * u), 2),
      };
    }
    if (t < 0.32) {
      const u = (t - 0.16) / 0.16;
      return {
        point: {
          x: anchor.x,
          y: anchor.y - Math.pow(Math.sin(Math.PI * u), 2) * Math.min(this.size * 0.12, ry * 0.35),
        },
        angle: -this.loopFacing * 360 * smooth(u),
      };
    }
    if (t < 0.84) {
      const u = smooth((t - 0.32) / 0.52);
      const theta = 2 * Math.PI * u;
      // Кут = тангенс до траєкторії, «розмотаний» так, щоб не стрибав на ±360°.
      let tangent = (Math.atan2(-ry * Math.sin(theta), rx * Math.cos(theta)) * 180) / Math.PI;
      tangent += 360 * Math.round((-360 * u - tangent) / 360);
      return {
        point: {
          x: anchor.x + this.loopFacing * rx * Math.sin(theta),
          y: anchor.y + ry * (Math.cos(theta) - 1),
        },
        angle: this.loopFacing * (-360 + tangent),
      };
    }
    const back = (t - 0.84) / 0.16;
    return {
      point: lerp(anchor, origin, smooth(back)),
      angle: -this.loopFacing * 720 + this.loopFacing * 10 * Math.pow(Math.sin(Math.PI * back), 2),
    };
  }

  idlePosition(kind: number, t: number, origin: Pt): Pt {
    const envelope = Math.sin(Math.PI * t);
    let { x, y } = origin;
    if (kind === 1) y -= envelope * (28 + 6 * Math.sin(t * Math.PI * 6));
    if (kind === 2) return this.loopPose(t, origin).point;
    const a = this.host.workArea;
    return {
      x: clamp(x, a.left, rectRight(a) - this.size),
      y: clamp(y, a.top, rectBottom(a) - this.size),
    };
  }

  /** Вирівнювання кадрів польоту по центру ока — щоб голова не стрибала. */
  registeredOffset(frame: number): Pt {
    const data = this.light.frames[frame];
    if (frame < 8 || !data || !data.hasEye) return { x: 0, y: 0 };
    const anchor = this.light.frames[4]!.eye;
    return {
      x: (anchor.x - data.eye.x) * this.size,
      y: (anchor.y - data.eye.y) * this.size,
    };
  }

  // ------------------------------------------------------------------ кадри

  selectPose(frame: number, airborne: boolean, dt: number): number {
    // Доводимо поточний перехід крил до кінця, перш ніж ставити наземну позу.
    if (frame < 8 && this.shownFrame >= 8 && this.fadeElapsed < this.fadeDuration) {
      frame = this.shownFrame;
    }
    if (frame !== this.shownFrame) {
      this.previousSource = this.petSource;
      this.previousRegistration = { ...this.registration };
      this.fadeElapsed = 0;
      this.fadeDuration = airborne ? 0.065 : 0.14;
      this.petSource = frame >= 8 ? this.flyingFrames[frame - 8] : this.frames[frame];
      this.eyeSource = this.eyeMasks[frame];
      this.maneSource = this.maneMasks[frame];
      this.shownFrame = frame;
    }

    this.registration = this.registeredOffset(frame);
    this.fadeElapsed += dt;
    const progress = this.fadeElapsed / this.fadeDuration;

    // source-over не додає альфи: якщо гасити обидва шари одночасно,
    // непрозоре тіло на середині переходу провалюється до ~0.75.
    // Тримаємо старий кадр непрозорим, доки новий не стане повністю видимим.
    this.petOpacity = smooth(progress * 2);
    this.previousOpacity = 1 - smooth(progress * 2 - 1);
    if (progress >= 1) this.previousSource = null;
    return frame;
  }

  // ------------------------------------------------------------- поведінка

  beginFlight() {
    this.cancelMotion();
    const a = this.host.workArea;
    const right = Math.max(a.left, rectRight(a) - this.size);
    const bottom = Math.max(a.top, rectBottom(a) - this.size);
    const corners: Pt[] = [
      { x: a.left, y: a.top }, { x: right, y: a.top },
      { x: a.left, y: bottom }, { x: right, y: bottom },
    ];
    const here: Pt = { x: this.left, y: this.top };
    let nearest = 0;
    for (let i = 1; i < 4; i++) {
      if (distance(corners[i], here) < distance(corners[nearest], here)) nearest = i;
    }
    // Куди завгодно, крім найближчого кута.
    const chosen = (nearest + 1 + Math.floor(Math.random() * 3)) % 4;

    this.flightStart = here;
    this.flightEnd = corners[chosen];
    this.flightTime = 0;
    this.flightDuration = Math.max(2.6, distance(this.flightEnd, this.flightStart) / 240);
    this.direction = this.flightEnd.x >= this.left ? 1 : -1;
    this.charging = true;
    this.chargeTime = 0;
    this.flying = false;
    this.paused = false;
    this.state = 4;
    this.animationTime = 0;
    this.shownFrame = -1;
  }

  beginIdle(kind: number) {
    this.cancelMotion();
    this.paused = false;
    this.state = 4;
    this.idleKind = kind;
    this.idleTime = 0;
    this.idleDuration = kind === 2 ? 8.2 : 3.5;
    this.idleOrigin = { x: this.left, y: this.top };
    this.loopFacing = this.direction;
    this.animationTime = 0;
  }

  cancelMotion() {
    this.flying = false;
    this.charging = false;
    this.idleKind = 0;
    this.aerialAngle = 0;
    this.worldX = this.left;
    this.host.resetMotionCache();
    this.subpixel = { x: 0, y: 0 };
    this.fire.strength = 0;
    this.sparks.strength = 0;
  }

  react(pose: number) {
    this.cancelMotion();
    this.state = pose;
    this.remainingSeconds = 1.8;
    this.animationTime = 0;
  }

  // --------------------------------------------------------------- головний цикл

  start() {
    const step = (now: number) => {
      this.rafHandle = requestAnimationFrame(step);
      const seconds = now / 1000;
      if (seconds === this.lastRenderingTime) return;
      const dt = this.lastRenderingTime < 0 ? 1 / 60 : clamp(seconds - this.lastRenderingTime, 0, 0.1);
      this.lastRenderingTime = seconds;
      this.advance(dt);
      this.render();
    };
    this.rafHandle = requestAnimationFrame(step);
  }

  stop() {
    cancelAnimationFrame(this.rafHandle);
    this.rafHandle = 0;
  }

  advance(dt: number) {
    if (this.dragging || this.menuOpen) return;
    if (!this.paused) this.animationTime += dt;

    const free = !this.flying && !this.charging && this.idleKind === 0;

    if (!this.paused && free && this.autoFlight && (this.nextFlight -= dt) <= 0) this.beginFlight();

    if (this.charging && !this.paused) {
      this.chargeTime += dt;
      if (this.chargeTime >= 2.2) {
        this.charging = false;
        this.flying = true;
        this.flightTime = 0;
        this.animationTime = 0;
      }
    }

    if (!this.paused && !this.flying && !this.charging && this.idleKind === 0 && (this.nextIdle -= dt) <= 0) {
      this.beginIdle(1 + Math.floor(Math.random() * 3));
    }

    if (this.idleKind !== 0 && !this.paused) {
      this.idleTime += dt;
      const t = Math.min(1, this.idleTime / this.idleDuration);
      this.subpixel = this.moveBody(this.idlePosition(this.idleKind, t, this.idleOrigin));
      if (t >= 1) {
        this.idleKind = 0;
        this.worldX = this.left;
        this.state = 4;
        this.remainingSeconds = 2;
        this.nextIdle = 6 + Math.random() * 7;
      }
    }

    if (this.flying && !this.paused) {
      this.flightTime += dt;
      const t = Math.min(1, this.flightTime / this.flightDuration);
      this.subpixel = this.moveBody(this.flightPosition(t));
      if (t >= 1) {
        this.flying = false;
        this.worldX = this.left;
        this.state = 4;
        this.remainingSeconds = 3;
        this.nextFlight = 18 + Math.random() * 16;
        this.nextIdle = 4;
      }
    }

    if (!this.paused && !this.flying && !this.charging && this.idleKind === 0) {
      if ((this.remainingSeconds -= dt) <= 0) {
        this.state = Math.random() < 0.75 ? 0 : 4;
        this.direction = Math.random() < 0.5 ? -1 : 1;
        this.remainingSeconds = 2.8 + Math.random() * 4.4;
        this.animationTime = 0;
      }
      if (this.state === 0) {
        this.worldX += this.direction * 40 * dt;
        const a = this.host.workArea;
        if (this.worldX < a.left || this.worldX + this.size > rectRight(a)) {
          this.direction = -this.direction;
          this.worldX = clamp(this.worldX, a.left, rectRight(a) - this.size);
        }
        this.subpixel = this.moveBody({ x: this.worldX, y: this.top + this.subpixel.y });
      }
    }

    const airborne = this.flying || this.idleKind === 1 || this.idleKind === 2;
    let frame = airborne
      ? 8 + (Math.floor(this.animationTime / 0.09) % 8)
      : this.charging
        ? 4
        : this.idleKind === 3
          ? (Math.floor(this.animationTime / 0.45) % 2 === 0 ? 7 : 5)
          : this.state === 0
            ? Math.floor(this.animationTime / 0.16) % 4
            : this.state;
    frame = this.selectPose(frame, airborne, dt);

    this.facing.x = this.direction;
    this.glowFacing.x = this.direction;

    const squash = this.charging
      ? 1 - 0.06 * Math.sin(Math.min(1, this.chargeTime / 2.2) * Math.PI)
      : this.idleKind === 3
        ? 1 + 0.025 * Math.sin(this.animationTime * 3)
        : 1;
    this.facing.y = squash;
    this.glowFacing.y = squash;

    this.aerialAngle = this.idleKind === 2
      ? this.loopPose(Math.min(1, this.idleTime / this.idleDuration), this.idleOrigin).angle
      : 0;

    const jump = airborne
      ? Math.sin(this.animationTime * 7) * 0.7
      : this.state === 5 || this.state === 7
        ? Math.abs(Math.sin(this.animationTime * 5.5)) * 10
        : 0;
    this.bobY = -jump;

    // Одна величина керує і світінням, і вогнем.
    let energy = this.charging
      ? Math.pow(Math.min(1, this.chargeTime / 2.2), 1.5)
      : this.flying
        ? Math.max(0, 1 - this.flightTime / 1.5)
        : this.state === 5 || this.state === 7
          ? Math.max(0, 1 - this.animationTime / 1.3) * 0.6
          : 0;
    if (this.paused || this.dragging || this.state === 6) energy = 0;

    const pulse = 0.8 + 0.2 * Math.sin(this.animationTime * 9);
    this.eyeOpacity = this.eyesEnabled ? energy * 0.7 * pulse : 0;
    this.maneOpacity = this.maneEnabled ? energy * 0.35 * pulse : 0;

    this.light.frame = frame;
    this.light.energy = energy;
    this.light.time = this.animationTime;
    this.light.eyesOn = this.eyesEnabled;
    this.light.maneOn = this.maneEnabled;

    for (const fx of [this.fire, this.sparks]) {
      fx.strength = energy;
      fx.time = this.animationTime;
      fx.facing = this.direction;
    }
  }

  // ------------------------------------------------------------------ рендер

  render() {
    const ctx = this.ctx;
    ctx.setTransform(this.pixelRatio, 0, 0, this.pixelRatio, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.save();
    ctx.translate(this.subpixel.x, this.subpixel.y);

    this.drawEffect(ctx, this.fire, 'fire');

    ctx.save();
    rotateAbout(ctx, this.baseX + this.size / 2, this.baseY + this.size / 2, this.aerialAngle);
    if (!this.hidden.has('previousPet')) {
      this.drawLayer(ctx, this.previousSource, this.previousRegistration, this.previousOpacity, this.facing, 0);
    }
    if (!this.hidden.has('pet')) {
      this.drawLayer(ctx, this.petSource, this.registration, this.petOpacity, this.facing, 0);
    }
    if (!this.hidden.has('maneGlow')) {
      this.drawLayer(ctx, this.maneSource, this.registration, this.maneOpacity, this.glowFacing, MANE_BLUR);
    }
    if (!this.hidden.has('eyeGlow')) {
      this.drawLayer(ctx, this.eyeSource, this.registration, this.eyeOpacity, this.glowFacing, EYE_BLUR);
    }
    if (!this.hidden.has('light')) this.drawLight(ctx);
    ctx.restore();

    this.drawEffect(ctx, this.sparks, 'sparks');
    ctx.restore();
  }

  private drawEffect(ctx: Ctx2D, fx: MagicFire, layer: Layer) {
    if (this.hidden.has(layer)) return;
    ctx.save();
    // Усередині MagicFire точка (32, 56) — лівий верхній кут тіла поні.
    ctx.translate(this.baseX - MARGIN_SIDE, this.baseY - MARGIN_TOP);
    fx.render(ctx);
    ctx.restore();
  }

  /** Спільні трансформи: registration → дзеркалення навколо центру → bob. */
  private applyBodyTransform(ctx: Ctx2D, registration: Pt, facing: Pt) {
    ctx.translate(0, this.bobY);
    scaleAbout(ctx, this.baseX + this.size / 2, this.baseY + this.size / 2, facing.x, facing.y);
    ctx.translate(registration.x, registration.y);
  }

  private drawLayer(
    ctx: Ctx2D, source: HTMLCanvasElement | null, registration: Pt,
    opacity: number, facing: Pt, blur: number,
  ) {
    if (!source || opacity <= 0) return;
    ctx.save();
    ctx.globalAlpha = opacity;
    // CSS blur задає сигму, а WPF BlurEffect.Radius — радіус ядра,
    // тож розмиття тут трохи м'якше. Число лишене те саме як точка налаштування.
    if (blur > 0) ctx.filter = `blur(${blur}px)`;
    this.applyBodyTransform(ctx, registration, facing);
    ctx.drawImage(source, this.baseX, this.baseY, this.size, this.size);
    ctx.restore();
  }

  private drawLight(ctx: Ctx2D) {
    ctx.save();
    this.applyBodyTransform(ctx, this.registration, this.glowFacing);
    ctx.translate(this.baseX, this.baseY);
    this.light.render(ctx, this.size);
    ctx.restore();
  }

  /** Пікселі поточного кадру — потрібні self-test'ам. */
  readPixels(): ImageData {
    return this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height);
  }

  // --------------------------------------------------------------------- меню

  menuItems(): MenuItem[] {
    return [
      { label: 'Пауза / гуляти', action: () => { this.paused = !this.paused; this.state = 4 } },
      { label: 'Перелетіти в інший кут', action: () => this.beginFlight() },
      { label: 'Зависнути над місцем', action: () => this.beginIdle(1) },
      { label: 'Політати навколо себе: переворот і петля', action: () => this.beginIdle(2) },
      { label: 'Потягнутися й помахати крилами', action: () => this.beginIdle(3) },
      { label: 'Автоматичні перельоти: увімк. / вимк.', action: () => { this.autoFlight = !this.autoFlight } },
      { label: 'Світіння очей: увімк. / вимк.', action: () => { this.eyesEnabled = !this.eyesEnabled } },
      { label: 'Світіння гриви: увімк. / вимк.', action: () => { this.maneEnabled = !this.maneEnabled } },
      { label: 'Погладити', action: () => this.react(5) },
      { label: 'Помахати крилами', action: () => this.react(7) },
      {
        label: 'Спати / прокинутись',
        action: () => {
          this.cancelMotion();
          this.paused = !this.paused;
          this.state = this.paused ? 6 : 4;
          this.worldX = this.left;
        },
      },
      {
        label: 'Менша / більша',
        action: () => {
          this.cancelMotion();
          // Вікно не змінює розміру — поні просто інакше стоїть усередині,
          // тож тримаємо копита рівно там, де вони були.
          const foot = this.top + this.size;
          const x = this.left;
          this.size = this.size === 210 ? 150 : this.size === 150 ? MAX_PONY_SIZE : 210;
          this.resizePet();
          this.place(x, foot - this.size);
          this.clampToScreen();
          this.worldX = this.left;
        },
      },
      { label: 'Вийти', action: () => { this.stop(); this.host.close() } },
    ];
  }
}
