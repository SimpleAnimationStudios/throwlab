import { describe, expect, it } from 'vitest';
import { buildAnalysis, rebuildBall } from '../src/analysis/analyze';
import { compareAnalyses } from '../src/analysis/compare';
import { DEMO_ATHLETE, DEMO_REFERENCE, generateDemoThrow } from '../src/analysis/demo';
import { migrateRecord } from '../src/analysis/migrate';
import { activePhases } from '../src/analysis/phases';
import {
  autoValue, defaultSpanAt, effectiveTiming, frameOf, markTime, normalizeSpan, parseManualTiming, phaseSpan, removeItem, resetAll, resetItem,
  setItem, setMark, setPhase, snapToFrame, stepFrames, timeOfFrame, timingSummary, viewRecord, withTiming,
} from '../src/analysis/timing';
import { Analysis, SessionRecord } from '../src/analysis/types';
import { buildLibraryFile, parseThrowLabJSON } from '../src/lib/jsonio';

function make(p = DEMO_ATHLETE): Analysis {
  const c = generateDemoThrow(p);
  return buildAnalysis(c.frames, c.meta, { syntheticBall: c.ball, handedness: 'right' });
}
const rec = (id: string, a: Analysis, kind: 'session' | 'reference' = 'session'): SessionRecord => ({ id, name: `Throw ${id}`, kind, createdAt: Date.parse('2026-11-15T12:00:00Z'), analysis: a });
const dt = (a: Analysis) => 1000 / a.fps;
const onGrid = (a: Analysis, t: number) => a.frames.some((f) => Math.abs(f.t - t) < 0.02);

describe('frame snapping', () => {
  const a = make();
  it('snaps to frame times and clamps to the clip', () => {
    expect(onGrid(a, snapToFrame(a, 1234.5))).toBe(true);
    expect(snapToFrame(a, -500)).toBe(a.frames[0].t);
    expect(snapToFrame(a, 1e9)).toBe(a.frames[a.frames.length - 1].t);
  });
  it('frame numbers are 1-based and invert timeOfFrame', () => {
    expect(frameOf(a, a.frames[0].t)).toBe(1);
    expect(frameOf(a, timeOfFrame(a, 25))).toBe(25);
    expect(stepFrames(a, timeOfFrame(a, 10), 3)).toBe(timeOfFrame(a, 13));
    expect(stepFrames(a, timeOfFrame(a, 2), -10)).toBe(timeOfFrame(a, 1));
  });
  it('normalizeSpan orders, snaps and keeps at least one frame', () => {
    const s = normalizeSpan(a, { start: 900, end: 400 });
    expect(s.start).toBeLessThan(s.end);
    expect(onGrid(a, s.start) && onGrid(a, s.end)).toBe(true);
    const z = normalizeSpan(a, { start: 700, end: 700 });
    expect(z.end - z.start).toBeCloseTo(dt(a), 1);
  });
});

describe('timing model', () => {
  it('with no edits everything is auto and withTiming is the identity', () => {
    const a = make();
    const e = effectiveTiming(a);
    expect(e.edited).toBe(false);
    expect(e.phases.map((p) => p.key)).toEqual(a.phases.map((p) => p.key));
    for (const p of a.phases) expect(e.status[p.key]).toBe('auto');
    expect(e.status.release).toBe('auto');
    expect(withTiming(a)).toBe(a);
  });

  it('setPhase stores a snapped manual span and leaves the auto phase untouched', () => {
    const a = make();
    const auto = a.phases.find((p) => p.key === 'frontStride')!;
    const b = setPhase(a, 'frontStride', { start: 1001, end: 1333 });
    expect(a.manualTiming).toBeUndefined(); // pure
    expect(b.phases.find((p) => p.key === 'frontStride')).toEqual(auto);
    const s = phaseSpan(b, 'frontStride')!;
    expect(onGrid(b, s.start) && onGrid(b, s.end)).toBe(true);
    expect(Math.abs(s.start - 1001)).toBeLessThanOrEqual(dt(b) / 2 + 0.01);
    const e = effectiveTiming(b);
    expect(e.status.frontStride).toBe('manual');
    expect(e.edited).toBe(true);
    expect(e.phases.find((p) => p.key === 'frontStride')!.manual).toBe(true);
    expect(autoValue(b, 'frontStride')).toEqual({ start: auto.start, end: auto.end });
  });

  it('phases may overlap across and within lanes', () => {
    let a = make();
    a = setPhase(a, 'base', { start: 500, end: 1500 });
    a = setPhase(a, 'shoulderRotation', { start: 600, end: 1400 });
    a = setPhase(a, 'hipDrive', { start: 700, end: 1300 });
    const act = activePhases(withTiming(a).phases, timeOfFrame(a, frameOf(a, 1000))).map((p) => p.key);
    expect(act).toEqual(expect.arrayContaining(['base', 'shoulderRotation', 'hipDrive']));
  });

  it('markers: Upper 90, plant and layback are stored as manual marks; removable ones can be removed', () => {
    let a = make();
    a = setMark(a, 'upper90', 1500);
    a = setMark(a, 'footPlant', 1400);
    a = setMark(a, 'maxLayback', 1600);
    const v = withTiming(a);
    expect(v.moments.find((m) => m.key === 'upper90')!.t).toBe(snapToFrame(a, 1500));
    expect(v.events.footPlant).toBe(snapToFrame(a, 1400));
    expect(v.events.maxLayback).toBe(snapToFrame(a, 1600));
    a = removeItem(a, 'footPlant');
    expect(withTiming(a).events.footPlant).toBeNull();
    expect(effectiveTiming(a).status.footPlant).toBe('removed');
    // Max Layback cannot be removed: remove = reset to auto
    const auto = make().events.maxLayback;
    a = removeItem(a, 'maxLayback');
    expect(withTiming(a).events.maxLayback).toBe(auto);
  });

  it('remove hides an auto block; reset brings it back', () => {
    const a = make();
    const b = removeItem(a, 'hipDrive');
    expect(phaseSpan(b, 'hipDrive')).toBeNull();
    expect(effectiveTiming(b).status.hipDrive).toBe('removed');
    const c = resetItem(b, 'hipDrive');
    expect(phaseSpan(c, 'hipDrive')).toEqual(phaseSpan(a, 'hipDrive'));
    expect(c.manualTiming).toBeUndefined(); // empty manualTiming is dropped
  });

  it('release marker is the same edit as "Mark release here" and moves the ball path end', () => {
    const a = make();
    const t = a.events.release - 5 * dt(a);
    const b = setMark(a, 'release', t);
    expect(b.releaseOverride).toBe(snapToFrame(a, t));
    expect(b.events.release).toBeCloseTo(snapToFrame(a, t), 1);
    expect(b.ball[b.ball.length - 1].t).toBeLessThanOrEqual(b.events.release + 0.5);
    expect(effectiveTiming(b).status.release).toBe('manual');
    expect(autoValue(b, 'release')).toBeCloseTo(a.events.release, 1);
    // Existing Ball-tab override shows up as a manual release marker on the map
    const c = rebuildBall({ ...a, releaseOverride: t });
    expect(effectiveTiming(c).status.release).toBe('manual');
    expect(markTime(c, 'release')).toBeCloseTo(t, 1);
    expect(resetItem(b, 'release').releaseOverride).toBeNull();
  });

  it('path start marker uses pathStartOverride; manual Backstroke feeds the hands-break path start', () => {
    const a = make();
    const b = setMark(a, 'pathStart', a.events.release - 600);
    expect(b.pathStartOverride).not.toBeNull();
    expect(b.ballPathStart).toBeCloseTo(snapToFrame(a, a.events.release - 600), 1);
    expect(b.ball[0].t).toBeGreaterThanOrEqual(b.ballPathStart! - 0.5);
    // hands-break mode: start = hands break ?? backstroke start; with handsBreak unknown, a manual Backstroke drives it
    const hb: Analysis = rebuildBall({ ...a, pathStartMode: 'handsBreak', events: { ...a.events, handsBreak: null } });
    const t = a.events.release - 500;
    const c = setPhase(hb, 'backstroke', { start: t, end: t + 200 });
    expect(c.ballPathStart).toBeCloseTo(snapToFrame(a, t), 1);
  });

  it('resetAll clears every manual timing and override', () => {
    let a = make();
    a = setPhase(a, 'base', { start: 100, end: 400 });
    a = setMark(a, 'upper90', 1500);
    a = setMark(a, 'release', a.events.release - 3 * dt(a));
    a = setMark(a, 'pathStart', 600);
    a = resetAll(a);
    expect(a.manualTiming).toBeUndefined();
    expect(a.releaseOverride).toBeNull();
    expect(a.pathStartOverride).toBeNull();
    expect(effectiveTiming(a).edited).toBe(false);
  });

  it('defaultSpanAt uses the auto duration and fits inside the clip', () => {
    const a = make();
    const auto = a.phases.find((p) => p.key === 'backstroke')!;
    const s = defaultSpanAt(a, 'backstroke', 200);
    expect(s.end - s.start).toBeCloseTo(auto.end - auto.start, -1);
    const late = defaultSpanAt(a, 'backstroke', 1e9);
    expect(late.end).toBeLessThanOrEqual(a.frames[a.frames.length - 1].t);
  });

  it('setItem dispatches spans to phases and numbers to markers', () => {
    const a = make();
    expect(phaseSpan(setItem(a, 'elbowPath', { start: 1500, end: 1700 }), 'elbowPath')).not.toBeNull();
    expect(markTime(setItem(a, 'upper90', 1500), 'upper90')).toBe(snapToFrame(a, 1500));
  });

  it('timing summary uses the manual timings', () => {
    const a = make();
    const b = setMark(a, 'footPlant', a.events.release - 10 * dt(a));
    expect(timingSummary(b).plantToRelease).toBeCloseTo(10 * dt(a), 0);
  });
});

describe('persistence', () => {
  const edited = () => {
    let a = make();
    a = setPhase(a, 'frontStride', { start: 800, end: 1200 }, 1);
    a = removeItem(a, 'hipDrive', 2);
    a = setMark(a, 'upper90', 1500, 3);
    a = setMark(a, 'release', a.events.release - 2 * dt(a));
    return a;
  };

  it('JSON save -> load keeps manual timings exactly and gives the same effective timing', () => {
    const a = edited();
    const out = parseThrowLabJSON(JSON.stringify(buildLibraryFile([rec('x', a)])));
    const b = out.sessions[0].analysis!;
    expect(b.manualTiming).toEqual(a.manualTiming);
    expect(b.releaseOverride).toBe(a.releaseOverride);
    expect(JSON.parse(JSON.stringify(effectiveTiming(b).phases))).toEqual(JSON.parse(JSON.stringify(effectiveTiming(a).phases)));
    expect(effectiveTiming(b).status).toEqual(effectiveTiming(a).status);
    expect(out.warnings).toEqual([]);
  });

  it('saved file stores the raw auto phases plus manualTiming (not the effective view)', () => {
    const a = edited();
    const f = buildLibraryFile([rec('x', a)]);
    expect(f.sessions[0].analysis!.phases).toEqual(JSON.parse(JSON.stringify(a.phases)));
    expect((f.sessions[0].analysis as any).manualTiming).toEqual(a.manualTiming);
  });

  it('old files without manualTiming load with all-auto timings (backward compatible)', () => {
    const a = make();
    const b = parseThrowLabJSON(JSON.stringify(buildLibraryFile([rec('x', a)]))).sessions[0].analysis!;
    expect(b.manualTiming).toBeUndefined();
    expect(effectiveTiming(b).edited).toBe(false);
  });

  it('invalid manualTiming in a file is cleaned field by field', () => {
    expect(parseManualTiming(null)).toBeUndefined();
    expect(parseManualTiming('x')).toBeUndefined();
    expect(parseManualTiming({ phases: { base: { start: 'a', end: 2 } } })).toBeUndefined();
    const m = parseManualTiming({
      phases: { base: { start: 100, end: 50 }, frontStride: { start: 10, end: 20 }, hipDrive: null, bogus: { start: 1, end: 2 }, __proto__: { x: 1 } },
      marks: { upper90: 5, footPlant: null, maxLayback: null, release: 3 }, updatedAt: 7,
    }, 1000);
    expect(m).toEqual({ phases: { frontStride: { start: 10, end: 20 }, hipDrive: null }, marks: { upper90: 5, footPlant: null }, updatedAt: 7 });
    expect(parseManualTiming({ phases: { base: { start: 10, end: 5000 } } }, 1000)).toBeUndefined();
  });

  it('IndexedDB-style structured clone and the version migration keep manual timings', () => {
    const a = edited();
    const r = structuredClone(rec('x', a));
    expect(r.analysis!.manualTiming).toEqual(a.manualTiming);
    expect(effectiveTiming(r.analysis!).status).toEqual(effectiveTiming(a).status);
    const old = migrateRecord({ ...r, analysis: { ...r.analysis!, version: 4 } });
    expect(old.record.analysis!.manualTiming).toEqual(a.manualTiming);
  });
});

describe('compare uses manual timings', () => {
  it('viewRecord replaces phases / events used by compareAnalyses', () => {
    const a = make(), b = make(DEMO_REFERENCE);
    const base = compareAnalyses(withTiming(a), withTiming(b));
    const a2 = setPhase(a, 'frontStride', { start: 500, end: 900 });
    const v = viewRecord(rec('a', a2)).analysis!;
    expect(v.phases.find((p) => p.key === 'frontStride')!.start).toBe(snapToFrame(a, 500));
    expect(viewRecord(rec('a', a2))).not.toBe(viewRecord(rec('a', a2))); // per-record cache, new record → new view
    const cmp = compareAnalyses(v, withTiming(b));
    const fsA = cmp.phases.find((p) => p.key === 'frontStride')!;
    const fsBase = base.phases.find((p) => p.key === 'frontStride')!;
    expect(fsA.durA).toBeCloseTo(snapToFrame(a, 900) - snapToFrame(a, 500), 0);
    expect(fsA.durA).not.toBeCloseTo(fsBase.durA!, 0);
  });
});
