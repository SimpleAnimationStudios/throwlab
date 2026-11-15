// v10: body-relative ball path + background stick figure (compare + session).
// Usage: npx serve dist -l 4173 & node scripts/screens-v10.mjs clipA.mp4 clipB.mp4
import { chromium } from 'playwright';
const BASE = process.env.BASE || 'http://localhost:4173/';
const [fa, fb] = process.argv.slice(2);
const errors = [], fails = [];
const check = (ok, msg) => { console.log(ok ? 'PASS' : 'FAIL', msg); if (!ok) fails.push(msg); };
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
await ctx.addInitScript(() => { if (!localStorage.getItem('throwlab.settings.v1')) localStorage.setItem('throwlab.settings.v1', JSON.stringify({ onboarded: true })); });
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('CONSOLE ' + m.text()); });
async function upload(file, kind, name) {
  await page.goto(BASE + '#/capture/' + kind);
  await page.getByRole('tab', { name: /Upload/ }).click();
  await page.setInputFiles('[data-testid=file-input]', file);
  await page.locator('#nm').fill(name);
  await page.getByRole('button', { name: /Analyze clip/ }).click();
  await page.waitForURL(/#\/session\//, { timeout: 600000 });
  return decodeURIComponent(page.url().split('#/session/')[1]);
}
await page.goto(BASE + '#/');
let ida = 'demo-stepup', idb = 'demo-reference';
if (fa && fb) { ida = await upload(fa, 'session', 'Clip A (slow-mo throw)'); idb = await upload(fb, 'reference', 'Clip B (pitch)'); }
await page.goto(BASE + `#/compare/${ida}/${idb}`);
await page.waitForTimeout(1500);
const card = page.locator('[data-testid=path-views]');
await card.scrollIntoViewIfNeeded();
const pick = async (label) => { await page.getByRole('tablist', { name: 'Ball path view' }).getByRole('tab', { name: label }).click(); await page.waitForTimeout(400); };
const tab = async (list, label) => { await card.getByRole('tablist', { name: list }).getByRole('tab', { name: label, exact: true }).click(); await page.waitForTimeout(300); };
const shotCard = async (n) => { await page.waitForTimeout(500); await card.locator('xpath=ancestor::div[contains(@class,"card")][1]').screenshot({ path: 'screenshots/' + n + '.png' }); console.log('shot', n); };
const figs = () => card.locator('[data-testid=bg-figure]').count();
await pick('Full motion');
check(await figs() === 2, 'two figures (both) in full motion'); check(await card.locator('[data-testid=release-readout]').count() === 1, 'release readout');
console.log('release diff', await card.locator('[data-testid=release-diff]').textContent());
await shotCard('v10-full-body-both');
await tab('Background figure', 'Your throw'); check(await figs() === 1, 'one figure (yours)'); await shotCard('v10-full-body-yours');
await tab('Background figure', 'Off'); check(await figs() === 0, 'figure off'); await shotCard('v10-full-body-off');
await tab('Background figure', 'Both');
await pick('Release-aligned'); check(await figs() === 2, 'figures in release view'); await shotCard('v10-release-body');
await pick('Side by side'); check(await figs() === 2, 'figure per side plot'); await shotCard('v10-side-body');
await pick('Timing'); await shotCard('v10-timing-body');
await pick('Animated'); await page.locator('[data-testid=anim-restart]').click();
await page.locator('[data-testid=anim-play]').click(); await page.waitForTimeout(1200); await page.locator('[data-testid=anim-play]').click();
check(await figs() === 2, 'figures follow playhead in animated'); await shotCard('v10-animated-body');
await pick('Full motion');
for (const [v, n] of [['ear', 'ear'], ['shoulder', 'shoulder'], ['hip', 'hip']]) { await card.locator('[data-testid=anchor-select]').selectOption(v); await shotCard('v10-anchor-' + n); }
await card.locator('[data-testid=anchor-select]').selectOption('head');
await card.locator('[data-testid=moment-select]').selectOption('maxLayback'); await shotCard('v10-moment-maxlayback');
await card.locator('[data-testid=moment-select]').selectOption('release');
await tab('Path coordinates', 'Camera (raw)'); check(await card.locator('[data-testid=release-readout]').count() === 0, 'camera mode hides body readout'); await shotCard('v10-full-camera');
await tab('Path coordinates', 'Body-relative');
await page.goto(BASE + `#/session/${ida}`); await page.waitForTimeout(1500);
await page.getByRole('button', { name: 'Ball path', exact: true }).first().click(); await page.waitForTimeout(800);
check(await page.locator('[data-testid=bg-figure]').count() === 1, 'session figure');
await page.locator('[data-testid=session-release-readout]').scrollIntoViewIfNeeded();
await page.locator('[data-testid=body-controls]').locator('xpath=ancestor::div[contains(@class,"card")][1]').screenshot({ path: 'screenshots/v10-session-body.png' });
await page.reload(); await page.waitForTimeout(1200);
check(await page.evaluate(() => JSON.parse(localStorage.getItem('throwlab.settings.v1')).pathCoords) === 'body', 'settings persisted');
console.log('errors', errors);
check(errors.length === 0, 'no console errors');
await browser.close();
if (fails.length) { console.error('FAILURES', fails); process.exit(1); }
