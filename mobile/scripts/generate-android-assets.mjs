// Renders MORPHIOSE launcher icons, splash screens and the notification icon for the Android app.
// Source of truth: the extension's mark (src/public/icon/icon.svg).
// Usage: node mobile/scripts/generate-android-assets.mjs
import { chromium } from 'playwright';
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const res = path.join(root, 'mobile/android/app/src/main/res');
const mark = 'M34 94V36h12l18 28 18-28h12v58H82V58L64 84 46 58v36z';
const defs = '<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0B1A12"/><stop offset="1" stop-color="#020604"/></linearGradient><linearGradient id="m" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#B9FFD6"/><stop offset="1" stop-color="#00E676"/></linearGradient><radialGradient id="glow"><stop offset="0" stop-color="#00E676" stop-opacity=".35"/><stop offset="1" stop-color="#00E676" stop-opacity="0"/></radialGradient></defs>';
const full = await readFile(path.join(root, 'src/public/icon/icon.svg'), 'utf8');
// Adaptive foreground: 108dp canvas, artwork inside the 66dp safe zone.
const foreground = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108">${defs}<circle cx="54" cy="54" r="34" fill="url(#glow)"/><g transform="translate(54 54) scale(.5) translate(-64 -64)"><path d="${mark}" fill="url(#m)"/><circle cx="64" cy="22" r="5" fill="#00E676"/></g></svg>`;
const round = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">${defs}<circle cx="64" cy="64" r="62" fill="url(#bg)"/><circle cx="64" cy="64" r="61.5" fill="none" stroke="#00E676" stroke-opacity=".45"/><circle cx="64" cy="64" r="40" fill="url(#glow)"/><g transform="translate(64 66) scale(.78) translate(-64 -64)"><path d="${mark}" fill="url(#m)"/><circle cx="64" cy="22" r="5" fill="#00E676"/></g></svg>`;
const splash = (w, h) => { const s = Math.min(w, h) * 0.26; return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${defs}<rect width="${w}" height="${h}" fill="#030806"/><circle cx="${w / 2}" cy="${h / 2}" r="${s * 1.4}" fill="url(#glow)"/><g transform="translate(${w / 2 - s / 2} ${h / 2 - s / 2}) scale(${s / 128})">${full.replace(/<\/?svg[^>]*>/g, '').replace(/<defs>[\s\S]*?<\/defs>/, '')}</g></svg>`; };

const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const browser = await chromium.launch();
const page = await browser.newPage();
async function render(svg, width, height, file) {
  await page.setViewportSize({ width, height });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${width}" height="${height}" `)}</body></html>`);
  await page.locator('svg').first().screenshot({ path: file, omitBackground: true });
}
for (const [density, scale] of Object.entries(densities)) {
  const dir = path.join(res, `mipmap-${density}`);
  await mkdir(dir, { recursive: true });
  await render(full.replace(/<defs>/, '<defs>'), 48 * scale, 48 * scale, path.join(dir, 'ic_launcher.png'));
  await render(round, 48 * scale, 48 * scale, path.join(dir, 'ic_launcher_round.png'));
  await render(foreground, 108 * scale, 108 * scale, path.join(dir, 'ic_launcher_foreground.png'));
}
// Splash images: keep each existing file's dimensions.
for (const folder of (await readdir(res)).filter((name) => name.startsWith('drawable'))) {
  const file = path.join(res, folder, 'splash.png');
  let header;
  try { header = await readFile(file); } catch { continue; }
  const width = header.readUInt32BE(16); const height = header.readUInt32BE(20);
  await page.setViewportSize({ width, height });
  await page.setContent(`<html><body style="margin:0;background:#030806">${splash(width, height)}</body></html>`);
  await page.screenshot({ path: file, clip: { x: 0, y: 0, width, height } });
}
await browser.close();

await writeFile(path.join(res, 'values/ic_launcher_background.xml'), '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#04100A</color>\n    <color name="splash_background">#030806</color>\n</resources>\n');
// Status-bar notification icon: white silhouette of the mark (Android tints it).
await writeFile(path.join(res, 'drawable/ic_stat_morphiose.xml'), `<?xml version="1.0" encoding="utf-8"?>\n<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="24dp" android:height="24dp" android:viewportWidth="128" android:viewportHeight="128">\n    <path android:fillColor="#FFFFFFFF" android:pathData="${mark}"/>\n    <path android:fillColor="#FFFFFFFF" android:pathData="M64,17a5,5 0,1 1,0 10a5,5 0,1 1,0 -10z"/>\n</vector>\n`);
console.log('Android icons, splash screens and notification icon written.');
