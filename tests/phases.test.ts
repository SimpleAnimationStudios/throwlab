import { describe, expect, it } from 'vitest';
import { activePhases, detectPhases, findUpper90, overlapMs, packRows } from '../src/analysis/phases';
import { DEMO_ATHLETE, DEMO_REFERENCE, generateDemoThrow } from '../src/analysis/demo';
import { PHASE_META, PHASE_ORDER, PoseFrame } from '../src/analysis/types';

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
      expect(Math.abs(d.events.footPlant! - clip.truth.footPlant)).toBeLessThanOrEqual(tolFrames(params.fps, 6));
      expect(Math.abs(d.events.strideStart! - clip.truth.strideStart)).toBeLessThanOrEqual(tolFrames(params.fps, 6));
      expect(Math.abs(d.events.maxLayback - clip.truth.maxLayback)).toBeLessThanOrEqual(tolFrames(params.fps, 5));
      expect(Math.abs(d.events.handsBreak! - clip.truth.handsBreak)).toBeLessThanOrEqual(120);
      expect(Math.abs(d.events.baseStart! - clip.truth.baseStart)).toBeLessThanOrEqual(tolFrames(params.fps, 4));
      expect(Math.abs(d.events.backstrokeEnd! - clip.truth.backstrokeEnd)).toBeLessThanOrEqual(tolFrames(params.fps, 5));
    });
  }

  it('detects all seven v2 phases with valid bounds, lanes and confidence', () => {
    const clip = generateDemoThrow(DEMO_ATHLETE);
    const d = detectPhases(clip.frames, clip.meta);
    expect(d.phases.map((p) => p.key).sort()).toEqual([...PHASE_ORDER].sort());
    for (const p of d.phases) {
      expect(p.duration).toBeCloseTo(p.end - p.start, 6);
      expect(p.duration).toBeGreaterThan(0);
      expect(p.lane).toBe(PHASE_META[p.key].lane);
      expect(p.confidence).toBeGreaterThan(0);
      expect(p.confidence).toBeLessThanOrEqual(1);
      if (p.confidence < 0.45) expect(p.approx).toBe(true);
    }
    const P = (k: string) => d.phases.find((p) => p.key === k)!;
    // Footwork lane is sequential: Base ends where Front Stride starts (front-foot lift), stride ends at plant.
    expect(P('base').end).toBeCloseTo(P('frontStride').start, 6);
    expect(P('frontStride').end).toBeCloseTo(d.events.footPlant!, 6);
    // Arm phases end at release; Backstroke starts at hands break.
    expect(P('elbowPath').end).toBeCloseTo(d.events.release, 6);
    expect(P('elbowExtension').end).toBeCloseTo(d.events.release, 6);
    expect(P('backstroke').start).toBeCloseTo(d.events.handsBreak!, 6);
    expect(P('elbowPath').start).toBeCloseTo(d.events.maxLayback, 6);
    // Body: low-confidence rotation phases are always flagged approx.
    expect(P('hipDrive').approx).toBe(true);
    expect(P('shoulderRotation').approx).toBe(true);
  });

  it('phases overlap across lanes the way the model expects', () => {
    for (const params of [DEMO_ATHLETE, DEMO_REFERENCE]) {
      const d = detectPhases(generateDemoThrow(params).frames, { width: 1280, height: 720, fps: 60 });
      const P = (k: string) => d.phases.find((p) => p.key === k)!;
      expect(overlapMs(P('backstroke'), P('frontStride'))).toBeGreaterThan(100); // ball goes back while striding
      expect(overlapMs(P('hipDrive'), P('shoulderRotation'))).toBeGreaterThan(0);
      expect(overlapMs(P('elbowPath'), P('elbowExtension'))).toBeGreaterThan(0);
      // Hips start turning forward before the shoulders' forward peak (kinematic sequence).
      expect(d.kinematic.hipPeak!).toBeLessThan(d.kinematic.shoulderPeak!);
      // At release-1 frame several phases across lanes are active at once.
      const act = activePhases(d.phases, d.events.release - 20).map((p) => p.lane);
      expect(new Set(act).size).toBeGreaterThanOrEqual(2);
      // Fixed sub-rows never overlap inside a lane.
      for (const lane of ['footwork', 'body', 'arm'] as const) {
        const inLane = d.phases.filter((p) => p.lane === lane);
        for (const x of inLane) for (const y of inLane) {
          if (x !== y && PHASE_META[x.key].row === PHASE_META[y.key].row) expect(overlapMs(x, y)).toBe(0);
        }
      }
    }
  });

  it('includes the early shoulder coil in Shoulder Rotation (starts before plant)', () => {
    const clip = generateDemoThrow(DEMO_REFERENCE);
    const d = detectPhases(clip.frames, clip.meta);
    const sr = d.phases.find((p) => p.key === 'shoulderRotation')!;
    expect(sr.start).toBeLessThan(d.events.footPlant!);
    expect(sr.note ?? '').toMatch(/coil/i);
  });

  it('finds Upper 90 between the backstroke and max layback, near the synthetic truth', () => {
    for (const params of [DEMO_ATHLETE, DEMO_REFERENCE]) {
      const clip = generateDemoThrow(params);
      const d = detectPhases(clip.frames, clip.meta);
      const u = d.moments.find((m) => m.key === 'upper90')!;
      expect(u).toBeTruthy();
      expect(Math.abs(u.t - clip.truth.upper90)).toBeLessThanOrEqual(tolFrames(params.fps, 4));
      expect(u.t).toBeGreaterThanOrEqual(d.events.backstrokeEnd!);
      expect(u.t).toBeLessThanOrEqual(d.events.maxLayback);
      expect(Math.abs(u.elbowAngleDeg! - 90)).toBeLessThanOrEqual(22);
      expect(u.confidence).toBeLessThanOrEqual(0.55); // never presented as high-confidence
      expect(u.lane).toBe('arm');
    }
  });

  it('findUpper90 picks the first frame that reaches the position and rejects non-90 arms', () => {
    const n = 10;
    const mk = (ang: number[], eh: number[], fe: number[], wf: number[]) => ({ elbowAngle: ang, elbowHeight: eh, forearmElev: fe, wristFwd: wf });
    const ang = [150, 130, 110, 95, 91, 90, 89, 100, 120, 150];
    const eh = new Array(n).fill(0.02), fe = new Array(n).fill(85), wf = new Array(n).fill(-0.5);
    const r = findUpper90(mk(ang, eh, fe, wf), 0, n - 1)!;
    expect(r.i).toBe(3); // 95° is within the band and close to the best match → the arm "reached" 90 here
    // Elbow well below the shoulder everywhere → no Upper 90.
    expect(findUpper90(mk(ang, new Array(n).fill(-0.6), fe, wf), 0, n - 1)).toBeNull();
    // Arm straight → no Upper 90.
    expect(findUpper90(mk(new Array(n).fill(165), eh, fe, wf), 0, n - 1)).toBeNull();
  });

  it('reports "not detected" (absent) instead of inventing a stride when the feet never move', () => {
    const clip = generateDemoThrow(DEMO_ATHLETE);
    // Freeze both ankles/heels/toes at their first-frame positions.
    const feet = [27, 28, 29, 30, 31, 32];
    const first = clip.frames[0].lm!;
    const frames = clip.frames.map((f) => ({ t: f.t, lm: f.lm ? f.lm.map((l, i) => (feet.includes(i) ? { ...first[i] } : l)) : null }));
    const d = detectPhases(frames, clip.meta);
    expect(d.events.footPlant).toBeNull();
    expect(d.phases.find((p) => p.key === 'frontStride')).toBeUndefined();
    expect(d.phases.find((p) => p.key === 'base')).toBeUndefined();
    // Arm lane is still there.
    expect(d.phases.find((p) => p.key === 'elbowExtension')).toBeTruthy();
  });

  it('packRows separates overlapping items into rows', () => {
    const rows = packRows([{ start: 0, end: 10 }, { start: 5, end: 15 }, { start: 10, end: 20 }]);
    expect(rows.length).toBe(2);
    expect(rows[0].map((r) => r.start)).toEqual([0, 10]);
    expect(rows[1].map((r) => r.start)).toEqual([5]);
    expect(overlapMs({ start: 0, end: 10 }, { start: 5, end: 15 })).toBe(5);
    expect(overlapMs({ start: 0, end: 10 }, { start: 10, end: 15 })).toBe(0);
    expect(overlapMs(null, { start: 0, end: 1 })).toBe(0);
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
    expect(Math.abs(d.events.footPlant! - clip.truth.footPlant)).toBeLessThanOrEqual(tolFrames(30, 4));
  });

  it('a faster delivery yields shorter Front Stride and Backstroke', () => {
    const a = detectPhases(generateDemoThrow(DEMO_ATHLETE).frames, { width: 1280, height: 720, fps: 60 });
    const b = detectPhases(generateDemoThrow(DEMO_REFERENCE).frames, { width: 1280, height: 720, fps: 60 });
    const dur = (d: typeof a, k: string) => d.phases.find((p) => p.key === k)!.duration;
    expect(dur(b, 'frontStride')).toBeLessThan(dur(a, 'frontStride'));
    expect(dur(b, 'backstroke')).toBeLessThan(dur(a, 'backstroke'));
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
