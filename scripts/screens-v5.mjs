// Step-up demo screenshots + release/post-release UI checks. Usage: npx serve dist -l 4173 & node scripts/screens-v5.mjs
import { chromium } from 'playwright';
import { rmSync } from 'node:fs';
const BASE = process.env.BASE || 'http://localhost:4173/';
const OUT = 'screenshots/';
const errors = [], fails = [];
const check = (ok, msg) => { console.log(ok ? 'PASS' : 'FAIL', msg); if (!ok) fails.push(msg); };
rmSync('/tmp/tl-v5', { recursive: true, force: true });
const ctx = await chromium.launchPersistentContext('/tmp/tl-v5', { executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, viewport: { width: 1440, height: 900 },
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
await ctx.addInitScript(() => { if (!localStorage.getItem('throwlab.settings.v1')) localStorage.setItem('throwlab.settings.v1', JSON.stringify({ onboarded: true })); });
const page = ctx.pages()[0] ?? await ctx.newPage();
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
const shot = async (n) => { await page.waitForTimeout(600); await page.screenshot({ path: OUT + n + '.png' }); console.log('shot', n); };
await page.goto(BASE + '#/');
await page.getByRole('button', { name: /Try demo data/ }).click();
await page.waitForTimeout(800);
await shot('v5-library');
await page.goto(BASE + '#/session/demo-stepup');
await page.waitForTimeout(1000);
await shot('v5-stepup-session');
await page.getByRole('button', { name: /^Ball path$/ }).click();
await page.waitForTimeout(400);
const ri = page.locator('[data-testid=release-info]');
check(await ri.count() > 0, 'release info row visible');
if (await ri.count()) console.log('release-info:', (await ri.first().innerText()).replace(/\s+/g, ' '));
await shot('v5-stepup-ballpath');
const cb = page.getByLabel(/post-release/i);
check(await cb.count() > 0 && !(await cb.first().isChecked()), 'post-release flight off by default');
if (await cb.count()) { await cb.first().check(); await shot('v5-stepup-postrelease-on'); await cb.first().uncheck(); }
check(await page.locator('[data-testid=release-edit]').count() === 0, 'Mark release hidden for demo (no video)');
await page.goto(BASE + '#/compare/demo-stepup/demo-reference');
await page.waitForTimeout(1000);
await shot('v5-stepup-compare');
console.log('errors', errors); await ctx.close();
if (fails.length || errors.length) process.exit(1);
