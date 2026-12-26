/* Puts the finished site in dist/: the pages as they are, and studio.js,
   which TypeScript writes from src/studio.ts right after this. Vercel
   runs it on every push (see vercel.json). */
import { cpSync, mkdirSync, readdirSync, rmSync } from 'node:fs';

const notPages = ['package.json', 'package-lock.json', 'tsconfig.json',
  'vercel.json', 'studio.js'];

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist');
for (const name of readdirSync('.')) {
  if (/\.(html|css|js|json)$/.test(name) && !notPages.includes(name))
    cpSync(name, `dist/${name}`);
}
cpSync('media', 'dist/media', { recursive: true });
