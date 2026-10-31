import { describe, expect, it } from 'vitest';
import { buildAnalysis } from '../src/analysis/analyze';
import { DEMO_ATHLETE, generateDemoThrow } from '../src/analysis/demo';
import { migrateRecord, needsMigration } from '../src/analysis/migrate';
import { ANALYSIS_VERSION, Analysis, SessionRecord } from '../src/analysis/types';

/** Build a record shaped like a v1 save: version 1, old 7 back-to-back phase keys, no moments. */
function v1Record(withFrames = true): SessionRecord {
  const c = generateDemoThrow(DEMO_ATHLETE);
  const a = buildAnalysis(c.frames, c.meta, { syntheticBall: c.ball, handedness: 'right' }) as unknown as Record<string, unknown>;
  const ev = (a.events as Analysis['events']);
  const oldKeys = ['set', 'load', 'stride', 'rotation', 'acceleration', 'release', 'follow'];
  const old = {
    ...a,
    version: 1,
    phases: oldKeys.map((k, i) => ({ key: k, label: k, start: i * 100, end: (i + 1) * 100, duration: 100, confidence: 0.8 })),
    events: { motionStart: ev.motionStart, strideStart: ev.strideStart, footPlant: ev.footPlant, maxLayback: ev.maxLayback, release: ev.release, followEnd: ev.followEnd },
    frames: withFrames ? a.frames : [],
    ballManual: [{ t: 1700, x: 0.7, y: 0.3, conf: 1, source: 'manual' }],
  };
  delete (old as Record<string, unknown>).moments;
  return { id: 'r1', name: 'Old throw', kind: 'session', createdAt: 1, analysis: old as unknown as Analysis };
}

describe('IndexedDB migration v1 → v2', () => {
  it('re-derives v2 phases and Upper 90 from stored landmarks and keeps user data', () => {
    const r = v1Record();
    expect(needsMigration(r)).toBe(true);
    const m = migrateRecord(r);
    expect(m.changed).toBe(true);
    const a = m.record.analysis!;
    expect(a.version).toBe(ANALYSIS_VERSION);
    expect(a.phases.some((p) => (p.key as string) === 'stride' || (p.key as string) === 'set')).toBe(false);
    expect(a.phases.map((p) => p.key)).toContain('frontStride');
    expect(a.phases.map((p) => p.key)).toContain('elbowExtension');
    expect(a.moments.find((x) => x.key === 'upper90')).toBeTruthy();
    expect(a.ballManual).toHaveLength(1); // user keyframes survive
    expect(a.handedness).toBe('right');
    expect(a.notes.join(' ')).toMatch(/Upgraded from the v1/);
    expect(m.record.name).toBe('Old throw');
    // Idempotent: a migrated record isn't migrated again.
    expect(needsMigration(m.record)).toBe(false);
    expect(migrateRecord(m.record).changed).toBe(false);
  });

  it('drops a v1 analysis that has no landmarks (UI then offers "Analyze now")', () => {
    const m = migrateRecord(v1Record(false));
    expect(m.changed).toBe(true);
    expect(m.dropped).toBe(true);
    expect(m.record.analysis).toBeUndefined();
  });

  it('regenerates demo records via the provided factory', () => {
    const r = { ...v1Record(), isDemo: true, id: 'demo-athlete' };
    const fresh: SessionRecord = { id: 'demo-athlete', name: 'fresh', kind: 'session', createdAt: 5, isDemo: true };
    const m = migrateRecord(r, () => fresh);
    expect(m.record.name).toBe('fresh');
    expect(m.record.createdAt).toBe(r.createdAt);
  });

  it('leaves records without analysis untouched', () => {
    const r: SessionRecord = { id: 'x', name: 'pending', kind: 'session', createdAt: 1 };
    expect(migrateRecord(r)).toEqual({ record: r, changed: false });
  });
});
