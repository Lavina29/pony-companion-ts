import { clamp, fract, rgba, type Ctx2D } from './math.js';

interface Tongue {
  path: Path2D;
  /** Вертикальні межі фігури — у WPF їх давав RelativeToBoundingBox градієнт. */
  top: number;
  bottom: number;
}

type Rgb = readonly [number, number, number];

const FLAME_BOTTOM: Rgb[] = [[255, 70, 10], [255, 187, 40], [255, 240, 161]];
const FLAME_MIDDLE: Rgb[] = [[255, 83, 22], [255, 192, 61], [255, 247, 181]];
const FLAME_TOP: Rgb[] = [[255, 130, 35], [255, 227, 113], [255, 255, 217]];
const TOP_ALPHA = [0.65, 0.95, 0.8];

/**
 * Шаруватий векторний вогонь. Жодних текстур: усі координати — частки від ponySize,
 * тому форма однакова на будь-якому розмірі поні.
 *
 * Система координат успадкована з WPF-версії: (32, 56) = лівий верхній кут тіла поні.
 */
export class MagicFire {
  strength = 0;
  time = 0;
  ponySize = 210;
  facing = 1;
  /** true — короткі язики та іскри ПЕРЕД силуетом; false — висока стіна вогню ЗА ним. */
  foreground = false;

  constructor(foreground = false) {
    this.foreground = foreground;
  }

  /** Один «язик» полум'я: 5 кубічних кривих, bend — відхилення верхівки вбік. */
  private static tongue(h: number, w: number, bend: number): Tongue {
    const path = new Path2D();
    let cursorY = 0;
    let top = 0;
    let bottom = 0;
    path.moveTo(-w, 0);

    const seg = (c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number) => {
      path.bezierCurveTo(c1x, c1y, c2x, c2y, x, y);
      for (let i = 1; i <= 8; i++) {
        const t = i / 8;
        const u = 1 - t;
        const py = u * u * u * cursorY + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * y;
        if (py < top) top = py;
        if (py > bottom) bottom = py;
      }
      cursorY = y;
    };

    seg(-w * 1.8, -h * 0.23, bend + w * 0.7, -h * 0.48, bend - w * 0.35, -h * 0.67);
    seg(bend - w * 1.1, -h * 0.81, bend + w * 0.35, -h * 0.95, bend + w * 1.6, -h);
    seg(bend + w * 0.15, -h * 0.88, bend + w * 2.0, -h * 0.75, bend + w * 0.85, -h * 0.56);
    seg(bend + w * 0.25, -h * 0.4, w * 1.6, -h * 0.2, w, 0);
    seg(w * 0.6, h * 0.06, -w * 0.6, h * 0.06, -w, 0);
    path.closePath();

    return { path, top, bottom };
  }

  /** Градієнт знизу вгору, прозорий на обох кінцях. */
  private static flameGradient(ctx: Ctx2D, shape: Tongue, alpha: number, layer: number) {
    const gradient = ctx.createLinearGradient(0, shape.bottom, 0, shape.top);
    const [br, bg, bb] = FLAME_BOTTOM[layer];
    const [mr, mg, mb] = FLAME_MIDDLE[layer];
    const [tr, tg, tb] = FLAME_TOP[layer];
    gradient.addColorStop(0, rgba(0, br, bg, bb));
    gradient.addColorStop(0.22, rgba(alpha, mr, mg, mb));
    gradient.addColorStop(0.75, rgba(alpha * TOP_ALPHA[layer], tr, tg, tb));
    gradient.addColorStop(1, rgba(0, tr, tg, tb));
    return gradient;
  }

  /** Три вкладені язики: зовнішній червоний, середній жовтий, внутрішній майже білий. */
  private flame(ctx: Ctx2D, x: number, y: number, h: number, w: number, bend: number, alpha: number) {
    ctx.save();
    ctx.translate(x, y);
    const layers: Array<[number, number, number, number, number]> = [
      [alpha * 0.8, 0, 1, 1, 1],
      [alpha, 1, 0.84, 0.63, 0.82],
      [alpha * 0.9, 2, 0.6, 0.27, 0.5],
    ];
    for (const [a, layer, hs, ws, bs] of layers) {
      const shape = MagicFire.tongue(h * hs, w * ws, bend * bs);
      ctx.fillStyle = MagicFire.flameGradient(ctx, shape, a, layer);
      ctx.fill(shape.path);
    }
    ctx.restore();
  }

  render(ctx: Ctx2D) {
    if (this.strength < 0.005) return;
    const s = this.ponySize;
    const power = clamp(this.strength, 0, 1);

    ctx.save();
    // Дзеркалення разом із поні, навколо її вертикальної осі.
    ctx.translate(32 + s * 0.5, 0);
    ctx.scale(this.facing, 1);
    ctx.translate(-(32 + s * 0.5), 0);

    if (!this.foreground) {
      // Нерівні переплетені пасма вогню піднімаються навколо тіла й за гривою.
      for (let i = 0; i < 14; i++) {
        const phase = this.time * 4 + i * 1.73;
        const x = 32 + s * (0.08 + (0.84 * i) / 13);
        const y = 56 + s * (0.8 + 0.035 * Math.sin(i * 2.4));
        const height =
          s * (0.38 + 0.33 * (0.5 + 0.5 * Math.sin(i * 2.17))) * (0.2 + 0.8 * power) *
          (0.9 + 0.1 * Math.sin(phase));
        const width = s * (0.025 + 0.012 * (0.5 + 0.5 * Math.sin(i * 3.1))) * (0.5 + 0.5 * power);
        const bend = s * 0.055 * Math.sin(phase * 0.7);
        const alpha = power * (0.65 + 0.3 * Math.sin(phase) * Math.sin(phase));
        this.flame(ctx, x, y, height, width, bend, alpha);
      }
      this.embers(ctx, 34, power * 0.55, s, true);
    } else {
      // Короткі язики біля хвоста й ніг — щоб не затуляти вираз обличчя.
      for (let i = 0; i < 7; i++) {
        const phase = this.time * 4.5 + i * 1.8;
        const x = 32 + s * (0.1 + 0.115 * i);
        const y = 56 + s * (0.87 - 0.06 * Math.sin(i * 2.1));
        const height = s * (0.17 + 0.08 * Math.sin(phase)) * (0.4 + 0.6 * power);
        this.flame(ctx, x, y, height, s * 0.018, s * 0.032 * Math.sin(phase * 0.8), power * 0.68);
      }
      this.embers(ctx, 72, power, s, false);
    }
    ctx.restore();
  }

  /**
   * Іскри. Псевдовипадковість — дробові частини добутків на золотий перетин і корені:
   * детерміновано (однакова картинка в тестах) і без видимого ритму.
   */
  private embers(ctx: Ctx2D, count: number, power: number, s: number, behind: boolean) {
    for (let i = 0; i < count; i++) {
      const speed = 0.32 + 0.5 * fract(i * 0.754877);
      const life = fract(this.time * speed + i * 0.618034);
      const seed = fract(i * 0.381966 + (behind ? 0.2 : 0));
      const drift = Math.sin(i * 2.3 + life * 5) * 0.06 + Math.sin(this.time * 1.7 + i) * 0.015;
      const x = 32 + s * (0.06 + 0.88 * seed + drift * life);
      const y = 56 + s * (0.94 - life * 1.02);
      const fade = Math.pow(Math.sin(Math.PI * life), 0.7) * power;
      const radius = (s / 210) * (0.55 + 1.15 * fract(i * 0.4142));

      // Ореол.
      const halo = ctx.createRadialGradient(x, y, 0, x, y, radius * 3.3);
      halo.addColorStop(0, rgba(fade * 0.36, 255, 147, 37));
      halo.addColorStop(1, rgba(0, 255, 147, 37));
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.ellipse(x, y, radius * 3.3, radius * 3.3, 0, 0, Math.PI * 2);
      ctx.fill();

      // Ядро.
      ctx.fillStyle = rgba(fade, 255, Math.round(196 + 45 * seed), Math.round(90 + 80 * seed));
      ctx.beginPath();
      ctx.ellipse(x, y, radius * 0.65, radius, 0, 0, Math.PI * 2);
      ctx.fill();

      // Кожна четверта тягне за собою хвіст.
      if (i % 4 === 0) {
        const tailY = y + s * (0.018 + 0.026 * speed);
        const tailX = x - s * 0.012 * Math.cos(life * 5 + i);
        const trail = ctx.createLinearGradient(0, tailY, 0, y);
        trail.addColorStop(0, rgba(0, 255, 114, 30));
        trail.addColorStop(1, rgba(fade * 0.8, 255, 230, 144));
        ctx.strokeStyle = trail;
        ctx.lineWidth = Math.max(0.6, (s / 210) * 0.85);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(x, y);
        ctx.stroke();
      }

      // Кожна сімнадцята яскраво спалахує хрестом.
      if (i % 17 === 0 && fade > 0.3) {
        ctx.strokeStyle = rgba(fade * 0.8, 255, 249, 204);
        ctx.lineWidth = (s / 210) * 0.65;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x - radius * 2.2, y);
        ctx.lineTo(x + radius * 2.2, y);
        ctx.moveTo(x, y - radius * 2.8);
        ctx.lineTo(x, y + radius * 2.8);
        ctx.stroke();
      }
    }
  }
}
