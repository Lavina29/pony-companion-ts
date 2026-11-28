import { clamp, createSurface, fract, rgba, surfaceFromImageData, type Ctx2D, type Pt } from './math.js';

/**
 * Попіксельний аналіз одного кадру спрайта.
 *
 * Ідея: світло має йти по намальованих пасмах волосся та по райдужці,
 * а не заливати всю гриву суцільною плямою.
 *
 * ВАЖЛИВО: усі зони нижче — нормалізовані координати (0..1), підігнані під
 * конкретний спрайт. Якщо міняєте pony.png / flight.png — ці числа треба перевіряти.
 */
export class GlowFrame {
  /** Маска райдужки (розмивається при малюванні). */
  readonly eyeHalo: HTMLCanvasElement;
  /** Маска країв/гребенів гриви. */
  readonly maneRim: HTMLCanvasElement;

  readonly eye: Pt = { x: 0, y: 0 };
  eyeWidth = 0;
  eyeHeight = 0;
  hasEye = false;

  /** Пасма як ламані у нормалізованих координатах. */
  readonly strands: Pt[][] = [];
  /** Ті самі пасма як готові до обведення шляхи. */
  readonly lines: Path2D[] = [];

  hairPixels = 0;
  rimPixels = 0;
  eyePixels = 0;

  private readonly width: number;
  private readonly height: number;
  private readonly hair: Uint8Array;

  constructor(source: ImageData, flight: boolean) {
    const { width, height, data } = source;
    this.width = width;
    this.height = height;
    this.hair = new Uint8Array(width * height);

    const eyeMask = new ImageData(width, height);
    const rim = new ImageData(width, height);

    let total = 0;
    let weightedX = 0;
    let weightedY = 0;
    let minX = width;
    let maxX = 0;
    let minY = height;
    let maxY = 0;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = (y * width + x) * 4;
        const r = data[p];
        const g = data[p + 1];
        const b = data[p + 2];
        const a = data[p + 3];
        const nx = x / width;
        const ny = y / height;

        // Зони, де взагалі може бути грива/хвіст/чубчик (і крила на кадрах польоту).
        const region =
          (nx > 0.39 && nx < 0.98 && ny > 0.06 && ny < 0.31) ||
          (nx > 0.72 && nx < 0.99 && ny > 0.24 && ny < 0.91) ||
          (nx > 0.4 && nx < 0.58 && ny > 0.41 && ny < 0.77) ||
          (nx > 0.02 && nx < 0.4 && ny > 0.35 && ny < 0.94) ||
          (flight && nx > 0.1 && nx < 0.66 && ny > 0.28 && ny < 0.53);
        const dark = r < 112 && g < 78 && b < 125 && r < g * 2.2 + 12;

        if (region && dark && a > 150) {
          this.hair[y * width + x] = 1;
          this.hairPixels++;
        }

        const iris = nx > 0.58 && nx < 0.89 && ny > 0.18 && ny < 0.47 &&
          r > 115 && g > 85 && r > g * 1.08 && g > b * 1.12 && a > 160;
        if (iris) {
          eyeMask.data[p] = 255;
          eyeMask.data[p + 1] = 180;
          eyeMask.data[p + 2] = 105;
          eyeMask.data[p + 3] = a;
          // Центроїд ока, зважений за зеленим каналом — якір вирівнювання кадрів.
          total += g;
          weightedX += x * g;
          weightedY += y * g;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          this.eyePixels++;
        }
      }
    }

    this.hasEye = this.eyePixels >= 5;
    if (this.hasEye) {
      this.eye.x = weightedX / total / width;
      this.eye.y = weightedY / total / height;
      this.eyeWidth = (maxX - minX + 1) / width;
      this.eyeHeight = (maxY - minY + 1) / height;
    } else {
      eyeMask.data.fill(0);
    }

    // Світиться лише вузький край або «гребінь» пасма. Внутрішні темні ділянки
    // лишаються темними — інакше грива перетворилася б на суцільну пляму.
    for (let y = 3; y < height - 3; y++) {
      for (let x = 3; x < width - 3; x++) {
        const q = y * width + x;
        if (!this.hair[q]) continue;
        const p = q * 4;
        const g = data[p + 1];
        const edge =
          !this.hair[q - 2] || !this.hair[q + 2] ||
          !this.hair[q - width * 2] || !this.hair[q + width * 2];
        const gradient = Math.abs(g - data[p + 8 + 1]) + Math.abs(g - data[p - 8 + 1]);
        const ridge = gradient > 18 && g > 25;
        if (edge || ridge) {
          rim.data[p] = 255;
          rim.data[p + 1] = 170;
          rim.data[p + 2] = 85;
          rim.data[p + 3] = edge ? 105 : 60;
          this.rimPixels++;
        }
      }
    }

    this.eyeHalo = surfaceFromImageData(eyeMask);
    this.maneRim = surfaceFromImageData(rim);

    // Кубічні напрямні вздовж завитків. Кожен сегмент звіряється з реальними
    // пікселями волосся, тож «художня» крива автоматично обрізається по малюнку.
    this.add(0.45, 0.16, 0.57, 0.07, 0.62, 0.25, 0.85, 0.2);
    this.add(0.48, 0.19, 0.6, 0.13, 0.67, 0.29, 0.89, 0.24);
    this.add(0.55, 0.12, 0.73, 0.05, 0.96, 0.17, 0.9, 0.33);
    this.add(0.8, 0.27, 0.91, 0.3, 0.74, 0.42, 0.84, 0.51);
    this.add(0.85, 0.36, 0.72, 0.47, 0.96, 0.64, 0.81, 0.73);
    this.add(0.83, 0.52, 0.95, 0.69, 0.76, 0.81, 0.91, 0.78);
    this.add(0.78, 0.59, 0.72, 0.74, 0.84, 0.9, 0.94, 0.78);
    this.add(0.49, 0.45, 0.4, 0.51, 0.46, 0.64, 0.52, 0.67);
    this.add(0.52, 0.53, 0.44, 0.61, 0.55, 0.7, 0.42, 0.72);
    this.add(0.28, 0.44, 0.31, 0.61, 0.12, 0.59, 0.16, 0.82);
    this.add(0.25, 0.52, 0.17, 0.65, 0.25, 0.72, 0.08, 0.86);
    this.add(0.2, 0.56, 0.11, 0.67, 0.11, 0.83, 0.04, 0.8);
    if (flight) {
      this.add(0.72, 0.28, 0.53, 0.22, 0.52, 0.43, 0.28, 0.37);
      this.add(0.66, 0.32, 0.49, 0.3, 0.37, 0.48, 0.14, 0.48);
      this.add(0.56, 0.36, 0.44, 0.38, 0.39, 0.49, 0.12, 0.59);
    }
  }

  private isHair(point: Pt): boolean {
    const x = Math.floor(point.x * this.width);
    const y = Math.floor(point.y * this.height);
    if (x < 1 || y < 1 || x >= this.width - 1 || y >= this.height - 1) return false;
    const q = y * this.width + x;
    return !!(this.hair[q] || this.hair[q - 1] || this.hair[q + 1]);
  }

  private add(
    x0: number, y0: number, x1: number, y1: number,
    x2: number, y2: number, x3: number, y3: number,
  ) {
    let run: Pt[] = [];
    for (let i = 0; i <= 120; i++) {
      const t = i / 120;
      const u = 1 - t;
      const point: Pt = {
        x: u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
        y: u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3,
      };
      if (this.isHair(point)) run.push(point);
      else run = this.flush(run);
    }
    this.flush(run);
  }

  /** Відрізок коротший за 8 точок — це шум, а не пасмо. */
  private flush(run: Pt[]): Pt[] {
    if (run.length >= 8) {
      this.strands.push(run);
      const line = new Path2D();
      line.moveTo(run[0].x, run[0].y);
      for (let i = 1; i < run.length; i++) line.lineTo(run[i].x, run[i].y);
      this.lines.push(line);
    }
    return [];
  }
}

interface Pen { style: string; width: number }

const pen = (opacity: number, r: number, g: number, b: number, width: number): Pen => ({
  style: rgba(opacity, r, g, b),
  width,
});

function applyPen(ctx: Ctx2D, p: Pen) {
  ctx.strokeStyle = p.style;
  ctx.lineWidth = p.width;
  ctx.lineCap = 'round';
}

/** Анімоване «гостре» світло: пакети, що біжать по пасмах, і деталі ока. */
export class DetailedGlow {
  readonly frames: Array<GlowFrame | null> = new Array(16).fill(null);
  frame = 0;
  time = 0;
  energy = 0;
  eyesOn = true;
  maneOn = true;

  /** size — сторона квадратного «тіла» поні у пікселях. */
  render(ctx: Ctx2D, size: number) {
    if (this.energy < 0.005 || this.frame < 0 || this.frame >= 16) return;
    const data = this.frames[this.frame];
    if (!data) return;

    const s = size;
    const power = Math.min(1, this.energy);
    const pulse = 0.86 + 0.14 * Math.sin(this.time * 8);

    if (this.maneOn) {
      ctx.save();
      ctx.scale(s, s); // далі всі координати й товщини — нормалізовані

      const bloom = pen(power * 0.1, 255, 149, 39, 0.018);
      const strand = pen(power * 0.53, 255, 188, 80, 0.0036);
      const core = pen(power * 0.45, 255, 239, 175, 0.0012);

      // Пера звуженого «пакета» будуються раз на кадр і перевикористовуються.
      const packetBloom: Pen[] = [];
      const packetWarm: Pen[] = [];
      const packetCore: Pen[] = [];
      for (let i = 0; i < 10; i++) {
        const a = (power * (i + 1) * pulse) / 10;
        packetBloom.push(pen(a * 0.15, 255, 159, 38, 0.014));
        packetWarm.push(pen(a, 255, 227, 143, 0.0042));
        packetCore.push(pen(a * 0.95, 255, 255, 222, 0.0015));
      }

      for (let k = 0; k < data.strands.length; k++) {
        const points = data.strands[k];
        const line = data.lines[k];
        for (const p of [bloom, strand, core]) {
          applyPen(ctx, p);
          ctx.stroke(line);
        }

        // Звужений пакет світла біжить уздовж кривої, а не заливає її.
        const head = fract(this.time * (0.34 + (k % 4) * 0.055) + k * 0.267);
        const center = Math.floor(head * (points.length - 1));
        for (let j = Math.max(1, center - 9); j <= center; j++) {
          const level = 9 - (center - j);
          for (const list of [packetBloom, packetWarm, packetCore]) {
            applyPen(ctx, list[level]);
            ctx.beginPath();
            ctx.moveTo(points[j - 1].x, points[j - 1].y);
            ctx.lineTo(points[j].x, points[j].y);
            ctx.stroke();
          }
        }

        // Кожне четверте пасмо несе яскраву головку з блиском.
        if (k % 4 === 0) {
          const p = points[center];
          const a = power * 0.65 * Math.pow(Math.sin(head * Math.PI), 2);
          const r = 0.004;
          ctx.fillStyle = rgba(a * 0.16, 255, 171, 55);
          ctx.beginPath();
          ctx.arc(p.x, p.y, r * 3, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = rgba(a, 255, 249, 206);
          ctx.beginPath();
          ctx.arc(p.x, p.y, r * 0.55, 0, Math.PI * 2);
          ctx.fill();
          applyPen(ctx, pen(a * 0.65, 255, 240, 182, 0.001));
          ctx.beginPath();
          ctx.moveTo(p.x - r * 1.7, p.y);
          ctx.lineTo(p.x + r * 1.7, p.y);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    if (this.eyesOn && data.hasEye) {
      const px = data.eye.x * s;
      const py = data.eye.y * s;
      const rx = Math.max(1.1, data.eyeWidth * s * 0.37);
      const ry = Math.max(0.8, data.eyeHeight * s * 0.28);
      const a = power * pulse;

      const fillEllipse = (style: string, ex: number, ey: number) => {
        ctx.fillStyle = style;
        ctx.beginPath();
        ctx.ellipse(px, py, ex, ey, 0, 0, Math.PI * 2);
        ctx.fill();
      };

      fillEllipse(rgba(a * 0.08, 255, 143, 34), rx * 3.2, ry * 3.2);
      fillEllipse(rgba(a * 0.17, 255, 190, 70), rx * 1.7, ry * 1.7);

      // Яскравий обідок райдужки + ядро + білий блік.
      applyPen(ctx, pen(a * 0.8, 255, 221, 131, Math.max(0.5, s * 0.0022)));
      ctx.beginPath();
      ctx.ellipse(px, py, rx * 0.73, ry * 0.86, 0, 0, Math.PI * 2);
      ctx.stroke();
      fillEllipse(rgba(a * 0.55, 255, 213, 112), rx * 0.46, ry * 0.66);

      const glintX = px + rx * 0.15;
      const glintY = py - ry * 0.25;
      ctx.fillStyle = rgba(a, 255, 255, 227);
      ctx.beginPath();
      ctx.ellipse(glintX, glintY, Math.max(0.55, rx * 0.24), Math.max(0.5, ry * 0.27), 0, 0, Math.PI * 2);
      ctx.fill();

      // Горизонтальний промінь, що згасає на обох кінцях.
      const extent = s * 0.052;
      const streak = ctx.createLinearGradient(px - extent, py, px + extent, py);
      streak.addColorStop(0, rgba(0, 255, 199, 90));
      streak.addColorStop(0.5, rgba(clamp(a * 0.686, 0, 1), 255, 234, 165));
      streak.addColorStop(1, rgba(0, 255, 199, 90));
      ctx.strokeStyle = streak;
      ctx.lineWidth = Math.max(0.6, s * 0.0025);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px - extent, py);
      ctx.lineTo(px + extent, py);
      ctx.stroke();

      // Короткий різкий вертикальний спалах.
      const flare = a * Math.pow(0.5 + 0.5 * Math.sin(this.time * 6), 4);
      applyPen(ctx, pen(flare * 0.8, 255, 255, 224, s * 0.0018));
      ctx.beginPath();
      ctx.moveTo(glintX, glintY - s * 0.014);
      ctx.lineTo(glintX, glintY + s * 0.014);
      ctx.stroke();
    }
  }
}

export { createSurface };
