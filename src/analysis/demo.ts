/**
 * Synthetic (procedural) stick-figure throws used for the built-in demo mode and for unit tests.
 * These are NOT real athletes — every record produced here is flagged as demo data in the UI.
 */
import { handBallPoint } from './ballTrack';
import { BallPoint, LM, Landmark, PoseFrame } from './types';

export interface DemoParams {
  fps: number;
  width: number;
  height: number;
  tSet: number; tLoad: number; tStride: number; tRotate: number; tAccel: number; tFollow: number; tTail: number;
  /** Stride length in torso lengths. */
  strideLen: number;
  /** Ball launch angle in degrees. */
  releaseAngle: number;
  /** Arm-slot drop in degrees (0 = over the top). */
  slotDrop: number;
  /** Torso length in px. */
  torsoPx: number;
  noise: number;
  seed: number;
  /** Ball speed in px/s at release. */
  ballSpeed: number;
  /** Optional: torso lengths the QB walks/steps forward (whole body) while carrying the ball before the throw. */
  stepUp?: number;
  /** Optional: seconds of the step-up walk before the set (pre-roll). */
  preRoll?: number;
}

export const DEMO_ATHLETE: DemoParams = {
  fps: 60, width: 1280, height: 720,
  tSet: 0.35, tLoad: 0.55, tStride: 0.42, tRotate: 0.18, tAccel: 0.12, tFollow: 0.45, tTail: 0.3,
  strideLen: 0.85, releaseAngle: 9, slotDrop: 18, torsoPx: 125, noise: 0.0012, seed: 7, ballSpeed: 2300,
};

export const DEMO_REFERENCE: DemoParams = {
  fps: 60, width: 1280, height: 720,
  tSet: 0.3, tLoad: 0.4, tStride: 0.3, tRotate: 0.12, tAccel: 0.09, tFollow: 0.4, tTail: 0.35,
  strideLen: 1.0, releaseAngle: 5, slotDrop: 0, torsoPx: 125, noise: 0.0012, seed: 11, ballSpeed: 2700,
};

/** "Step-up" demo: the QB walks forward ~2 torso lengths into the throw while carrying the ball. */
export const DEMO_STEPUP: DemoParams = {
  fps: 60, width: 1280, height: 720,
  tSet: 0.35, tLoad: 0.5, tStride: 0.38, tRotate: 0.16, tAccel: 0.11, tFollow: 0.42, tTail: 0.3,
  strideLen: 0.9, releaseAngle: 7, slotDrop: 10, torsoPx: 115, noise: 0.0015, seed: 23, ballSpeed: 2500,
  stepUp: 2.2, preRoll: 0.6,
};

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    return ((s >>> 0) % 1_000_000) / 1_000_000;
  };
}

const ss = (a: number, b: number, t: number) => {
  if (t <= a) return 0;
  if (t >= b) return 1;
  const u = (t - a) / (b - a);
  return u * u * (3 - 2 * u);
};
const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
const rad = (d: number) => (d * Math.PI) / 180;

export interface DemoClip {
  frames: PoseFrame[];
  ball: BallPoint[];
  /** Ground-truth event times used to generate the motion (ms). */
  truth: {
    motionStart: number; baseStart: number; handsBreak: number; strideStart: number; footPlant: number;
    backstrokeEnd: number; upper90: number; maxLayback: number; release: number; followEnd: number;
  };
  meta: { width: number; height: number; fps: number };
}

export function generateDemoThrow(p: DemoParams): DemoClip {
  const rand = rng(p.seed);
  const gauss = () => { const u = rand() || 1e-6, v = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const pre = p.preRoll ?? 0;
  const e0 = pre + p.tSet, e1 = e0 + p.tLoad, e2 = e1 + p.tStride, e3 = e2 + p.tRotate, e4 = e3 + p.tAccel, e5 = e4 + p.tFollow;
  const end = e5 + p.tTail;
  const T = p.torsoPx, W = p.width, H = p.height;
  const ground = H * 0.9;
  const stepPx = (p.stepUp ?? 0) * p.torsoPx;
  const hip0x = W * 0.3 - stepPx * 0.75;
  // Whole-body forward translation (stepping up in the pocket) from t=0 until the front foot lifts, with a gait bob.
  const walk = (t: number) => stepPx * ss(0, e1, t);
  const bob = (t: number) => (stepPx ? Math.abs(Math.sin(Math.PI * t * 3.2)) * 0.05 * p.torsoPx * (1 - ss(e0, e1, t)) : 0);
  const dt = 1 / p.fps;
  const frames: PoseFrame[] = [];
  const nFrames = Math.round(end * p.fps);

  // Arm-lane timing: Backstroke ends in the "opposite L" right around front-foot plant (FDT model),
  // the hips then carry the arm up to Upper 90, then max layback, then release.
  const tBt = e2 - 0.03;
  const tU90 = e2 + 0.55 * (e3 - e2);
  const tSettle = Math.min(0.2, e0 * 0.55); // back foot settles into the Base (end of a short drop step)

  // Throwing-arm keyframes (absolute angles of upper arm U and forearm F, degrees, y-up, unwrapped).
  //   set: ball on the chest · bt: opposite L (ball back, forearm flat) · u90: elbow 90° at shoulder height,
  //   forearm vertical · mer: forearm laid back, elbow most bent · rel: arm extended over the top.
  const U = { set: -100, bt: -105, u90: -180, mer: -155, rel: -262 + p.slotDrop, fol: -420 };
  const F = { set: 60, bt: 160, u90: 90, mer: 108, rel: 80 + p.slotDrop * 0.5, fol: -100 };
  const armAt = (t: number): [number, number] => {
    if (t < tBt) { const u = ss(e0, tBt, t); return [lerp(U.set, U.bt, u), lerp(F.set, F.bt, u)]; }
    if (t < tU90) { const u = ss(tBt, tU90, t); return [lerp(U.bt, U.u90, u), lerp(F.bt, F.u90, u)]; }
    if (t < e3) { const u = ss(tU90, e3, t); return [lerp(U.u90, U.mer, u), lerp(F.u90, F.mer, u)]; }
    if (t < e4) { const u = ((t - e3) / (e4 - e3)) ** 2; return [lerp(U.mer, U.rel, u), lerp(F.mer, F.rel, u)]; }
    const s = Math.min(1, (t - e4) / (e5 - e4));
    const u = 1 - (1 - s) ** 2;
    return [lerp(U.rel, U.fol, u), lerp(F.rel, F.fol, u)];
  };
  // Glove (lead) arm: both hands on the ball at set, then the front arm points at the target and tucks.
  const glove = (t: number): [number, number] => {
    const a = ss(e0, e1, t), c = ss(e2, e4 + 0.05, t), d = ss(e4, e5, t);
    const u = -125 + a * 105 - c * 80 - d * 10;
    const f = 137 - a * 127 - c * 50 - d * 20;
    return [u, f];
  };

  for (let k = 0; k < nFrames; k++) {
    const t = k * dt;
    const hx = hip0x - 0.25 * T * ss(e0, e1, t) + (p.strideLen * 0.55 + 0.25) * T * ss(e1, e3, t) + 0.2 * T * ss(e4, e5, t);
    const strideU = (t - e1) / (e2 - e1);
    const dip = strideU > 0 && strideU < 1 ? Math.sin(Math.PI * strideU) * 0.08 * T : 0;
    const hy = ground - 1.55 * T + dip + 0.06 * T * ss(e2, e4, t);
    const lean = -8 * ss(e0, e1, t) + 30 * ss(e2, e5, t);
    const scx = hx + T * Math.sin(rad(lean)), scy = hy - T * Math.cos(rad(lean));
    // Hip Drive starts just before plant; shoulders coil ~18° away during the backstroke, then turn forward after the hips.
    const hipRot = 82 * ss(e2 - 0.04, e3 + 0.02, t);
    const shRot = -18 * ss(e0 + 0.05, tBt, t) + 106 * ss(tU90 - 0.06, e4 + 0.03, t);
    const wH = 0.32 * T, wS = 0.42 * T;
    // lead (left) side points to +x when closed.
    const lHip = { x: hx + wH * Math.cos(rad(hipRot)), y: hy, z: -wH * Math.sin(rad(hipRot)) };
    const rHip = { x: hx - wH * Math.cos(rad(hipRot)), y: hy, z: wH * Math.sin(rad(hipRot)) };
    const lSh = { x: scx + wS * Math.cos(rad(shRot)), y: scy, z: -wS * Math.sin(rad(shRot)) };
    const rSh = { x: scx - wS * Math.cos(rad(shRot)), y: scy, z: wS * Math.sin(rad(shRot)) };

    // Feet.
    const settle = ss(0.02, tSettle, t);
    const backAnkle = {
      x: hip0x - 0.4 * T - 0.3 * T * (1 - settle) + 0.35 * T * ss(e4 + 0.05, e5, t),
      y: ground - 0.12 * T * Math.sin(Math.PI * ss(e4 + 0.05, e5, t)) - 0.1 * T * Math.sin(Math.PI * settle),
      z: 0.1 * T,
    };
    const su = ss(e1, e2, t);
    const lift = strideU > 0 && strideU < 1 ? Math.sin(Math.PI * Math.min(1, strideU * 1.15)) * 0.35 * T : 0;
    const frontAnkle = { x: hip0x + 0.35 * T + p.strideLen * T * su, y: ground - Math.max(0, lift), z: -0.1 * T };
    const knee = (h: { x: number; y: number }, a: { x: number; y: number }, bend: number) => ({ x: (h.x + a.x) / 2 + bend * T, y: (h.y + a.y) / 2, z: 0 });
    const lKnee = knee(lHip, frontAnkle, 0.18), rKnee = knee(rHip, backAnkle, 0.12);

    // Arms.
    const [ua, fa] = armAt(t);
    const L1 = 0.55 * T, L2 = 0.5 * T;
    const rEl = { x: rSh.x + L1 * Math.cos(rad(ua)), y: rSh.y - L1 * Math.sin(rad(ua)), z: rSh.z };
    const rWr = { x: rEl.x + L2 * Math.cos(rad(fa)), y: rEl.y - L2 * Math.sin(rad(fa)), z: rSh.z };
    const rIdx = { x: rWr.x + 0.14 * T * Math.cos(rad(fa)), y: rWr.y - 0.14 * T * Math.sin(rad(fa)), z: rSh.z };
    const [gu, gf] = glove(t);
    const lEl = { x: lSh.x + L1 * Math.cos(rad(gu)), y: lSh.y - L1 * Math.sin(rad(gu)), z: lSh.z };
    const lWr = { x: lEl.x + L2 * Math.cos(rad(gf)), y: lEl.y - L2 * Math.sin(rad(gf)), z: lSh.z };
    const lIdx = { x: lWr.x + 0.14 * T * Math.cos(rad(gf)), y: lWr.y - 0.14 * T * Math.sin(rad(gf)), z: lSh.z };

    const nose = { x: scx + 0.14 * T + 0.1 * T * Math.sin(rad(lean)), y: scy - 0.42 * T, z: -0.05 * T };
    const pts: Array<{ x: number; y: number; z: number }> = new Array(33);
    const off = (o: { x: number; y: number; z: number }, dx: number, dy: number) => ({ x: o.x + dx * T, y: o.y + dy * T, z: o.z });
    pts[0] = nose;
    pts[1] = off(nose, -0.04, -0.06); pts[2] = off(nose, -0.06, -0.06); pts[3] = off(nose, -0.08, -0.06);
    pts[4] = off(nose, -0.02, -0.06); pts[5] = off(nose, -0.03, -0.06); pts[6] = off(nose, -0.05, -0.06);
    pts[7] = off(nose, -0.18, -0.02); pts[8] = off(nose, -0.14, -0.02);
    pts[9] = off(nose, -0.02, 0.07); pts[10] = off(nose, -0.04, 0.07);
    pts[LM.lShoulder] = lSh; pts[LM.rShoulder] = rSh;
    pts[LM.lElbow] = lEl; pts[LM.rElbow] = rEl;
    pts[LM.lWrist] = lWr; pts[LM.rWrist] = rWr;
    pts[17] = off(lWr, 0.03, 0.02); pts[18] = off(rWr, 0.03, 0.02);
    pts[LM.lIndex] = lIdx; pts[LM.rIndex] = rIdx;
    pts[21] = off(lWr, 0.02, -0.03); pts[22] = off(rWr, 0.02, -0.03);
    pts[LM.lHip] = lHip; pts[LM.rHip] = rHip;
    pts[LM.lKnee] = lKnee; pts[LM.rKnee] = rKnee;
    pts[LM.lAnkle] = frontAnkle; pts[LM.rAnkle] = backAnkle;
    pts[LM.lHeel] = off(frontAnkle, -0.08, 0.04); pts[LM.rHeel] = off(backAnkle, -0.06, 0.04);
    pts[LM.lFoot] = off(frontAnkle, 0.22, 0.05); pts[LM.rFoot] = off(backAnkle, 0.12, 0.05);

    const gx = walk(t), gy = -bob(t);
    const lm: Landmark[] = pts.map((q, i) => ({
      x: (q.x + gx) / W + gauss() * p.noise,
      y: (q.y + gy) / H + gauss() * p.noise,
      z: q.z / W,
      v: [12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32].includes(i) ? 0.9 : 0.98,
    }));
    frames.push({ t: Math.round(t * 1000 * 100) / 100, lm });
  }

  // Ball: in hand until release, then a ballistic flight.
  const releaseMs = e4 * 1000;
  const ball: BallPoint[] = [];
  let relPt: { x: number; y: number } | null = null;
  for (const f of frames) {
    if (f.t > releaseMs + 1e-6) continue; // in the hands from the first frame (set / carry / step-up)
    const hb = handBallPoint(f.lm, 'right');
    if (hb) { ball.push({ t: f.t, x: hb.x, y: hb.y, conf: 0.99, source: 'synthetic' }); relPt = hb; }
  }
  if (relPt) {
    const vx = p.ballSpeed * Math.cos(rad(p.releaseAngle)), vy = -p.ballSpeed * Math.sin(rad(p.releaseAngle));
    const g = 1500;
    const x0 = relPt.x * W, y0 = relPt.y * H;
    for (const f of frames) {
      if (f.t <= releaseMs + 1e-6) continue;
      const s = (f.t - releaseMs) / 1000;
      const x = x0 + vx * s, y = y0 + vy * s + 0.5 * g * s * s;
      if (x > W || y > H || s > 0.45) break;
      ball.push({ t: f.t, x: x / W, y: y / H, conf: 0.99, source: 'synthetic' });
    }
  }

  const ms = (s: number) => Math.round(s * 1000);
  return {
    frames, ball,
    truth: {
      motionStart: ms(e0), baseStart: ms(tSettle), handsBreak: ms(e0), strideStart: ms(e1), footPlant: ms(e2),
      backstrokeEnd: ms(tBt), upper90: ms(tU90), maxLayback: ms(e3), release: ms(e4), followEnd: ms(e5),
    },
    meta: { width: W, height: H, fps: p.fps },
  };
}
