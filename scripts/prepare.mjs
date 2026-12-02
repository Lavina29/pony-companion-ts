/**
 * Крос-платформна заміна `cp` у npm-скриптах: на Windows npm запускає
 * cmd.exe, де команди `cp` не існує.
 */
import { copyFile, mkdir, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const target = process.argv[2];

/** Сторінки-рендерери: по одній на вікно Electron. */
const PAGES = ['index.html', 'baner.html'];

async function copySprites(dist) {
  let names = [];
  try {
    names = (await readdir(join(root, 'assets'))).filter((n) => n.toLowerCase().endsWith('.png'));
  } catch {
    // папки assets немає — не біда, увімкнеться запасний спрайт
  }
  for (const name of names) await copyFile(join(root, 'assets', name), join(dist, name));
  if (names.length) console.log(`assets → dist: ${names.join(', ')}`);
  else console.log('assets/*.png не знайдено — буде запасний згенерований спрайт');
}

if (target === 'web') {
  const dist = join(root, 'dist');
  await mkdir(dist, { recursive: true });
  for (const page of PAGES) {
    await copyFile(join(root, 'public', page), join(dist, page));
    console.log(`dist/${page}`);
  }
  await copySprites(dist);
} else if (target === 'electron') {
  // Корінний package.json має "type": "module", а головний процес Electron
  // компілюється в CommonJS. Без цього файлу Node прочитає build/main.js
  // як ESM і впаде на "exports is not defined".
  await mkdir(join(root, 'build'), { recursive: true });
  await writeFile(join(root, 'build', 'package.json'), '{ "type": "commonjs" }\n');
  console.log('build/package.json');
} else {
  console.error('usage: node scripts/prepare.mjs web|electron');
  process.exit(1);
}
