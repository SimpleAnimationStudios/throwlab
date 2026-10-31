/**
 * Throwing-phase detection from 2-D (+ approximate depth) pose landmarks — 3-lane overlapping model (v2).
 *
 * Phases use the user's own vocabulary and live in three lanes that may overlap in time:
 *   Footwork: Base (feet set → front foot lifts), Front Stride (lift → front-foot plant)
 *   Body:     Shoulder Rotation (early coil away from target → forward turn → shoulders square),
 *             Hip Drive (hip-line rotation onset → decay, around plant)
 *   Arm:      Backstroke (hands break → turnaround), Upper 90 Position (a single moment),
 *             Elbow Path (max layback → release), Elbow Extension (max elbow bend → release)
 * Events: release = peak throwing-hand speed; front-foot plant/lift = lead-ankle speed crossings;
 * max layback = throwing wrist furthest behind the shoulder after Upper 90 (or plant).
 *
 * Nothing is invented: a phase whose signal is missing is left out of `phases` (the UI says "not detected").
 * Every threshold here is a design choice tuned on synthetic data, not taken from a published source.
 */
import {
  Analysis, Handedness, LM, Moment, MOMENT_META, PHASE_META, Phase, PhaseKey, PoseFrame, ThrowEvents,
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
  moments: Moment[];
  peakWristSpeed: number;
  maxSeparationDeg: number | null;
  kinematic: Analysis['kinematic'];
  torsoLen: number;
  detectionRate: number;
  notes: string[];
  /** Per-frame throwing-wrist speed (torso lengths / s), useful for plotting. */
  wristSpeed: number[];
}

/** Interior 2-D angle at b (degrees) for points a-b-c. */
export function jointAngle(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  const v1x = ax - bx, v1y = ay - by, v2x = cx - bx, v2y = cy - by;
  const d = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
  if (!d) return NaN;
  return (Math.acos(clamp((v1x * v2x + v1y * v2y) / d, -1, 1)) * 180) / Math.PI;
}

export interface Upper90Input {
  /** 2-D elbow angle per frame (deg). */
  elbowAngle: number[];
  /** Elbow height above the throwing shoulder, torso lengths (+ = above). */
  elbowHeight: number[];
  /** Forearm elevation above horizontal, deg (+ = wrist above elbow). */
  forearmElev: number[];
  /** Wrist position relative to throwing shoulder along the throw direction, torso lengths (− = behind). */
  wristFwd: number[];
}

/**
 * Upper 90 Position: the single frame in [from, to] that best matches "elbow ≈ 90°, elbow ≈ shoulder height,
 * forearm up, ball behind the head". Returns null when no frame passes the gates (never guesses).
 */
export function findUpper90(x: Upper90Input, from: number, to: number): { i: number; cost: number } | null {
  let best = -1, bestCost = Infinity;
  const costs: [number, number][] = [];
  for (let i = Math.max(0, from); i <= Math.min(x.elbowAngle.length - 1, to); i++) {
    const ang = x.elbowAngle[i], eh = x.elbowHeight[i], fe = x.forearmElev[i], wf = x.wristFwd[i];
    if (![ang, eh, fe, wf].every(Number.isFinite)) continue;
    if (Math.abs(ang - 90) > 22 || Math.abs(eh) > 0.3 || fe < 50 || wf > 0.1) continue;
    const cost = Math.abs(ang - 90) / 15 + Math.abs(eh) / 0.2 + Math.max(0, 90 - fe) / 30;
    costs.push([i, cost]);
    if (cost < bestCost) { bestCost = cost; best = i; }
  }
  if (best < 0) return null;
  // The moment the arm *reaches* the position: earliest frame whose match is close to the best one.
  const first = costs.find(([, c]) => c <= bestCost + 0.35)!;
  return { i: first[0], cost: first[1] };
}

/**
 * Onset/offset of a rotation burst in a signed angular-velocity series (positive = toward the target).
 * Peak in [from, to]; onset/offset are where velocity falls below `frac` of the peak.
 */
export function rotationWindow(vel: number[], from: number, to: number, frac = 0.15): { start: number; peak: number; end: number; peakVel: number } | null {
  const p = argMax(vel, from, to);
  if (p < 0 || !(vel[p] > 0)) return null;
  const thr = vel[p] * frac;
  let s = p, e = p;
  while (s > 0 && vel[s - 1] > thr) s--;
  while (e < vel.length - 1 && vel[e + 1] > thr) e++;
  return { start: s, peak: p, end: e, peakVel: vel[p] };
}

export function detectPhases(frames: PoseFrame[], meta: VideoMeta, forcedHand?: Handedness): PhaseDetection {
  const n = frames.length;
  if (n < 8) throw new Error('Not enough frames to analyze (need at least 8).');
  const notes: string[] = [];
  const aspect = meta.width / meta.height;
  const ts = frames.map((f) => f.t);
  const dtMs = median(ts.slice(1).map((t, i) => t - ts[i])) || 1000 / meta.fps;
  const fps = 1000 / dtMs;
  const F = (sec: number) => Math.max(1, Math.round(sec * fps));
  const detected = frames.filter((f) => f.lm).length;
  const detectionRate = detected / n;
  if (detectionRate < 0.5) notes.push(`Pose was found in only ${(detectionRate * 100).toFixed(0)}% of frames — results are unreliable.`);
  if (detected < 4) throw new Error('No athlete was detected in the video. Make sure the full body is visible.');

  // Light smoothing scaled with frame rate (≈ 1 frame at 30 fps).
  const sigma = clamp(fps / 30, 0.8, 3);
  const S = (i: number) => landmarkSeries(frames, i, aspect, sigma);
  const ls = S(LM.lShoulder), rs = S(LM.rShoulder), lh = S(LM.lHip), rh = S(LM.rHip);
  const lw = S(LM.lWrist), rw = S(LM.rWrist), la = S(LM.lAnkle), ra = S(LM.rAnkle);
  const le = S(LM.lElbow), re = S(LM.rElbow);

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
  const right = handedness === 'right';
  const W = right ? rw : lw;
  const EL = right ? re : le;
  const SH = right ? rs : ls;
  const FA = right ? la : ra; // front (lead) ankle
  const BA = right ? ra : la; // back ankle
  const wristSpeed = right ? rwSpeed : lwSpeed;

  // --- Release: peak throwing-hand speed RELATIVE TO THE BODY (hip midpoint), so stepping up into the throw,
  // drifting in the pocket or a camera pan cannot shift the peak.
  const hipMid: Series = { x: lh.x.map((x, i) => (x + rh.x[i]) / 2), y: lh.y.map((y, i) => (y + rh.y[i]) / 2), z: lh.z.map((z, i) => (z + rh.z[i]) / 2), v: lh.v.map((v, i) => Math.min(v, rh.v[i])) };
  const relW: Series = { x: W.x.map((x, i) => x - (Number.isFinite(hipMid.x[i]) ? hipMid.x[i] : 0)), y: W.y.map((y, i) => y - (Number.isFinite(hipMid.y[i]) ? hipMid.y[i] : 0)), z: W.z, v: W.v };
  const relSpeed = speedOf(relW, ts, torsoLen);
  let R = argMax(relSpeed.map((v, i) => (Number.isFinite(v) ? v : wristSpeed[i])));
  const peakWristSpeed = wristSpeed[R];
  const prominence = peakWristSpeed / (median(wristSpeed) || 1e-6);
  if (peakWristSpeed < 2.5) notes.push('Hand speed is low — this may not be a full throw, or the arm is occluded.');

  // Throw direction from horizontal hand velocity around release.
  const wvx = derivative(W.x, ts);
  const dirVal = mean(wvx.slice(Math.max(0, R - 2), R + 1));
  const throwDir: 1 | -1 = dirVal >= 0 ? 1 : -1;

  // --- Front foot: stride peak, front-foot lift, plant.
  const faSpeed = speedOf(FA, ts, torsoLen);
  const baSpeed = speedOf(BA, ts, torsoLen);
  const P = argMax(faSpeed, Math.max(0, R - F(1.6)), Math.max(0, R - 1));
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
    notes.push('No clear front stride detected — Base and Front Stride are shown as not detected.');
  }
  // Internal search anchors only (never reported as detected values).
  const FPi = FP >= 0 ? FP : Math.max(0, R - F(0.14));
  const SSi = SS >= 0 ? SS : Math.max(0, R - F(0.5));

  // --- Arm geometry series (aspect-corrected, y down).
  const elbowAngle = W.x.map((_, i) => jointAngle(SH.x[i], SH.y[i], EL.x[i], EL.y[i], W.x[i], W.y[i]));
  const elbowHeight = EL.y.map((ey, i) => (SH.y[i] - ey) / torsoLen);
  const forearmElev = W.x.map((wx, i) => (Math.atan2(EL.y[i] - W.y[i], Math.abs(wx - EL.x[i])) * 180) / Math.PI);
  const wristFwd = W.x.map((wx, i) => ((wx - SH.x[i]) * throwDir) / torsoLen);

  // --- Hands break: the two wrists separate (both hands on the ball → apart), last time before release.
  const wristDist = lw.x.map((x, i) => Math.hypot(x - rw.x[i], lw.y[i] - rw.y[i]) / torsoLen);
  let HB: number | null = null;
  let hbConf = 0;
  {
    const lim = Math.max(0, R - F(2.5));
    // "Together" = within 0.12 torso of the closest the hands get (both on the ball), and never more than 0.35 torso.
    let minD = Infinity;
    for (let i = lim; i < R; i++) if (Number.isFinite(wristDist[i])) minD = Math.min(minD, wristDist[i]);
    const closeThr = Math.min(0.35, minD + 0.12);
    let lastClose = -1;
    for (let i = Math.max(lim, 0); i < R - F(0.08); i++) if (wristDist[i] < closeThr) lastClose = i;
    if (lastClose >= 0) { HB = Math.min(lastClose + 1, R - 1); hbConf = 0.75; }
    else {
      // Fallback: throwing-hand speed onset before the stride (ball moves before the hands are seen together).
      const handThr = Math.max(0.12 * peakWristSpeed, 0.4);
      const minCalm = Math.max(2, F(0.15));
      let h = -1, calm = 0;
      for (let i = Math.min(SSi, R - 1); i >= lim; i--) {
        if (wristSpeed[i] > handThr) { h = i; calm = 0; }
        else if (h >= 0 && ++calm >= minCalm) break;
      }
      if (h >= 0) { HB = h; hbConf = 0.45; notes.push('Hands were not seen together on the ball — hands break estimated from throwing-hand motion.'); }
    }
  }

  // --- Acceleration onset (wrist speed climbs toward release) bounds the "loaded" search.
  let ACC = R;
  while (ACC > 0 && wristSpeed[ACC - 1] > 0.4 * peakWristSpeed) ACC--;

  // --- Backstroke end (turnaround): forearm flattest (pointing back) while the wrist is behind the shoulder.
  let BE: number | null = null;
  if (HB != null) {
    let best = -1, bv = Infinity;
    for (let i = HB + 1; i <= ACC; i++) {
      if (wristFwd[i] < 0 && forearmElev[i] < bv) { bv = forearmElev[i]; best = i; }
    }
    if (best > HB && bv < 40) BE = best;
  }

  // --- Upper 90 Position (moment).
  const u90From = BE ?? HB ?? Math.max(0, SSi);
  const u90 = findUpper90({ elbowAngle, elbowHeight, forearmElev, wristFwd }, u90From, ACC);
  const U90 = u90 ? u90.i : null;

  // --- Max layback: wrist furthest back relative to shoulder, after Upper 90 (or plant) and before release.
  const merFrom = U90 != null ? Math.max(U90, Math.min(FPi, R - 1)) : FPi;
  let MER = merFrom < R ? argMin(wristFwd, merFrom, R - 1) : R - 1;
  if (MER < 0) MER = Math.max(0, R - 1);
  if (R - MER < 1) MER = Math.max(0, R - 1);
  if (U90 != null && U90 > MER) MER = U90;

  // --- Max elbow bend (start of Elbow Extension).
  const flexFrom = U90 ?? BE ?? FPi;
  let FLEX: number | null = flexFrom < R ? argMin(elbowAngle, flexFrom, R - 1) : null;
  if (FLEX != null && (FLEX < 0 || !(elbowAngle[R] - elbowAngle[FLEX] >= 20))) {
    FLEX = null;
    notes.push('Elbow did not visibly straighten before release in 2-D — Elbow Extension not detected.');
  }

  // --- Motion start (internal: ball-path window and library summary).
  const energyIdx = [LM.lWrist, LM.rWrist, LM.lElbow, LM.rElbow, LM.lAnkle, LM.rAnkle, LM.lHip, LM.rHip];
  const energyParts = energyIdx.map((i) => speedOf(S(i), ts, torsoLen));
  const energy = gaussianSmooth(energyParts[0].map((_, k) => mean(energyParts.map((p) => p[k]))), sigma * 2);
  let M0 = 0;
  if (SSi > 0) {
    const pre = energy.slice(0, SSi + 1);
    const rest = percentile(pre, 10);
    const thr = rest + Math.max(0.25, 0.2 * (percentile(energy, 95) - rest));
    const minCalm = Math.max(2, F(0.15));
    let run = 0;
    for (let i = SSi; i >= 0; i--) {
      if (energy[i] <= thr) {
        run++;
        if (run >= minCalm || i === 0) { M0 = i + run - 1; break; }
      } else run = 0;
    }
    if (M0 === 0 && energy[0] > thr) notes.push('Clip starts mid-motion — no settled stance was captured.');
  }
  if (HB != null && HB < M0) M0 = Math.max(0, HB - 1);

  // --- Base start: walk back from front-foot lift while both feet are still.
  let BS: number | null = null;
  let baseClipped = false;
  if (strideClear) {
    let i = SS;
    const still = Math.max(footThresh, 0.35);
    while (i > 0 && Math.max(faSpeed[i - 1], baSpeed[i - 1]) < still) i--;
    BS = i;
    baseClipped = i === 0;
    if (SS - BS < 1) BS = null;
  }

  // --- Follow-through end.
  let FE = n - 1;
  for (let i = R + F(0.1); i < n; i++) if (wristSpeed[i] < 0.2 * peakWristSpeed) { FE = i; break; }
  FE = clamp(FE, R, n - 1);

  const t = (i: number) => ts[i];
  const tn = (i: number | null) => (i == null ? null : ts[i]);

  // --- Hip Drive / Shoulder Rotation from 2.5-D line angles (x–z plane).
  const angle = (a: Series, b: Series) => unwrapDeg(a.x.map((_, i) => (Math.atan2(b.z[i] - a.z[i], b.x[i] - a.x[i]) * 180) / Math.PI));
  const hipAng = angle(lh, rh), shAng = angle(ls, rs);
  let maxSeparationDeg: number | null = null;
  let hipPeak: number | null = null, shoulderPeak: number | null = null;
  let hipWin: ReturnType<typeof rotationWindow> = null, shWin: ReturnType<typeof rotationWindow> = null;
  let coilStart: number | null = null;
  const zUsable = frames.some((f) => f.lm && f.lm[LM.lShoulder] && Math.abs(f.lm[LM.lShoulder].z) > 1e-4);
  if (zUsable) {
    let best = 0;
    for (let i = SSi; i <= R; i++) best = Math.max(best, Math.abs(shAng[i] - hipAng[i]));
    maxSeparationDeg = Math.min(best, 90);
    const hipS = gaussianSmooth(hipAng, sigma * 1.5), shS = gaussianSmooth(shAng, sigma * 1.5);
    const end = Math.min(n - 1, R + F(0.1));
    const hipSign = Math.sign(hipS[end] - hipS[SSi]) || 1;
    const shSign = Math.sign(shS[end] - shS[FPi]) || 1;
    const hv = derivative(hipS, ts).map((v) => v * hipSign);
    const sv = derivative(shS, ts).map((v) => v * shSign);
    const hipTotal = Math.abs(hipS[end] - hipS[SSi]);
    const shTotal = Math.abs(shS[end] - shS[FPi]);
    if (hipTotal >= 15) hipWin = rotationWindow(hv, Math.max(0, SSi - F(0.1)), R);
    if (shTotal >= 15) shWin = rotationWindow(sv, Math.max(0, FPi - F(0.2)), end);
    if (hipWin) hipPeak = t(hipWin.peak);
    if (shWin) {
      shoulderPeak = t(shWin.peak);
      // Early coil: shoulders turn away from the target after the hands break, before the forward turn.
      const cFrom = Math.max(0, (HB ?? SSi) - F(0.15));
      const cTo = shWin.start;
      if (cTo > cFrom) {
        const mi = argMin(sv, cFrom, cTo);
        const coilAmt = shSign * (shS[cFrom] - shS[cTo]);
        if (mi >= 0 && sv[mi] < -Math.max(8, 0.03 * shWin.peakVel) && coilAmt >= 5) {
          let s = mi;
          const thr = sv[mi] * 0.15;
          while (s > cFrom && sv[s - 1] < thr) s--;
          coilStart = s;
        }
      }
    }
  } else {
    notes.push('No depth estimate in the landmarks — Hip Drive and Shoulder Rotation cannot be measured.');
  }

  const events: ThrowEvents = {
    motionStart: t(M0),
    baseStart: tn(BS),
    handsBreak: tn(HB),
    strideStart: strideClear ? t(SS) : null,
    footPlant: strideClear ? t(FP) : null,
    backstrokeEnd: tn(BE ?? (HB != null && U90 != null && U90 > HB ? U90 : null)),
    maxLayback: t(MER),
    maxElbowFlex: tn(FLEX),
    release: t(R),
    followEnd: Math.max(t(FE), Math.min(ts[n - 1] + dtMs, t(R) + dtMs)),
  };

  // --- Confidence model.
  const vis = (s: Series, a: number, b: number) => mean(s.v.slice(a, b + 1)) || 0;
  const relClarity = clamp((prominence - 1.5) / 4, 0.2, 1);
  const strideConf = strideClear ? clamp(stridePeak / 2.5, 0.35, 1) : 0;
  const quality = clamp(detectionRate * 1.1, 0, 1);
  const idxOf = (ms: number) => Math.max(0, frames.findIndex((f) => f.t >= ms));
  const conf = (c: number, s: number, e: number, parts: Series[]) => {
    const i0 = idxOf(s), i1 = Math.max(i0, idxOf(e));
    const v = mean(parts.map((p) => vis(p, i0, i1)));
    return Number(clamp(c * quality * (0.5 + 0.5 * v), 0, 1).toFixed(2));
  };
  const phases: Phase[] = [];
  const add = (key: PhaseKey, s: number | null, e: number | null, c: number, parts: Series[], approx = false, note?: string) => {
    if (s == null || e == null || !(e > s)) return;
    const cc = conf(c, s, e, parts);
    phases.push({ key, label: PHASE_META[key].label, lane: PHASE_META[key].lane, start: s, end: e, duration: e - s, confidence: cc, approx: approx || cc < 0.45, ...(note ? { note } : {}) });
  };

  if (strideClear) {
    add('base', tn(BS), t(SS), baseClipped ? 0.55 : 0.8, [FA, BA], baseClipped,
      baseClipped ? 'Feet were already set when the clip starts — Base begins before the clip.' : undefined);
    add('frontStride', t(SS), t(FP), strideConf, [FA]);
  }
  if (shWin) {
    const s0 = coilStart ?? shWin.start;
    add('shoulderRotation', t(s0), t(shWin.end), 0.5, [SH, ls, rs], true,
      coilStart != null ? 'Includes the early coil (shoulders turning away from the target).' : 'No early coil was seen — phase starts at the forward turn.');
  }
  if (hipWin) add('hipDrive', t(hipWin.start), t(hipWin.end), 0.45, [lh, rh], true);
  const btEnd = events.backstrokeEnd;
  if (HB != null && btEnd != null) {
    add('backstroke', t(HB), btEnd, BE != null ? hbConf * 0.9 : 0.3, [W, EL], BE == null,
      BE == null ? 'No distinct takeback turnaround — the ball appears to go straight up to 90.' : undefined);
  } else if (HB == null) notes.push('Hands break not found — Backstroke not detected.');
  add('elbowPath', t(MER), t(R), relClarity * 0.75, [W, EL, SH]);
  if (FLEX != null) add('elbowExtension', t(FLEX), t(R), relClarity * 0.65, [W, EL, SH]);
  phases.sort((a, b) => PHASE_ORDER_INDEX[a.key] - PHASE_ORDER_INDEX[b.key]);

  const moments: Moment[] = [];
  if (U90 != null && u90) {
    const c = conf(clamp(0.55 - u90.cost * 0.08, 0.2, 0.55), t(U90), t(U90), [W, EL, SH]);
    moments.push({
      key: 'upper90', label: MOMENT_META.upper90.label, lane: 'arm', t: t(U90), confidence: c, approx: true,
      elbowAngleDeg: Number(elbowAngle[U90].toFixed(1)), elbowHeight: Number(elbowHeight[U90].toFixed(2)),
    });
  } else notes.push('Upper 90 Position not detected (no frame with the elbow near 90° at shoulder height and the forearm up).');

  return {
    handedness, throwDir, events, phases, moments, peakWristSpeed, maxSeparationDeg,
    kinematic: { hipPeak, shoulderPeak, wristPeak: t(R) },
    torsoLen, detectionRate, notes, wristSpeed,
  };
}

const PHASE_ORDER_INDEX: Record<PhaseKey, number> = {
  base: 0, frontStride: 1, shoulderRotation: 2, hipDrive: 3, backstroke: 4, elbowPath: 5, elbowExtension: 6,
};

/** All phases active at time t (several can be active at once — the lanes overlap). */
export function activePhases(phases: Phase[], t: number): Phase[] {
  return phases.filter((p) => t >= p.start && t < p.end);
}

/** Overlap (ms) between two phases; 0 if they don't overlap or either is missing. */
export function overlapMs(a: Pick<Phase, 'start' | 'end'> | null | undefined, b: Pick<Phase, 'start' | 'end'> | null | undefined): number {
  if (!a || !b) return 0;
  return Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));
}

/** Pack phases of one lane into rows so that phases in the same row never overlap (greedy, stable). */
export function packRows<T extends { start: number; end: number }>(items: T[], preferred?: (x: T) => number): T[][] {
  const rows: T[][] = [];
  const sorted = items.slice().sort((a, b) => a.start - b.start);
  for (const it of sorted) {
    const pref = preferred ? preferred(it) : 0;
    const fits = (r: T[] | undefined) => !r || r.every((o) => it.start >= o.end || it.end <= o.start);
    let k = pref;
    while (!fits(rows[k])) k++;
    (rows[k] ??= []).push(it);
  }
  for (let i = 0; i < rows.length; i++) rows[i] ??= [];
  return rows;
}
