/**
 * Перевіряє, чи зони пошуку гриви та ока в GlowFrame збігаються з реальним артом.
 * Запуск: node scripts/inspect-sprites.mjs
 */
import { readFileSync } from 'node:fs';
import { decodePng } from './png.mjs';

class FakeImageData {
  constructor(a, b, c) {
    if (typeof a === 'number') { this.width = a; this.height = b; this.data = new Uint8ClampedArray(a * b * 4) }
    else { this.data = a; this.width = b; this.height = c }
  }
}
const noop = () => {};
globalThis.ImageData = FakeImageData;
globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => new Proxy({}, { get: () => noop, set: () => true }) }) };
globalThis.Path2D = class { moveTo() {} lineTo() {} };

const { GlowFrame } = await import('../dist/glow.js');

function cells(path) {
  const img = decodePng(readFileSync(path));
  const cw = Math.floor(img.width / 4), ch = Math.floor(img.height / 2);
  return Array.from({ length: 8 }, (_, i) => {
    const ox = (i % 4) * cw, oy = Math.floor(i / 4) * ch;
    const out = new Uint8ClampedArray(cw * ch * 4);
    for (let y = 0; y < ch; y++) {
      const from = ((oy + y) * img.width + ox) * 4;
      out.set(img.data.subarray(from, from + cw * 4), y * cw * 4);
    }
    for (let p = 3; p < out.length; p += 4) {
      const a = out[p];
      out[p] = a <= 24 ? 0 : a < 80 ? ((a - 24) * 80) / 56 : a;
    }
    return new FakeImageData(out, cw, ch);
  });
}

/** Межі непрозорого вмісту в нормалізованих координатах. */
function bounds(cell) {
  let minX = cell.width, maxX = 0, minY = cell.height, maxY = 0;
  for (let y = 0; y < cell.height; y++) for (let x = 0; x < cell.width; x++) {
    if (cell.data[(y * cell.width + x) * 4 + 3] > 40) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  return { x0: minX / cell.width, x1: maxX / cell.width, y0: minY / cell.height, y1: maxY / cell.height };
}

const ground = cells('assets/pony.png');
const flight = cells('assets/flight.png');
console.log(`комірка: ${ground[0].width}×${ground[0].height}\n`);
console.log('кадр  bbox(x0..x1, y0..y1)            hair    rim   rim%  eye  eye(nx,ny)      пасом');
console.log('─'.repeat(92));

for (let i = 0; i < 16; i++) {
  const cell = i < 8 ? ground[i] : flight[i - 8];
  const b = bounds(cell);
  const g = new GlowFrame(cell, i >= 8);
  const rimPct = g.hairPixels ? ((100 * g.rimPixels) / g.hairPixels).toFixed(0) : '—';
  const eye = g.hasEye ? `${g.eye.x.toFixed(2)},${g.eye.y.toFixed(2)}` : '   —   ';
  console.log(
    `${String(i).padStart(4)}  ` +
    `${b.x0.toFixed(2)}..${b.x1.toFixed(2)}, ${b.y0.toFixed(2)}..${b.y1.toFixed(2)}   ` +
    `${String(g.hairPixels).padStart(6)} ${String(g.rimPixels).padStart(6)} ${String(rimPct).padStart(5)}% ` +
    `${String(g.eyePixels).padStart(5)} ${eye.padStart(12)} ${String(g.strands.length).padStart(6)}`,
  );
}
