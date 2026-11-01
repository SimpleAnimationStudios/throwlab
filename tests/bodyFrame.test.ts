import { describe, expect, it, beforeEach } from 'vitest';
import {
  anchorAt, bodyFrame, bodyPath, cameraFrame, describeRelease, figureAt, rawAnchor, rawScale, releaseDiff, releaseReadout, smoothHold, toBody,
} from '../src/analysis/bodyFrame';
import { normalizeFull } from '../src/analysis/pathViews';
import type { Analysis, Landmark } from '../src/analysis/types';

// Body template in "torso units" (image y down). Shoulder center → hip center = exactly 1.
const T: Record<number, [number, number]> = {
  0: [0.08, -1.3], 7: [-0.05, -1.28], 8: [0.05, -1.28], 11: [-0.2, -1], 12: [0.2, -1], 13: [-0.35, -0.6], 14: [0.35, -0.6],
  15: [-0.4, -0.2], 16: [0.4, -0.2], 23: [-0.15, 0], 24: [0.15, 0], 25: [-0.15, 0.6], 26: [0.15, 0.6], 27: [-0.15, 1.2], 28: [0.15, 1.2],
};
const HEAD_Y = (-1.3 - 1.28 - 1.28) / 3, HEAD_X = 0.08 / 3;
/** Ball path in torso units relative to head center (+x toward target, +y up), as a function of u in [0,1]. */
const ballRel = (u: number) => ({ x: -0.6 + 1.2 * u * u, y: -0.8 + 1.4 * Math.sin(Math.PI * u * 0.9) });

interface Cam { k: number; ox: number; oy: number; drift?: number; pan?: number; mirror?: boolean; noise?: number; lose?: [number, number] }
let seed = 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
function scene(c: Cam, n = 60, W = 1920, H = 1080): Analysis {
  const aspect = W / H, frames = [], ball = [];
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1), t = i * 33.3;
    const bx = c.ox + (c.drift ?? 0) * u - (c.pan ?? 0) * u; // body moves (step-up) and camera pans
    const sx = c.mirror ? -1 : 1;
    const lm: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, v: 0 }));
    for (const [k, [x, y]] of Object.entries(T)) {
      let idx = +k; if (c.mirror) idx = ({ 7: 8, 8: 7, 11: 12, 12: 11, 13: 14, 14: 13, 15: 16, 16: 15, 23: 24, 24: 23, 25: 26, 26: 25, 27: 28, 28: 27 } as Record<number, number>)[idx] ?? idx;
      lm[idx] = { x: (bx + sx * x * c.k + (c.noise ?? 0) * rnd()) / aspect, y: c.oy + y * c.k + (c.noise ?? 0) * rnd(), z: 0, v: 1 };
    }
    const lost = c.lose && i >= c.lose[0] && i < c.lose[1];
    frames.push({ t, lm: lost ? null : lm });
    const r = ballRel(u);
    ball.push({ t, x: (bx + sx * (HEAD_X + r.x) * c.k) / aspect, y: c.oy + (HEAD_Y - r.y) * c.k, conf: 0.9, source: 'auto' as const });
  }
  return { frames, ball, ballFlight: [], width: W, height: H, handedness: c.mirror ? 'left' : 'right', throwDir: c.mirror ? -1 : 1, torsoLen: c.k,
    events: { release: ball[n - 1].t }, ballPathStart: 0 } as unknown as Analysis;
}
const maxDiff = (p: { x: number; y: number }[], q: { x: number; y: number }[]) => Math.max(...p.map((a, i) => Math.hypot(a.x - q[i].x, a.y - q[i].y)));
const O = { anchor: 'head', scale: 'torso' } as const;

describe('anchor and scale extraction', () => {
  it('head center, ear, shoulders, hips and scales from landmarks', () => {
    const a = scene({ k: 0.2, ox: 0.5, oy: 0.6 });
    const lm = a.frames[0].lm!, asp = 16 / 9;
    expect(rawAnchor(lm, 'head', 'right', asp)!.y).toBeCloseTo(0.6 + HEAD_Y * 0.2, 6);
    expect(rawAnchor(lm, 'ear', 'right', asp)!.x).toBeCloseTo(0.5 + 0.05 * 0.2, 6);
    expect(rawAnchor(lm, 'hip', 'right', asp)!.y).toBeCloseTo(0.6, 6);
    expect(rawScale(lm, 'torso', 'right', asp)).toBeCloseTo(0.2, 6);
    expect(rawScale(lm, 'shoulders', 'right', asp)).toBeCloseTo(0.08, 6);
    expect(rawScale(lm, 'arm', 'right', asp)!).toBeGreaterThan(0.1);
    expect(rawScale(null, 'torso', 'right', asp)).toBeNull();
  });
});

describe('body-relative transform', () => {
  it('same throw at two camera distances/positions gives nearly identical relative paths (raw does not)', () => {
    const far = scene({ k: 0.12, ox: 0.4, oy: 0.55 }), near = scene({ k: 0.3, ox: 1.1, oy: 0.5 });
    const pf = bodyPath(far, O), pn = bodyPath(near, O);
    expect(maxDiff(pf, pn)).toBeLessThan(1e-6);
    // truth
    expect(pf[30].x).toBeCloseTo(ballRel(30 / 59).x, 6);
  });
  it('step-up with camera pan matches the stationary throw', () => {
    const still = scene({ k: 0.2, ox: 0.8, oy: 0.55 });
    const step = scene({ k: 0.2, ox: 0.8, oy: 0.55, drift: 0.25, pan: 0.1 });
    const ps = bodyPath(still, O), pm = bodyPath(step, O);
    expect(maxDiff(ps, pm)).toBeLessThan(0.01);
    const raw = maxDiff(normalizeFull(still), normalizeFull(step));
    expect(raw).toBeGreaterThan(0.5);
  });
  it('mirrors left-handers so both throw toward +x', () => {
    const r = bodyPath(scene({ k: 0.2, ox: 0.8, oy: 0.5 }), O), l = bodyPath(scene({ k: 0.2, ox: 0.9, oy: 0.5, mirror: true }), O);
    expect(maxDiff(r, l)).toBeLessThan(1e-6);
  });
  it('camera frame reproduces normalizeFull exactly', () => {
    const a = scene({ k: 0.2, ox: 0.8, oy: 0.5, drift: 0.2 });
    const bf = cameraFrame(a), n = normalizeFull(a);
    a.ball.forEach((p, i) => { const q = toBody(bf, p.x, p.y, p.t)!; expect(q.x).toBeCloseTo(n[i].x, 9); expect(q.y).toBeCloseTo(n[i].y, 9); });
  });
});

describe('smoothing and lost pose', () => {
  it('holds the last anchor while pose is lost', () => {
    const a = scene({ k: 0.2, ox: 0.8, oy: 0.5, lose: [20, 30] });
    const bf = bodyFrame(a, O);
    expect(bf.anchor.every(Boolean)).toBe(true);
    expect(anchorAt(bf, a.frames[25].t)!.x).toBeCloseTo(anchorAt(bf, a.frames[19].t)!.x, 2);
    expect(bodyPath(a, O).length).toBe(a.ball.length);
  });
  it('smoothHold fills leading gaps and damps noise', () => {
    const v = [null, null, ...Array.from({ length: 20 }, (_, i) => ({ x: i % 2 ? 1.1 : 0.9, y: 0 }))];
    const s = smoothHold(v);
    expect(s[0]).not.toBeNull();
    expect(Math.abs(s[10]!.x - 1)).toBeLessThan(0.05);
  });
  it('noisy pose: relative path stays close to truth', () => {
    seed = 7;
    const a = scene({ k: 0.2, ox: 0.8, oy: 0.5, noise: 0.004 });
    const p = bodyPath(a, O);
    const truth = p.map((_, i) => ballRel(i / 59));
    expect(maxDiff(p, truth)).toBeLessThan(0.06);
  });
});

describe('release readout and figure', () => {
  it('reports release relative to the anchor and the difference', () => {
    const a = scene({ k: 0.2, ox: 0.8, oy: 0.5 }), b = scene({ k: 0.3, ox: 0.4, oy: 0.5 });
    const ra = releaseReadout(bodyPath(a, O), a, O)!, rb = releaseReadout(bodyPath(b, O), b, O)!;
    expect(ra.x).toBeCloseTo(ballRel(1).x, 6); expect(ra.y).toBeCloseTo(ballRel(1).y, 6);
    expect(releaseDiff(ra, rb)!.dist).toBeLessThan(1e-6);
    expect(describeRelease(ra)).toMatch(/^0\.37 torso below and 0\.60 ahead of head center$/);
  });
  it('figure uses the exact same transform as the path (wrist lands where the transform puts it)', () => {
    const a = scene({ k: 0.25, ox: 0.7, oy: 0.5, drift: 0.2 });
    const bf = bodyFrame(a, O), t = a.frames[40].t;
    const f = figureAt(a, bf, t)!;
    const lm = a.frames[40].lm![16];
    const w = toBody(bf, lm.x, lm.y, t)!;
    expect(f.joints.some((j) => Math.hypot(j.x - w.x, j.y - w.y) < 1e-9)).toBe(true);
    expect(f.head!.c.x).toBeCloseTo(0, 6); expect(f.head!.c.y).toBeCloseTo(0, 6);
    expect(figureAt(scene({ k: 0.2, ox: 0.5, oy: 0.5, lose: [0, 60] }), bf, t)).toBeNull();
  });
});

describe('settings persistence', () => {
  beforeEach(() => {
    const m = new Map<string, string>();
    (globalThis as any).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => m.set(k, v) };
  });
  it('defaults, round trip and sanitizing', async () => {
    const { loadSettings, saveSettings } = await import('../src/lib/settings');
    const d = loadSettings();
    expect([d.pathCoords, d.pathAnchor, d.pathScale, d.pathFigure, d.pathFigureMoment, d.pathRings]).toEqual(['body', 'head', 'torso', 'both', 'release', true]);
    saveSettings({ ...d, pathCoords: 'camera', pathAnchor: 'ear', pathScale: 'arm', pathFigure: 'ref', pathFigureMoment: 'playhead', pathRings: false });
    const r = loadSettings();
    expect([r.pathCoords, r.pathAnchor, r.pathScale, r.pathFigure, r.pathFigureMoment, r.pathRings]).toEqual(['camera', 'ear', 'arm', 'ref', 'playhead', false]);
    localStorage.setItem('throwlab.settings.v1', JSON.stringify({ pathAnchor: 'knee', pathFigure: 7 }));
    const g = loadSettings();
    expect(g.pathAnchor).toBe('head'); expect(g.pathFigure).toBe('both');
  });
  it('older settings without the new keys load with defaults (migration)', async () => {
    const { loadSettings } = await import('../src/lib/settings');
    localStorage.setItem('throwlab.settings.v1', JSON.stringify({ comparePathView: 'full', onboarded: true }));
    const s = loadSettings();
    expect(s.comparePathView).toBe('full'); expect(s.pathCoords).toBe('body');
  });
});

describe('report numbers', () => {
  it('raw vs body-relative spread', () => {
    const far = scene({ k: 0.12, ox: 0.4, oy: 0.55 }), near = scene({ k: 0.3, ox: 1.1, oy: 0.5 });
    const still = scene({ k: 0.2, ox: 0.8, oy: 0.55 }), step = scene({ k: 0.2, ox: 0.8, oy: 0.55, drift: 0.25, pan: 0.1 });
    const pix = (a: Analysis) => a.ball.map((p) => ({ x: p.x * 16 / 9 - a.ball[0].x * 16 / 9, y: p.y - a.ball[0].y }));
    const r = {
      scalePair_pixels: maxDiff(pix(far), pix(near)) / 0.2, scalePair_cameraTorso: maxDiff(normalizeFull(far), normalizeFull(near)), scalePair_body: maxDiff(bodyPath(far, O), bodyPath(near, O)),
      stepPan_camera: maxDiff(normalizeFull(still), normalizeFull(step)), stepPan_body: maxDiff(bodyPath(still, O), bodyPath(step, O)),
    };
    console.log('REPORT', JSON.stringify(r));
    expect(r.stepPan_body).toBeLessThan(r.stepPan_camera);
  });
});
