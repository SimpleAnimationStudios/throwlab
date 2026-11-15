import { beforeEach, describe, expect, it } from 'vitest';
import { buildAnalysis } from '../src/analysis/analyze';
import { DEMO_ATHLETE, DEMO_REFERENCE, generateDemoThrow } from '../src/analysis/demo';
import { Analysis } from '../src/analysis/types';
import { alignShift, buildSeries, dotAt, durationDiff, normalizeFull, pathMarkers, releaseT, sampleAt, startToRelease, pathStartT } from '../src/analysis/pathViews';
import { eventTime } from '../src/lib/compareSync';
import { loadSettings, saveSettings } from '../src/lib/settings';

const mk = (p = DEMO_ATHLETE): Analysis => { const c = generateDemoThrow(p); return buildAnalysis(c.frames, c.meta, { syntheticBall: c.ball }); };
const a = mk(), b = mk(DEMO_REFERENCE);

describe('normalizeFull', () => {
  it('starts at origin (start) and ends at release, no flight by default', () => {
    const p = normalizeFull(a);
    expect(p.length).toBeGreaterThan(5);
    expect(p[0].x).toBeCloseTo(0); expect(p[0].y).toBeCloseTo(0);
    expect(p.every((q) => !q.flight)).toBe(true);
    expect(p[p.length - 1].t).toBeLessThanOrEqual(releaseT(a) + 1);
  });
  it('release origin puts release at (0,0)', () => {
    const p = normalizeFull(a, { origin: 'release' });
    const last = p[p.length - 1];
    expect(Math.hypot(last.x, last.y)).toBeLessThan(1e-6);
  });
  it('is scale invariant (torso-normalized across resolutions)', () => {
    const big: Analysis = { ...a, width: a.width * 2, height: a.height * 2 };
    const p1 = normalizeFull(a), p2 = normalizeFull(big);
    expect(p2[p2.length - 1].x).toBeCloseTo(p1[p1.length - 1].x, 6);
    const scaled: Analysis = { ...a, torsoLen: a.torsoLen * 2, ball: a.ball.map((q) => ({ ...q, x: 0.5 + (q.x - 0.5) * 2, y: 0.5 + (q.y - 0.5) * 2 })) };
    expect(normalizeFull(scaled).slice(-1)[0].y).toBeCloseTo(p1[p1.length - 1].y, 6);
  });
  it('flight option appends dimmed flight points; missing path → []', () => {
    const fl: Analysis = { ...a, ballFlight: [{ t: releaseT(a) + 50, x: 0.9, y: 0.2, conf: 1, source: 'auto' }] };
    const p = normalizeFull(fl, { flight: true });
    expect(p[p.length - 1].flight).toBe(true);
    expect(normalizeFull({ ...a, ball: [] })).toEqual([]);
  });
});

describe('series, alignment, durations', () => {
  it('distance is monotonic and speed non-negative', () => {
    const s = buildSeries(normalizeFull(a));
    for (let i = 1; i < s.length; i++) expect(s[i].s).toBeGreaterThanOrEqual(s[i - 1].s);
    expect(s.every((q) => q.v >= 0)).toBe(true);
    expect(buildSeries([{ t: 0, x: 0, y: 0, conf: 1, flight: false, weak: false }, { t: 1000, x: 3, y: 4, conf: 1, flight: false, weak: false }])[1]).toMatchObject({ s: 5, v: 5 });
  });
  it('align modes', () => {
    expect(alignShift(a, 'none', 'release')).toBe(0);
    expect(alignShift(a, 'start', 'release')).toBe(pathStartT(a));
    expect(alignShift(a, 'sync', 'footPlant')).toBe(eventTime(a, 'footPlant') ?? releaseT(a));
    expect(alignShift({ ...a, events: { ...a.events, footPlant: null } }, 'sync', 'footPlant')).toBe(releaseT(a));
  });
  it('durations start → release and difference', () => {
    const da = startToRelease(a)!, db = startToRelease(b)!;
    expect(da).toBeCloseTo(releaseT(a) - pathStartT(a)!);
    expect(durationDiff(da, db)).toBeCloseTo(da - db);
    expect(durationDiff(null, db)).toBeNull();
    expect(startToRelease({ ...a, ball: [], ballPathStart: undefined })).toBeNull();
  });
  it('markers include start and release in order', () => {
    const m = pathMarkers(a);
    expect(m[0].key).toBe('start'); expect(m[m.length - 1].key).toBe('release');
  });
});

describe('moving dot', () => {
  const pts = [{ t: 100, x: 0, y: 0 }, { t: 200, x: 2, y: 1 }, { t: 300, x: 4, y: 0 }];
  it('interpolates inside', () => { expect(dotAt(pts, 150)).toMatchObject({ x: 1, y: 0.5, hold: null, idx: 0 }); expect(sampleAt(pts, 250, (p) => p.x)).toBe(3); });
  it('holds before start and after end', () => {
    expect(dotAt(pts, 0)).toMatchObject({ x: 0, y: 0, hold: 'before' });
    expect(dotAt(pts, 999)).toMatchObject({ x: 4, y: 0, hold: 'after', idx: 2 });
    expect(dotAt([], 5)).toBeNull();
  });
});

describe('settings persistence', () => {
  beforeEach(() => { const m = new Map<string, string>(); (globalThis as any).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => m.set(k, v), removeItem: (k: string) => m.delete(k) }; });
  it('persists view / alignment and rejects junk', () => {
    expect(loadSettings().comparePathView).toBe('release');
    saveSettings({ ...loadSettings(), comparePathView: 'timing', compareTimeAlign: 'none', compareTimingMetric: 'speed', comparePathFlight: true });
    const s = loadSettings();
    expect([s.comparePathView, s.compareTimeAlign, s.compareTimingMetric, s.comparePathFlight]).toEqual(['timing', 'none', 'speed', true]);
    localStorage.setItem('throwlab.settings.v1', JSON.stringify({ comparePathView: 'bogus', compareTimeAlign: 7 }));
    expect(loadSettings().comparePathView).toBe('release');
    expect(loadSettings().compareTimeAlign).toBe('sync');
  });
});
