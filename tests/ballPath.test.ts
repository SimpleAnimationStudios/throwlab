/**
 * v3 ball path: hand-anchored tracking robust to stepping up into the throw / camera pan, release cut-off,
 * release reconciliation, migration and JSON round trip. All scenarios are synthetic (no real QB footage).
 */
import { describe, expect, it } from 'vitest';
import { buildAnalysis, rebuildBall } from '../src/analysis/analyze';
import { reconcileRelease, trackThrowBall, trimToRelease, handPathCompensated } from '../src/analysis/ballPath';
import { RGBAFrame, handBallPoint } from '../src/analysis/ballTrack';
import { DEMO_STEPUP, DEMO_ATHLETE, generateDemoThrow } from '../src/analysis/demo';
import { migrateAnalysis } from '../src/analysis/migrate';
import { nearestIndex } from '../src/analysis/signal';
import { Analysis, BallPoint, LM, PoseFrame } from '../src/analysis/types';
import { buildLibraryFile, parseThrowLabJSON } from '../src/lib/jsonio';

function rng(seed: number) { let s = seed; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
const BALL: [number, number, number] = [140, 80, 40];

interface Scene { rgb: RGBAFrame[]; pose: PoseFrame[]; truth: (BallPoint | null)[]; releaseIdx: number; W: number; H: number; dt: number }

/**
 * Render a synthetic clip: textured background, red jersey over the torso, skin-tone hands, a brown ball that is
 * in the throwing hand until release and then flies, a brown-gloved lead hand and a second brown ball rolling on
 * the far side (distractors). `pan(t)` shifts the whole image (camera pan), pose included.
 * The tracker is given landmarks with EXTRA noise on the throwing hand, so the in-hand estimate alone is off.
 */
function scene(params = DEMO_STEPUP, opts: { pan?: (tMs: number) => number; handNoise?: number } = {}): Scene & { clip: ReturnType<typeof generateDemoThrow> } {
  const clip = generateDemoThrow(params);
  const W = 320, H = 180, sx = W / params.width;
  const r = rng(5);
  const bgW = W * 2;
  const bg = new Uint8ClampedArray(bgW * H * 3);
  for (let i = 0; i < bgW * H; i++) { const v = 70 + r() * 30; bg[i * 3] = v * 0.7; bg[i * 3 + 1] = v; bg[i * 3 + 2] = v * 0.6; }
  const rel = clip.truth.release;
  const releaseIdx = nearestIndex(clip.frames.map((f) => f.t), rel);
  const ballAt = new Map(clip.ball.map((b) => [Math.round(b.t), b]));
  const rgb: RGBAFrame[] = [], pose: PoseFrame[] = [], truth: (BallPoint | null)[] = [];
  const nz = rng(9);
  const hn = opts.handNoise ?? 0.006;
  const gauss = () => { const u = nz() || 1e-6, v = nz(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  for (let k = 0; k < Math.min(clip.frames.length, releaseIdx + 20); k++) {
    const f = clip.frames[k];
    const px = opts.pan ? opts.pan(f.t) : 0; // normalized shift
    const lm = f.lm!.map((l) => ({ ...l, x: l.x + px }));
    const d = new Uint8ClampedArray(W * H * 4);
    const off = Math.round(-px * W) + Math.round(W / 2);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const j = (y * W + x) * 4, b = (y * bgW + Math.max(0, Math.min(bgW - 1, x + off))) * 3;
      d[j] = bg[b]; d[j + 1] = bg[b + 1]; d[j + 2] = bg[b + 2]; d[j + 3] = 255;
    }
    const disc = (cx: number, cy: number, rad: number, c: [number, number, number]) => {
      for (let y = Math.floor(cy - rad); y <= cy + rad; y++) for (let x = Math.floor(cx - rad); x <= cx + rad; x++) {
        if (x < 0 || y < 0 || x >= W || y >= H || (x - cx) ** 2 + (y - cy) ** 2 > rad * rad) continue;
        const j = (y * W + x) * 4; d[j] = c[0]; d[j + 1] = c[1]; d[j + 2] = c[2];
      }
    };
    const P = (i: number) => ({ x: lm[i].x * W, y: lm[i].y * H });
    // jersey: discs along shoulder-mid → hip-mid
    const sm = { x: (P(LM.lShoulder).x + P(LM.rShoulder).x) / 2, y: (P(LM.lShoulder).y + P(LM.rShoulder).y) / 2 };
    const hm = { x: (P(LM.lHip).x + P(LM.rHip).x) / 2, y: (P(LM.lHip).y + P(LM.rHip).y) / 2 };
    for (let u = 0; u <= 1; u += 0.1) disc(sm.x + (hm.x - sm.x) * u, sm.y + (hm.y - sm.y) * u, 8 * sx * 4, [190, 40, 40]);
    disc(P(LM.rWrist).x, P(LM.rWrist).y, 3.2, [225, 185, 150]); // throwing hand (skin)
    disc(P(LM.lWrist).x, P(LM.lWrist).y, 3.0, [150, 85, 45]); // brown glove on the lead hand (distractor)
    disc(W * (0.9 - 0.002 * k) + px * W, H * 0.8, 3.5, BALL); // second ball rolling on the far side (distractor)
    const tb = ballAt.get(Math.round(f.t));
    let tp: BallPoint | null = null;
    if (tb) { tp = { ...tb, x: tb.x + px }; disc(tp.x * W, tp.y * H, 3.6, BALL); }
    truth.push(tp);
    rgb.push({ t: f.t, width: W, height: H, data: d });
    // Tracker input: throwing-hand landmarks get extra noise (simulates MediaPipe hand jitter during the throw).
    const noisy = lm.map((l, i) => ([LM.rWrist, LM.rIndex, 18, 22].includes(i as any) ? { ...l, x: l.x + gauss() * hn, y: l.y + gauss() * hn } : l));
    pose.push({ t: f.t, lm: noisy });
  }
  return { rgb, pose, truth, releaseIdx, W, H, dt: 1000 / params.fps, clip };
}

function errTorso(p: BallPoint, t: BallPoint, a: { W: number; H: number }, torsoLen: number) {
  return Math.hypot((p.x - t.x) * a.W, (p.y - t.y) * a.H) / (torsoLen * a.H);
}

function analyse(s: ReturnType<typeof scene>) {
  const a = buildAnalysis(s.pose, s.clip.meta, { handedness: 'right' });
  const wi = nearestIndex(s.pose.map((f) => f.t), a.events.release);
  const start = a.ballPathStart!;
  const res = trackThrowBall(s.rgb, s.pose, { hand: 'right', torsoLen: a.torsoLen, wristReleaseIndex: wi, startIndex: nearestIndex(s.pose.map((f) => f.t), start), colorRef: BALL });
  const out = rebuildBall({ ...a, ballAuto: [...res.inHand, ...res.flight], ballColor: BALL, ballSeparation: res.separation });
  return { a: out, res };
}

describe('step-up throw (stationary camera, QB walks ~2 torso lengths forward carrying the ball)', () => {
  const s = scene();
  const { a, res } = analyse(s);
  const truthRel = s.clip.truth.release;

  it('the QB really translates a lot before the throw', () => {
    const hip = (k: number) => (s.pose[k].lm![LM.lHip].x + s.pose[k].lm![LM.rHip].x) / 2;
    expect(Math.abs(hip(s.releaseIdx - 30) - hip(0)) * DEMO_STEPUP.width).toBeGreaterThan(1.5 * DEMO_STEPUP.torsoPx);
  });

  it('wrist-speed release (body-relative) is within ±1 frame of the true release despite the step-up', () => {
    expect(Math.abs(a.releaseInfo!.wristT - truthRel)).toBeLessThanOrEqual(s.dt + 1);
  });

  it('in-hand detections stay on the true ball (not the glove, jersey or the other ball)', () => {
    expect(res.inHand.length).toBeGreaterThan(20);
    const errs = res.inHand.map((p) => { const k = nearestIndex(s.pose.map((f) => f.t), p.t); return errTorso(p, s.truth[k]!, s, a.torsoLen); });
    expect(errs.filter((e) => e < 0.08).length / errs.length).toBeGreaterThan(0.95);
  });

  it('measures ball–hand separation with high confidence and uses it for release (±1 frame)', () => {
    expect(res.separation).not.toBeNull();
    expect(a.releaseInfo!.source).toBe('ball-separation');
    expect(Math.abs(a.events.release - truthRel)).toBeLessThanOrEqual(s.dt + 1);
  });

  it('final path starts at hands break, stays on the ball and ends at release (no post-release points)', () => {
    const b = a.ball;
    expect(b[0].t).toBeGreaterThanOrEqual(a.events.handsBreak! - 0.5);
    expect(b[b.length - 1].t).toBeCloseTo(a.events.release, 6);
    expect(b.every((p) => p.t <= a.events.release + 1e-6)).toBe(true);
    expect(Math.abs(b[b.length - 1].t - truthRel)).toBeLessThanOrEqual(s.dt + 1);
    // While both hands are still on the ball (first ~4 frames after hands break) the brown glove touches the ball
    // and their blobs merge, so allow more error there; after that the path must stay on the ball.
    const settled = b.filter((p) => p.source === 'auto' && p.t > a.events.handsBreak! + 4 * s.dt);
    const errs = settled.map((p) => { const k = nearestIndex(s.pose.map((f) => f.t), p.t); return errTorso(p, s.truth[k]!, s, a.torsoLen); });
    expect(settled.length).toBeGreaterThan(40);
    expect(Math.max(...errs)).toBeLessThan(0.05);
    const early = b.filter((p) => p.source === 'auto').map((p) => { const k = nearestIndex(s.pose.map((f) => f.t), p.t); return errTorso(p, s.truth[k]!, s, a.torsoLen); });
    expect(Math.max(...early)).toBeLessThan(0.4);
    expect(a.ballFlight!.length).toBeGreaterThan(0); // stored separately
  });

  it('refined path is closer to the truth than the raw noisy hand estimate', () => {
    const tt = s.pose.map((f) => f.t);
    const rawErr = a.ball.map((p) => { const k = nearestIndex(tt, p.t); const h = handBallPoint(s.pose[k].lm, 'right')!; return errTorso({ ...p, x: h.x, y: h.y }, s.truth[k] ?? p, s, a.torsoLen); });
    const ourErr = a.ball.map((p) => { const k = nearestIndex(tt, p.t); return s.truth[k] ? errTorso(p, s.truth[k]!, s, a.torsoLen) : 0; });
    const mean = (v: number[]) => v.reduce((x, y) => x + y, 0) / v.length;
    expect(mean(ourErr)).toBeLessThan(mean(rawErr) * 0.6);
  });

  it('without a ball colour: hand-only path, release from wrist speed, still ends at release', () => {
    const b = buildAnalysis(s.pose, s.clip.meta, { handedness: 'right' });
    expect(b.releaseInfo!.source).toBe('wrist-speed');
    expect(b.ball[b.ball.length - 1].t).toBeCloseTo(b.events.release, 6);
    expect(b.ball.every((p) => p.t >= b.ballPathStart! - 0.5)).toBe(true);
  });

  it('motion compensation: smoothing in the body frame does not lag behind a fast step-up', () => {
    const start = s.clip.truth.handsBreak, end = truthRel;
    const comp = handPathCompensated(s.clip.frames, 'right', start, end);
    const lag = comp.map((p) => { const t = s.clip.ball.find((q) => Math.abs(q.t - p.t) < 1)!; return Math.hypot((p.x - t.x) * 1280, (p.y - t.y) * 720) / DEMO_STEPUP.torsoPx; });
    expect(Math.max(...lag.slice(1, -1))).toBeLessThan(0.15);
  });
});

describe('camera pan / translation', () => {
  const s = scene(DEMO_ATHLETE, { pan: (t) => 0.12 * Math.sin(t / 400) });
  const { a, res } = analyse(s);
  it('tracks the ball through a pan and ends the path at release (±1 frame)', () => {
    const errs = res.inHand.map((p) => { const k = nearestIndex(s.pose.map((f) => f.t), p.t); return errTorso(p, s.truth[k]!, s, a.torsoLen); });
    expect(errs.length).toBeGreaterThan(15);
    expect(errs.filter((e) => e < 0.08).length / errs.length).toBeGreaterThan(0.9);
    expect(Math.abs(a.events.release - s.clip.truth.release)).toBeLessThanOrEqual(s.dt + 1);
    expect(a.ball[a.ball.length - 1].t).toBeCloseTo(a.events.release, 6);
  });
});

describe('release reconciliation', () => {
  it('prefers confident ball–hand separation', () => {
    const r = reconcileRelease(1000, { t: 1017, conf: 0.85 }, { frameMs: 16.7 });
    expect(r).toMatchObject({ t: 1017, source: 'ball-separation', wristT: 1000 });
  });
  it('falls back to wrist speed when separation is weak', () => {
    const r = reconcileRelease(1000, { t: 1050, conf: 0.4 }, { frameMs: 16.7 });
    expect(r).toMatchObject({ t: 1000, source: 'wrist-speed', separationT: 1050 });
  });
  it('rejects an implausibly distant separation even if confident', () => {
    expect(reconcileRelease(1000, { t: 1400, conf: 0.9 }, { frameMs: 16.7 }).source).toBe('wrist-speed');
  });
  it('higher confidence when both agree', () => {
    expect(reconcileRelease(1000, { t: 1010, conf: 0.5 }, { frameMs: 16.7 }).confidence).toBeGreaterThan(reconcileRelease(1000, null, { frameMs: 16.7 }).confidence);
  });
  it('manual mark wins and the path is re-trimmed; clearing it restores the automatic release', () => {
    const c = generateDemoThrow(DEMO_ATHLETE);
    const a = buildAnalysis(c.frames, c.meta, { syntheticBall: c.ball });
    const auto = a.events.release;
    const mark = c.frames[nearestIndex(c.frames.map((f) => f.t), auto - 50)].t;
    rebuildBall(Object.assign(a, { releaseOverride: mark }));
    expect(a.releaseInfo!.source).toBe('manual');
    expect(a.events.release).toBe(mark);
    expect(a.ball[a.ball.length - 1].t).toBe(mark);
    expect(a.phases.find((p) => p.key === 'elbowPath')!.end).toBe(mark);
    rebuildBall(Object.assign(a, { releaseOverride: null }));
    expect(a.events.release).toBe(auto);
    expect(a.phases.find((p) => p.key === 'elbowPath')!.end).toBe(auto);
  });
  it('manual tap keyframes inside the window still override the estimate', () => {
    const c = generateDemoThrow(DEMO_ATHLETE);
    const a = buildAnalysis(c.frames, c.meta, { handedness: 'right' });
    const t = a.ball[Math.floor(a.ball.length / 2)].t;
    rebuildBall(Object.assign(a, { ballManual: [{ t, x: 0.5, y: 0.5, conf: 1, source: 'manual' as const }] }));
    expect(a.ball.find((p) => p.t === t)).toMatchObject({ x: 0.5, y: 0.5, source: 'manual' });
  });
});

describe('trimToRelease', () => {
  it('adds an exact end point at release by interpolation', () => {
    const p: BallPoint[] = [0, 10, 20, 30].map((t) => ({ t, x: t / 100, y: 0, conf: 1, source: 'hand' }));
    const out = trimToRelease(p, 0, 25);
    expect(out[out.length - 1]).toMatchObject({ t: 25, x: 0.25 });
    expect(out.every((q) => q.t <= 25)).toBe(true);
  });
});

describe('old-session migration (v2 → v3 re-trim)', () => {
  it('re-trims an old full path (with flight) to end at the stored release, keeps phases and moves flight aside', () => {
    const c = generateDemoThrow(DEMO_ATHLETE);
    const cur = buildAnalysis(c.frames, c.meta, { handedness: 'right' });
    const flight: BallPoint[] = [1, 2, 3, 4].map((k) => ({ t: cur.events.release + k * 16.67, x: 0.6 + k * 0.02, y: 0.3, conf: 0.7, source: 'auto' }));
    const old: any = { ...cur, version: 2, ball: [...c.ball.filter((p) => p.t <= cur.events.release), ...flight], ballAuto: flight, releaseInfo: undefined, ballFlight: undefined, ballPathStart: undefined };
    delete old.releaseInfo; delete old.ballSeparation; delete old.releaseOverride;
    const m = migrateAnalysis(old as Analysis)!;
    expect(m.version).toBe(3);
    expect(m.events.release).toBe(cur.events.release);
    expect(m.phases).toEqual(cur.phases);
    expect(m.ball[m.ball.length - 1].t).toBeCloseTo(cur.events.release, 6);
    expect(m.ball.some((p) => p.t > cur.events.release)).toBe(false);
    expect(m.ballFlight).toHaveLength(4);
    expect(m.releaseInfo).toMatchObject({ source: 'wrist-speed', wristT: cur.events.release });
  });
  it('v2 JSON file loads and is re-trimmed with a warning', () => {
    const c = generateDemoThrow(DEMO_ATHLETE);
    const cur = buildAnalysis(c.frames, c.meta, { handedness: 'right' });
    const old: any = { ...cur, version: 2, ball: c.ball };
    delete old.releaseInfo; delete old.ballFlight;
    const file = buildLibraryFile([{ id: 'o', name: 'Old v2', kind: 'session', createdAt: 0, analysis: old }]);
    const out = parseThrowLabJSON(JSON.stringify(file));
    const a = out.sessions[0].analysis!;
    expect(a.version).toBe(3);
    expect(a.ball[a.ball.length - 1].t).toBeCloseTo(a.events.release, 6);
    expect(out.warnings.join(' ')).toMatch(/re-trimmed/);
  });
});

describe('JSON round trip (v3 fields)', () => {
  it('keeps release override, separation, colour and the trimmed path', () => {
    const s = scene();
    const { a } = analyse(s);
    const mark = a.ball[a.ball.length - 3].t;
    rebuildBall(Object.assign(a, { releaseOverride: mark }));
    const file = buildLibraryFile([{ id: 'x', name: 'Step-up', kind: 'session', createdAt: 0, analysis: a }]);
    const back = parseThrowLabJSON(JSON.stringify(file)).sessions[0].analysis!;
    expect(back).toEqual(JSON.parse(JSON.stringify(a)));
    expect(back.releaseInfo!.source).toBe('manual');
    expect(back.ball[back.ball.length - 1].t).toBe(mark);
  });
});
