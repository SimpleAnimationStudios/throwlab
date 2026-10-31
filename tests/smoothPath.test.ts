/**
 * v5 ball-path cleaning: ordering, one point per frame, outlier rejection, smoothing levels, cleanliness metrics on a
 * noisy "user-like" scene (30 fps, ball held at the chest, step forward, throw), JSON round trip and migration.
 * Synthetic data only — not validated on the user's real clip.
 */
import { describe, expect, it } from 'vitest';
import { buildAnalysis, rebuildBall } from '../src/analysis/analyze';
import { DEMO_STEPUP, generateDemoThrow } from '../src/analysis/demo';
import { migrateAnalysis } from '../src/analysis/migrate';
import { cleanBallPath, hampel, orderAndDedupe, pathStats } from '../src/analysis/smoothPath';
import { Analysis, BallPoint, LM, PoseFrame } from '../src/analysis/types';
import { buildLibraryFile, parseThrowLabJSON } from '../src/lib/jsonio';

function rng(seed: number) { let s = seed; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

/** User-like clip: 30 fps, long hold at the chest, ~1 torso step forward, throw. Hand landmarks jitter like real
 *  MediaPipe output on a 1080p phone clip, the lead wrist flickers in/out (hold test toggles), plus a few spikes. */
export function userLike(seed = 3, jitter = 0.012) {
  const clip = generateDemoThrow({ ...DEMO_STEPUP, fps: 30, stepUp: 1.0, preRoll: 1.2, seed: 31 });
  const r = rng(seed);
  const g = () => { const u = r() || 1e-6, v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const hands: number[] = [LM.lWrist, LM.rWrist, LM.lIndex, LM.rIndex, LM.lElbow, LM.rElbow];
  const frames: PoseFrame[] = clip.frames.map((f, i) => {
    const lm = f.lm!.map((l, k) => (hands.includes(k) ? { ...l, x: l.x + g() * jitter, y: l.y + g() * jitter * 1.6 } : { ...l }));
    if (r() < 0.25) lm[LM.lWrist] = { ...lm[LM.lWrist], v: 0.25 };
    if (i % 17 === 5) lm[LM.rIndex] = { ...lm[LM.rIndex], x: lm[LM.rIndex].x + 0.06, y: lm[LM.rIndex].y - 0.08 }; // spike
    return { t: f.t, lm };
  });
  const a = buildAnalysis(frames, clip.meta, { handedness: 'right' });
  return { clip, a };
}

const stats = (a: Analysis, pts: BallPoint[], until?: number) => pathStats(until == null ? pts : pts.filter((p) => p.t <= until), a.width / a.height, a.torsoLen);

describe('ordering and one point per frame', () => {
  it('sorts, dedupes by frame and prefers manual > auto > hand', () => {
    const P = (t: number, x: number, source: BallPoint['source'], conf = 0.8): BallPoint => ({ t, x, y: 0.5, conf, source });
    const out = orderAndDedupe([P(66.7, 0.3, 'hand'), P(0, 0.1, 'hand'), P(33.3, 0.2, 'hand'), P(33.4, 0.25, 'auto'), P(66.6, 0.31, 'manual'), P(0.2, 0.11, 'hand', 0.9)], 33.33);
    expect(out.map((p) => p.source)).toEqual(['hand', 'auto', 'manual']);
    expect(out[0].conf).toBe(0.9);
    expect(pathStats(out, 1, 0.2).chronological).toBe(true);
  });
  it('cleaned path is strictly chronological even when inputs arrive out of order', () => {
    const r = rng(1);
    const pts: BallPoint[] = Array.from({ length: 60 }, (_, i) => ({ t: i * 33.33, x: 0.3 + i * 0.004 + r() * 0.01, y: 0.5 + r() * 0.01, conf: 0.8, source: 'hand' as const }));
    const shuffled = [...pts, ...pts.slice(10, 20)].sort(() => r() - 0.5);
    const c = cleanBallPath(shuffled, { aspect: 16 / 9, torsoLen: 0.2, frameMs: 33.33 });
    expect(c.length).toBe(60);
    expect(pathStats(c, 16 / 9, 0.2).chronological).toBe(true);
  });
});

describe('outlier rejection', () => {
  it('Hampel removes isolated spikes but keeps manual taps', () => {
    const pts: BallPoint[] = Array.from({ length: 30 }, (_, i) => ({ t: i * 33, x: 0.4 + i * 0.002, y: 0.5, conf: 0.8, source: 'hand' as const }));
    pts[10] = { ...pts[10], y: 0.62 };
    pts[20] = { ...pts[20], y: 0.62, source: 'manual' };
    const { out, outliers } = hampel(pts, 3, { sx: 16 / 9 / 0.2, sy: 1 / 0.2 });
    expect(outliers).toBe(1);
    expect(out[10].y).toBeCloseTo(0.5, 3);
    expect(out[20].y).toBe(0.62);
  });
});

describe('user-like scene: hold at chest, step forward, throw (30 fps, noisy hands)', () => {
  const { clip, a } = userLike();
  const hb = a.ballPathStartInfo!.handsBreakT;
  it('path is chronological, one point per frame and ends exactly at release (±1 frame of truth)', () => {
    const s = stats(a, a.ball);
    expect(s.chronological).toBe(true);
    expect(a.ball[a.ball.length - 1].t).toBeCloseTo(a.events.release, 6);
    expect(a.ball.every((p) => p.t <= a.events.release + 1e-6)).toBe(true);
    expect(Math.abs(a.events.release - clip.truth.release)).toBeLessThanOrEqual(1000 / 30 + 1);
    expect(a.ball[0].t).toBeLessThan(hb - 500);
  });
  it('carry is a smooth curve: jitter and reversals fall well below the raw path', () => {
    const raw = stats(a, a.ballRaw!, hb), sm = stats(a, a.ball, hb);
    // eslint-disable-next-line no-console
    console.log(`[user-like carry] raw jitter ${raw.jitter.toFixed(4)} rev ${raw.reversals} → smoothed jitter ${sm.jitter.toFixed(4)} rev ${sm.reversals}`);
    expect(sm.jitter).toBeLessThan(raw.jitter * 0.35);
    expect(sm.reversals).toBeLessThanOrEqual(2);
    expect(raw.reversals).toBeGreaterThan(5);
  });
  it('whole path (carry + throw) is far cleaner than raw', () => {
    const raw = stats(a, a.ballRaw!), sm = stats(a, a.ball);
    // eslint-disable-next-line no-console
    console.log(`[user-like full] raw jitter ${raw.jitter.toFixed(4)} rev ${raw.reversals} → smoothed jitter ${sm.jitter.toFixed(4)} rev ${sm.reversals}`);
    expect(sm.jitter).toBeLessThan(raw.jitter * 0.5);
    expect(sm.reversals).toBeLessThan(raw.reversals / 3);
  });
  it('smoothing levels are ordered: high ≤ medium ≤ low jitter', () => {
    const j = (lvl: 'low' | 'medium' | 'high') => stats(a, rebuildBall({ ...a, pathSmoothing: lvl }).ball, hb).jitter;
    const lo = j('low'), me = j('medium'), hi = j('high');
    expect(hi).toBeLessThanOrEqual(me);
    expect(me).toBeLessThanOrEqual(lo);
  });
  it('the cleaned path stays near the true ball during the throw (no corner-cutting at release)', () => {
    const last = a.ball[a.ball.length - 1];
    const tb = clip.ball.reduce((b, q) => (Math.abs(q.t - last.t) < Math.abs(b.t - last.t) ? q : b));
    const err = Math.hypot((last.x - tb.x) * a.width / a.height, last.y - tb.y) / a.torsoLen;
    expect(err).toBeLessThan(0.6); // hand-landmark estimate only (no ball colour tapped)
  });
});

describe('persistence', () => {
  it('JSON round trip keeps the smoothing level and re-derives the same path', () => {
    const { a } = userLike(5);
    rebuildBall(Object.assign(a, { pathSmoothing: 'high' as const }));
    const rec = { id: 's1', name: 'x', kind: 'session' as const, createdAt: 1, analysis: a } as any;
    const back = parseThrowLabJSON(JSON.stringify(buildLibraryFile([rec]))).sessions[0].analysis!;
    expect(back.pathSmoothing).toBe('high');
    expect(back.ball.length).toBe(a.ball.length);
    back.ball.forEach((p, i) => { expect(p.x).toBeCloseTo(a.ball[i].x, 6); expect(p.t).toBeCloseTo(a.ball[i].t, 6); });
  });
  it('v4 analyses migrate to v5 with a cleaned path (Medium)', () => {
    const { a } = userLike(7);
    const old: Analysis = { ...a, version: 4, pathSmoothing: undefined, ball: a.ballRaw!, ballRaw: undefined };
    const m = migrateAnalysis(old)!;
    expect(m.version).toBe(5);
    expect(m.pathSmoothing).toBe('medium');
    expect(stats(m, m.ball).jitter).toBeLessThan(stats(m, m.ballRaw!).jitter * 0.5);
    expect(m.notes.some((n) => /v5/.test(n))).toBe(true);
  });
});
