// v8: compare with full clips + Auto / Manual / Full-footage sync.
// Usage: npx serve dist -l 4173 & CHROME=/usr/bin/google-chrome node scripts/screens-v8.mjs clipA.mp4 clipB.mp4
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
else { await page.getByRole('button', { name: /Try demo data/ }).click(); await page.waitForTimeout(800); }
await page.goto(BASE + `#/compare/${ida}/${idb}`);
await page.waitForTimeout(1500);
await page.evaluate(() => window.scrollTo(0, 120));

// Auto
check(await sync().getAttribute('data-mode') === 'auto', 'default mode is auto');
const durs = await page.$$eval('[data-testid^=clip-] video', (vs) => vs.map((v) => v.duration));
console.log('video durations', durs);
await shot('v8-auto-release');
// drift measurement during synced playback
await page.keyboard.press('Home');
await page.keyboard.press(' ');
const samples = [];
const off = await attr('data-offset');
for (let i = 0; i < 25; i++) {
  await page.waitForTimeout(120);
  const s = await page.$$eval('[data-testid^=clip-] video', (vs) => vs.map((v) => ({ t: v.currentTime * 1000, p: v.paused })));
  if (s.length === 2 && !s[0].p && !s[1].p) samples.push(s[1].t - s[0].t - off);
}
await page.keyboard.press(' ');
if (samples.length) {
  const fr = 1000 / 30, max = Math.max(...samples.map(Math.abs));
  console.log(`drift samples=${samples.length} max |drift|=${max.toFixed(1)} ms (1 frame ≈ ${fr.toFixed(1)} ms)`);
  check(max <= fr * 1.5, 'synced playback drift within ~1 frame (headless, sampled while both playing)');
} else console.log('drift: no samples with both videos playing (motion-only / demo)');
await page.locator('[data-testid=sync-event]').selectOption('footPlant');
await page.waitForTimeout(500);
console.log('offset on foot plant', await attr('data-offset'), 'notice:', await page.locator('[data-testid=sync-notice]').count());
await shot('v8-auto-footplant');
await page.locator('[data-testid=sync-event]').selectOption('release');

// Manual
await page.locator('[data-testid=sync-mode]').getByRole('tab', { name: /Manual/ }).click();
await page.waitForTimeout(400);
check(await sync().getAttribute('data-mode') === 'manual', 'manual mode');
const o0 = await attr('data-offset');
await page.getByRole('button', { name: '+10f' }).click();
await page.waitForTimeout(300);
const o1 = await attr('data-offset');
check([166.7, 333.3, 333.7].some((d) => Math.abs(o1 - o0 - d) < 3), `+10f nudges offset (${o0.toFixed(0)} → ${o1.toFixed(0)})`);
await page.keyboard.press('[');
await page.waitForTimeout(200);
check((await attr('data-offset')) < o1, '[ nudges offset back');
await page.locator('[data-testid=offset-input]').fill('-200');
await page.waitForTimeout(300);
check(Math.round(await attr('data-offset')) === -200, 'numeric offset field');
await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
await page.keyboard.press('s');
await page.waitForTimeout(400);
await shot('v8-manual');
await page.reload(); await page.waitForTimeout(1500);
check(await sync().getAttribute('data-mode') === 'manual' && Math.round(await attr('data-offset')) === -200, 'manual mode + offset persist across reload');

// Independent
await page.locator('[data-testid=sync-mode]').getByRole('tab', { name: /Full footage/ }).click();
await page.waitForTimeout(400);
check(Number(await attr('data-offset')) === 0, 'independent: no offset');
await page.keyboard.press('Home'); await page.keyboard.press(' ');
await page.waitForTimeout(1200);
const ts = await page.$$eval('[data-testid^=clip-]', (cs) => cs.map((c) => Number(c.getAttribute('data-clip-time'))));
await page.keyboard.press(' ');
console.log('independent clip times after ~1.2 s', ts);
check(ts.length === 2 && Math.abs(ts[0] - ts[1]) < 70, 'independent: both clips advance from their starts together');
await shot('v8-full-footage');

// Motion only (no video)
await page.getByRole('button', { name: /^Video$/ }).click();
await page.locator('[data-testid=sync-mode]').getByRole('tab', { name: /Auto/ }).click();
await shot('v8-auto-motion-only');
await page.getByRole('button', { name: /^Video$/ }).click();

console.log('errors', errors);
check(errors.length === 0, 'no console / page errors');
await browser.close();
if (fails.length) { console.log('FAILED', fails); process.exit(1); }
