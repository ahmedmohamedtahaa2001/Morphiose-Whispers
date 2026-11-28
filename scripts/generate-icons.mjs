// Renders the MORPHIOSE mark (src/public/icon/icon.svg) to the PNG sizes Chrome needs.
// Usage: node scripts/generate-icons.mjs
import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const dir = path.join(process.cwd(), 'src/public/icon');
const svg = await readFile(path.join(dir, 'icon.svg'), 'utf8');
const browser = await chromium.launch();
const page = await browser.newPage();
for (const size of [16, 32, 48, 128]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
  await page.locator('svg').screenshot({ path: path.join(dir, `${size}.png`), omitBackground: true });
}
await browser.close();
console.log('Icons written to src/public/icon');
