import { beforeEach, describe, expect, it } from 'vitest';
import { buildAnalysis } from '../src/analysis/analyze';
import { compareAnalyses } from '../src/analysis/compare';
import { DEMO_ATHLETE, DEMO_REFERENCE, generateDemoThrow } from '../src/analysis/demo';
import { Analysis } from '../src/analysis/types';
import { clipTimes, computeAutoSync, drifted, eventTime, nudgeOffset, offsetFromMarks, snapFrame, tauForClip, unionRange, SyncState } from '../src/lib/compareSync';
import { loadSettings, saveSettings } from '../src/lib/settings';

const mk = (p = DEMO_ATHLETE): Analysis => { const c = generateDemoThrow(p); return buildAnalysis(c.frames, c.meta, { syntheticBall: c.ball }); };

describe('auto sync offset', () => {
  const a = mk(), b = mk(DEMO_REFERENCE);
  it('release offset = relB − relA', () => {
    const s = computeAutoSync(a, b, 'release');
    expect(s.offset).toBe(b.events.release - a.events.release);
    expect(s.notice).toBeNull();
    expect(s.used).toBe('release');
  });
  it('every event that is detected aligns on itself', () => {
    for (const ev of ['footPlant', 'maxLayback', 'handsBreak', 'pathStart'] as const) {
      const ta = eventTime(a, ev), tb = eventTime(b, ev);
      const s = computeAutoSync(a, b, ev);
      if (ta != null && tb != null) { expect(s.used).toBe(ev); expect(s.offset).toBeCloseTo(tb - ta, 6); }
    }
  });
  it('missing event falls back to release with a notice', () => {
    const b2: Analysis = { ...b, events: { ...b.events, footPlant: null } };
    const s = computeAutoSync(a, b2, 'footPlant');
    expect(s.used).toBe('release');
    expect(s.notice).toMatch(/reference clip/);
    expect(s.offset).toBe(b.events.release - a.events.release);
  });
  it('manual release override is used', () => {
    const a2: Analysis = { ...a, releaseOverride: a.events.release + 50 };
    expect(computeAutoSync(a2, b, 'release').syncA).toBe(a.events.release + 50);
  });
  it('anchored comparison: identical throws still zero, starts relative to the anchor', () => {
    const c = compareAnalyses(a, a, 'x', { a: a.events.maxLayback, b: a.events.maxLayback });
    c.phases.forEach((p) => p.startDelta != null && expect(p.startDelta).toBe(0));
    const p0 = c.phases.find((p) => p.startRelA != null)!;
    const ph = a.phases.find((x) => x.key === p0.key)!;
    expect(p0.startRelA).toBe(ph.start - a.events.maxLayback);
  });
});

describe('union timeline and clip times', () => {
  const s: SyncState = { mode: 'auto', syncA: 1000, offset: 500 }; // B's event at 1500
  it('union spans both full clips', () => {
    // A: 0..3000, B: 0..2000 → on A axis B spans −500..1500. union −500..3000 → τ −1500..2000
    expect(unionRange(3000, 2000, s)).toEqual([-1500, 2000]);
  });
  it('earlier clip holds its first frame, the one that ends first holds its last', () => {
    const r = unionRange(3000, 2000, s);
    const st = clipTimes(r[0], s, 3000, 2000);
    expect(st.a).toEqual({ t: 0, hold: 'start' });
    expect(st.b).toEqual({ t: 0, hold: null });
    const en = clipTimes(r[1], s, 3000, 2000);
    expect(en.a).toEqual({ t: 3000, hold: null });
    expect(en.b).toEqual({ t: 2000, hold: 'end' });
    const mid = clipTimes(0, s, 3000, 2000);
    expect(mid.a.t).toBe(1000); expect(mid.b.t).toBe(1500);
  });
  it('tauForClip inverts clipTimes', () => {
    expect(clipTimes(tauForClip('b', 1234, s), s, 3000, 2000).b.t).toBeCloseTo(1234);
    expect(clipTimes(tauForClip('a', 777, s), s, 3000, 2000).a.t).toBeCloseTo(777);
  });
  it('independent mode plays both from their starts', () => {
    const i: SyncState = { mode: 'independent', syncA: 0, offset: 0 };
    expect(unionRange(3000, 5000, i)).toEqual([0, 5000]);
    const t = clipTimes(4000, i, 3000, 5000);
    expect(t.a).toEqual({ t: 3000, hold: 'end' }); expect(t.b.t).toBe(4000);
  });
});

describe('manual offset and different fps', () => {
  it('marks → offset; nudge by frames of clip B', () => {
    expect(offsetFromMarks(1200, 800)).toBe(-400);
    expect(nudgeOffset(0, 1, 30)).toBeCloseTo(33.333, 2);
    expect(nudgeOffset(0, -10, 60)).toBeCloseTo(-166.667, 2);
  });
  it('frame snapping and drift checks at different fps', () => {
    expect(snapFrame(50, 30)).toBeCloseTo(66.667, 2);
    expect(snapFrame(50, 60)).toBeCloseTo(50, 2);
    expect(drifted(1000, 1020, 60)).toBe(true);
    expect(drifted(1000, 1020, 30)).toBe(false);
  });
  it('30 fps vs 60 fps clips map master time consistently', () => {
    const s: SyncState = { mode: 'manual', syncA: 500, offset: -250 };
    for (let tau = -500; tau < 1000; tau += 1000 / 60) {
      const c = clipTimes(tau, s, 2000, 2000);
      if (!c.a.hold && !c.b.hold) expect(c.a.t - c.b.t).toBeCloseTo(250, 6);
    }
  });
});

describe('persistence', () => {
  beforeEach(() => { const m = new Map<string, string>(); (globalThis as any).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => m.set(k, v), removeItem: (k: string) => m.delete(k) }; });
  it('defaults and round trip of sync mode / event / per-pair offset', () => {
    const d = loadSettings();
    expect(d.compareSyncMode).toBe('auto'); expect(d.compareSyncEvent).toBe('release'); expect(d.comparePairs).toEqual({});
    saveSettings({ ...d, compareSyncMode: 'manual', compareSyncEvent: 'footPlant', comparePairs: { 'a|b': { offset: -120, markA: 900, markB: 780 } } });
    const r = loadSettings();
    expect(r.compareSyncMode).toBe('manual'); expect(r.compareSyncEvent).toBe('footPlant'); expect(r.comparePairs['a|b'].offset).toBe(-120);
  });
  it('invalid stored values fall back to defaults', () => {
    localStorage.setItem('throwlab.settings.v1', JSON.stringify({ compareSyncMode: 'bogus', compareSyncEvent: 'nope', comparePairs: 5 }));
    const r = loadSettings();
    expect(r.compareSyncMode).toBe('auto'); expect(r.compareSyncEvent).toBe('release'); expect(r.comparePairs).toEqual({});
  });
});
