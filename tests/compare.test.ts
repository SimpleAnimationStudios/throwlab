import { describe, expect, it } from 'vitest';
import { buildAnalysis } from '../src/analysis/analyze';
import { compareAnalyses, normalizePath, overlapDeltas, pathDeviation, phaseDeltas, resampleByArc, upper90Rel, NormPoint } from '../src/analysis/compare';
import { DEMO_ATHLETE, DEMO_REFERENCE, generateDemoThrow } from '../src/analysis/demo';
import { Analysis } from '../src/analysis/types';

const mk = (p = DEMO_ATHLETE): Analysis => { const c = generateDemoThrow(p); return buildAnalysis(c.frames, c.meta, { syntheticBall: c.ball }); };

describe('comparison math', () => {
  it('identical throws have zero deltas and zero path deviation', () => {
    const a = mk();
    const c = compareAnalyses(a, a);
    c.phases.forEach((p) => { expect(p.delta).toBe(0); expect(p.startDelta).toBe(0); expect(p.endDelta).toBe(0); expect(p.verdict).toBe('similar'); });
    c.overlaps.forEach((o) => expect(o.delta).toBe(0));
    expect(c.upper90.delta).toBe(0);
    expect(c.path.timeRms).toBeCloseTo(0, 9);
    expect(c.path.shapeRms).toBeCloseTo(0, 9);
    expect(c.alignOffset).toBe(0);
  });

  it('phase deltas equal A − B and verdicts follow sign', () => {
    const a = mk(DEMO_ATHLETE), b = mk(DEMO_REFERENCE);
    const d = phaseDeltas(a, b);
    for (const p of d) {
      const pa = a.phases.find((x) => x.key === p.key)!, pb = b.phases.find((x) => x.key === p.key)!;
      expect(p.delta!).toBeCloseTo(pa.duration - pb.duration, 9);
      expect(p.startDelta!).toBeCloseTo((pa.start - a.events.release) - (pb.start - b.events.release), 9);
      expect(p.endDelta!).toBeCloseTo((pa.end - a.events.release) - (pb.end - b.events.release), 9);
      if (p.verdict === 'slower') expect(p.delta!).toBeGreaterThan(0);
      if (p.verdict === 'faster') expect(p.delta!).toBeLessThan(0);
    }
    expect(d.find((p) => p.key === 'frontStride')!.verdict).toBe('slower');
    const c = compareAnalyses(a, b, 'Ref');
    expect(c.insights.length).toBeGreaterThan(0);
    expect(c.alignOffset).toBeCloseTo(b.events.release - a.events.release, 9);
  });

  it('normalized path starts relative to release, target is +x, up is +y', () => {
    const a = mk();
    const p = normalizePath(a);
    const atRel = p.find((q) => q.tr >= 0)!;
    expect(Math.hypot(atRel.x, atRel.y)).toBeLessThan(1e-9);
    // v3: the path ends exactly at release; it comes from behind (−x) toward the release point.
    expect(p[p.length - 1].tr).toBeCloseTo(0, 6);
    expect(Math.min(...p.map((q) => q.x))).toBeLessThan(-0.3);
    // Mirroring the whole clip (throwing the other way) must give the same normalized path.
    const m: Analysis = { ...a, throwDir: -1, ball: a.ball.map((q) => ({ ...q, x: 1 - q.x })) };
    const pm = normalizePath(m);
    pm.forEach((q, i) => { expect(q.x).toBeCloseTo(p[i].x, 9); expect(q.y).toBeCloseTo(p[i].y, 9); });
  });

  it('path deviation of a constant offset equals that offset', () => {
    const base: NormPoint[] = Array.from({ length: 50 }, (_, i) => ({ tr: -400 + i * 10, x: i * 0.05, y: Math.sin(i / 8), conf: 1, source: 'hand' }));
    const shifted = base.map((q) => ({ ...q, y: q.y + 0.3 }));
    const d = pathDeviation(base, shifted);
    expect(d.timeRms!).toBeCloseTo(0.3, 6);
    expect(d.maxGap!).toBeCloseTo(0.3, 6);
  });

  it('resampleByArc spaces points evenly', () => {
    const r = resampleByArc([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 3, y: 0 }], 4);
    expect(r.map((p) => p.x)).toEqual([0, 1, 2, 3]);
  });

  it('release-angle metric is measured from the ball path into release (no flight points needed)', () => {
    const a = mk(DEMO_ATHLETE), b = mk(DEMO_REFERENCE);
    expect(a.ballMetrics.releaseAngleSource).toBe('hand');
    expect(Number.isFinite(a.ballMetrics.releaseAngleDeg!)).toBe(true);
    expect(Number.isFinite(b.ballMetrics.releaseAngleDeg!)).toBe(true);
    expect(a.ballMetrics.apexRise).toBeNull();
  });

  it('overlap deltas and Upper 90 delta are computed relative to release', () => {
    const a = mk(DEMO_ATHLETE), b = mk(DEMO_REFERENCE);
    const o = overlapDeltas(a, b);
    for (const x of o) { expect(x.a).not.toBeNull(); expect(x.b).not.toBeNull(); expect(x.delta!).toBeCloseTo(x.a! - x.b!, 9); }
    const c = compareAnalyses(a, b);
    const ua = a.moments.find((m) => m.key === 'upper90')!, ub = b.moments.find((m) => m.key === 'upper90')!;
    expect(upper90Rel(a)).toBeCloseTo(ua.t - a.events.release, 9);
    expect(c.upper90.delta!).toBeCloseTo((ua.t - a.events.release) - (ub.t - b.events.release), 9);
    expect(c.upper90.a!).toBeLessThan(0); // before release
  });

  it('missing phases are reported as missing, never compared with invented values', () => {
    const a = mk(DEMO_ATHLETE), b = mk(DEMO_REFERENCE);
    const a2: Analysis = { ...a, phases: a.phases.filter((p) => p.key !== 'hipDrive'), moments: [] };
    const d = phaseDeltas(a2, b).find((p) => p.key === 'hipDrive')!;
    expect(d.verdict).toBe('missing');
    expect(d.delta).toBeNull();
    expect(d.durA).toBeNull();
    const c = compareAnalyses(a2, b);
    expect(c.upper90.delta).toBeNull();
    expect(c.overlaps.find((o) => o.label.startsWith('Hip Drive ∩ Shoulder'))!.a).toBeNull();
    expect(c.insights.some((s) => /Hip Drive was not detected/.test(s))).toBe(true);
  });
});
