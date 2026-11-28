import type { Host } from './host.js';
import { distance, rectBottom, rectRight, type Pt, type Rect } from './math.js';
import { Pony } from './pony.js';
import type { Atlas } from './sprites.js';

/**
 * Порт Verify() з Pony.cs.
 *
 * Оригінал писав результат у verification.txt; тут він повертається рядком.
 * Перевірки розділені на дві групи:
 *   runGeometryTests — чиста математика й стан-машина (працює і в Node);
 *   runRenderTests   — читання пікселів справжнього рендера (потрібен Canvas).
 */

/** Хост без справжнього вікна. Емулює цілопіксельне «клацання» Electron/WinAPI. */
export class HeadlessHost implements Host {
  readonly position: Pt = { x: 0, y: 0 };
  private lastX = Number.NaN;
  private lastY = Number.NaN;

  constructor(
    public workArea: Rect = { left: 0, top: 0, width: 1920, height: 1040 },
    private readonly scale = 1,
  ) {}

  resize() {}

  place(x: number, y: number) {
    this.position.x = x;
    this.position.y = y;
  }

  moveSmooth(point: Pt): Pt {
    const deviceX = Math.round(point.x * this.scale);
    const deviceY = Math.round(point.y * this.scale);
    const snappedX = deviceX / this.scale;
    const snappedY = deviceY / this.scale;
    if (deviceX !== this.lastX || deviceY !== this.lastY) {
      this.lastX = deviceX;
      this.lastY = deviceY;
      this.position.x = snappedX;
      this.position.y = snappedY;
    }
    return { x: point.x - snappedX, y: point.y - snappedY };
  }

  resetMotionCache() {
    this.lastX = Number.NaN;
    this.lastY = Number.NaN;
  }

  close() {}
}

function check(condition: boolean, message: string) {
  if (!condition) throw new Error(message);
}

const SIZES = [150, 210, 280];
const FACINGS = [-1, 1];

function corners(area: Rect, width: number, height: number): Pt[] {
  return [
    { x: area.left, y: area.top },
    { x: rectRight(area) - width, y: area.top },
    { x: area.left, y: rectBottom(area) - height },
    { x: rectRight(area) - width, y: rectBottom(area) - height },
  ];
}

// ───────────────────────────────────────────────────────── геометрія і стан

export function runGeometryTests(pony: Pony, host: Host): string[] {
  const report: string[] = [];
  const area = host.workArea;

  // 1. Траєкторії перельоту: на екрані, точні кінці, нульова швидкість на кінцях.
  pony.size = 210;
  pony.resizePet();
  let paths = 0;
  for (const from of corners(area, pony.width, pony.height)) {
    for (const to of corners(area, pony.width, pony.height)) {
      pony.flightStart = from;
      pony.flightEnd = to;
      for (let n = 0; n <= 300; n++) {
        const p = pony.flightPosition(n / 300);
        check(
          p.x >= area.left - 0.01 && p.y >= area.top - 0.01 &&
          p.x + pony.width <= rectRight(area) + 0.01 && p.y + pony.height <= rectBottom(area) + 0.01,
          'Переліт виходить за робочу область',
        );
      }
      check(distance(pony.flightPosition(0), from) <= 0.01, 'Старт перельоту не збігається');
      check(distance(pony.flightPosition(1), to) <= 0.01, 'Фініш перельоту не збігається');
      const h = 0.0001;
      check(distance(pony.flightPosition(h), from) / h <= 0.01, 'Ривок швидкості на старті');
      check(distance(pony.flightPosition(1 - h), to) / h <= 0.01, 'Ривок швидкості на фініші');
      paths++;
    }
  }
  report.push(`PASS: ${paths} траєкторій × 301 семпл лишаються на екрані, точно потрапляють у кути й мають нульову швидкість на кінцях.`);

  // 2. Життєвий цикл: розгін → політ → приземлення.
  pony.clampToScreen();
  pony.autoFlight = false;
  pony.nextIdle = 100;
  pony.beginFlight();
  check(pony.charging && !pony.flying, 'Немає стадії розгону');
  for (let n = 0; n < 50; n++) pony.advance(0.04);
  check(pony.fire.strength > 0 && pony.charging, 'Під час розгону немає вогню');
  for (let n = 0; n < 10; n++) pony.advance(0.04);
  check(!pony.charging && pony.flying, 'Розгін не перейшов у політ');
  for (let n = 0; n < 1000 && pony.flying; n++) pony.advance(0.04);
  check(!pony.flying && !pony.charging, 'Політ не завершився приземленням');

  for (let kind = 1; kind <= 3; kind++) {
    pony.beginIdle(kind);
    const origin: Pt = { x: pony.left, y: pony.top };
    for (let n = 0; n < 300 && pony.idleKind !== 0; n++) {
      pony.advance(0.04);
      check(
        pony.left >= area.left && pony.top >= area.top &&
        pony.left + pony.width <= rectRight(area) && pony.top + pony.height <= rectBottom(area),
        `Idle-режим ${kind} вийшов за екран`,
      );
    }
    check(pony.idleKind === 0, `Idle-режим ${kind} не завершився`);
    check(distance({ x: pony.left, y: pony.top }, origin) <= 1.5, `Idle-режим ${kind} не повернувся`);
  }

  pony.react(5);
  pony.advance(0.1);
  check(pony.eyeOpacity > 0, 'Немає світіння на реакцію');
  pony.cancelMotion();
  pony.state = 4;
  pony.remainingSeconds = 100;
  pony.nextIdle = 100;
  pony.advance(0.04);
  check(
    pony.eyeOpacity === 0 && pony.maneOpacity === 0 && pony.fire.strength === 0 && pony.light.energy === 0,
    'Світіння лишилося у спокої',
  );
  pony.beginFlight();
  pony.cancelMotion();
  check(!pony.charging && !pony.flying && pony.idleKind === 0, 'Скасування руху не спрацювало');
  report.push('PASS: розгін → політ → приземлення; 3 idle-режими повертаються в точку старту й лишаються на екрані; у спокої світіння вимкнене; реакція вмикає світіння; переривання скасовує рух.');

  // 3. Петлі: на екрані, 2 оберти, орієнтація за тангенсом.
  let loopPaths = 0;
  for (const size of SIZES) {
    pony.size = size;
    pony.resizePet();
    for (const face of FACINGS) {
      pony.loopFacing = face;
      for (const origin of corners(area, pony.width, pony.height)) {
        for (let n = 0; n <= 200; n++) {
          const { point } = pony.loopPose(n / 200, origin);
          check(
            point.x >= area.left - 0.01 && point.y >= area.top - 0.01 &&
            point.x + pony.width <= rectRight(area) + 0.01 && point.y + pony.height <= rectBottom(area) + 0.01,
            'Петля виходить за екран',
          );
        }
        const last = pony.loopPose(1, origin);
        check(distance(pony.loopPose(0, origin).point, origin) <= 0.01, 'Петля не починається в точці старту');
        check(distance(last.point, origin) <= 0.01, 'Петля не повертається в точку старту');
        check(Math.abs(last.angle + face * 720) <= 0.01, 'Немає двох повних обертів');
        // Поні летить носом уперед: орієнтація збігається з тангенсом траєкторії.
        for (const t of [0.4, 0.47, 0.58, 0.69, 0.77]) {
          const { angle } = pony.loopPose(t, origin);
          const ahead = pony.loopPose(t + 0.0001, origin).point;
          const behind = pony.loopPose(t - 0.0001, origin).point;
          const length = Math.hypot(ahead.x - behind.x, ahead.y - behind.y);
          const forward = {
            x: face * Math.cos((angle * Math.PI) / 180),
            y: face * Math.sin((angle * Math.PI) / 180),
          };
          const dot = ((ahead.x - behind.x) / length) * forward.x + ((ahead.y - behind.y) / length) * forward.y;
          check(dot >= 0.999, 'Поні не слідує тангенсу петлі');
        }
        loopPaths++;
      }
    }
  }

  pony.size = 210;
  pony.resizePet();
  pony.clampToScreen();
  pony.beginIdle(2);
  for (let n = 0; n < 50; n++) pony.advance(0.04);
  pony.paused = true;
  const stoppedAngle = pony.aerialAngle;
  const stopped: Pt = { x: pony.left, y: pony.top };
  pony.advance(0.5);
  check(
    pony.aerialAngle === stoppedAngle && distance({ x: pony.left, y: pony.top }, stopped) <= 0.01,
    'Пауза не зупиняє пілотаж',
  );
  pony.paused = false;
  pony.cancelMotion();
  check(pony.aerialAngle === 0 && pony.idleKind === 0, 'Перерване обертання не скинулося');
  report.push(`PASS: ${loopPaths} петель × 201 семпл лишаються на екрані й повертаються в точку старту; орієнтація йде за траєкторією; 2 повних оберти; пауза та скасування працюють.`);

  // 4. Вирівнювання голови, кросфейд, дробові координати.
  pony.registration = { x: 0, y: 0 };
  pony.bobY = 0;
  let beforeJitter = 0;
  let afterJitter = 0;
  const anchor = pony.light.frames[4]!.eye;
  for (let frame = 8; frame < 16; frame++) {
    const eye = pony.light.frames[frame]!.eye;
    const shift = pony.registeredOffset(frame);
    afterJitter = Math.max(afterJitter, Math.hypot(
      (eye.x - anchor.x) * pony.size + shift.x,
      (eye.y - anchor.y) * pony.size + shift.y,
    ));
    if (frame > 8) {
      beforeJitter = Math.max(beforeJitter, distance(eye, pony.light.frames[frame - 1]!.eye) * pony.size);
    }
  }
  check(afterJitter <= 1e-6, 'Вирівнювання голови в польоті не спрацювало');

  pony.shownFrame = 4;
  pony.petSource = pony.frames[4];
  pony.selectPose(8, true, 0.001);
  check(pony.previousOpacity > 0 && pony.petOpacity > 0, 'Немає інтерполяції кадрів');
  pony.selectPose(8, true, 0.07);
  check(Math.abs(pony.petOpacity - 1) <= 1e-9 && pony.previousOpacity === 0, 'Перехід кадрів не завершився');
  check(pony.previousSource === null, 'Завершений перехід не очистив старий кадр');

  // Приземлення не має переривати активний помах крил.
  pony.shownFrame = 10;
  pony.petSource = pony.flyingFrames[2];
  pony.fadeElapsed = 0.02;
  pony.fadeDuration = 0.065;
  check(pony.selectPose(4, false, 0.01) === 10, 'Приземлення перериває перехід крил');
  pony.selectPose(4, false, 0.04);
  check(pony.selectPose(4, false, 0.01) === 4, 'Приземлення не відновилося після переходу крил');

  // На жодному кроці кросфейду обидва шари не бувають напівпрозорими одночасно.
  pony.shownFrame = 10;
  pony.petSource = pony.flyingFrames[2];
  pony.fadeElapsed = 0;
  pony.fadeDuration = 0.14;
  for (let n = 0; n < 7; n++) {
    pony.selectPose(10, false, 0.02);
    check(Math.max(pony.petOpacity, pony.previousOpacity) >= 0.999999, 'Кросфейд гасить обидва шари одночасно');
  }

  const target: Pt = { x: area.left + 0.125, y: area.top + 0.375 };
  const residue = host.moveSmooth(target);
  check(
    Math.abs(host.position.x + residue.x - target.x) <= 1e-6 &&
    Math.abs(host.position.y + residue.y - target.y) <= 1e-6,
    'Дробові координати втрачено',
  );
  report.push(`PASS: дрижання голови ${beforeJitter.toFixed(2)} → ${afterJitter.toFixed(4)} px; кросфейд не гасить обидва шари; завершений перехід очищає старий кадр; приземлення чекає на помах крил; дробові координати збережено.`);

  // 5. Структура світіння на всіх 16 позах.
  let strandTotal = 0;
  for (const data of pony.light.frames) {
    check(!!data, 'Немає даних світіння для кадру');
    check(data!.strands.length > 0, 'На якомусь кадрі немає пасом світла');
    check(data!.rimPixels < data!.hairPixels * 0.5, 'Rim-маска вкриває забагато волосся');
    strandTotal += data!.strands.length;
  }
  for (const closedFrame of [5, 6, 7]) {
    check(!pony.light.frames[closedFrame]!.hasEye, `Закрита повіка має райдужку на кадрі ${closedFrame}`);
  }
  report.push(`PASS: ${strandTotal} пасом світла на 16 позах; rim-маска вкриває менш ніж половину волосся; закриті очі (5, 6, 7) не дають райдужки.`);

  return report;
}

// ───────────────────────────────────────────────────── перевірки по пікселях

export function runRenderTests(pony: Pony): string[] {
  const report: string[] = [];

  /** Чи торкається намальоване краю полотна (тобто чи обрізалося). */
  const inspect = () => {
    const { data, width, height } = pony.readPixels();
    let visible = 0;
    let clipped = false;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const alpha = data[(y * width + x) * 4 + 3];
        if (alpha > 0) {
          visible++;
          if (x === 0 || y === 0 || x === width - 1 || y === height - 1) clipped = true;
        }
      }
    }
    return { clipped, visible };
  };

  const showPose = (f: number) => {
    pony.petSource = f < 8 ? pony.frames[f] : pony.flyingFrames[f - 8];
    pony.previousSource = null;
    pony.petOpacity = 1;
    pony.previousOpacity = 0;
    pony.eyeSource = pony.eyeMasks[f];
    pony.maneSource = pony.maneMasks[f];
    pony.eyeOpacity = 0.7;
    pony.maneOpacity = 0.35;
    pony.light.frame = f;
    pony.light.energy = 1;
    pony.light.eyesOn = pony.light.maneOn = true;
    pony.light.time = 0.9;
  };

  pony.cancelMotion();
  pony.hidden.clear();
  pony.aerialAngle = 0;
  pony.bobY = 0;
  pony.registration = { x: 0, y: 0 };
  pony.subpixel = { x: 0, y: 0 };

  // 1. Усі пози, розміри й напрями рендеряться й не обрізаються.
  let checks = 0;
  for (const size of SIZES) {
    pony.size = size;
    pony.resizePet();
    for (const face of FACINGS) {
      pony.facing.x = pony.glowFacing.x = face;
      pony.facing.y = pony.glowFacing.y = 1;
      for (let f = 0; f < 16; f++) {
        showPose(f);
        pony.render();
        const { clipped, visible } = inspect();
        check(!clipped, `Кадр ${f} обрізано на розмірі ${size}`);
        check(visible >= 100, `Порожній кадр ${f}`);
        checks++;
      }
    }
  }
  report.push(`PASS: ${checks} відрендерених кадрів зі світінням (16 поз × 3 розміри × 2 напрями), прозорі краї.`);

  // 2. Обернені пози (петля) теж не обрізаються.
  let poses = 0;
  pony.size = 210;
  pony.resizePet();
  pony.facing.x = pony.glowFacing.x = 1;
  for (let n = 0; n < 8; n++) {
    showPose(8 + n);
    pony.aerialAngle = n * 45;
    pony.render();
    check(!inspect().clipped, `Обернену позу ${n} обрізано`);
    poses++;
  }
  pony.aerialAngle = 0;
  report.push(`PASS: ${poses} обернених поз зі світлом мають прозорі краї.`);

  // 3. Вогонь та іскри на повну силу не обрізаються.
  let fireChecks = 0;
  for (const size of SIZES) {
    pony.size = size;
    pony.resizePet();
    for (const face of FACINGS) {
      for (let n = 0; n < 4; n++) {
        for (const fx of [pony.fire, pony.sparks]) {
          fx.strength = 1;
          fx.time = n * 0.37;
          fx.facing = face;
        }
        pony.render();
        check(!inspect().clipped, `Вогонь або іскри обрізано на розмірі ${size}`);
        fireChecks++;
      }
    }
  }
  pony.fire.strength = pony.sparks.strength = 0;
  report.push(`PASS: ${fireChecks} рендерів вогню/іскор на повну силу з прозорими краями.`);

  // 4. Детальне світло вмикається й рухається незалежно від масок.
  const glowSignature = () => {
    const hide = ['pet', 'previousPet', 'eyeGlow', 'maneGlow', 'fire', 'sparks'] as const;
    for (const layer of hide) pony.hidden.add(layer);
    pony.render();
    for (const layer of hide) pony.hidden.delete(layer);
    const { data } = pony.readPixels();
    let signature = 0;
    for (let p = 0; p < data.length; p++) signature += data[p] * (1 + (p % 97));
    return signature;
  };

  pony.size = 210;
  pony.resizePet();
  pony.glowFacing.x = pony.glowFacing.y = 1;
  pony.light.frame = 4;
  pony.light.energy = 1;
  pony.light.time = 0.2;

  pony.light.eyesOn = pony.light.maneOn = false;
  check(glowSignature() === 0, 'Вимкнене детальне світло видно');
  pony.light.eyesOn = true;
  check(glowSignature() !== 0, 'Немає деталей райдужки');
  pony.light.eyesOn = false;
  pony.light.maneOn = true;
  const firstSignature = glowSignature();
  check(firstSignature !== 0, 'Немає деталей пасом');
  pony.light.time = 1.2;
  check(glowSignature() !== firstSignature, 'Пакет світла не рухається пасмом');
  pony.light.maneOn = false;
  pony.light.eyesOn = true;
  for (const closedFrame of [5, 6, 7]) {
    pony.light.frame = closedFrame;
    check(glowSignature() === 0, `Закрита повіка світиться на кадрі ${closedFrame}`);
  }
  pony.light.frame = 4;
  pony.light.maneOn = true;
  report.push('PASS: вимкнене світло не видно; райдужка й грива світяться незалежно; пакети рухаються пасмами; закриті очі не світяться.');

  // 5. Тіло не блимає прозорим при приземленні.
  pony.facing.x = pony.facing.y = pony.glowFacing.x = pony.glowFacing.y = 1;
  pony.bobY = 0;
  pony.registration = { x: 0, y: 0 };
  pony.previousRegistration = pony.registeredOffset(11);

  const bodyPixels = () => {
    const hide = ['maneGlow', 'eyeGlow', 'light', 'fire', 'sparks'] as const;
    for (const layer of hide) pony.hidden.add(layer);
    pony.render();
    for (const layer of hide) pony.hidden.delete(layer);
    return pony.readPixels().data;
  };

  pony.petSource = pony.frames[4];
  pony.previousSource = pony.flyingFrames[3];
  pony.petOpacity = 0;
  pony.previousOpacity = 1;
  const oldPixels = bodyPixels();
  pony.petOpacity = 1;
  pony.previousOpacity = 0;
  const newPixels = bodyPixels();

  // Спрайти бувають трохи напівпрозорими навіть усередині тіла —
  // порівнюємо з реальним покриттям, а не з припущенням про альфу 255.
  const overlap: number[] = [];
  for (let p = 3; p < oldPixels.length; p += 4) {
    if (oldPixels[p] >= 230 && newPixels[p] >= 230) overlap.push(p);
  }
  check(overlap.length >= 100, 'Немає вибірки для перевірки приземлення');

  pony.shownFrame = 4;
  pony.fadeElapsed = 0;
  pony.fadeDuration = 0.14;
  pony.previousSource = pony.flyingFrames[3];
  for (let n = 0; n < 7; n++) {
    pony.selectPose(4, false, 0.02);
    const actual = bodyPixels();
    for (const p of overlap) {
      check(actual[p] >= Math.min(oldPixels[p], newPixels[p]) - 1, 'Тіло блимає прозорим при приземленні');
    }
  }
  report.push(`PASS: ${overlap.length} спільних пікселів тіла зберігають альфу протягом 7 рендерів приземлення.`);

  return report;
}

export function runSelfTest(ground: Atlas, flight: Atlas): string {
  const host = new HeadlessHost();
  const canvas = document.createElement('canvas');
  const pony = new Pony({ host, canvas, ground, flight, pixelRatio: 1 });
  const text = [...runGeometryTests(pony, host), ...runRenderTests(pony)].join('\n');
  console.log(text);
  return text;
}
