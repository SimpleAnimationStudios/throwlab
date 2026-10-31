// v7: clean/smoothed ball path. Usage: npx serve dist -l 4173 & CHROME=/usr/bin/google-chrome node scripts/screens-v7.mjs [video]
import { chromium } from 'playwright';
const BASE = process.env.BASE || 'http://localhost:4173/';
const file = process.argv[2];
const errors = [], fails = [];
const check = (ok, msg) => { console.log(ok ? 'PASS' : 'FAIL', msg); if (!ok) fails.push(msg); };
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.addInitScript(() => localStorage.setItem('throwlab.settings.v1', JSON.stringify({ onboarded: true })));
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
const shot = async (n) => { await page.waitForTimeout(700); await page.screenshot({ path: 'screenshots/' + n + '.png' }); console.log('shot', n); };
await page.goto(BASE + '#/');
await page.getByRole('button', { name: /Try demo data/ }).click();
await page.waitForTimeout(800);
await page.goto(BASE + '#/session/demo-stepup');
await page.waitForTimeout(1000);
await page.getByRole('button', { name: /^Ball path$/ }).click();
const ps = page.locator('[data-testid=path-smoothing]');
check(await ps.count() > 0, 'path smoothing control visible');
await ps.scrollIntoViewIfNeeded();
await page.keyboard.press('r');
await shot('v7-stepup-ballpath-smoothing');
if (file) {
  await page.goto(BASE + '#/capture/session');
  await page.getByRole('tab', { name: /Upload/ }).click();
  await page.setInputFiles('[data-testid=file-input]', file);
  await page.locator('#nm').fill('User QB (from recording)');
  await page.getByRole('button', { name: /Analyze clip/ }).click();
  await page.waitForURL(/#\/session\//, { timeout: 600000 });
  await page.waitForTimeout(1500);
  await page.keyboard.press('r');
  await page.getByRole('button', { name: /^Ball path$/ }).click();
  await shot('v7-user-session-video');
  await page.getByRole('button', { name: /^Video$/ }).click();
  await shot('v7-user-motion-only-medium');
  for (const l of ['High', 'Low']) { await page.locator('[data-testid=path-smoothing]').getByRole('button', { name: l }).click(); await shot('v7-user-motion-only-' + l.toLowerCase()); }
  await page.locator('[data-testid=path-smoothing]').getByRole('button', { name: 'Medium' }).click();
  await page.getByRole('button', { name: /^Video$/ }).click();
}
console.log('errors', errors); await browser.close();
if (fails.length || errors.length) process.exit(1);
