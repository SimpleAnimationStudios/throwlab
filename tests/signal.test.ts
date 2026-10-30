import { describe, expect, it } from 'vitest';
import { argMax, derivative, fillGaps, gaussianSmooth, median, nearestIndex, percentile, sampleAt, unwrapDeg, wrapDeg } from '../src/analysis/signal';

describe('signal helpers', () => {
  it('fills interior and edge gaps', () => {
    expect(fillGaps([NaN, 1, NaN, 3, NaN])).toEqual([1, 1, 2, 3, 3]);
    expect(fillGaps([NaN, NaN]).every(Number.isNaN)).toBe(true);
  });
  it('gaussian smoothing preserves constants and reduces noise', () => {
    gaussianSmooth([5, 5, 5, 5], 1.5).forEach((v) => expect(v).toBeCloseTo(5, 9));
    const noisy = Array.from({ length: 200 }, (_, i) => (i % 2 ? 1 : -1));
    const sm = gaussianSmooth(noisy, 2);
    expect(Math.max(...sm.slice(10, 190).map(Math.abs))).toBeLessThan(0.05);
  });
  it('derivative of a linear ramp is constant (units/s)', () => {
    const ts = [0, 10, 20, 30, 40];
    const d = derivative([0, 1, 2, 3, 4], ts);
    d.forEach((v) => expect(v).toBeCloseTo(100));
  });
  it('argMax / median / percentile', () => {
    expect(argMax([1, 9, 3])).toBe(1);
    expect(median([3, 1, 2])).toBe(2);
    expect(percentile([0, 10], 50)).toBe(5);
  });
  it('sampleAt and nearestIndex', () => {
    expect(sampleAt([0, 10], [0, 100], 5)).toBe(50);
    expect(Number.isNaN(sampleAt([0, 10], [0, 1], 20))).toBe(true);
    expect(nearestIndex([0, 10, 20], 14)).toBe(1);
  });
  it('angle wrapping', () => {
    expect(wrapDeg(190)).toBe(-170);
    expect(unwrapDeg([170, -170, -150])).toEqual([170, 190, 210]);
  });
});
