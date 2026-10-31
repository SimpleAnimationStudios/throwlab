// Usage: npx serve dist -l 4173 & node scripts/screens-v2.mjs
import { chromium } from 'playwright';
const BASE = process.env.BASE || 'http://localhost:4173/';
const OUT = 'screenshots/';
const errors = [];
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
async function ctxFor(viewport, mobile = false) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`[${viewport.width}] ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`[${viewport.width}] PAGEERROR ${e.message}`));
  return { ctx, page };
}
const shot = async (page, n, full = false) => { await page.waitForTimeout(500); await page.screenshot({ path: OUT + n + '.png', fullPage: full }); console.log('shot', n); };
async function demo(page) {
  await page.goto(BASE); await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'Get started' }).click();
  await page.getByRole('button', { name: /Try demo data/ }).click();
  await page.waitForTimeout(1500);
}
{
  const { ctx, page } = await ctxFor({ width: 1440, height: 900 });
  await demo(page);
  await shot(page, 'v2-library');
  await page.getByRole('article', { name: /My throw/ }).click();
  await page.waitForTimeout(1200);
  // Park the playhead between plant and release so several lanes are active.
  await page.keyboard.press('Digit7'); await page.keyboard.press('ArrowLeft');
  await page.locator('.ltl').first().scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: 'What is Upper 90 Position?' }).first().click();
  await shot(page, 'v2-session-timeline-popover');
  await page.keyboard.press('Escape');
  await page.screenshot({ path: OUT + 'v2-session-full.png', fullPage: true }); console.log('shot v2-session-full');
  await page.keyboard.press('g');
  await page.waitForTimeout(300);
  await shot(page, 'v2-glossary-drawer');
  await page.getByRole('button', { name: 'Close glossary' }).click();
  await page.getByRole('button', { name: /^Compare$/ }).last().click();
  await page.waitForTimeout(1200);
  await shot(page, 'v2-compare-desktop');
  await page.screenshot({ path: OUT + 'v2-compare-desktop-full.png', fullPage: true }); console.log('shot v2-compare-desktop-full');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /PNG report/ }).click()]);
  await dl.saveAs(OUT + 'v2-report-export.png'); console.log('saved export png');
  await ctx.close();
}
{
  const { ctx, page } = await ctxFor({ width: 390, height: 844 }, true);
  await demo(page);
  await page.getByRole('article', { name: /My throw/ }).click();
  await page.waitForTimeout(1200);
  await page.locator('.ltl').first().scrollIntoViewIfNeeded();
  await shot(page, 'v2-mobile-timeline');
  await page.screenshot({ path: OUT + 'v2-mobile-session-full.png', fullPage: true });
  await page.getByRole('button', { name: 'What is Elbow Extension?' }).first().click();
  await shot(page, 'v2-mobile-popover');
  await ctx.close();
}
await browser.close();
console.log('ERRORS:', errors.length ? errors.join('\n') : 'none');
