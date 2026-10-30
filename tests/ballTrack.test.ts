import { describe, expect, it } from 'vitest';
import { ballAt, handBallPoint, mergeTrack, RGBAFrame, sampleColor, trackFlight } from '../src/analysis/ballTrack';
import { BallPoint, Landmark } from '../src/analysis/types';

function rng(seed: number) { let s = seed; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

/** Synthetic video: textured static background, a moving "arm" blob that decelerates, and a small brown ball. */
function makeFrames(n: number, opts: { W?: number; H?: number; withDistractor?: boolean } = {}) {
  const W = opts.W ?? 320, H = opts.H ?? 180;
  const r = rng(3);
  const bg = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) { const v = 60 + r() * 20; bg[i * 4] = v * 0.6; bg[i * 4 + 1] = v; bg[i * 4 + 2] = v * 0.5; bg[i * 4 + 3] = 255; }
  const truth: { x: number; y: number }[] = [];
  const frames: RGBAFrame[] = [];
  for (let k = 0; k < n; k++) {
    const d = bg.slice();
    const bx = 60 + 9 * k, by = 100 - 3 * k + 0.12 * k * k;
    truth.push({ x: bx, y: by });
    const disc = (cx: number, cy: number, rad: number, c: [number, number, number]) => {
      for (let y = Math.floor(cy - rad); y <= cy + rad; y++) for (let x = Math.floor(cx - rad); x <= cx + rad; x++) {
        if (x < 0 || y < 0 || x >= W || y >= H || (x - cx) ** 2 + (y - cy) ** 2 > rad * rad) continue;
        const j = (y * W + x) * 4; d[j] = c[0]; d[j + 1] = c[1]; d[j + 2] = c[2];
      }
    };
    if (opts.withDistractor) disc(50 + 4 * Math.min(k, 6), 110 + 2 * k, 9, [200, 170, 150]); // "arm" following through downward
    disc(bx, by, 3.2, [140, 80, 40]);
    frames.push({ t: k * 16.67, width: W, height: H, data: d });
  }
  return { frames, truth, W, H };
}

describe('ball flight tracker', () => {
  it('tracks a small moving ball with low error', () => {
    const { frames, truth, W, H } = makeFrames(24);
    const pts = trackFlight(frames, { startIndex: 0, start: { x: truth[0].x / W, y: truth[0].y / H }, startVel: { x: 8 / W, y: -3 / H } });
    const auto = pts.filter((p) => p.source === 'auto');
    expect(auto.length).toBeGreaterThanOrEqual(20);
    const errs = auto.map((p) => { const k = Math.round(p.t / 16.67); return Math.hypot(p.x * W - truth[k].x, p.y * H - truth[k].y); });
    expect(Math.max(...errs)).toBeLessThan(2.5);
  });

  it('prefers the ball over a nearby body-part blob when seeded with colour', () => {
    const { frames, truth, W, H } = makeFrames(20, { withDistractor: true });
    const color = sampleColor(frames[0], truth[0].x / W, truth[0].y / H, 2);
    expect(color[0]).toBeGreaterThan(color[2]);
    const pts = trackFlight(frames, { startIndex: 0, start: { x: truth[0].x / W, y: truth[0].y / H }, startVel: { x: 6 / W, y: -1 / H }, colorRef: color });
    const auto = pts.filter((p) => p.source === 'auto');
    expect(auto.length).toBeGreaterThanOrEqual(15);
    const errs = auto.map((p) => { const k = Math.round(p.t / 16.67); return Math.hypot(p.x * W - truth[k].x, p.y * H - truth[k].y); });
    expect(errs.filter((e) => e < 3).length / errs.length).toBeGreaterThan(0.9);
  });

  it('stops after the ball leaves the frame / disappears instead of inventing points', () => {
    const { frames, truth, W, H } = makeFrames(10);
    // Blank out frames 5+ (ball vanished)
    for (let k = 5; k < frames.length; k++) frames[k] = { ...frames[k], data: frames[0].data.slice() };
    const pts = trackFlight(frames.concat(frames.slice(5)), { startIndex: 0, start: { x: truth[0].x / W, y: truth[0].y / H }, startVel: { x: 9 / W, y: -3 / H } });
    expect(pts.every((p) => p.source === 'auto')).toBe(true);
    expect(pts.length).toBeLessThanOrEqual(5);
  });
});

describe('ball path merge and helpers', () => {
  const ft = Array.from({ length: 11 }, (_, i) => i * 10);
  it('manual keyframes override and gaps are interpolated', () => {
    const base: BallPoint[] = [
      { t: 0, x: 0, y: 0, conf: 0.9, source: 'hand' },
      { t: 10, x: 0.1, y: 0, conf: 0.9, source: 'hand' },
      { t: 50, x: 0.9, y: 0.9, conf: 0.9, source: 'auto' },
      { t: 60, x: 0.6, y: 0, conf: 0.9, source: 'auto' },
    ];
    const manual: BallPoint[] = [{ t: 50, x: 0.5, y: 0, conf: 1, source: 'manual' }];
    const m = mergeTrack(base, manual, ft);
    expect(m.find((p) => p.t === 50)!.source).toBe('manual');
    expect(m.find((p) => p.t === 50)!.x).toBe(0.5);
    const p30 = m.find((p) => p.t === 30)!;
    expect(p30.source).toBe('interp');
    expect(p30.x).toBeCloseTo(0.1 + (0.4 * 20) / 40, 6);
    expect(m.map((p) => p.t)).toEqual([...m.map((p) => p.t)].sort((a, b) => a - b));
  });
  it('ballAt interpolates', () => {
    const path: BallPoint[] = [{ t: 0, x: 0, y: 0, conf: 1, source: 'hand' }, { t: 10, x: 1, y: 2, conf: 1, source: 'hand' }];
    expect(ballAt(path, 5)!.x).toBeCloseTo(0.5);
    expect(ballAt(path, 20)).toBeNull();
  });
  it('hand ball point extends past the index finger', () => {
    const lm: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, v: 1 }));
    lm[16] = { x: 0.5, y: 0.5, z: 0, v: 1 }; lm[20] = { x: 0.6, y: 0.5, z: 0, v: 1 };
    const p = handBallPoint(lm, 'right')!;
    expect(p.x).toBeGreaterThan(0.6);
  });
});
