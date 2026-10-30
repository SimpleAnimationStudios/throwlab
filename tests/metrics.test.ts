import { describe, expect, it } from 'vitest';
import { buildAnalysis } from '../src/analysis/analyze';
import { DEMO_ATHLETE, generateDemoThrow } from '../src/analysis/demo';
import { computeBallMetrics, metricContext } from '../src/analysis/metrics';

describe('ball metrics', () => {
  const c = generateDemoThrow(DEMO_ATHLETE);
  const a = buildAnalysis(c.frames, c.meta, { syntheticBall: c.ball });

  it('recovers the synthetic release angle from the flight', () => {
    expect(a.ballMetrics.releaseAngleSource).toBe('flight');
    expect(a.ballMetrics.releaseAngleDeg!).toBeGreaterThan(DEMO_ATHLETE.releaseAngle - 4);
    expect(a.ballMetrics.releaseAngleDeg!).toBeLessThan(DEMO_ATHLETE.releaseAngle + 4);
  });

  it('down-weights confidence when only a few flight points exist', () => {
    const rel = a.events.release;
    const few = a.ball.filter((p) => p.t <= rel).concat(a.ball.filter((p) => p.t > rel).slice(0, 3));
    const m = computeBallMetrics(few, metricContext(a));
    expect(m.flightPoints).toBe(3);
    expect(m.flightConfidence).toBeLessThan(a.ballMetrics.flightConfidence * 0.5);
  });
});
