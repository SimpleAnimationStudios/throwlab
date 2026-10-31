// v9: compare ball path views (release-aligned / full / side / timing / animated).
// Usage: npx serve dist -l 4173 & node scripts/screens-v9.mjs clipA.mp4 clipB.mp4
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
const shot = async (n) => { await page.waitForTimeout(800); await page.screenshot({ path: 'screenshots/' + n + '.png', fullPage: false }); console.log('shot', n); };
const sync = () => page.locator('[data-testid=cmp-sync]');
const attr = async (k) => Number(await sync().getAttribute(k));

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
const shotCard = async (n) => { await page.waitForTimeout(500); await card.locator('xpath=ancestor::div[contains(@class,"card")][1]').screenshot({ path: 'screenshots/' + n + '.png' }); console.log('shot', n); };
await pick('Release-aligned'); check(await card.getAttribute('data-view') === 'release', 'release view'); await shotCard('v9-release-aligned');
await pick('Full motion'); check(await page.locator('[data-testid=space-plot]').count() === 1, 'full motion plot'); await shotCard('v9-full-motion');
await page.locator('[data-testid=flight-toggle]').check(); await shotCard('v9-full-motion-flight'); await page.locator('[data-testid=flight-toggle]').uncheck();
await pick('Side by side'); check(await page.locator('[data-testid=side-plot]').count() === 2, 'two side plots'); await shotCard('v9-side-by-side');
await pick('Timing'); check(await page.locator('[data-testid=time-plot]').count() === 3, 'three timing plots');
console.log('duration diff', await page.locator('[data-testid=dur-diff]').textContent());
await shotCard('v9-timing-sync');
await page.getByRole('tab', { name: 'Align on start' }).click(); await shotCard('v9-timing-start');
await page.getByRole('tab', { name: 'True duration' }).click(); await page.getByRole('tab', { name: 'Speed' }).click(); await shotCard('v9-timing-speed-true');
await pick('Animated');
await page.locator('[data-testid=anim-restart]').click();
await page.locator('[data-testid=anim-play]').click(); await page.waitForTimeout(1500); await page.locator('[data-testid=anim-play]').click();
check(await page.locator('[data-testid=dot]').count() >= 1, 'moving dots');
console.log('readout', await page.locator('[data-testid=anim-readout]').textContent());
await shotCard('v9-animated');
await page.reload(); await page.waitForTimeout(1500);
check(await page.locator('[data-testid=path-views]').getAttribute('data-view') === 'animated', 'view persisted across reload');
console.log('errors', errors);
check(errors.length === 0, 'no console errors');
await browser.close();
if (fails.length) { console.error('FAILURES', fails); process.exit(1); }
