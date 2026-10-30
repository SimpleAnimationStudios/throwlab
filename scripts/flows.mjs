// End-to-end flows: recording (fake camera), real upload, ball editing, real comparison.
import { chromium } from 'playwright';
import { rmSync } from 'node:fs';
const BASE = process.env.BASE || 'http://localhost:4173/';
rmSync('/tmp/tl-profile', { recursive: true, force: true });
const ctx = await chromium.launchPersistentContext('/tmp/tl-profile', { executablePath: process.env.CHROME || undefined, headless: true, viewport: { width: 1440, height: 900 },
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'], permissions: ['camera'] });
await ctx.addInitScript(() => { if (!localStorage.getItem('throwlab.settings.v1')) localStorage.setItem('throwlab.settings.v1', JSON.stringify({ onboarded: true })); });
const page = ctx.pages()[0] ?? await ctx.newPage();
const log = (...a) => console.log('•', ...a);
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('console.error', m.text().slice(0, 200)); });

// 1. Record with fake camera
await page.goto(BASE + '#/capture/session');
await page.getByRole('button', { name: /Start camera/ }).click();
await page.waitForTimeout(1200);
await page.getByRole('tab', { name: 'Off' }).click();
await page.getByRole('button', { name: /^Record$/ }).click();
await page.waitForTimeout(2500);
await page.screenshot({ path: 'screenshots/flow-recording.png' });
await page.getByRole('button', { name: /Stop/ }).click();
await page.waitForTimeout(1000);
log('recorded preview visible:', await page.getByText('Recorded').isVisible());
await page.locator('#nm').fill('Fake camera test');
await page.getByRole('button', { name: /Analyze clip/ }).click();
await page.waitForSelector('text=Analysis failed', { timeout: 180000 }).then(() => log('fake-camera clip -> graceful failure shown')).catch(() => log('no failure card (unexpected)'));
await page.screenshot({ path: 'screenshots/flow-analysis-error.png' });

// 2. Upload real pitch as reference
async function upload(file, kind, name) {
  await page.goto(BASE + '#/capture/' + kind);
  await page.getByRole('tab', { name: /Upload/ }).click();
  await page.setInputFiles('[data-testid=file-input]', file);
  await page.locator('#nm').fill(name);
  await page.getByRole('button', { name: /Analyze clip/ }).click();
  await page.waitForURL(/#\/session\//, { timeout: 600000 });
  await page.waitForTimeout(1200);
  return page.url().split('/').pop();
}
const refId = await upload('/workspace/testvideos/ryu-pitch-trim.mp4', 'reference', 'MLB pitch (CC BY-SA 4.0)');
log('reference id', refId);
// 3. Ball editing on the reference
await page.getByRole('button', { name: 'Ball path' }).click();
await page.keyboard.press('r');
for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowRight');
await page.getByRole('button', { name: /Edit ball/ }).click();
const stage = page.locator('.stage').first();
await page.evaluate(() => window.scrollTo(0, 0));
await page.waitForTimeout(300);
const bb = await stage.boundingBox();
log('stage box', JSON.stringify(bb));
await page.mouse.click(bb.x + bb.width * 0.69, bb.y + bb.height * 0.30);
await page.waitForTimeout(600);
log('keyframe badge:', await page.locator('text=/\\d+ keyframes/').first().textContent().catch(() => 'none'));
await page.getByRole('button', { name: /Re-track from last tap/ }).click();
await page.waitForSelector('.toast', { timeout: 120000 });
log('toast:', await page.locator('.toast').last().textContent());
await page.waitForTimeout(800);
await page.screenshot({ path: 'screenshots/flow-ball-edit.png' });
// 4. Upload real throw as session, compare against the pitch
const sId = await upload('/workspace/testvideos/slowmo-throw-trim.mp4', 'session', 'Backyard throw, slow-mo (CC BY 4.0)');
await page.goto(BASE + `#/compare/${sId}/${refId}`);
await page.waitForTimeout(2500);
await page.screenshot({ path: 'screenshots/flow-compare-real.png' });
await page.getByRole('tab', { name: /Overlay/ }).click();
await page.waitForTimeout(1200);
await page.screenshot({ path: 'screenshots/flow-compare-real-overlay.png' });
// library with real items
await page.goto(BASE + '#/');
await page.waitForTimeout(1500);
await page.screenshot({ path: 'screenshots/flow-library-real.png' });
await ctx.close();
