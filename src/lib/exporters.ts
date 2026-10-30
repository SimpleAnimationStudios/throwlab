import { Comparison, NormPoint } from '../analysis/compare';
import { nearestIndex } from '../analysis/signal';
import { Analysis, PHASE_META, SessionRecord } from '../analysis/types';
import { containRect, drawBallTrail, drawDemoBackground, drawSkeleton } from './draw';

function stripAnalysis(a: Analysis) {
  return { ...a, frames: a.frames.map((f) => ({ t: f.t, lm: f.lm ? f.lm.map((l) => [l.x, l.y, l.z, l.v]) : null })) };
}

export function exportSessionJSON(s: SessionRecord): Blob {
  const out = {
    format: 'throwlab.session', version: 1, exportedAt: new Date().toISOString(),
    id: s.id, name: s.name, kind: s.kind, athlete: s.athlete, isDemo: !!s.isDemo, createdAt: new Date(s.createdAt).toISOString(),
    landmarkFormat: 'frames[].lm = 33 × [x, y, z, visibility] (MediaPipe normalized image coords) or null',
    analysis: s.analysis ? stripAnalysis(s.analysis) : null,
  };
  return new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
}

export function exportComparisonJSON(a: SessionRecord, b: SessionRecord, c: Comparison): Blob {
  const out = {
    format: 'throwlab.comparison', version: 1, exportedAt: new Date().toISOString(),
    athlete: { id: a.id, name: a.name, isDemo: !!a.isDemo, events: a.analysis?.events, phases: a.analysis?.phases, ballMetrics: a.analysis?.ballMetrics },
    reference: { id: b.id, name: b.name, isDemo: !!b.isDemo, events: b.analysis?.events, phases: b.analysis?.phases, ballMetrics: b.analysis?.ballMetrics },
    alignment: 'Clips aligned on release; ball paths in torso lengths relative to release point (+x toward target, +y up).',
    phaseDeltas: c.phases, metrics: c.metrics, pathDeviation: c.path, insights: c.insights,
    pathAthlete: c.pathA, pathReference: c.pathB,
  };
  return new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
}

const C = { bg: '#06080c', surface: '#0f141c', border: '#1c2531', text: '#e9eef5', text2: '#a3afbf', text3: '#6c7a8e', user: '#3de0ff', ref: '#ff9f43', accent: '#c8ff3d', ok: '#34d399', bad: '#ff4d6d' };
const F = (w: number, size: number, mono = false) => `${w} ${size}px ${mono ? '"JetBrains Mono", monospace' : '"Inter Variable", Inter, sans-serif'}`;

function panel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, title?: string) {
  ctx.fillStyle = C.surface; ctx.strokeStyle = C.border; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 14); ctx.fill(); ctx.stroke();
  if (title) { ctx.fillStyle = C.text2; ctx.font = F(650, 13); ctx.fillText(title.toUpperCase(), x + 16, y + 26); }
}

function drawFrame(ctx: CanvasRenderingContext2D, a: Analysis, video: HTMLVideoElement | null, t: number, x: number, y: number, w: number, h: number, color: string, label: string) {
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 12); ctx.clip();
  ctx.fillStyle = '#030406'; ctx.fillRect(x, y, w, h);
  const r0 = containRect(w, h, a.width, a.height);
  const r = { x: x + r0.x, y: y + r0.y, w: r0.w, h: r0.h };
  if (video && video.readyState >= 2) ctx.drawImage(video, r.x, r.y, r.w, r.h);
  else { ctx.translate(x, y); drawDemoBackground(ctx, w, h); ctx.translate(-x, -y); }
  const i = nearestIndex(a.frames.map((f) => f.t), t);
  const lm = a.frames[i]?.lm;
  if (lm) drawSkeleton(ctx, lm, r, { color: '#e9eef5', armColor: color, hand: a.handedness });
  drawBallTrail(ctx, a.ball, t, r, { color, ghost: true });
  ctx.fillStyle = 'rgba(5,7,10,0.8)'; ctx.beginPath(); ctx.roundRect(x + 10, y + h - 36, ctx.measureText(label).width + 60, 26, 7); ctx.fill();
  ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x + 24, y + h - 23, 5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = C.text; ctx.font = F(650, 13); ctx.fillText(label, x + 36, y + h - 18);
  ctx.restore();
}

function drawPlot(ctx: CanvasRenderingContext2D, pa: NormPoint[], pb: NormPoint[], x: number, y: number, w: number, h: number) {
  const all = [...pa, ...pb];
  let x0 = -1, x1 = 1, y0 = -1, y1 = 1;
  for (const q of all) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
  x0 -= 0.3; x1 += 0.3; y0 -= 0.3; y1 += 0.3;
  const s = Math.min(w / (x1 - x0), h / (y1 - y0));
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const X = (v: number) => x + w / 2 + (v - cx) * s, Y = (v: number) => y + h / 2 - (v - cy) * s;
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  for (let g = Math.floor(x0); g <= Math.ceil(x1); g++) { ctx.beginPath(); ctx.moveTo(X(g), y); ctx.lineTo(X(g), y + h); ctx.stroke(); }
  for (let g = Math.floor(y0); g <= Math.ceil(y1); g++) { ctx.beginPath(); ctx.moveTo(x, Y(g)); ctx.lineTo(x + w, Y(g)); ctx.stroke(); }
  const line = (pts: NormPoint[], col: string) => {
    ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.shadowColor = col; ctx.shadowBlur = 8;
    ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(X(p.x), Y(p.y)) : ctx.moveTo(X(p.x), Y(p.y)))); ctx.stroke(); ctx.shadowBlur = 0;
  };
  line(pb, C.ref); line(pa, C.user);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(X(0), Y(0), 8, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = C.text3; ctx.font = F(500, 11, true); ctx.fillText('release ⊕   grid = 1 torso   → target', x + 8, y + h - 8);
  ctx.restore();
}

export function renderComparisonPNG(opts: {
  a: SessionRecord; b: SessionRecord; cmp: Comparison; tr: number; videoA: HTMLVideoElement | null; videoB: HTMLVideoElement | null;
}): Promise<Blob> {
  const { a, b, cmp, tr } = opts;
  const A = a.analysis!, B = b.analysis!;
  const W = 1600, H = 1060;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
  const g = ctx.createRadialGradient(W * 0.85, -100, 10, W * 0.85, -100, 700);
  g.addColorStop(0, 'rgba(61,224,255,0.10)'); g.addColorStop(1, 'rgba(61,224,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

  // Header
  ctx.fillStyle = C.accent; ctx.font = F(750, 12); ctx.fillText('THROWLAB · COMPARISON REPORT', 40, 44);
  ctx.fillStyle = C.text; ctx.font = F(760, 28);
  ctx.fillText(`${a.name}  vs  ${b.name}`.slice(0, 90), 40, 82);
  ctx.fillStyle = C.text3; ctx.font = F(500, 13);
  ctx.fillText(`Aligned on release · frame shown at ${tr >= 0 ? '+' : ''}${Math.round(tr)} ms · exported ${new Date().toLocaleString()}`, 40, 106);
  if (a.isDemo || b.isDemo) {
    ctx.fillStyle = 'rgba(251,191,36,0.15)'; ctx.strokeStyle = 'rgba(251,191,36,0.5)';
    ctx.beginPath(); ctx.roundRect(W - 260, 34, 220, 30, 15); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fbbf24'; ctx.font = F(700, 12); ctx.fillText('CONTAINS DEMO (SYNTHETIC) DATA', W - 246, 54);
  }

  // Frames + plot
  const fy = 130, fh = 340, fw = 560;
  drawFrame(ctx, A, opts.videoA, A.events.release + tr, 40, fy, fw, fh, C.user, `You · ${a.name}`.slice(0, 48));
  drawFrame(ctx, B, opts.videoB, B.events.release + tr, 40 + fw + 16, fy, fw, fh, C.ref, `Reference · ${b.name}`.slice(0, 48));
  panel(ctx, 40 + 2 * fw + 32, fy, W - (40 + 2 * fw + 32) - 40, fh, 'Ball path');
  drawPlot(ctx, cmp.pathA, cmp.pathB, 40 + 2 * fw + 40, fy + 38, W - (40 + 2 * fw + 32) - 56, fh - 46);

  // Dual timeline
  const ty = fy + fh + 20;
  panel(ctx, 40, ty, W - 80, 150, 'Phase timing — aligned on release');
  const lo = Math.min(A.phases[0].start - A.events.release, B.phases[0].start - B.events.release);
  const hi = Math.max(A.phases[6].end - A.events.release, B.phases[6].end - B.events.release);
  const tx0 = 170, tx1 = W - 60;
  const TX = (t: number) => tx0 + ((t - lo) / (hi - lo)) * (tx1 - tx0);
  [[A, a.name, C.user], [B, b.name, C.ref]].forEach(([an, nm, col], k) => {
    const AN = an as Analysis;
    const yy = ty + 44 + k * 40;
    ctx.fillStyle = col as string; ctx.font = F(650, 13); ctx.fillText(String(nm).slice(0, 16), 60, yy + 19);
    for (const p of AN.phases) {
      const x0 = TX(p.start - AN.events.release), x1 = TX(p.end - AN.events.release);
      ctx.fillStyle = PHASE_META[p.key].color; ctx.fillRect(x0, yy, Math.max(1.5, x1 - x0 - 1), 28);
      if (x1 - x0 > 50) { ctx.fillStyle = 'rgba(0,0,0,0.78)'; ctx.font = F(700, 11); ctx.fillText(PHASE_META[p.key].short, x0 + 6, yy + 18); }
    }
  });
  ctx.strokeStyle = '#fff'; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(TX(0), ty + 38); ctx.lineTo(TX(0), ty + 126); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = C.text3; ctx.font = F(500, 11, true);
  for (let k = 0; k <= 6; k++) { const t = lo + ((hi - lo) * k) / 6; ctx.fillText(`${t >= 0 ? '+' : ''}${Math.round(t)}ms`, TX(t) - 20, ty + 142); }

  // Phase table
  const py = ty + 170;
  panel(ctx, 40, py, 760, H - py - 40, 'Phase durations (ms)');
  const cols = [60, 300, 420, 540, 660];
  ctx.font = F(650, 11); ctx.fillStyle = C.text3;
  ['PHASE', 'YOU', 'REFERENCE', 'Δ', 'VERDICT'].forEach((h, i) => ctx.fillText(h, cols[i], py + 54));
  cmp.phases.forEach((p, i) => {
    const yy = py + 82 + i * 30;
    ctx.fillStyle = PHASE_META[p.key].color; ctx.beginPath(); ctx.arc(cols[0] + 5, yy - 4, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = C.text; ctx.font = F(600, 14); ctx.fillText(p.label, cols[0] + 18, yy);
    ctx.font = F(500, 14, true);
    ctx.fillText(String(Math.round(p.durA)), cols[1], yy); ctx.fillText(String(Math.round(p.durB)), cols[2], yy);
    ctx.fillStyle = p.verdict === 'similar' ? C.text3 : p.delta > 0 ? C.bad : C.ok;
    ctx.fillText(`${p.delta > 0 ? '+' : p.delta < 0 ? '−' : '±'}${Math.abs(Math.round(p.delta))}`, cols[3], yy);
    ctx.font = F(600, 13); ctx.fillText(p.verdict === 'similar' ? 'similar' : p.verdict === 'faster' ? 'shorter' : 'longer', cols[4], yy);
  });

  // Metrics + insights
  panel(ctx, 816, py, W - 856, H - py - 40, 'Key metrics & insights');
  let yy = py + 56;
  for (const m of cmp.metrics.slice(0, 7)) {
    ctx.fillStyle = C.text2; ctx.font = F(500, 13); ctx.fillText(m.label, 836, yy);
    ctx.font = F(500, 13, true); ctx.fillStyle = C.text;
    const v = (x: number | null) => (x == null ? '—' : x.toFixed(m.digits));
    ctx.fillText(`${v(m.a)}  vs  ${v(m.b)} ${m.unit}`, 1130, yy);
    if (m.delta != null) { ctx.fillStyle = C.text3; ctx.fillText(`(${m.delta > 0 ? '+' : ''}${m.delta.toFixed(m.digits)})`, 1400, yy); }
    yy += 24;
  }
  yy += 6;
  ctx.font = F(500, 13);
  for (const s of cmp.insights.slice(0, 4)) {
    ctx.fillStyle = C.accent; ctx.fillText('›', 836, yy); ctx.fillStyle = C.text; ctx.fillText(s.slice(0, 92), 852, yy); yy += 22;
  }
  return new Promise((res) => c.toBlob((bl) => res(bl!), 'image/png'));
}
