/**
 * Запускає геометричну частину self-test у Node, без браузера.
 * Canvas підміняється заглушками — перевіряється тільки математика й стан-машина.
 * Повний набір (включно з читанням пікселів) живе у браузері: /?self-test
 */
import { runGeometryTests, HeadlessHost } from '../dist/selftest.js';
import { Pony } from '../dist/pony.js';

// ─── мінімальні заглушки DOM ───────────────────────────────────────────────
class FakeImageData {
  constructor(a, b, c) {
    if (typeof a === 'number') {
      this.width = a; this.height = b; this.data = new Uint8ClampedArray(a * b * 4);
    } else {
      this.data = a; this.width = b; this.height = c;
    }
  }
}
const noop = () => {};
const fakeContext = () => new Proxy({}, {
  get(target, key) {
    if (key === 'getImageData') return (x, y, w, h) => new FakeImageData(w, h);
    if (key === 'createLinearGradient' || key === 'createRadialGradient') {
      return () => ({ addColorStop: noop });
    }
    if (key in target) return target[key];
    return noop;
  },
  set(target, key, value) { target[key] = value; return true },
});
globalThis.ImageData = FakeImageData;
globalThis.document = {
  createElement: () => ({ width: 0, height: 0, style: {}, getContext: fakeContext }),
};
globalThis.window = { devicePixelRatio: 1, innerWidth: 1920, innerHeight: 1040 };
globalThis.Path2D = class { constructor() {} moveTo() {} lineTo() {} bezierCurveTo() {} closePath() {} };

// ─── синтетичні спрайти ────────────────────────────────────────────────────
const CELL = 160;

function makeCell(index, flight) {
  const w = CELL, h = CELL;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const nx = x / w, ny = y / h, p = (y * w + x) * 4;
      // Ті самі зони, що їх шукає GlowFrame.
      const region =
        (nx > 0.39 && nx < 0.98 && ny > 0.06 && ny < 0.31) ||
        (nx > 0.72 && nx < 0.99 && ny > 0.24 && ny < 0.91) ||
        (nx > 0.40 && nx < 0.58 && ny > 0.41 && ny < 0.77) ||
        (nx > 0.02 && nx < 0.40 && ny > 0.35 && ny < 0.94) ||
        (flight && nx > 0.10 && nx < 0.66 && ny > 0.28 && ny < 0.53);
      if (region) { data[p] = 40; data[p + 1] = 30; data[p + 2] = 70; data[p + 3] = 255 }
    }
  }
  const closed = !flight && (index === 5 || index === 6 || index === 7);
  if (!closed) {
    // Тепла райдужка, трохи зміщена на кожному кадрі — щоб вирівнювання було видно.
    const cx = 0.73 + (index % 4) * 0.008;
    const cy = 0.30 + Math.sin(index) * 0.012;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const nx = x / w, ny = y / h;
        if (Math.hypot(nx - cx, ny - cy) > 0.04) continue;
        const p = (y * w + x) * 4;
        data[p] = 200; data[p + 1] = 120; data[p + 2] = 60; data[p + 3] = 255;
      }
    }
  }
  return new FakeImageData(data, w, h);
}

const makeAtlas = (flight) => ({
  pixels: Array.from({ length: 8 }, (_, i) => makeCell(i, flight)),
  frames: Array.from({ length: 8 }, () => ({ width: CELL, height: CELL })),
});

// ─── запуск ────────────────────────────────────────────────────────────────
const host = new HeadlessHost();
const pony = new Pony({
  host,
  canvas: { width: 0, height: 0, style: {}, getContext: fakeContext },
  ground: makeAtlas(false),
  flight: makeAtlas(true),
  pixelRatio: 1,
});

try {
  for (const line of runGeometryTests(pony, host)) console.log(line);

  // Smoke-прогін усього шляху малювання: ловить помилки в коді вогню та світла,
  // хоча самі пікселі на заглушках нічого не означають.
  let draws = 0;
  for (const size of [150, 210, 280]) {
    pony.size = size;
    pony.resizePet();
    for (const face of [-1, 1]) {
      pony.facing.x = pony.glowFacing.x = face;
      for (let f = 0; f < 16; f++) {
        pony.light.frame = f;
        pony.light.energy = 1;
        pony.light.time = f * 0.17;
        pony.petSource = f < 8 ? pony.frames[f] : pony.flyingFrames[f - 8];
        pony.eyeSource = pony.eyeMasks[f];
        pony.maneSource = pony.maneMasks[f];
        pony.eyeOpacity = 0.7;
        pony.maneOpacity = 0.35;
        pony.fire.strength = pony.sparks.strength = 1;
        pony.fire.time = pony.sparks.time = f * 0.31;
        pony.render();
        draws++;
      }
    }
  }
  console.log(`PASS: ${draws} повних проходів рендера (вогонь + іскри + світло) без помилок.`);
  console.log('\nГеометрія: OK');
} catch (error) {
  console.error(`FAIL: ${error.message}`);
  process.exitCode = 1;
}
