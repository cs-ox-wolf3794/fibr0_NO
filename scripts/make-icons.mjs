// Renders the cradle mark in favicon.svg to the PNG icons the web app manifest and iOS use.
// Usage: node scripts/make-icons.mjs   (needs the Playwright Chromium: npx playwright install chromium)
// Then run npm run build:modules, because the icons are part of the precache list.
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { ROOT } from './lib/site-files.mjs';

const favicon = await readFile(join(ROOT, 'favicon.svg'), 'utf8');
const mark = favicon.match(/<g[\s\S]*<\/g>/)?.[0];
const background = favicon.match(/<rect[^>]*fill="([^"]+)"/)?.[1];
if (!mark || !background) throw new Error('favicon.svg no longer has a <rect fill> and a <g> with the mark');

// A square with the mark in the middle; `pad` is the space around the 32-unit mark, in its units.
const square = (pad) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${32 + 2 * pad} ${32 + 2 * pad}">`
  + `<rect x="${-pad}" y="${-pad}" width="${32 + 2 * pad}" height="${32 + 2 * pad}" fill="${background}"/>${mark}</svg>`;

const ICONS = [
  // "any" purpose: the favicon itself, with its rounded corners.
  { file: 'icon-192.png', size: 192, svg: favicon },
  { file: 'icon-512.png', size: 512, svg: favicon },
  // Maskable: full bleed, the mark well inside the safe zone (a circle of 80 % of the width).
  { file: 'maskable-512.png', size: 512, svg: square(8) },
  // iOS rounds the corners itself and wants no transparency.
  { file: 'apple-touch-icon.png', size: 180, svg: square(3) },
];

await mkdir(join(ROOT, 'icons'), { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const { file, size, svg } of ICONS) {
  await page.setViewportSize({ width: size, height: size });
  const sized = svg.replace('<svg ', `<svg width="${size}" height="${size}" `);
  await page.setContent(`<!DOCTYPE html><html><body style="margin:0;background:transparent">${sized}</body></html>`);
  await page.locator('svg').screenshot({ path: join(ROOT, 'icons', file), omitBackground: true });
  console.log(`wrote icons/${file} (${size}x${size})`);
}
await browser.close();
