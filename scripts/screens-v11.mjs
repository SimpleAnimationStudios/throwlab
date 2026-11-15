// v11: Sequence Map (manual timeline editor) — e2e checks + screenshots on the demo clips.
// Usage: npx serve dist -l 4173 & node scripts/screens-v11.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';
const BASE = process.env.BASE || 'http://localhost:4173/';
const errors = [], fails = [];
const check = (ok, msg) => { console.log(ok ? 'PASS' : 'FAIL', msg); if (!ok) fails.push(msg); };
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
await ctx.addInitScript(() => { if (!localStorage.getItem('throwlab.settings.v1')) localStorage.setItem('throwlab.settings.v1', JSON.stringify({ onboarded: true })); });
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('CONSOLE ' + m.text()); });
const ID = 'demo-stepup';
await page.goto(BASE + '#/'); await page.waitForTimeout(1500);
const loadDemo = async (pg) => { const b = pg.getByRole('button', { name: /Try demo data|Load demo data/ }).first(); if (await b.count()) { await b.click(); await pg.waitForTimeout(2500); } };
await loadDemo(page);
await page.goto(BASE + `#/session/${ID}`); await page.waitForTimeout(1500);
await page.getByTestId('tab-map').click(); await page.waitForTimeout(600);
const map = page.getByTestId('sequence-map');
const FMS = 1000 / 60; // demo clips are 60 fps
const showMap = async () => { await page.evaluate(() => document.querySelector('[data-testid=sequence-map]').scrollIntoView({ block: 'end' })); await page.waitForTimeout(200); };
check(await map.isVisible(), 'sequence map visible');
const tlab = async () => (await page.locator('.transport').first().textContent())?.match(/t\s*([\d.]+)s/)?.[1];
const statusOf = async (k) => (await page.getByTestId(`sm-block-${k}`).getAttribute('class')).includes('manual') ? 'manual' : 'auto';
check(await statusOf('frontStride') === 'auto', 'front stride starts auto');
await page.screenshot({ path: 'screenshots/v11-sequence-map.png' }); console.log('shot v11-sequence-map');

await showMap();
// 1) drag the right edge of Front Stride → manual, video follows the edge
const fs1 = page.getByTestId('sm-block-frontStride');
const bb = await fs1.boundingBox();
const t0 = await tlab();
await page.mouse.move(bb.x + bb.width - 2, bb.y + bb.height / 2); await page.mouse.down();
await page.mouse.move(bb.x + bb.width + 30, bb.y + bb.height / 2, { steps: 6 });
await page.mouse.move(bb.x + bb.width + 60, bb.y + bb.height / 2, { steps: 6 });
await page.mouse.up(); await page.waitForTimeout(400);
const bb2 = await fs1.boundingBox();
check(bb2.width > bb.width + 30, `front stride resized (${bb.width.toFixed(0)} → ${bb2.width.toFixed(0)} px)`);
check(await statusOf('frontStride') === 'manual', 'front stride now manual');
check((await tlab()) !== t0, 'video playhead followed the dragged edge');
check((await page.getByTestId('sm-inspector-status').textContent()) === 'Manual', 'inspector shows Manual');

// 2) move Backstroke by dragging its body
await showMap();
const bs = page.getByTestId('sm-block-backstroke'); const b3 = await bs.boundingBox();
await page.mouse.move(b3.x + b3.width / 2, b3.y + b3.height / 2); await page.mouse.down();
await page.mouse.move(b3.x + b3.width / 2 - 40, b3.y + b3.height / 2, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(300);
const b4 = await bs.boundingBox();
check(Math.abs(b4.width - b3.width) < 3 && b4.x < b3.x - 25, 'backstroke moved, same length');

// 3) keyboard nudge: 3 frames right
const startInput = page.getByTestId('sm-tf-start').locator('input').first();
const before = parseFloat(await startInput.inputValue());
await bs.focus(); for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight'); await page.waitForTimeout(300);
const after = parseFloat(await startInput.inputValue());
check(Math.abs((after - before) * 1000 - 3 * FMS) < 40, `keyboard nudge moved start by ~3 frames (${before} → ${after})`);

// 4) typed input (seconds + frame)
await startInput.fill('0.900'); await startInput.press('Enter'); await page.waitForTimeout(300);
check((await startInput.inputValue()).startsWith('0.9'), 'typed start in seconds');
const endF = page.getByTestId('sm-tf-end').locator('input').nth(1);
const endTarget = Math.round(0.9 / (FMS / 1000)) + 1 + 30; // 30 frames after the typed start
await endF.fill(String(endTarget)); await endF.press('Enter'); await page.waitForTimeout(300);
check((await endF.inputValue()) === String(endTarget), `typed end frame ${endTarget}`);
check(Math.abs(parseFloat(await page.getByTestId('sm-tf-end').locator('input').first().inputValue()) - (0.9 + 30 * FMS / 1000)) < 0.002, 'end seconds match the typed frame');
await page.getByTestId('sm-inspector').screenshot({ path: 'screenshots/v11-inspector.png' }); console.log('shot v11-inspector');

// 5) set end at playhead
await page.keyboard.press('Escape');
await page.getByTestId('sm-block-elbowExtension').click(); await page.waitForTimeout(200);
await page.locator('body').press('Home'); // move playhead
const elStart = await page.getByTestId('sm-tf-start').locator('input').first().inputValue();
await page.getByTestId('sm-block-elbowExtension').click(); await page.waitForTimeout(200); // tap jumps video to the block start
await page.getByTestId('sm-block-elbowExtension').focus();
await page.keyboard.press('Enter');
for (let i = 0; i < 4; i++) await page.locator('.transport button').first().evaluate(() => {}); // noop
await page.evaluate(() => document.activeElement && (document.activeElement).blur());
for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight'); // clock steps 4 frames (global keys)
await page.getByTestId('sm-end-at-playhead').click(); await page.waitForTimeout(300);
const elEnd = parseFloat(await page.getByTestId('sm-tf-end').locator('input').first().inputValue());
check(Math.abs((elEnd - parseFloat(elStart)) * 1000 - 4 * FMS) < 40, `End at playhead (${elStart} → ${elEnd})`);

// 6) remove Hip Drive, then drag it back in from the Inventory
await showMap();
await page.getByTestId('sm-block-hipDrive').click(); await page.getByTestId('sm-remove-item').click(); await page.waitForTimeout(300);
check(await page.getByTestId('sm-block-hipDrive').count() === 0, 'hip drive removed');
await showMap();
const chip = page.getByTestId('sm-chip-hipDrive'); const cb = await chip.boundingBox();
const lane = page.locator('.sm-lane.lane-body'); const lb = await lane.boundingBox();
await page.mouse.move(cb.x + cb.width / 2, cb.y + cb.height / 2); await page.mouse.down();
await page.mouse.move(lb.x + lb.width * 0.5, lb.y + lb.height * 0.75, { steps: 15 });
await page.waitForTimeout(200);
await page.screenshot({ path: 'screenshots/v11-palette-drag.png' }); console.log('shot v11-palette-drag');
await page.mouse.up(); await page.waitForTimeout(400);
check(await page.getByTestId('sm-block-hipDrive').count() === 1, 'hip drive dropped back from the inventory');
check(await statusOf('hipDrive') === 'manual', 'dropped block is manual');

await showMap();
// 7) drag the Release marker flag 3 frames earlier (unified with Mark release here)
const rel = page.getByTestId('sm-mark-release'); const rb = await rel.boundingBox();
await page.mouse.move(rb.x + rb.width / 2, rb.y + rb.height / 2); await page.mouse.down();
await page.mouse.move(rb.x + rb.width / 2 - 25, rb.y + rb.height / 2, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(500);
check((await rel.getAttribute('class')).includes('manual'), 'release marker manual');
// Upper 90 diamond via tap-to-place at playhead
await page.getByTestId('sm-chip-upper90').click(); await page.waitForTimeout(300);
check((await page.getByTestId('sm-mark-upper90').getAttribute('class')).includes('manual'), 'Upper 90 placed at playhead (manual)');
await page.screenshot({ path: 'screenshots/v11-edited.png' }); console.log('shot v11-edited');
await page.getByTestId('sm-list').screenshot({ path: 'screenshots/v11-list.png' }); console.log('shot v11-list');
await page.getByTestId('sm-readout').screenshot({ path: 'screenshots/v11-readout.png' });

// 8) overlay uses manual timing: put playhead inside the manual Front Stride and read the phase chip
await page.getByTestId('sm-block-frontStride').click(); await page.waitForTimeout(400);
const chipTxt = await page.locator('[data-phase-chip]').textContent();
check(/Front Stride/.test(chipTxt ?? ''), `video overlay phase label uses the map (“${chipTxt}”)`);
await page.locator('.stage-wrap').screenshot({ path: 'screenshots/v11-overlay.png' });

// 9) Ball tab shows the same release override
await page.getByRole('button', { name: 'Ball path', exact: true }).first().click(); await page.waitForTimeout(400);
check(/marked manually/.test(await page.getByTestId('release-info').textContent()), 'ball tab release = marked manually');
// Phases tab shows manual tags
await page.getByRole('button', { name: 'Phases', exact: true }).first().click(); await page.waitForTimeout(300);
check(await page.locator('.approx-tag.manual').count() >= 3, 'phases table marks manual rows');

// 10) IndexedDB persistence across reload
await page.reload(); await page.waitForTimeout(1500);
await page.getByTestId('tab-map').click(); await page.waitForTimeout(400);
check(await statusOf('frontStride') === 'manual' && await statusOf('hipDrive') === 'manual', 'manual timings survive reload (IndexedDB)');

// 11) JSON save contains manualTiming
const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Save JSON/ }).click()]);
const p = await dl.path(); const j = JSON.parse(fs.readFileSync(p, 'utf8'));
const mt = j.sessions[0].analysis.manualTiming;
check(!!mt?.phases?.frontStride && !!mt?.marks?.upper90 && j.sessions[0].analysis.releaseOverride != null, 'saved JSON has manualTiming + release override');
fs.writeFileSync('/tmp/v11-saved.json', JSON.stringify(j));

// 12) Compare uses the manual timings
await page.goto(BASE + `#/compare/${ID}/demo-reference`); await page.waitForTimeout(1500);
await page.screenshot({ path: 'screenshots/v11-compare.png', fullPage: false }); console.log('shot v11-compare');

// 13) Reset all to auto
await page.goto(BASE + `#/session/${ID}`); await page.waitForTimeout(1200);
await page.getByTestId('tab-map').click(); await page.waitForTimeout(300);
await page.getByTestId('sm-reset-all').click(); await page.getByTestId('sm-reset-all').click(); await page.waitForTimeout(500);
check(await statusOf('frontStride') === 'auto' && (await page.getByTestId('sm-mark-release').getAttribute('class')).includes('auto'), 'reset all → auto');

// 14) Touch: mobile viewport, drag a block with real touch events (pointer events)
const mctx = await browser.newContext({ viewport: { width: 400, height: 860 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
await mctx.addInitScript(() => { if (!localStorage.getItem('throwlab.settings.v1')) localStorage.setItem('throwlab.settings.v1', JSON.stringify({ onboarded: true })); });
const mp = await mctx.newPage();
mp.on('pageerror', (e) => errors.push('PAGEERROR(m) ' + e.message));
await mp.goto(BASE + '#/'); await mp.waitForTimeout(1500); await loadDemo(mp);
await mp.goto(BASE + `#/session/${ID}`); await mp.waitForTimeout(1500);
await mp.getByTestId('tab-map').click(); await mp.waitForTimeout(500);
await mp.getByTestId('sequence-map').scrollIntoViewIfNeeded();
const cdp = await mctx.newCDPSession(mp);
const tb = await mp.getByTestId('sm-block-shoulderRotation').boundingBox();
const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
const cls0 = await mp.getByTestId('sm-block-shoulderRotation').getAttribute('class');
await touch('touchStart', tb.x + tb.width / 2, tb.y + tb.height / 2);
for (let i = 1; i <= 8; i++) await touch('touchMove', tb.x + tb.width / 2 + i * 4, tb.y + tb.height / 2);
await touch('touchEnd'); await mp.waitForTimeout(500);
const tb2 = await mp.getByTestId('sm-block-shoulderRotation').boundingBox();
check(!cls0.includes('manual') && (await mp.getByTestId('sm-block-shoulderRotation').getAttribute('class')).includes('manual') && tb2.x > tb.x + 15, `touch drag moved Shoulder Rotation (${tb.x.toFixed(0)} → ${tb2.x.toFixed(0)})`);
await mp.screenshot({ path: 'screenshots/v11-mobile-map.png' });
await mp.getByTestId('sm-inventory').scrollIntoViewIfNeeded();
await mp.screenshot({ path: 'screenshots/v11-mobile-inventory.png' }); console.log('shot mobile');
await mp.getByTestId('sm-reset-all').click(); await mp.getByTestId('sm-reset-all').click();
await mctx.close();

console.log('errors', errors);
check(errors.length === 0, 'no console errors');
await browser.close();
if (fails.length) { console.error('FAILURES', fails); process.exit(1); }
