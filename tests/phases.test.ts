import { describe, expect, it } from 'vitest';
import { detectPhases, phaseAt } from '../src/analysis/phases';
import { DEMO_ATHLETE, DEMO_REFERENCE, generateDemoThrow } from '../src/analysis/demo';
import { PHASE_ORDER, PoseFrame } from '../src/analysis/types';

const tolFrames = (fps: number, n: number) => (1000 / fps) * n;

function mirror(frames: PoseFrame[]): PoseFrame[] {
  // Mirror horizontally and swap left/right landmark labels -> a left-handed thrower throwing to the left.
  const swap = (i: number) => (i === 0 ? 0 : i <= 10 ? (i <= 3 ? i + 3 : i <= 6 ? i - 3 : i % 2 ? i + 1 : i - 1) : i % 2 ? i + 1 : i - 1);
  return frames.map((f) => ({
    t: f.t,
    lm: f.lm ? f.lm.map((_, i) => { const s = f.lm![swap(i)]; return { ...s, x: 1 - s.x, z: -s.z }; }) : null,
  }));
}

describe('phase detection on synthetic throws', () => {
  for (const [name, params] of [['athlete', DEMO_ATHLETE], ['reference', DEMO_REFERENCE]] as const) {
    it(`recovers ground-truth events (${name})`, () => {
      const clip = generateDemoThrow(params);
      const d = detectPhases(clip.frames, clip.meta);
      expect(d.handedness).toBe('right');
      expect(d.throwDir).toBe(1);
      const tol = tolFrames(params.fps, 3);
      expect(Math.abs(d.events.release - clip.truth.release)).toBeLessThanOrEqual(tol);
      expect(Math.abs(d.events.footPlant - clip.truth.footPlant)).toBeLessThanOrEqual(tolFrames(params.fps, 6));
      expect(Math.abs(d.events.strideStart - clip.truth.strideStart)).toBeLessThanOrEqual(tolFrames(params.fps, 6));
      expect(Math.abs(d.events.maxLayback - clip.truth.maxLayback)).toBeLessThanOrEqual(tolFrames(params.fps, 5));
      expect(Math.abs(d.events.motionStart - clip.truth.motionStart)).toBeLessThanOrEqual(120);
    });
  }

  it('produces 7 contiguous, ordered phases with consistent durations', () => {
    const clip = generateDemoThrow(DEMO_ATHLETE);
    const d = detectPhases(clip.frames, clip.meta);
    expect(d.phases.map((p) => p.key)).toEqual(PHASE_ORDER);
    for (let i = 0; i < d.phases.length; i++) {
      const p = d.phases[i];
      expect(p.duration).toBeCloseTo(p.end - p.start, 6);
      expect(p.duration).toBeGreaterThanOrEqual(0);
      expect(p.confidence).toBeGreaterThan(0);
      expect(p.confidence).toBeLessThanOrEqual(1);
      if (i > 0) expect(p.start).toBeCloseTo(d.phases[i - 1].end, 6);
    }
    expect(phaseAt(d.phases, d.events.release)?.key).toBe('release');
    expect(phaseAt(d.phases, (d.events.footPlant + d.events.maxLayback) / 2)?.key).toBe('rotation');
  });

  it('handles left-handed throwers going the other way', () => {
    const clip = generateDemoThrow(DEMO_ATHLETE);
    const d = detectPhases(mirror(clip.frames), clip.meta);
    expect(d.handedness).toBe('left');
    expect(d.throwDir).toBe(-1);
    expect(Math.abs(d.events.release - clip.truth.release)).toBeLessThanOrEqual(tolFrames(60, 3));
  });

  it('is robust to 30 fps and dropped detections', () => {
    const clip = generateDemoThrow({ ...DEMO_REFERENCE, fps: 30, noise: 0.002 });
    const frames = clip.frames.map((f, i) => (i % 9 === 4 ? { t: f.t, lm: null } : f));
    const d = detectPhases(frames, clip.meta);
    expect(d.detectionRate).toBeLessThan(1);
    expect(Math.abs(d.events.release - clip.truth.release)).toBeLessThanOrEqual(tolFrames(30, 2));
    expect(Math.abs(d.events.footPlant - clip.truth.footPlant)).toBeLessThanOrEqual(tolFrames(30, 4));
  });

  it('a faster delivery yields shorter stride and acceleration phases', () => {
    const a = detectPhases(generateDemoThrow(DEMO_ATHLETE).frames, { width: 1280, height: 720, fps: 60 });
    const b = detectPhases(generateDemoThrow(DEMO_REFERENCE).frames, { width: 1280, height: 720, fps: 60 });
    const dur = (d: typeof a, k: string) => d.phases.find((p) => p.key === k)!.duration;
    expect(dur(b, 'stride')).toBeLessThan(dur(a, 'stride'));
    expect(dur(b, 'load')).toBeLessThan(dur(a, 'load'));
  });

  it('rejects clips with no athlete', () => {
    const frames: PoseFrame[] = Array.from({ length: 30 }, (_, i) => ({ t: i * 33, lm: null }));
    expect(() => detectPhases(frames, { width: 640, height: 360, fps: 30 })).toThrow();
  });

  it('estimates hip-shoulder separation and a hips-before-shoulders sequence', () => {
    const clip = generateDemoThrow(DEMO_REFERENCE);
    const d = detectPhases(clip.frames, clip.meta);
    expect(d.maxSeparationDeg).not.toBeNull();
    expect(d.maxSeparationDeg!).toBeGreaterThan(10);
    expect(d.kinematic.hipPeak!).toBeLessThan(d.kinematic.shoulderPeak!);
  });
});
