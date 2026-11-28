import { createSurface, surfaceFromImageData } from './math.js';

export interface Atlas {
  /** 8 кадрів як готові до малювання полотна. */
  frames: HTMLCanvasElement[];
  /** Ті самі кадри як пікселі — для аналізу світіння. */
  pixels: ImageData[];
}

/**
 * Прибирає напівпрозорий «пил» по краях спрайта.
 * Без цього високоякісне масштабування дає брудну облямівку.
 */
function cleanAlpha(data: ImageData) {
  const d = data.data;
  for (let p = 3; p < d.length; p += 4) {
    const a = d[p];
    d[p] = a <= 24 ? 0 : a < 80 ? ((a - 24) * 80) / 56 : a;
  }
}

/** Чи є в кадрі хоч щось непрозоре (C#: "Empty sprite cell"). */
function assertNotEmpty(data: ImageData, index: number) {
  const d = data.data;
  for (let p = 3; p < d.length; p += 4) if (d[p] > 40) return;
  throw new Error(`Порожня комірка спрайта: ${index}`);
}

/** Ріже атлас 4×2 на 8 кадрів однакового розміру. */
export function sliceAtlas(image: CanvasImageSource, width: number, height: number): Atlas {
  const { ctx } = createSurface(width, height);
  ctx.drawImage(image, 0, 0);
  const cw = Math.floor(width / 4);
  const ch = Math.floor(height / 2);
  const frames: HTMLCanvasElement[] = [];
  const pixels: ImageData[] = [];
  for (let i = 0; i < 8; i++) {
    const cell = ctx.getImageData((i % 4) * cw, Math.floor(i / 4) * ch, cw, ch);
    assertNotEmpty(cell, i);
    cleanAlpha(cell);
    pixels.push(cell);
    frames.push(surfaceFromImageData(cell));
  }
  return { frames, pixels };
}

export async function loadAtlas(url: string): Promise<Atlas> {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Не вдалося завантажити ${url}`));
    img.src = url;
  });
  return sliceAtlas(image, image.naturalWidth, image.naturalHeight);
}

/**
 * Запасний спрайт, якщо pony.png / flight.png відсутні.
 * Навмисно примітивний, але задовольняє очікування Glow: темна грива у «правильних»
 * зонах і тепла райдужка в зоні голови — щоб уся конвеєрна логіка світла працювала.
 */
export function placeholderAtlas(flight: boolean): Atlas {
  const cell = 256;
  const { canvas, ctx } = createSurface(cell * 4, cell * 2);
  for (let i = 0; i < 8; i++) {
    const ox = (i % 4) * cell;
    const oy = Math.floor(i / 4) * cell;
    const wobble = Math.sin(i * 1.1) * cell * 0.02;
    ctx.save();
    ctx.translate(ox, oy);

    // тіло
    ctx.fillStyle = '#f2dfc6';
    ctx.beginPath();
    ctx.ellipse(cell * 0.5, cell * 0.6 + wobble, cell * 0.3, cell * 0.2, 0, 0, Math.PI * 2);
    ctx.fill();
    // голова
    ctx.beginPath();
    ctx.ellipse(cell * 0.73, cell * 0.33, cell * 0.17, cell * 0.15, 0, 0, Math.PI * 2);
    ctx.fill();
    // ноги
    for (let leg = 0; leg < 4; leg++) {
      const lx = cell * (0.3 + leg * 0.13);
      const swing = flight ? 0 : Math.sin(i * 0.8 + leg) * cell * 0.03;
      ctx.fillRect(lx, cell * 0.72 + wobble, cell * 0.055, cell * 0.2 + swing);
    }
    // крила на кадрах польоту
    if (flight) {
      ctx.fillStyle = '#e6d2b5';
      ctx.beginPath();
      ctx.ellipse(cell * 0.42, cell * 0.4, cell * 0.22, cell * 0.08,
        Math.sin(i / 8 * Math.PI * 2) * 0.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // грива + хвіст: темні, у зонах, які шукає GlowFrame
    ctx.fillStyle = '#2c2144';
    ctx.beginPath();
    ctx.ellipse(cell * 0.68, cell * 0.18, cell * 0.22, cell * 0.1, -0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cell * 0.5, cell * 0.55, cell * 0.07, cell * 0.14, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cell * 0.2, cell * 0.65, cell * 0.12, cell * 0.22, 0.4, 0, Math.PI * 2);
    ctx.fill();
    // світліші пасма — щоб rim-маска мала за що зачепитися
    ctx.strokeStyle = '#4a3a6e';
    ctx.lineWidth = cell * 0.012;
    for (let k = 0; k < 6; k++) {
      ctx.beginPath();
      ctx.moveTo(cell * (0.5 + k * 0.07), cell * 0.12);
      ctx.quadraticCurveTo(cell * (0.62 + k * 0.06), cell * 0.2, cell * (0.86 - k * 0.02), cell * 0.26);
      ctx.stroke();
    }

    // око: тепле, у зоні nx .58..89 / ny .18..47 — на закритих кадрах (5,6,7) його немає
    const closed = i === 5 || i === 6 || i === 7;
    if (!closed) {
      ctx.fillStyle = '#d98b3c';
      ctx.beginPath();
      ctx.ellipse(cell * 0.76, cell * 0.31, cell * 0.035, cell * 0.045, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  return sliceAtlas(canvas, canvas.width, canvas.height);
}
