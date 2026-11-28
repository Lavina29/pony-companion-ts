# Pony Companion — TypeScript

Порт WPF-застосунку `Pony Companion` (C#) на TypeScript + Canvas 2D.
Прозоре вікно поверх усіх інших, у якому живе анімована поні: ходить по екрану,
перелітає між кутами, крутить мертву петлю, світиться гривою й очима та горить
магічним вогнем.

## Що куди лягло

| Було (C#/WPF) | Стало (TypeScript) |
|---|---|
| `Fire.cs` — `MagicFire` | `src/fire.ts` |
| `Glow.cs` — `GlowFrame`, `DetailedGlow` | `src/glow.ts` |
| `Pony.cs` — стан-машина й рендер | `src/pony.ts` |
| `Pony.cs` — нарізка атласів | `src/sprites.ts` |
| `Pony.cs` — `Window` + `SetWindowPos` | `src/host.ts`, `electron/` |
| `Pony.cs` — `Verify()` | `src/selftest.ts` |
| — | `src/math.ts` — спільні хелпери |

## Відповідність API

| WPF | Canvas 2D |
|---|---|
| `DrawingContext` | `CanvasRenderingContext2D` |
| `StreamGeometry` + `BezierTo` | `Path2D` + `bezierCurveTo` |
| `LinearGradientBrush` / `RadialGradientBrush` | `createLinearGradient` / `createRadialGradient` |
| `BitmapSource`, `CroppedBitmap`, `FormatConvertedBitmap` | `ImageData` + офскрин-полотно |
| `BlurEffect` | `ctx.filter = 'blur(Npx)'` |
| `Opacity` на елементі | `ctx.globalAlpha` |
| `TransformGroup` (registration → facing → bob) | `translate` / `scale` у тому ж порядку |
| `RenderTransformOrigin="0.5,0.5"` | `scaleAbout(cx, cy, …)` |
| `CompositionTarget.Rendering` | `requestAnimationFrame` |
| `SystemParameters.WorkArea` | `Host.workArea` |
| `RenderTargetBitmap` + `CopyPixels` | `ctx.getImageData` |
| `Freeze()` | не потрібне |

Один істотний нюанс: **BGRA → RGBA**. WPF читав `Bgra32`, у `ImageData` порядок
RGBA, тож усі попіксельні умови в `glow.ts` і `sprites.ts` читають канали в
іншому порядку (значення кольорів ті самі).

Другий: `BlurEffect.Radius` — це радіус ядра, а CSS `blur(Npx)` — сигма.
Числа 4 і 3 лишені як є, тож розмиття трохи м'якше за оригінал
(константи `EYE_BLUR` / `MANE_BLUR` у `src/pony.ts`).

## Субпіксельний рух

У C# це був P/Invoke `SetWindowPos` + залишок у `TranslateTransform`.
Тут та сама ідея, але за інтерфейсом `Host`:

* `BrowserHost` — «вікно» це позиційований `div`, CSS-трансформи й так дробові,
  тож залишок завжди `{0, 0}`;
* `ElectronHost` — прив'язує координату до цілого **пристроєвого** пікселя
  (`devicePixelRatio`), а дробовий залишок повертає викликачеві, який зсуває ним
  вміст полотна. Точний аналог оригіналу.

## Запуск

```bash
npm install          # обов'язково перший раз: звідси береться tsc
npm run build        # зібрати (саме `npm run`, не `npm build`)
npm run serve        # http://localhost:5173 — демо у браузері
npm test             # геометричні self-test'и у Node, без браузера
npm start            # десктопна поні через Electron
```

Скрипти крос-платформні: замість `cp` використовується `scripts/prepare.mjs`,
бо на Windows `npm run` запускає `cmd.exe`, де команди `cp` немає.

### Спрайти

Покладіть `pony.png` і `flight.png` (атласи 4×2, 8 кадрів) у папку `assets/` —
`npm run build` сам скопіює їх у `dist/`. Якщо їх немає, вмикається примітивний
згенерований спрайт: застосунок запуститься, але виглядатиме як заглушка.

У `.gitignore` стоїть `assets/*.png`, щоб чужий арт не потрапив у публічний
репозиторій випадково. Якщо права дозволяють — приберіть цей рядок.

Розкладка кадрів (успадкована від оригіналу):

| Кадри | `pony.png` | `flight.png` |
|---|---|---|
| 0–3 | цикл ходьби | цикл помаху крил |
| 4 | спокій (якір вирівнювання) | |
| 5–7 | реакції та сон, **очі заплющені** | |

Умова про заплющені очі на кадрах 5–7 — не косметична: `GlowFrame` не знаходить
там райдужки, і self-test окремо перевіряє, що повіка не світиться.

Перевірити, чи ваш арт узгоджений із зонами пошуку гриви й ока:

```bash
node scripts/inspect-sprites.mjs
```

Скрипт друкує по кожному з 16 кадрів: межі вмісту, кількість пікселів волосся,
частку rim-маски, розмір і центр ока та число знайдених пасом.

## Self-test

Порт `Verify()` розділений надвоє:

* `runGeometryTests` — траєкторії, петлі, стан-машина, вирівнювання кадрів,
  кросфейд, структура світіння. Працює в Node (`npm test`).
* `runRenderTests` — читання реальних пікселів: обрізання по краях вікна,
  сигнатура світіння, альфа тіла при приземленні. Потрібен справжній Canvas:
  відкрийте `http://localhost:5173/?self-test`.

Оригінал писав результат у `verification.txt` і зберігав прев'ю-PNG;
тут звіт повертається рядком і друкується.

## Відомі обмеження порту

1. **Магічні константи лишилися магічними.** Зони пошуку гриви й ока в
   `glow.ts` та 15 кривих Безьє підігнані під конкретний спрайт — заміна
   `pony.png` зламає світіння, і жоден тест цього не зловить.
2. **Алокації в циклі рендера.** Як і в оригіналі, `fire.ts` створює `Path2D` і
   градієнти на кожен кадр для кожної іскри. Свідомо не оптимізовано, щоб код
   лишався порядково звіряним з C#; це перше місце для оптимізації.
3. **Прев'ю-PNG із `Verify()` не портовані** — у браузері немає файлової системи.
4. **Зони в `glow.ts` не перевіряються автоматично під новий арт.** Для цього є
   `scripts/inspect-sprites.mjs` — запускайте його після заміни спрайтів.
