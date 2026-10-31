import { describe, expect, it } from 'vitest';
import { buildAnalysis } from '../src/analysis/analyze';
import { DEMO_ATHLETE, generateDemoThrow } from '../src/analysis/demo';
import { computeBallMetrics, metricContext } from '../src/analysis/metrics';

describe('ball metrics', () => {
  const c = generateDemoThrow(DEMO_ATHLETE);
  const a = buildAnalysis(c.frames, c.meta, { syntheticBall: c.ball });

  it('recovers the synthetic release angle from the flight when flight points are passed explicitly', () => {
    const m = computeBallMetrics(c.ball, metricContext(a));
    expect(m.releaseAngleSource).toBe('flight');
    expect(m.releaseAngleDeg!).toBeGreaterThan(DEMO_ATHLETE.releaseAngle - 4);
    expect(m.releaseAngleDeg!).toBeLessThan(DEMO_ATHLETE.releaseAngle + 4);
  });

  it('default analysis metrics use the trimmed path (ends at release, no flight in the path)', () => {
    expect(a.ballMetrics.releaseAngleSource).toBe('hand');
    expect(a.ball[a.ball.length - 1].t).toBeCloseTo(a.events.release, 6);
    expect(a.ballMetrics.pathPoints).toBe(a.ball.length);
    expect(a.ballMetrics.flightPoints).toBeGreaterThan(5); // stored separately in ballFlight
  });

  it('down-weights confidence when only a few flight points exist', () => {
    const rel = a.events.release;
    const few = c.ball.filter((p) => p.t <= rel).concat(c.ball.filter((p) => p.t > rel).slice(0, 3));
    const m = computeBallMetrics(few, metricContext(a));
    const full = computeBallMetrics(c.ball, metricContext(a));
    expect(m.flightPoints).toBe(3);
    expect(m.flightConfidence).toBeLessThan(full.flightConfidence * 0.5);
  });
});
