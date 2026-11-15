// v12: mobile layout — screenshots at iPhone + Android sizes, overflow / touch-target checks, desktop regression shots.
// Usage: npx serve dist -l 4173 & node scripts/screens-v12.mjs [prefix]
import { chromium } from 'playwright';
async function dockFits(page, check, tag, where) {
  const bad = await page.evaluate(() => [...document.querySelectorAll('[data-testid=m-dock] *')].filter((el) => { const r = el.getBoundingClientRect(); return r.width && getComputedStyle(el).display !== 'none' && (r.right > innerWidth + 0.5 || r.left < -0.5); }).map((el) => el.tagName + '.' + el.className).slice(0, 4));
  check(bad.length === 0, `${tag} ${where}: bottom dock fits the screen${bad.length ? ' — ' + bad.join(' | ') : ''}`);
}

const BASE = process.env.BASE || 'http://localhost:4173/';
const PREFIX = process.argv[2] || 'v12-mobile';
const errors = [], fails = [];
const check = (ok, msg) => { console.log(ok ? 'PASS' : 'FAIL', msg); if (!ok) fails.push(msg); };
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
const DEVICES = [
  { tag: 'iphone', viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' },
  { tag: 'android', viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36' },
  { tag: 'small', viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
];
const only = process.env.ONLY;
for (const d of DEVICES.filter((x) => !only || x.tag === only)) {
  const { tag, ...opts } = d;
  const ctx = await browser.newContext({ ...opts, acceptDownloads: true });
  await ctx.addInitScript(() => { if (!localStorage.getItem('throwlab.settings.v1')) localStorage.setItem('throwlab.settings.v1', JSON.stringify({ onboarded: true })); });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${tag} PAGEERROR ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${tag} CONSOLE ${m.text()}`); });
  const shot = async (n, full = false) => { await page.waitForTimeout(400); await page.screenshot({ path: `screenshots/${PREFIX}-${tag}-${n}.png`, fullPage: full }); console.log('shot', tag, n); };
  const noHScroll = async (where) => {
    const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
    check(r.sw <= r.w + 1, `${tag} ${where}: no horizontal page scroll (${r.sw} ≤ ${r.w})`);
    // nothing sticks out past the right edge (overflow:clip would hide it rather than scroll)
    const out = await page.evaluate(() => {
      const res = [];
      const scrollsX = (el) => { for (let p = el.parentElement; p && !p.classList.contains('main'); p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o !== 'visible') return true; } return false; };
      for (const el of document.querySelectorAll('.main *')) {
        const r = el.getBoundingClientRect();
        if (r.width && r.right > window.innerWidth + 1 && !scrollsX(el) && getComputedStyle(el).position !== 'fixed') res.push(`${el.tagName}.${(el.className?.toString() || '').split(' ')[0]} r=${Math.round(r.right)}`);
      }
      return res;
    });
    check(out.length === 0, `${tag} ${where}: nothing cut off on the right${out.length ? ' — ' + out.slice(0, 6).join(' | ') + ` (${out.length})` : ''}`);
  };
  const smallTargets = async (where) => {
    const bad = await page.evaluate(() => {
      const out = [];
      for (const el of document.querySelectorAll('button, a[href], select, input:not([type=hidden]), [role=button], [role=tab]')) {
        const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
        if (!r.width || !r.height || cs.visibility === 'hidden' || el.closest('[aria-hidden=true]') || el.classList.contains('info-btn') || el.matches('.sm-flag,.sm-diamond') /* ::after extends the hit area to 44px */ || el.closest('.sm-block,.ltl-body') || (el.matches('input[type=checkbox]') && el.closest('label') && el.closest('label').getBoundingClientRect().height >= 43.5)) continue;
        if (r.bottom < 0 || r.top > window.innerHeight * 3) continue;
        if (Math.min(r.height, r.width) < 43.5 && !el.closest('[data-allow-small]')) out.push(`${el.tagName}.${(el.className || '').toString().split(' ').slice(0, 2).join('.')}:${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 18)} ${Math.round(r.width)}x${Math.round(r.height)}`);
      }
      return out;
    });
    check(bad.length === 0, `${tag} ${where}: touch targets ≥44px${bad.length ? ' — ' + bad.slice(0, 8).join(' | ') + (bad.length > 8 ? ` (+${bad.length - 8})` : '') : ''}`);
  };
  await page.goto(BASE + '#/'); await page.waitForTimeout(1200);
  const demo = page.getByRole('button', { name: /Try demo data|Load demo data/ }).first();
  if (await demo.count()) { await demo.click(); await page.waitForTimeout(2500); }
  await shot('library'); await noHScroll('library'); await smallTargets('library');
  await page.goto(BASE + '#/capture'); await page.waitForTimeout(800); await shot('capture'); await noHScroll('capture'); await smallTargets('capture');
  check(await page.getByTestId('camera-app').evaluate((el) => { el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!hit && el.contains(hit); }), `${tag} capture: Start camera / Camera app buttons reachable (not clipped)`);
  check(await page.getByTestId('camera-input').evaluate((el) => el.accept === 'video/*' && el.getAttribute('capture') === 'environment'), `${tag} capture: camera-app input is accept=video/* capture=environment`);
  const fileInput = page.locator('[data-testid=file-input]');
  if (await page.getByRole('tab', { name: /Upload/ }).count()) { await page.getByRole('tab', { name: /Upload/ }).click(); await page.waitForTimeout(300); }
  await shot('capture-upload');
  check(await fileInput.count() === 1 && /video/.test(await fileInput.getAttribute('accept')), `${tag} file picker accepts video`);
  await page.goto(BASE + '#/session/demo-stepup'); await page.waitForTimeout(1500);
  await shot('session'); await noHScroll('session'); await smallTargets('session'); await dockFits(page, check, tag, 'session');
  const tab = async (name) => { await page.locator(`[data-testid=tab-${name}]`).first().click(); await page.waitForTimeout(500); };
  await tab('phases'); await shot('session-phases', true);
  await tab('ball'); await shot('session-ball', true); await noHScroll('ball tab');
  await tab('map'); await shot('session-map'); await noHScroll('map tab'); await smallTargets('map tab');
  // sticky video while scrolling
  await page.evaluate(() => window.scrollTo(0, 600)); await page.waitForTimeout(300);
  const stageTop = await page.locator('.stage-wrap').first().evaluate((el) => el.getBoundingClientRect().top);
  check(stageTop >= 0 && stageTop < 120, `${tag} video stays on screen while scrolling (top ${Math.round(stageTop)})`);
  await shot('session-scrolled');
  await page.evaluate(() => window.scrollTo(0, 0));
  // bottom-sheet inventory: open, drag a chip onto the map
  const open = page.locator('[data-testid=sheet-toggle]');
  if (await open.count()) {
    await open.click(); await page.waitForTimeout(400); await shot('map-sheet');
    const chip = page.getByTestId('sm-chip-hipDrive');
    await chip.evaluate((el) => el.scrollIntoView({ inline: 'center', block: 'nearest' })); await page.waitForTimeout(300);
    const cb = await chip.boundingBox();
    const lane = page.locator('.sm-lane.lane-body'); const lb = await lane.boundingBox();
    check(!!cb && !!lb && lb.y + lb.height < cb.y, `${tag} map lanes visible above the open inventory sheet`);
    if (cb && lb) {
      const cdp = await ctx.newCDPSession(page);
      const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
      await page.getByTestId('sm-block-hipDrive').waitFor();
      const x1 = lb.x + lb.width * 0.3, y1 = lb.y + lb.height * 0.75;
      await touch('touchStart', cb.x + cb.width / 2, cb.y + cb.height / 2);
      for (let i = 1; i <= 12; i++) await touch('touchMove', cb.x + cb.width / 2 + (x1 - cb.x - cb.width / 2) * i / 12, cb.y + cb.height / 2 + (y1 - cb.y - cb.height / 2) * i / 12);
      await page.waitForTimeout(150); await shot('map-sheet-drag');
      await touch('touchEnd'); await page.waitForTimeout(500);
      check((await page.getByTestId('sm-block-hipDrive').getAttribute('class')).includes('manual'), `${tag} touch drag from bottom-sheet inventory onto the map`);
    }
    await page.waitForTimeout(300); check(await page.getByTestId('sm-inspector').isVisible(), `${tag} dropped block opens in the sheet's Selected tab`); await shot('map-inspector');
    const close = page.locator('[data-testid=sheet-toggle]'); if (await close.count()) await close.click(); await page.waitForTimeout(300);
    check(await page.getByTestId('m-sheet').count() === 0, `${tag} sheet closes`);
    if (await page.getByTestId('sm-reset-all').isEnabled()) { await page.getByTestId('sm-reset-all').click(); await page.getByTestId('sm-reset-all').click(); await page.waitForTimeout(300); }
  } else check(false, `${tag} inventory sheet toggle exists`);
  // pinch / zoom toggle
  check(await page.locator('[data-testid=sm-zoom-in]').count() === 1, `${tag} timeline zoom buttons`);
  // compare
  await page.goto(BASE + '#/compare/demo-stepup/demo-reference'); await page.waitForTimeout(1500);
  await shot('compare'); await noHScroll('compare'); await smallTargets('compare'); await dockFits(page, check, tag, 'compare');
  await page.locator('[data-testid=path-views]').scrollIntoViewIfNeeded(); await shot('compare-path');
  await noHScroll('compare path');
  // glossary + help
  await page.goto(BASE + '#/'); await page.waitForTimeout(800);
  await page.getByRole('button', { name: 'Glossary' }).first().click(); await page.waitForTimeout(500); await shot('glossary'); await noHScroll('glossary');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  const close = page.getByRole('button', { name: /Close/ }); if (await close.count()) await close.first().click().catch(() => {});
  await page.goto(BASE + '#/session/demo-stepup'); await page.waitForTimeout(1200);
  await page.locator('.info-btn').first().evaluate((el) => el.click()); await page.waitForTimeout(400); await shot('term-sheet');
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  await page.goto(BASE + '#/'); await page.waitForTimeout(600);
  await page.getByRole('button', { name: 'Help' }).last().click(); await page.waitForTimeout(500); await shot('help');
  await ctx.close();
  // landscape
  if (tag === 'iphone') {
    const lctx = await browser.newContext({ ...opts, viewport: { width: 844, height: 390 } });
    await lctx.addInitScript(() => { localStorage.setItem('throwlab.settings.v1', JSON.stringify({ onboarded: true })); });
    const lp = await lctx.newPage();
    lp.on('pageerror', (e) => errors.push(`landscape PAGEERROR ${e.message}`));
    await lp.goto(BASE + '#/'); await lp.waitForTimeout(1000);
    const dm = lp.getByRole('button', { name: /Try demo data|Load demo data/ }).first(); if (await dm.count()) { await dm.click(); await lp.waitForTimeout(2500); }
    await lp.goto(BASE + '#/session/demo-stepup'); await lp.waitForTimeout(1500);
    await lp.locator('[data-testid=tab-map]').first().click(); await lp.waitForTimeout(400);
    await lp.screenshot({ path: `screenshots/${PREFIX}-iphone-landscape-map.png` });
    const r = await lp.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
    check(r.sw <= r.w + 1, `landscape: no horizontal scroll (${r.sw} ≤ ${r.w})`);
    await lctx.close();
  }
}
// desktop regression shots
if (!only) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await ctx.addInitScript(() => { localStorage.setItem('throwlab.settings.v1', JSON.stringify({ onboarded: true })); });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`desktop PAGEERROR ${e.message}`));
  await page.goto(BASE + '#/'); await page.waitForTimeout(1000);
  const dm = page.getByRole('button', { name: /Try demo data|Load demo data/ }).first(); if (await dm.count()) { await dm.click(); await page.waitForTimeout(2500); }
  await page.screenshot({ path: `screenshots/${PREFIX}-desktop-library.png` });
  await page.goto(BASE + '#/session/demo-stepup'); await page.waitForTimeout(1500);
  await page.locator('[data-testid=tab-map]').first().click(); await page.waitForTimeout(400);
  await page.screenshot({ path: `screenshots/${PREFIX}-desktop-map.png` });
  check(await page.locator('[data-testid=sm-inventory]').isVisible(), 'desktop: inventory visible in the sidebar (no sheet)');
  check(await page.locator('.side').evaluate((el) => getComputedStyle(el).position) === 'sticky', 'desktop: sidebar layout unchanged');
  await page.goto(BASE + '#/compare/demo-stepup/demo-reference'); await page.waitForTimeout(1500);
  await page.screenshot({ path: `screenshots/${PREFIX}-desktop-compare.png` });
  await ctx.close();
}
console.log('errors', errors);
check(errors.length === 0, 'no console errors');
await browser.close();
if (fails.length) { console.error('FAILURES', fails.length); process.exit(1); }
