// Upload a real video through the UI and dump the resulting analysis summary.
import { chromium } from 'playwright';
const [file, kind = 'session', name = 'Real clip', shotPrefix = 'real', hand = ''] = process.argv.slice(2);
const BASE = process.env.BASE || 'http://localhost:4173/';
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.addInitScript(() => localStorage.setItem('throwlab.settings.v1', JSON.stringify({ ...(JSON.parse(localStorage.getItem('throwlab.settings.v1') || '{}')), onboarded: true })));
if (process.env.OFFLINE) await ctx.route('**/*', (r) => { const u = new URL(r.request().url()); if (u.hostname === 'localhost' || u.protocol === 'blob:' || u.protocol === 'data:') return r.continue(); console.log('BLOCKED external request', u.href); return r.abort(); });
const page = await ctx.newPage();
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log('console.' + m.type(), m.text().slice(0, 300)); });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto(BASE + '#/capture/' + kind);
await page.getByRole('tab', { name: /Upload/ }).click();
await page.setInputFiles('[data-testid=file-input]', file);
await page.locator('#nm').fill(name);
if (hand) await page.getByRole('tab', { name: hand === 'left' ? 'Left' : 'Right' }).click();
const t0 = Date.now();
await page.getByRole('button', { name: /Analyze clip/ }).click();
await page.waitForTimeout(6000);
await page.screenshot({ path: `screenshots/${shotPrefix}-processing.png` });
await page.waitForURL(/#\/session\//, { timeout: 600000 }).catch(async (e) => { await page.screenshot({ path: `screenshots/${shotPrefix}-error.png` }); throw e; });
console.log('processing seconds', ((Date.now() - t0) / 1000).toFixed(1));
await page.waitForTimeout(1500);
const id = page.url().split('/').pop();
const summary = await page.evaluate(async (id) => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open('throwlab'); r.onsuccess = () => res(r.result); r.onerror = rej; });
  const rec = await new Promise((res) => { const r = db.transaction('sessions').objectStore('sessions').get(id); r.onsuccess = () => res(r.result); });
  const a = rec.analysis;
  window.__frames = { frames: a.frames, meta: { width: a.width, height: a.height, fps: a.fps } };
  return { fps: a.fps, dur: a.durationMs, w: a.width, h: a.height, hand: a.handedness, det: a.detectionRate, events: a.events,
    phases: a.phases.map((p) => [p.key, Math.round(p.start), Math.round(p.end), +p.confidence.toFixed(2)]), ballAuto: a.ballAuto.length,
    flight: a.ballMetrics, ballStats: (() => {
      const b = a.ball || [], rel = a.events.release, T = a.torsoLen || 0.2, asp = a.width / a.height;
      let jit = 0, n = 0;
      for (let i = 2; i < b.length; i++) { jit += Math.hypot((b[i].x - 2 * b[i - 1].x + b[i - 2].x) * asp, b[i].y - 2 * b[i - 1].y + b[i - 2].y) / T; n++; }
      const src = {}; for (const p of b) src[p.source] = (src[p.source] || 0) + 1;
      return { points: b.length, first: b[0] && Math.round(b[0].t), last: b.length ? Math.round(b[b.length - 1].t) : null, release: Math.round(rel),
        postRelease: b.filter((p) => p.t > rel + 0.5).length, endsAtRelease: b.length ? Math.abs(b[b.length - 1].t - rel) < 0.5 : false,
        jitterTorso: n ? +(jit / n).toFixed(4) : null, sources: src, releaseInfo: a.releaseInfo || null, pathStart: a.ballPathStart ?? null };
    })(), notes: a.notes, peak: a.peakWristSpeed, sep: a.maxSeparationDeg, throwDir: a.throwDir };
}, id);
console.log(JSON.stringify(summary));
const fr = await page.evaluate(() => JSON.stringify(window.__frames));
(await import('node:fs')).writeFileSync(`/tmp/${shotPrefix}-frames.json`, fr);
await page.keyboard.press('r');
await page.waitForTimeout(800);
await page.screenshot({ path: `screenshots/${shotPrefix}-session-release.png` });
await page.getByRole('button', { name: 'Ball path' }).click();
await page.waitForTimeout(500);
await page.screenshot({ path: `screenshots/${shotPrefix}-session-ballpath.png` });
await browser.close();
