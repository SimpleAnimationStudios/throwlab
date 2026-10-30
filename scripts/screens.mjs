import { chromium } from 'playwright';
const BASE = process.env.BASE || 'http://localhost:4173/';
const OUT = 'screenshots/';
const errors = [];
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
async function ctxFor(viewport, mobile = false) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile, permissions: ['camera'] });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`[${viewport.width}] ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`[${viewport.width}] PAGEERROR ${e.message}`));
  return { ctx, page };
}
const shot = async (page, n) => { await page.waitForTimeout(500); await page.screenshot({ path: OUT + n + '.png' }); console.log('shot', n); };

{
  const { ctx, page } = await ctxFor({ width: 1440, height: 900 });
  await page.goto(BASE);
  await page.waitForTimeout(800);
  await shot(page, '00-welcome-help');
  await page.getByRole('button', { name: 'Get started' }).click();
  await shot(page, '01-library-empty');
  await page.getByRole('button', { name: /Try demo data/ }).click();
  await page.waitForTimeout(1500);
  await shot(page, '02-library-desktop');
  await page.getByRole('article', { name: /My throw/ }).click();
  await page.waitForTimeout(1200);
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft');
  await shot(page, '03-session-timeline-desktop');
  await page.getByRole('button', { name: 'Ball path' }).click();
  await shot(page, '04-session-ballpath-desktop');
  await page.getByRole('button', { name: 'Metrics' }).click();
  await shot(page, '05-session-metrics-desktop');
  await page.getByRole('button', { name: /^Compare$/ }).last().click();
  await page.waitForTimeout(1200);
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft');
  await shot(page, '06-compare-side-desktop');
  await page.screenshot({ path: OUT + '06b-compare-full-desktop.png', fullPage: true });
  await page.getByRole('tab', { name: /Overlay/ }).click();
  await shot(page, '07-compare-overlay-desktop');
  await page.getByRole('button', { name: 'Insights' }).click();
  await page.locator('.cmp-layout').scrollIntoViewIfNeeded();
  await shot(page, '08-compare-insights-desktop');
  // PNG export
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /PNG report/ }).click()]);
  await dl.saveAs(OUT + '09-comparison-report-export.png'); console.log('saved export png');
  const [dj] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /^JSON$/ }).click()]);
  await dj.saveAs('/tmp/cmp.json');
  await page.goto(BASE + '#/capture/session');
  await page.getByRole('button', { name: /Start camera/ }).click();
  await page.waitForTimeout(1500);
  await shot(page, '10-capture-camera-desktop');
  await ctx.close();
}
{
  const { ctx, page } = await ctxFor({ width: 390, height: 844 }, true);
  await page.goto(BASE);
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: 'Get started' }).click();
  await page.getByRole('button', { name: /Try demo data/ }).click();
  await page.waitForTimeout(1500);
  await shot(page, '11-library-mobile');
  await page.getByRole('article', { name: /My throw/ }).click();
  await page.waitForTimeout(1200);
  await shot(page, '12-session-mobile');
  await page.screenshot({ path: OUT + '12b-session-mobile-full.png', fullPage: true });
  await page.goto(BASE + '#/compare');
  await page.waitForTimeout(1500);
  await shot(page, '13-compare-mobile');
  await page.screenshot({ path: OUT + '13b-compare-mobile-full.png', fullPage: true });
  await ctx.close();
}
await browser.close();
console.log('ERRORS:', errors.length ? errors.join('\n') : 'none');
