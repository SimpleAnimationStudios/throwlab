/**
 * Throwing-phase detection from 2-D (+ approximate depth) pose landmarks.
 *
 * The approach is heuristic and event based:
 *   release      = frame of peak throwing-hand speed
 *   foot plant   = front ankle comes to rest after its stride peak (before release)
 *   stride start = front ankle starts moving before that stride peak
 *   max layback  = throwing wrist furthest "behind" the shoulder (opposite the target) between plant and release
 *   motion start = last calm frame (low whole-body motion) before the stride
 *   follow end   = hand speed decays below 20% of its peak after release
 * Phases are the intervals between consecutive events.
 */
import {
  ANALYSIS_VERSION, Analysis, Handedness, LM, PHASE_META, PHASE_ORDER, Phase, PhaseKey, PoseFrame, ThrowEvents,
} from './types';
import { argMax, argMin, clamp, derivative, fillGaps, gaussianSmooth, mean, median, percentile, unwrapDeg } from './signal';

export interface VideoMeta {
  width: number;
  height: number;
  fps: number;
}

export interface Series {
  x: number[];
  y: number[];
  z: number[];
  v: number[];
}

const VIS_MIN = 0.35;

/** Extract an aspect-corrected, gap-filled and smoothed series for one landmark. x is scaled by width/height. */
export function landmarkSeries(frames: PoseFrame[], idx: number, aspect: number, sigma: number): Series {
  const x: number[] = [], y: number[] = [], z: number[] = [], v: number[] = [];
  for (const f of frames) {
    const l = f.lm?.[idx];
    if (l && l.v >= VIS_MIN) {
      x.push(l.x * aspect); y.push(l.y); z.push(l.z * aspect); v.push(l.v);
    } else {
      x.push(NaN); y.push(NaN); z.push(NaN); v.push(l ? l.v : 0);
    }
  }
  return {
    x: gaussianSmooth(fillGaps(x), sigma),
    y: gaussianSmooth(fillGaps(y), sigma),
    z: gaussianSmooth(fillGaps(z), sigma * 1.5),
    v,
  };
}

export function speedOf(s: Series, ts: number[], scale: number): number[] {
  const vx = derivative(s.x, ts), vy = derivative(s.y, ts);
  return vx.map((a, i) => Math.hypot(a, vy[i]) / scale);
}

export interface PhaseDetection {
  handedness: Handedness;
  throwDir: 1 | -1;
  events: ThrowEvents;
  phases: Phase[];
  peakWristSpeed: number;
  maxSeparationDeg: number | null;
  kinematic: Analysis['kinematic'];
  torsoLen: number;
  detectionRate: number;
  notes: string[];
  /** Per-frame throwing-wrist speed (torso lengths / s), useful for plotting. */
  wristSpeed: number[];
}

export function detectPhases(frames: PoseFrame[], meta: VideoMeta, forcedHand?: Handedness): PhaseDetection {
  const n = frames.length;
  if (n < 8) throw new Error('Not enough frames to analyze (need at least 8).');
  const notes: string[] = [];
  const aspect = meta.width / meta.height;
  const ts = frames.map((f) => f.t);
  const dtMs = median(ts.slice(1).map((t, i) => t - ts[i])) || 1000 / meta.fps;
  const fps = 1000 / dtMs;
  const detected = frames.filter((f) => f.lm).length;
  const detectionRate = detected / n;
  if (detectionRate < 0.5) notes.push(`Pose was found in only ${(detectionRate * 100).toFixed(0)}% of frames — results are unreliable.`);
  if (detected < 4) throw new Error('No athlete was detected in the video. Make sure the full body is visible.');

  // Light smoothing scaled with frame rate (≈ 1 frame at 30 fps).
  const sigma = clamp(fps / 30, 0.8, 3);
  const S = (i: number) => landmarkSeries(frames, i, aspect, sigma);
  const ls = S(LM.lShoulder), rs = S(LM.rShoulder), lh = S(LM.lHip), rh = S(LM.rHip);
  const lw = S(LM.lWrist), rw = S(LM.rWrist), la = S(LM.lAnkle), ra = S(LM.rAnkle);
  const nose = S(LM.nose);

  const torsoSamples: number[] = [];
  for (let i = 0; i < n; i++) {
    const sx = (ls.x[i] + rs.x[i]) / 2, sy = (ls.y[i] + rs.y[i]) / 2;
    const hx = (lh.x[i] + rh.x[i]) / 2, hy = (lh.y[i] + rh.y[i]) / 2;
    torsoSamples.push(Math.hypot(sx - hx, sy - hy));
  }
  const torsoLen = median(torsoSamples) || 0.2;

  const lwSpeed = speedOf(lw, ts, torsoLen);
  const rwSpeed = speedOf(rw, ts, torsoLen);
  let handedness: Handedness;
  if (forcedHand) handedness = forcedHand;
  else handedness = percentile(rwSpeed, 97) >= percentile(lwSpeed, 97) ? 'right' : 'left';
  const W = handedness === 'right' ? rw : lw;
  const SH = handedness === 'right' ? rs : ls;
  const FA = handedness === 'right' ? la : ra; // front (lead) ankle
  const wristSpeed = handedness === 'right' ? rwSpeed : lwSpeed;

  // --- Release: peak throwing-hand speed.
  let R = argMax(wristSpeed);
  const peakWristSpeed = wristSpeed[R];
  const prominence = peakWristSpeed / (median(wristSpeed) || 1e-6);
  if (peakWristSpeed < 2.5) notes.push('Hand speed is low — this may not be a full throw, or the arm is occluded.');

  // Throw direction from horizontal hand velocity around release.
  const wvx = derivative(W.x, ts);
  const dirVal = mean(wvx.slice(Math.max(0, R - 2), R + 1));
  const throwDir: 1 | -1 = dirVal >= 0 ? 1 : -1;

  // --- Front foot: stride peak, stride start, plant.
  const faSpeed = speedOf(FA, ts, torsoLen);
  const lookback = Math.round(1.6 * fps);
  const P = argMax(faSpeed, Math.max(0, R - lookback), Math.max(0, R - 1));
  const stridePeak = P >= 0 ? faSpeed[P] : 0;
  const footThresh = Math.max(0.15 * stridePeak, 0.35);
  let FP = -1, SS = -1;
  let strideClear = stridePeak >= 1.0;
  if (P >= 0 && strideClear) {
    for (let i = P; i <= R; i++) if (faSpeed[i] < footThresh) { FP = i; break; }
    for (let i = P; i >= 0; i--) if (faSpeed[i] < footThresh) { SS = i; break; }
  }
  if (FP < 0 || SS < 0) {
    strideClear = false;
    notes.push('No clear stride detected — stride and plant timings are estimated from typical ratios.');
    FP = Math.max(0, R - Math.round(0.14 * fps));
    SS = Math.max(0, R - Math.round(0.5 * fps));
  }

  // --- Max layback: wrist furthest back relative to shoulder, between plant and release.
  const relBack = W.x.map((wx, i) => (wx - SH.x[i]) * throwDir);
  let MER = FP < R ? argMin(relBack, FP, R - 1) : R - 1;
  if (MER < 0) MER = Math.max(0, R - 1);
  // If the minimum sits right at plant, search slightly before plant as well (arm can lag the foot).
  if (R - MER < 1) MER = Math.max(FP, R - 1);

  // --- Motion start: last calm frame before the stride.
  const energyIdx = [LM.lWrist, LM.rWrist, LM.lElbow, LM.rElbow, LM.lAnkle, LM.rAnkle, LM.lHip, LM.rHip];
  const energyParts = energyIdx.map((i) => speedOf(S(i), ts, torsoLen));
  const energy = gaussianSmooth(energyParts[0].map((_, k) => mean(energyParts.map((p) => p[k]))), sigma * 2);
  let M0 = 0;
  if (SS > 0) {
    const pre = energy.slice(0, SS + 1);
    const rest = percentile(pre, 10);
    const thr = rest + Math.max(0.25, 0.2 * (percentile(energy, 95) - rest));
    // Walk back from stride start; brief pauses (< 150 ms, e.g. the top of a drop) still count as motion.
    const minCalm = Math.max(2, Math.round(0.15 * fps));
    M0 = 0;
    let run = 0;
    for (let i = SS; i >= 0; i--) {
      if (energy[i] <= thr) {
        run++;
        if (run >= minCalm || i === 0) { M0 = i + run - 1; break; }
      } else run = 0;
    }
    if (M0 === 0 && energy[0] > thr) notes.push('Clip starts mid-motion — no settled stance was captured.');
    // If the body was calm right up to the stride, look for the throwing hand breaking earlier (ball take-away).
    if (SS - M0 < Math.max(2, Math.round(0.1 * fps))) {
      const handThr = Math.max(0.12 * peakWristSpeed, 0.4);
      const lim = Math.max(0, SS - Math.round(1.2 * fps));
      let h = -1, calm = 0;
      for (let i = SS; i >= lim; i--) {
        if (wristSpeed[i] > handThr) { h = i; calm = 0; }
        else if (h >= 0 && ++calm >= minCalm) break;
      }
      if (h >= 0 && h < SS) M0 = Math.max(0, h - 1);
      else notes.push('No distinct load before the stride — load and stride overlap in this throw.');
    }
  }

  // --- Follow-through end.
  let FE = n - 1;
  const minFollow = Math.round(0.1 * fps);
  for (let i = R + minFollow; i < n; i++) if (wristSpeed[i] < 0.2 * peakWristSpeed) { FE = i; break; }

  // Enforce ordering.
  M0 = clamp(M0, 0, n - 1);
  SS = clamp(SS, M0, n - 1);
  FP = clamp(FP, SS, n - 1);
  MER = clamp(MER, FP, Math.max(FP, R - 1));
  R = clamp(R, MER, n - 1);
  FE = clamp(FE, R, n - 1);

  const t = (i: number) => ts[i];
  const relEnd = Math.min(ts[n - 1] + dtMs, t(R) + dtMs);
  const events: ThrowEvents = {
    motionStart: t(M0), strideStart: t(SS), footPlant: t(FP), maxLayback: t(MER), release: t(R), followEnd: Math.max(t(FE), relEnd),
  };

  // --- Hip–shoulder separation and kinematic sequence from 2.5-D line angles (x–z plane).
  const angle = (a: Series, b: Series) => unwrapDeg(a.x.map((_, i) => (Math.atan2(b.z[i] - a.z[i], b.x[i] - a.x[i]) * 180) / Math.PI));
  const hipAng = angle(lh, rh), shAng = angle(ls, rs);
  let maxSeparationDeg: number | null = null;
  let hipPeak: number | null = null, shoulderPeak: number | null = null;
  const zUsable = frames.some((f) => f.lm && f.lm[LM.lShoulder] && Math.abs(f.lm[LM.lShoulder].z) > 1e-4);
  if (zUsable) {
    let best = 0;
    for (let i = SS; i <= R; i++) best = Math.max(best, Math.abs(shAng[i] - hipAng[i]));
    maxSeparationDeg = Math.min(best, 90);
    const hv = derivative(gaussianSmooth(hipAng, sigma * 1.5), ts).map(Math.abs);
    const sv = derivative(gaussianSmooth(shAng, sigma * 1.5), ts).map(Math.abs);
    const from = Math.max(0, SS), to = R;
    if (to > from) { hipPeak = t(argMax(hv, from, to)); shoulderPeak = t(argMax(sv, from, to)); }
  }

  // --- Confidence model.
  const vis = (s: Series, a: number, b: number) => mean(s.v.slice(a, b + 1)) || 0;
  const visAll = (a: number, b: number) => mean([vis(W, a, b), vis(SH, a, b), vis(FA, a, b), vis(nose, a, b)]);
  const relClarity = clamp((prominence - 1.5) / 4, 0.2, 1);
  const strideConf = strideClear ? clamp(stridePeak / 2.5, 0.35, 1) : 0.25;
  const base = clamp(detectionRate * 1.1, 0, 1);

  const bounds: Record<PhaseKey, [number, number, number]> = {
    set: [t(0), t(M0), M0 > 0 ? 0.8 : 0.3],
    load: [t(M0), t(SS), SS - M0 >= 2 ? 0.7 : 0.25],
    stride: [t(SS), t(FP), strideConf],
    rotation: [t(FP), t(MER), strideConf * 0.9],
    acceleration: [t(MER), t(R), relClarity * 0.9],
    release: [t(R), relEnd, relClarity],
    follow: [relEnd, Math.max(relEnd, t(FE)), 0.8],
  };
  const phases: Phase[] = PHASE_ORDER.map((key) => {
    const [s, e, c] = bounds[key];
    const i0 = frames.findIndex((f) => f.t >= s);
    const i1 = Math.max(i0, frames.findIndex((f) => f.t >= e));
    const conf = clamp(c * base * (0.5 + 0.5 * visAll(Math.max(0, i0), i1 >= 0 ? i1 : n - 1)), 0, 1);
    return { key, label: PHASE_META[key].label, start: s, end: e, duration: Math.max(0, e - s), confidence: Number(conf.toFixed(2)) };
  });

  void ANALYSIS_VERSION;
  return {
    handedness, throwDir, events, phases, peakWristSpeed, maxSeparationDeg,
    kinematic: { hipPeak, shoulderPeak, wristPeak: t(R) },
    torsoLen, detectionRate, notes, wristSpeed,
  };
}

/** The phase active at time t (or null outside all phases). */
export function phaseAt(phases: Phase[], t: number): Phase | null {
  for (const p of phases) if (t >= p.start && t < p.end) return p;
  const last = phases[phases.length - 1];
  if (last && t >= last.start && t <= last.end) return last;
  return null;
}
