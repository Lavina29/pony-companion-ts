/**
 * Крос-платформна заміна `cp` у npm-скриптах: на Windows npm запускає
 * cmd.exe, де команди `cp` не існує.
 */
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const target = process.argv[2];

if (target === 'web') {
  await mkdir(join(root, 'dist'), { recursive: true });
  await copyFile(join(root, 'public', 'index.html'), join(root, 'dist', 'index.html'));
  console.log('dist/index.html');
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
