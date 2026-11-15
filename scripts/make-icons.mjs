// Renders public/favicon.svg into the PNG app icons used by manifest.webmanifest / apple-touch-icon.
// Usage: node scripts/make-icons.mjs
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
const svg = readFileSync('public/favicon.svg', 'utf8');
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
const page = await browser.newPage();
// full-bleed: square, no rounded corners (the OS masks the icon); maskable gets a ~20% safe zone.
const full = svg.replace('rx="14" ', '');
const render = async (file, size, inner, pad) => {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:#0d1218;display:grid;place-items:center;width:${size}px;height:${size}px">
    <div style="width:${size - 2 * pad}px;height:${size - 2 * pad}px">${inner.replace('<svg ', `<svg width="${size - 2 * pad}" height="${size - 2 * pad}" `)}</div></body></html>`);
  await page.screenshot({ path: file, omitBackground: false });
};
await render('public/icons/icon-192.png', 192, full, 0);
await render('public/icons/icon-512.png', 512, full, 0);
await render('public/icons/maskable-512.png', 512, full, 56);
await render('public/icons/apple-touch-icon.png', 180, full, 0);
await browser.close();
console.log('icons written');
