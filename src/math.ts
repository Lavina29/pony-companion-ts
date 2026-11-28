export type Ctx2D = CanvasRenderingContext2D;

export interface Pt { x: number; y: number }

/** Робоча область екрана (аналог SystemParameters.WorkArea). */
export interface Rect { left: number; top: number; width: number; height: number }

export const rectRight = (r: Rect) => r.left + r.width;
export const rectBottom = (r: Rect) => r.top + r.height;

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** C#: Fraction/Fract — дробова частина, завжди невід'ємна. */
export const fract = (x: number) => x - Math.floor(x);

/** C#: Smooth — smoothstep 5-го порядку, нульова швидкість на обох кінцях. */
export const smooth = (t: number) => {
  t = clamp(t, 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
};

export const lerp = (a: Pt, b: Pt, t: number): Pt => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

export const distance = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** C#: Tint(alpha, r, g, b) — альфа 0..1 замість байта. */
export const rgba = (alpha: number, r: number, g: number, b: number) =>
  `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1)})`;

/** Дзеркалення/масштаб навколо точки — заміна ScaleTransform з CenterX/CenterY. */
export function scaleAbout(ctx: Ctx2D, cx: number, cy: number, sx: number, sy: number) {
  ctx.translate(cx, cy);
  ctx.scale(sx, sy);
  ctx.translate(-cx, -cy);
}

/** Обертання навколо точки — заміна RotateTransform з CenterX/CenterY. */
export function rotateAbout(ctx: Ctx2D, cx: number, cy: number, degrees: number) {
  ctx.translate(cx, cy);
  ctx.rotate((degrees * Math.PI) / 180);
  ctx.translate(-cx, -cy);
}

/** Один допоміжний спосіб створити растрову поверхню (заміна RenderTargetBitmap/BitmapSource). */
export function createSurface(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2D context unavailable');
  return { canvas, ctx };
}

export function surfaceFromImageData(data: ImageData) {
  const { canvas, ctx } = createSurface(data.width, data.height);
  ctx.putImageData(data, 0, 0);
  return canvas;
}
