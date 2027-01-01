/* Puts the finished site in dist/: the pages as they are, and studio.js,
   which TypeScript writes from src/studio.ts right after this. Vercel
   runs it on every push (see vercel.json). */
import { cpSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';

const notPages = [
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'vercel.json',
  'studio.js',
];

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist');
for (const name of readdirSync('.')) {
  if (/\.(html|css|js|json)$/.test(name) && !notPages.includes(name))
    cpSync(name, `dist/${name}`);
}
cpSync('media', 'dist/media', { recursive: true });

/* A name for this version of the site. An open page looks at it now and
   then, and says when there is a newer one. */
writeFileSync(
  'dist/version.json',
  JSON.stringify({
    version: process.env.VERCEL_GIT_COMMIT_SHA || String(Date.now()),
    /* The public address. Previews have others, which only the owner of
       the Vercel project can open. */
    site: process.env.VERCEL_PROJECT_PRODUCTION_URL || '',
  }),
);
