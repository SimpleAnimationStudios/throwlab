// JSON save/load browser check + screenshots. Usage: npx serve dist -l 4173 & node scripts/screens-v4.mjs
import { chromium } from 'playwright';
import { rmSync, readFileSync } from 'node:fs';
const BASE = process.env.BASE || 'http://localhost:4173/';
const OUT = 'screenshots/';
const VIDEO = '/workspace/testvideos/slowmo-throw-trim.mp4';
const errors = [], fails = [];
const check = (ok, msg) => { console.log(ok ? 'PASS' : 'FAIL', msg); if (!ok) fails.push(msg); };
rmSync('/tmp/tl-v4', { recursive: true, force: true });
const ctx = await chromium.launchPersistentContext('/tmp/tl-v4', { executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, viewport: { width: 1440, height: 900 }, acceptDownloads: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
await ctx.addInitScript(() => { if (!localStorage.getItem('throwlab.settings.v1')) localStorage.setItem('throwlab.settings.v1', JSON.stringify({ onboarded: true })); });
const page = ctx.pages()[0] ?? await ctx.newPage();
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
const shot = async (n, p = page) => { await p.waitForTimeout(500); await p.screenshot({ path: OUT + n + '.png' }); console.log('shot', n); };

// Demo + one real analyzed clip
await page.goto(BASE + '#/');
await page.getByRole('button', { name: /Try demo data/ }).click();
await page.waitForTimeout(800);
await page.goto(BASE + '#/capture/session');
await page.getByRole('tab', { name: /Upload/ }).click();
await page.setInputFiles('[data-testid=file-input]', VIDEO);
await page.locator('#nm').fill('Backyard throw');
await page.getByRole('button', { name: /Analyze clip/ }).click();
await page.waitForURL(/#\/session\//, { timeout: 600000 });
const sid = page.url().split('/').pop();
await page.waitForTimeout(1000);

// Save from Session Review
const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Save JSON/ }).click()]);
const fileA = '/tmp/v4-session.json'; await dl.saveAs(fileA);
check(/^throwlab-backyard-throw-\d{4}-\d\d-\d\d\.json$/.test(dl.suggestedFilename()), 'session filename ' + dl.suggestedFilename());
const j = JSON.parse(readFileSync(fileA, 'utf8'));
check(j.format === 'throwlab.library' && j.schemaVersion === 3 && j.videoIncluded === false && j.sessions.length === 1, 'saved file is schema 3, no video');
const origPhases = JSON.stringify(j.sessions[0].analysis.phases);

// Library with Save/Load
await page.goto(BASE + '#/');
await page.waitForTimeout(800);
await shot('v4-library-desktop');
// Save library dialog
await page.getByRole('button', { name: /Save library/ }).click();
await shot('v4-save-library-dialog');
const [dl2] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /^Save \d+ sessions?/ }).click()]);
const fileLib = '/tmp/v4-library.json'; await dl2.saveAs(fileLib);
check(JSON.parse(readFileSync(fileLib, 'utf8')).sessions.length === 3, 'library file has 3 sessions');

// Delete the real session, load it back
await page.getByRole('article', { name: 'Backyard throw' }).getByRole('button', { name: 'Delete' }).click();
await page.getByRole('dialog').getByRole('button', { name: /Delete/ }).click();
await page.waitForTimeout(600);
check(await page.getByRole('article', { name: 'Backyard throw' }).count() === 0, 'session deleted');
await page.setInputFiles('[data-testid=json-input]', fileA);
await page.getByRole('dialog').waitFor();
check(await page.getByRole('dialog').getByText('No video').isVisible(), 'preview shows No video');
await shot('v4-import-preview-desktop');
await page.getByRole('button', { name: /^Import$/ }).click();
await page.waitForSelector('.toast');
check(/Imported.*1 added/.test(await page.locator('.toast').last().textContent()), 'success toast');
await shot('v4-import-success-desktop');
check(await page.getByRole('article', { name: 'Backyard throw' }).count() === 1, 'session back in library');

// Opens in Session Review (motion-only, no video) with identical phases
await page.getByRole('article', { name: 'Backyard throw' }).click();
await page.waitForURL(/#\/session\//);
await page.waitForTimeout(1000);
check(page.url().endsWith(sid), 'same id restored');
check(await page.getByTestId('no-video-note').isVisible(), 'no-video note shown');
check(await page.locator('.stage canvas.bg').evaluate((c) => getComputedStyle(c).display) === 'block', 'stage draws motion background');
const back = await page.evaluate((id) => new Promise((res) => { const r = indexedDB.open('throwlab'); r.onsuccess = () => { const g = r.result.transaction('sessions').objectStore('sessions').get(id); g.onsuccess = () => res(JSON.stringify(g.result.analysis.phases)); }; }), sid);
check(back === origPhases, 'phases identical after reload');
await shot('v4-session-loaded-no-video');
// Attach video
await page.setInputFiles('[data-testid=attach-video-input]', VIDEO);
await page.waitForSelector('.toast:has-text("Video attached")', { timeout: 20000 }).then(() => check(true, 'video attached')).catch(() => check(false, 'video attached'));
await page.waitForTimeout(800);
check(await page.locator('.stage video').count() === 1 && await page.getByTestId('no-video-note').count() === 0, 'video element present after attach');
await shot('v4-session-video-attached');

// Compare
await page.goto(BASE + `#/compare/${sid}/demo-reference`);
await page.waitForTimeout(2000);
check(await page.locator('.stage').count() >= 1, 'opens in Compare');
await shot('v4-compare-loaded');

// Duplicate handling with library file
await page.goto(BASE + '#/');
await page.waitForTimeout(500);
await page.setInputFiles('[data-testid=json-input]', fileLib);
await page.getByRole('dialog').waitFor();
check(await page.getByRole('tablist', { name: 'Duplicate handling' }).isVisible(), 'duplicate choice shown');
await shot('v4-import-duplicates');
await page.getByRole('button', { name: /^Import$/ }).click();
await page.waitForSelector('.toast:has-text("renamed")');
check(await page.getByText('(imported)').count() >= 1, 'renamed copies present');

// Invalid file
await page.setInputFiles('[data-testid=json-input]', { name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"format":"throwlab.comparison","version":2}') });
await page.waitForSelector('.toast.err');
check(/comparison report/.test(await page.locator('.toast.err').last().textContent()), 'invalid file error toast');
await shot('v4-import-error');

// Mobile
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(BASE + '#/'); await page.waitForTimeout(4500); // let earlier toasts expire
await page.evaluate(() => { const el = document.querySelector('.section-h'); window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 70); });
await shot('v4-library-mobile');
await page.setInputFiles('[data-testid=json-input]', fileA);
await page.getByRole('dialog').waitFor();
await shot('v4-import-preview-mobile');
await page.getByRole('button', { name: /^Import$/ }).click();
await page.waitForSelector('.toast');
await shot('v4-import-success-mobile');
const ow = await page.evaluate(() => document.documentElement.scrollWidth);
check(ow <= 392, 'no horizontal overflow on mobile (' + ow + ')');

console.log('errors:', errors.length ? errors : 'none');
console.log(fails.length ? `FAILED ${fails.length}` : 'ALL PASS');
await ctx.close();
process.exit(fails.length ? 1 : 0);
