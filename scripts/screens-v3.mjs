// Motion-only (hide video) screenshots + checks.
// Usage: npx serve dist -l 4173 & node scripts/screens-v3.mjs
import { chromium } from 'playwright';
import { rmSync } from 'node:fs';
const BASE = process.env.BASE || 'http://localhost:4173/';
const OUT = 'screenshots/';
const SESSION_VIDEO = process.env.SESSION_VIDEO || '/workspace/testvideos/slowmo-throw-trim.mp4';
const REF_VIDEO = process.env.REF_VIDEO || '/workspace/testvideos/ryu-pitch-trim.mp4';
const errors = [], fails = [];
const check = (ok, msg) => { console.log(ok ? 'PASS' : 'FAIL', msg); if (!ok) fails.push(msg); };
rmSync('/tmp/tl-v3', { recursive: true, force: true });
const ctx = await chromium.launchPersistentContext('/tmp/tl-v3', { executablePath: process.env.CHROME || undefined, headless: true, viewport: { width: 1440, height: 900 },
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--autoplay-policy=no-user-gesture-required'] });
await ctx.addInitScript(() => { if (!localStorage.getItem('throwlab.settings.v1')) localStorage.setItem('throwlab.settings.v1', JSON.stringify({ onboarded: true })); });
const page = ctx.pages()[0] ?? await ctx.newPage();
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
const shot = async (n, p = page) => { await p.waitForTimeout(600); await p.screenshot({ path: OUT + n + '.png' }); console.log('shot', n); };
const videoState = (p = page) => p.evaluate(() => [...document.querySelectorAll('.stage video')].map((v) => ({ t: v.currentTime, paused: v.paused, opacity: getComputedStyle(v).opacity, mounted: v.isConnected })));

async function upload(file, kind, name) {
  await page.goto(BASE + '#/capture/' + kind);
  await page.getByRole('tab', { name: /Upload/ }).click();
  await page.setInputFiles('[data-testid=file-input]', file);
  await page.locator('#nm').fill(name);
  await page.getByRole('button', { name: /Analyze clip/ }).click();
  await page.waitForURL(/#\/session\//, { timeout: 600000 });
  await page.waitForTimeout(1500);
  return page.url().split('/').pop();
}
const refId = await upload(REF_VIDEO, 'reference', 'MLB pitch (CC BY-SA 4.0)');
const sId = await upload(SESSION_VIDEO, 'session', 'Backyard throw, slow-mo (CC BY 4.0)');
console.log('ids', sId, refId);

// Session review: video shown, parked just before release.
await page.keyboard.press('r'); for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft');
await page.keyboard.press('a'); // angles on
await page.evaluate(() => window.scrollTo(0, 0));
check(await page.locator('.stage').first().getAttribute('data-motion-only') === 'false', 'video shown by default');
await shot('v3-session-video-desktop');
// Motion only via the Video button.
const vbtn = page.getByTestId('toggle-video').first();
await vbtn.click();
check(await page.locator('.stage').first().getAttribute('data-motion-only') === 'true', 'Video button switches to motion only');
check(await vbtn.getAttribute('aria-pressed') === 'false', 'Video button shows off state');
let vs = await videoState();
check(vs.length === 1 && vs[0].mounted && vs[0].opacity === '0', 'video stays mounted, opacity 0');
await shot('v3-session-motion-desktop');
// Play while hidden: the video must keep advancing.
const t0 = (await videoState())[0].t;
await page.keyboard.press('Home'); await page.keyboard.press('Space'); await page.waitForTimeout(1200);
vs = await videoState();
check(!vs[0].paused && Math.abs(vs[0].t - t0) > 0.05, `hidden video keeps playing (t ${t0.toFixed(2)} -> ${vs[0].t.toFixed(2)})`);
await page.keyboard.press('Space'); await page.waitForTimeout(300);
// Seeking while hidden.
await page.keyboard.press('r'); await page.waitForTimeout(800);
const timeTxt = await page.locator('.transport .time').first().textContent();
vs = await videoState();
const clockT = Number(/t ([\d.]+)s/.exec(timeTxt)?.[1]);
check(Math.abs(vs[0].t - clockT) < 0.1, `hidden video seeks with the clock (video ${vs[0].t.toFixed(3)} vs clock ${clockT})`);
// Overlays still independent in motion only.
await page.keyboard.press('s');
check(!(await page.getByRole('button', { name: 'Skeleton' }).first().getAttribute('aria-pressed') === 'true'), 'skeleton toggles off independently');
await page.keyboard.press('s');
// V shortcut + persistence.
await page.keyboard.press('v');
check(await page.locator('.stage').first().getAttribute('data-motion-only') === 'false', 'V shortcut toggles back to video');
await page.keyboard.press('v');
await page.reload(); await page.waitForTimeout(1500);
check(await page.locator('.stage').first().getAttribute('data-motion-only') === 'true', 'motion only persists across reload');
check(await page.evaluate(() => JSON.parse(localStorage.getItem('throwlab.settings.v1')).showVideo) === false, 'stored in localStorage');

// Compare in motion only.
await page.goto(BASE + `#/compare/${sId}/${refId}`); await page.waitForTimeout(2500);
await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft');
const stages = page.locator('.stage');
check(await stages.count() === 2 && (await stages.nth(1).getAttribute('data-motion-only')) === 'true', 'compare side-by-side: both panels motion only');
vs = await videoState();
check(vs.every((v) => v.opacity === '0' && v.mounted), 'compare: both videos hidden but mounted');
await shot('v3-compare-side-motion-desktop');
await page.getByRole('tab', { name: /Overlay/ }).click(); await page.waitForTimeout(1200);
check(await page.locator('.stage').first().getAttribute('data-motion-only') === 'true', 'compare overlay: motion only');
await shot('v3-compare-overlay-motion-desktop');
await page.keyboard.press('v'); await page.waitForTimeout(500);
await shot('v3-compare-overlay-video-desktop');
await page.keyboard.press('v');

// Mobile
const mp = await ctx.newPage();
await mp.setViewportSize({ width: 390, height: 844 });
await mp.goto(BASE + `#/session/${sId}`); await mp.waitForTimeout(2000);
await mp.keyboard.press('r'); await mp.keyboard.press('ArrowLeft');
const mobileBtn = mp.getByTestId('toggle-video').filter({ visible: true });
check(await mobileBtn.count() === 1, 'one Video button visible on mobile');
check(await mp.locator('.stage').first().getAttribute('data-motion-only') === 'true', 'mobile: motion only (persisted)');
await mp.evaluate(() => window.scrollTo(0, 0));
await shot('v3-mobile-session-motion', mp);
const noOverflow = (p) => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
check(await noOverflow(mp), 'mobile session: no horizontal overflow');
await mp.screenshot({ path: OUT + 'v3-mobile-session-motion-full.png', fullPage: true });
await mobileBtn.click();
check(await mp.locator('.stage').first().getAttribute('data-motion-only') === 'false', 'mobile Video button shows video again');
await mobileBtn.click();
await mp.goto(BASE + `#/compare/${sId}/${refId}`); await mp.waitForTimeout(2500);
await mp.screenshot({ path: OUT + 'v3-mobile-compare-motion-full.png', fullPage: true });
check(await noOverflow(mp), 'mobile compare: no horizontal overflow');
await mp.evaluate(() => window.scrollTo(0, 0)); await shot('v3-mobile-compare-motion', mp); console.log('shot v3-mobile-compare-motion-full');
await ctx.close();
console.log('ERRORS:', errors.length ? errors.join('\n') : 'none');
console.log(fails.length ? `${fails.length} FAILED` : 'ALL CHECKS PASSED');
process.exit(fails.length ? 1 : 0);
