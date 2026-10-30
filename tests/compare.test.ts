import { describe, expect, it } from 'vitest';
import { buildAnalysis } from '../src/analysis/analyze';
import { compareAnalyses, normalizePath, pathDeviation, phaseDeltas, resampleByArc, NormPoint } from '../src/analysis/compare';
import { DEMO_ATHLETE, DEMO_REFERENCE, generateDemoThrow } from '../src/analysis/demo';
import { Analysis } from '../src/analysis/types';

const mk = (p = DEMO_ATHLETE): Analysis => { const c = generateDemoThrow(p); return buildAnalysis(c.frames, c.meta, { syntheticBall: c.ball }); };

describe('comparison math', () => {
  it('identical throws have zero deltas and zero path deviation', () => {
    const a = mk();
    const c = compareAnalyses(a, a);
    c.phases.forEach((p) => { expect(p.delta).toBe(0); expect(p.verdict).toBe('similar'); });
    expect(c.path.timeRms).toBeCloseTo(0, 9);
    expect(c.path.shapeRms).toBeCloseTo(0, 9);
    expect(c.alignOffset).toBe(0);
  });

  it('phase deltas equal A − B and verdicts follow sign', () => {
    const a = mk(DEMO_ATHLETE), b = mk(DEMO_REFERENCE);
    const d = phaseDeltas(a, b);
    for (const p of d) {
      const pa = a.phases.find((x) => x.key === p.key)!, pb = b.phases.find((x) => x.key === p.key)!;
      expect(p.delta).toBeCloseTo(pa.duration - pb.duration, 9);
      if (p.verdict === 'slower') expect(p.delta).toBeGreaterThan(0);
      if (p.verdict === 'faster') expect(p.delta).toBeLessThan(0);
    }
    expect(d.find((p) => p.key === 'stride')!.verdict).toBe('slower');
    const c = compareAnalyses(a, b, 'Ref');
    expect(c.insights.length).toBeGreaterThan(0);
    expect(c.alignOffset).toBeCloseTo(b.events.release - a.events.release, 9);
  });

  it('normalized path starts relative to release, target is +x, up is +y', () => {
    const a = mk();
    const p = normalizePath(a);
    const atRel = p.find((q) => q.tr >= 0)!;
    expect(Math.hypot(atRel.x, atRel.y)).toBeLessThan(1e-9);
    const last = p[p.length - 1];
    expect(last.x).toBeGreaterThan(1); // flew toward target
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

  it('release-angle metric reflects the launch angle of the synthetic ball', () => {
    const a = mk(DEMO_ATHLETE), b = mk(DEMO_REFERENCE);
    expect(a.ballMetrics.releaseAngleSource).toBe('flight');
    // gravity bends the early flight slightly downward -> measured angle a bit below launch angle
    expect(a.ballMetrics.releaseAngleDeg!).toBeGreaterThan(DEMO_ATHLETE.releaseAngle - 6);
    expect(a.ballMetrics.releaseAngleDeg!).toBeLessThan(DEMO_ATHLETE.releaseAngle + 1);
    expect(a.ballMetrics.releaseAngleDeg! - b.ballMetrics.releaseAngleDeg!).toBeGreaterThan(1);
  });
});
