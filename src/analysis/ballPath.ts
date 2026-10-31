/**
 * Ball path (v4: "ball in hands → release"; v3 started at hands break).
 *
 * v4 change: by default the path STARTS when the ball is first reliably held in the hands (two-hand carry at the
 * chest) or at the start of the whole-body motion phase, whichever is earlier — so the set position, the drop /
 * stepping up in the pocket and the load are included (motion-compensated). Hands break is a marker on the path.
 * The paragraph below describes v3 for history; the END rule is unchanged.
 *
 * Definition used everywhere in the app (see ARCHITECTURE.md → "Ball path"):
 *   • The ball path STARTS at Hands Break (fallbacks: Backstroke start, then release − 700 ms).
 *     Everything earlier — the drop, hitch, stepping up in the pocket, the ball carried at the chest — is NOT
 *     part of the path, so pre-throw body movement can no longer pollute it.
 *   • The ball path ENDS EXACTLY AT RELEASE (an interpolated end point is placed at the release instant).
 *     No post-release flight points are part of the path. Post-release points (if any were tracked or tapped)
 *     are kept separately in `ballFlight` and only drawn when the user turns on "Show post-release flight".
 *   • Inside the window the ball is in the hand. Its position comes from (in priority order): manual taps,
 *     pixel-refined detections near the hand (needs a ball colour learnt from a tap), then the hand-landmark
 *     estimate. Hand estimates are smoothed in a BODY-RELATIVE frame (offset from the hip midpoint), so whole-body
 *     translation (stepping up into the throw, camera pan) does not create false motion or lag.
 *
 * Release = reconciled between the peak (body-relative) throwing-hand speed and the ball–hand separation measured
 * in the pixels (see `reconcileRelease`). A manual "Mark release" always wins.
 */
import { handBallPoint, Pt, RGBAFrame, sampleColor } from './ballTrack';
import { clamp, median } from './signal';
import { BallPoint, Handedness, LM, Landmark, PoseFrame } from './types';

export type ReleaseSource = 'wrist-speed' | 'ball-separation' | 'manual';

export interface ReleaseInfo {
  /** Release instant actually used (ms). */
  t: number;
  source: ReleaseSource;
  /** 0..1 */
  confidence: number;
  /** Release from peak body-relative throwing-hand speed (the pose detector's estimate). */
  wristT: number;
  /** Release from ball–hand separation in the pixels; null when not measured. */
  separationT: number | null;
  separationConf: number;
}

/** Hip midpoint (fallback shoulder midpoint) — the body anchor used for motion compensation. */
export function bodyAnchor(lm: Landmark[] | null): Pt | null {
  if (!lm) return null;
  const a = lm[LM.lHip], b = lm[LM.rHip];
  if (a && b && a.v > 0.3 && b.v > 0.3) return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const c = lm[LM.lShoulder], d = lm[LM.rShoulder];
  if (c && d && c.v > 0.3 && d.v > 0.3) return { x: (c.x + d.x) / 2, y: (c.y + d.y) / 2 };
  return null;
}

/** Hands-break time used as a marker on the path (fallbacks: Backstroke start, then release − 700 ms). */
export function handsBreakTime(ev: { handsBreak: number | null; release: number; motionStart: number }, backstrokeStart?: number | null): number {
  const s = ev.handsBreak ?? backstrokeStart ?? Math.max(ev.motionStart, ev.release - 700);
  return Math.min(s, ev.release);
}
/** @deprecated v3 definition (path starts at hands break). Kept for the "Hands break" start mode. */
export const pathStartTime = handsBreakTime;

/** Pre-throw window used when no two-hand hold is detected (ms before hands break). */
export const PRE_THROW_MS = 1500;

export type PathStartMode = 'ballInHands' | 'handsBreak';
export type PathStartSource = 'ball-in-hands' | 'motion-start' | 'first-pose' | 'hands-break' | 'pre-throw' | 'manual';
export interface PathStartInfo { t: number; source: PathStartSource; handsBreakT: number; holdT: number | null }

/**
 * Two-hand ball hold (QB "ball carriage"): ball at chest height near the throwing-side pec, both hands on it,
 * from the set/ready position through the drop / step-up until the hands break. Detected when both wrists are
 * visible, within ~0.6 torso of each other and between upper chest and belt height. Returns the ball estimate
 * (between the throwing-hand ball point and the lead wrist) or null.
 * `aspect` = video width / height (landmarks are normalized per axis).
 */
export function twoHandHold(lm: Landmark[] | null, hand: Handedness, torsoLen: number, aspect: number): (Pt & { conf: number }) | null {
  if (!lm || !(torsoLen > 0)) return null;
  const tw = lm[hand === 'right' ? LM.rWrist : LM.lWrist], gw = lm[hand === 'right' ? LM.lWrist : LM.rWrist];
  if (!tw || !gw || tw.v < 0.3 || gw.v < 0.3) return null;
  const sh = [lm[LM.lShoulder], lm[LM.rShoulder]], hp = [lm[LM.lHip], lm[LM.rHip]];
  if (sh.some((l) => !l || l.v < 0.3)) return null;
  const shY = (sh[0].y + sh[1].y) / 2;
  const hipY = hp.every((l) => l && l.v > 0.3) ? (hp[0].y + hp[1].y) / 2 : shY + torsoLen;
  const d = Math.hypot((tw.x - gw.x) * aspect, tw.y - gw.y);
  if (d > 0.6 * torsoLen) return null;
  const my = (tw.y + gw.y) / 2;
  if (my < shY - 0.3 * torsoLen || my > hipY + 0.1 * torsoLen) return null;
  const tb = handBallPoint(lm, hand);
  const tx = tb ? tb.x : tw.x, ty = tb ? tb.y : tw.y;
  const conf = Math.min(tw.v, gw.v) * 0.8 * (1 - 0.4 * (d / (0.6 * torsoLen)));
  return { x: (tx + gw.x) / 2, y: (ty + gw.y) / 2, conf };
}

/** Ball estimate between the throwing-hand ball point and the lead wrist (no hold test). */
function twoHandMid(lm: Landmark[] | null, hand: Handedness): (Pt & { conf: number }) | null {
  if (!lm) return null;
  const gw = lm[hand === 'right' ? LM.lWrist : LM.rWrist];
  const tb = handBallPoint(lm, hand);
  if (!tb || !gw || gw.v < 0.3) return null;
  return { x: (tb.x + gw.x) / 2, y: (tb.y + gw.y) / 2, conf: Math.min(tb.conf, gw.v) * 0.8 };
}

/**
 * Earliest time of the continuous two-hand hold that leads into `beforeT` (hands break). Short gaps
 * (≤ `maxGap` frames of missed landmarks) are bridged; returns null when the ball is not seen held near beforeT.
 */
export function ballHoldStart(frames: PoseFrame[], hand: Handedness, torsoLen: number, aspect: number, beforeT: number, maxGap = 4): number | null {
  let i = frames.length - 1;
  while (i >= 0 && frames[i].t > beforeT + 0.5) i--;
  let earliest: number | null = null, gap = 0;
  for (; i >= 0; i--) {
    const held = twoHandHold(frames[i].lm, hand, torsoLen, aspect);
    if (held) { earliest = frames[i].t; gap = 0; continue; }
    if (earliest == null) { if (beforeT - frames[i].t > 400) break; continue; } // must be held within 400 ms of hands break
    if (++gap > maxGap) break;
  }
  return earliest;
}

/**
 * Start of the ball path (v4). Default "Ball in hands": the earliest reliable of (a) the start of the continuous
 * two-hand hold leading into hands break and (b) the start of the whole-body motion phase — clamped to the first
 * frame with a pose and never after hands break. So the path covers the set position, the drop / step-up and the
 * load. "Hands break" mode reproduces the v3 definition. A manual "Mark path start" always wins.
 */
export function pathStartInfo(
  frames: PoseFrame[],
  ev: { handsBreak: number | null; release: number; motionStart: number },
  o: { hand: Handedness; torsoLen: number; aspect: number; backstrokeStart?: number | null; mode?: PathStartMode; override?: number | null },
): PathStartInfo {
  const hb = handsBreakTime(ev, o.backstrokeStart);
  const firstPose = frames.find((f) => f.lm)?.t ?? 0;
  if (o.override != null && Number.isFinite(o.override)) return { t: clamp(o.override, firstPose, ev.release), source: 'manual', handsBreakT: hb, holdT: null };
  if (o.mode === 'handsBreak') return { t: hb, source: 'hands-break', handsBreakT: hb, holdT: null };
  const holdT = ballHoldStart(frames, o.hand, o.torsoLen, o.aspect, hb);
  const cands: { t: number; s: PathStartSource }[] = [];
  if (holdT != null) cands.push({ t: holdT, s: 'ball-in-hands' });
  if (Number.isFinite(ev.motionStart) && ev.motionStart <= hb) cands.push({ t: ev.motionStart, s: 'motion-start' });
  // No two-hand carry seen (e.g. one-handed carry, hands hidden): still include the pre-throw carry — up to
  // PRE_THROW_MS before hands break, in-hand estimate from the throwing hand.
  if (holdT == null) cands.push({ t: hb - PRE_THROW_MS, s: 'pre-throw' });
  if (!cands.length) return { t: hb, source: 'hands-break', handsBreakT: hb, holdT };
  const best = cands.reduce((a, b) => (b.t < a.t ? b : a));
  if (best.t <= firstPose) return { t: firstPose, source: best.s === 'ball-in-hands' || best.s === 'pre-throw' ? best.s : 'first-pose', handsBreakT: hb, holdT };
  return { t: Math.min(best.t, hb), source: best.s, handsBreakT: hb, holdT };
}

function smooth3(v: number[]): number[] {
  return v.map((x, i) => (i === 0 || i === v.length - 1 ? x : 0.25 * v[i - 1] + 0.5 * x + 0.25 * v[i + 1]));
}

/**
 * In-hand ball estimate from the hand landmarks over [fromT, toT], motion-compensated:
 * the ball offset from the body anchor is smoothed (removes landmark jitter), the anchor track is smoothed
 * separately, and the two are added back — so a QB stepping forward does not smear the path.
 */
export function handPathCompensated(frames: PoseFrame[], hand: Handedness, fromT: number, toT: number, hold?: { torsoLen: number; aspect: number; untilT: number }): BallPoint[] {
  // v5: the two-hand ("ball between the hands") and one-hand estimates sit ~0.2–0.4 torso apart. Choosing between
  // them frame by frame (whenever the hold test flickers) made the path jump back and forth. Now both are computed
  // on every frame and blended with a weight that is median-filtered and eased over ~7 frames, so the hand-off from
  // carry to throwing hand is one smooth transition.
  const rows: { t: number; one: (Pt & { conf: number }) | null; two: (Pt & { conf: number }) | null; held: number; a: Pt | null }[] = [];
  for (const f of frames) {
    if (f.t < fromT - 0.5 || f.t > toT + 0.5) continue;
    const one = handBallPoint(f.lm, hand);
    const two = hold && f.t <= hold.untilT + 0.5 ? twoHandMid(f.lm, hand) : null;
    const held = hold && f.t <= hold.untilT + 0.5 && twoHandHold(f.lm, hand, hold.torsoLen, hold.aspect) ? 1 : 0;
    if (one || two) rows.push({ t: f.t, one, two, held, a: bodyAnchor(f.lm) });
  }
  const hm = rows.map((_, i) => median(rows.slice(Math.max(0, i - 3), i + 4).map((r) => r.held)));
  const w = hm.map((_, i) => { const s = hm.slice(Math.max(0, i - 3), i + 4); return s.reduce((x, y) => x + y, 0) / s.length; });
  const raw: { t: number; p: Pt; a: Pt | null; conf: number }[] = [];
  rows.forEach((r, i) => {
    let p: Pt & { conf: number };
    if (r.one && r.two) { const k = w[i]; p = { x: r.one.x + (r.two.x - r.one.x) * k, y: r.one.y + (r.two.y - r.one.y) * k, conf: r.one.conf + (r.two.conf - r.one.conf) * k }; }
    else p = (r.one ?? r.two)!;
    raw.push({ t: r.t, p, a: r.a, conf: p.conf });
  });
  if (raw.length < 3 || raw.some((r) => !r.a)) {
    return raw.map((r) => ({ t: r.t, x: r.p.x, y: r.p.y, conf: Number(r.conf.toFixed(2)), source: 'hand' as const }));
  }
  const ax = smooth3(smooth3(raw.map((r) => r.a!.x))), ay = smooth3(smooth3(raw.map((r) => r.a!.y)));
  const ox = smooth3(raw.map((r) => r.p.x - r.a!.x)), oy = smooth3(raw.map((r) => r.p.y - r.a!.y));
  return raw.map((r, i) => ({ t: r.t, x: ax[i] + ox[i], y: ay[i] + oy[i], conf: Number(r.conf.toFixed(2)), source: 'hand' as const }));
}

// ------------------------------------------------------------------ pixel side (browser frames or synthetic)

interface CBlob { cx: number; cy: number; area: number }

/** Connected components of pixels within `tol` (RGB distance) of `color`, inside a disc. */
export function colorBlobs(f: RGBAFrame, cx: number, cy: number, radius: number, color: [number, number, number], tol = 60): CBlob[] {
  const W = f.width, H = f.height, d = f.data;
  const x0 = Math.max(0, Math.floor(cx - radius)), x1 = Math.min(W - 1, Math.ceil(cx + radius));
  const y0 = Math.max(0, Math.floor(cy - radius)), y1 = Math.min(H - 1, Math.ceil(cy + radius));
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  if (bw <= 0 || bh <= 0) return [];
  const mask = new Uint8Array(bw * bh);
  const r2 = radius * radius, t2 = tol * tol;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if ((x - cx) ** 2 + (y - cy) ** 2 > r2) continue;
    const j = (y * W + x) * 4;
    const dr = d[j] - color[0], dg = d[j + 1] - color[1], db = d[j + 2] - color[2];
    if (dr * dr + dg * dg + db * db <= t2) mask[(y - y0) * bw + (x - x0)] = 1;
  }
  const out: CBlob[] = [];
  const stack: number[] = [];
  for (let i0 = 0; i0 < mask.length; i0++) {
    if (mask[i0] !== 1) continue;
    let area = 0, sx = 0, sy = 0;
    stack.length = 0; stack.push(i0); mask[i0] = 2;
    while (stack.length) {
      const i = stack.pop()!;
      const px = i % bw, py = (i - px) / bw;
      area++; sx += px; sy += py;
      if (px > 0 && mask[i - 1] === 1) { mask[i - 1] = 2; stack.push(i - 1); }
      if (px < bw - 1 && mask[i + 1] === 1) { mask[i + 1] = 2; stack.push(i + 1); }
      if (py > 0 && mask[i - bw] === 1) { mask[i - bw] = 2; stack.push(i - bw); }
      if (py < bh - 1 && mask[i + bw] === 1) { mask[i + bw] = 2; stack.push(i + bw); }
    }
    out.push({ cx: x0 + sx / area, cy: y0 + sy / area, area });
  }
  return out;
}

export interface ThrowTrackOptions {
  hand: Handedness;
  /** Torso length in normalized image-height units (Analysis.torsoLen). */
  torsoLen: number;
  /** Index (into rgb/pose) of the wrist-speed release estimate. */
  wristReleaseIndex: number;
  /** Index where the ball path starts (hands break). */
  startIndex: number;
  /** Ball colour learnt from a user tap. Without it, pixel refinement and separation are skipped (honest fallback). */
  colorRef?: [number, number, number];
  colorTol?: number;
}

export interface ThrowTrackResult {
  /** Pixel-refined in-hand detections (source 'auto'), only where the ball was actually found near the hand. */
  inHand: BallPoint[];
  /** Post-release detections (source 'auto') — stored, never part of the default path. */
  flight: BallPoint[];
  separation: { t: number; conf: number } | null;
  /** Per-frame ball−hand distance in torso lengths (NaN = not found), for diagnostics/tests. */
  sepDist: number[];
}

/**
 * Hand-anchored ball tracker for the throwing motion.
 * `rgb[i]` and `pose[i]` must be the same video frame. The search for the ball is a disc around the
 * hand-landmark ball estimate (so it moves with the athlete: stepping up, drifting, camera pan are all absorbed),
 * candidate blobs are colour-matched and size-gated, and the ball−hand offset is gated by a constant-velocity
 * prediction so a single wrong blob cannot pull the path away. Blobs far from the hand are never considered
 * before release. After the wrist-speed release, the search widens and follows the ball's own constant-velocity
 * prediction to measure when it separates from the hand.
 */
export function trackThrowBall(rgb: RGBAFrame[], pose: PoseFrame[], o: ThrowTrackOptions): ThrowTrackResult {
  const res: ThrowTrackResult = { inHand: [], flight: [], separation: null, sepDist: rgb.map(() => NaN) };
  if (!o.colorRef || !rgb.length) return res;
  const W = rgb[0].width, H = rgb[0].height;
  const T = o.torsoLen * H; // torso length in px
  const ballR = 0.11 * T; // expected football half-size in px (side view, ~0.2 torso long)
  const minA = Math.max(3, Math.PI * ballR * ballR * 0.12), maxA = Math.PI * ballR * ballR * 3.5;
  const tol = o.colorTol ?? 50;
  const handPx = (i: number) => { const h = handBallPoint(pose[i]?.lm ?? null, o.hand); return h ? { x: h.x * W, y: h.y * H } : null; };

  // --- Phase 1: in hand (start .. wrist release + a few frames), offset-from-hand state with CV gating.
  let off: Pt | null = null, offV: Pt = { x: 0, y: 0 };
  let last: Pt | null = null, lastV: Pt = { x: 0, y: 0 };
  const lastIdx = Math.min(rgb.length - 1, o.wristReleaseIndex + Math.max(8, Math.round(rgb.length * 0.15)));
  const dists: number[] = [];
  for (let i = Math.max(0, o.startIndex); i <= lastIdx; i++) {
    const h = handPx(i);
    const afterRel = i > o.wristReleaseIndex;
    // Before release: search near the hand only. After: near the ball's own CV prediction (it may leave the hand).
    let center: Pt | null = h;
    let radius = 0.45 * T;
    if (afterRel && last) { center = { x: last.x + lastV.x, y: last.y + lastV.y }; radius = Math.max(0.45 * T, Math.hypot(lastV.x, lastV.y) * 1.2); }
    else if (h && off) center = { x: h.x + off.x + offV.x, y: h.y + off.y + offV.y };
    if (!center) continue;
    const blobs: CBlob[] = colorBlobs(rgb[i], center.x, center.y, radius, o.colorRef, tol).filter((b) => b.area >= minA && b.area <= maxA);
    let best: CBlob | null = null, bs = Infinity;
    for (const b of blobs as CBlob[]) {
      const dc = Math.hypot(b.cx - center.x, b.cy - center.y) / radius;
      const da = Math.abs(Math.log(b.area / (Math.PI * ballR * ballR * 0.8))) * 0.15;
      const s = dc + da;
      if (s < bs) { bs = s; best = b; }
    }
    // Before release the ball is IN THE HAND: never accept a blob farther than 0.4 torso from the hand estimate,
    // however good its colour — this is what stops the jersey, the glove or a second ball from capturing the track.
    if (best && !afterRel && h && Math.hypot(best.cx - h.x, best.cy - h.y) > 0.4 * T) best = null;
    if (!best || bs > 1.1) {
      if (afterRel && last) last = { x: last.x + lastV.x, y: last.y + lastV.y };
      else { off = null; offV = { x: 0, y: 0 }; }
      continue;
    }
    const p: Pt = { x: best.cx, y: best.cy };
    const conf = clamp(1 - bs * 0.6, 0.3, 0.95);
    if (h) {
      const d = Math.hypot(p.x - h.x, p.y - h.y) / T;
      res.sepDist[i] = d;
      if (!afterRel) dists.push(d);
      const no: Pt = { x: p.x - h.x, y: p.y - h.y };
      if (off) offV = { x: 0.5 * offV.x + 0.5 * (no.x - off.x), y: 0.5 * offV.y + 0.5 * (no.y - off.y) };
      off = no;
    }
    if (last) lastV = { x: 0.4 * lastV.x + 0.6 * (p.x - last.x), y: 0.4 * lastV.y + 0.6 * (p.y - last.y) };
    last = p;
    const bp: BallPoint = { t: rgb[i].t, x: p.x / W, y: p.y / H, conf: Number(conf.toFixed(2)), source: 'auto' };
    (afterRel ? res.flight : res.inHand).push(bp);
  }

  // --- Phase 2: separation. (1) Find where the ball−hand distance clearly departs from its in-hand baseline and
  // keeps growing for ≥2 frames. Distance alone lags (at release the hand still moves almost as fast as the ball),
  // so (2) fit the ball's free flight just after that point (straight line in time over ≤5 frames) and walk back to
  // the earliest frame whose detected ball position still lies on that flight line: that is where the ball stopped
  // following the hand's arc, i.e. release.
  const base = dists.length ? median(dists) : 0.15;
  const thr = base + 0.25;
  const from = Math.max(o.startIndex, o.wristReleaseIndex - Math.round(rgb.length * 0.3));
  const det = (i: number) => {
    const t = rgb[i]?.t;
    return t == null ? null : [...res.inHand, ...res.flight].find((p) => Math.abs(p.t - t) < 0.5) ?? null;
  };
  for (let i = from; i <= lastIdx - 2; i++) {
    const d0 = res.sepDist[i], d1 = res.sepDist[i + 1], d2 = res.sepDist[i + 2];
    if (!(d0 > thr) || !(d1 > d0) || !(d2 > d1)) continue;
    const fit: BallPoint[] = [];
    for (let k = i; k <= Math.min(lastIdx, i + 3); k++) { const q = det(k); if (q) fit.push(q); }
    let relIdx = i - 1;
    let fitOk = false;
    if (fit.length >= 3) {
      const n = fit.length, mt = fit.reduce((a, q) => a + q.t, 0) / n;
      const mx = fit.reduce((a, q) => a + q.x, 0) / n, my = fit.reduce((a, q) => a + q.y, 0) / n;
      let sxx = 0, sx = 0, sy = 0;
      for (const q of fit) { sxx += (q.t - mt) ** 2; sx += (q.t - mt) * (q.x - mx); sy += (q.t - mt) * (q.y - my); }
      const vx = sxx ? sx / sxx : 0, vy = sxx ? sy / sxx : 0;
      const resid = (q: BallPoint) => Math.hypot((q.x - (mx + vx * (q.t - mt))) * W, (q.y - (my + vy * (q.t - mt))) * H) / T;
      const fitErr = Math.max(...fit.map(resid));
      fitOk = fitErr < 0.06;
      if (fitOk) {
        const tol = Math.max(0.06, 1.5 / T, fitErr * 2);
        let k = i - 1;
        while (k >= Math.max(from, i - 6)) { const q = det(k); if (!q || resid(q) > tol) break; k--; }
        relIdx = k + 1 <= i - 1 ? k + 1 : i - 1;
        if (k + 1 === i) relIdx = i; // even the first departing frame sits on the line
      }
    }
    if (!fitOk) {
      // fallback: last frame still at the in-hand baseline
      let k = i;
      while (k > from && !(res.sepDist[k - 1] <= base + 0.08)) k--;
      relIdx = Math.max(from, k - 1);
    }
    const lo = Math.max(0, relIdx - 3), hi = Math.min(lastIdx, i + 3);
    let found = 0;
    for (let k = lo; k <= hi; k++) if (det(k)) found++;
    const conf = clamp((found / (hi - lo + 1)) * (fitOk ? 0.95 : 0.6), 0, 0.95);
    res.separation = { t: rgb[relIdx].t, conf: Number(conf.toFixed(2)) };
    break;
  }
  // Points after the separation are flight, not in-hand.
  if (res.separation) {
    const s = res.separation.t;
    res.flight = [...res.inHand.filter((p) => p.t > s), ...res.flight];
    res.inHand = res.inHand.filter((p) => p.t <= s);
  }
  return res;
}

/** Ball colour learnt from a tap on a frame. */
export function learnBallColor(f: RGBAFrame, x: number, y: number): [number, number, number] {
  return sampleColor(f, x, y, Math.max(2, Math.round(f.width / 220)));
}

/**
 * Pick the release instant. Prefer the ball–hand separation when its confidence is high (≥ 0.6) and it is
 * plausible (within `maxGapMs` of the wrist-speed peak); otherwise use the wrist-speed peak.
 */
export function reconcileRelease(wristT: number, sep: { t: number; conf: number } | null, opts: { manualT?: number | null; frameMs: number; maxGapMs?: number }): ReleaseInfo {
  const maxGap = opts.maxGapMs ?? 160;
  const sepT = sep?.t ?? null, sepConf = sep?.conf ?? 0;
  if (opts.manualT != null && Number.isFinite(opts.manualT)) {
    return { t: opts.manualT, source: 'manual', confidence: 1, wristT, separationT: sepT, separationConf: sepConf };
  }
  if (sep && sepConf >= 0.6 && Math.abs(sep.t - wristT) <= maxGap) {
    return { t: sep.t, source: 'ball-separation', confidence: Number(sepConf.toFixed(2)), wristT, separationT: sepT, separationConf: sepConf };
  }
  const agree = sep && Math.abs(sep.t - wristT) <= 2 * opts.frameMs;
  return { t: wristT, source: 'wrist-speed', confidence: agree ? 0.8 : 0.6, wristT, separationT: sepT, separationConf: sepConf };
}

/**
 * Assemble the final path: points in [start, release], with an exact end point at release
 * (interpolated from its neighbours, or extrapolated from the last two points).
 */
export function trimToRelease(path: BallPoint[], start: number, release: number): BallPoint[] {
  const sorted = [...path].sort((a, b) => a.t - b.t);
  const inside = sorted.filter((p) => p.t >= start - 0.5 && p.t <= release + 0.5);
  if (!inside.length) return [];
  const lastIn = inside[inside.length - 1];
  if (Math.abs(lastIn.t - release) <= 0.5) return inside;
  const after = sorted.find((p) => p.t > release + 0.5);
  let end: BallPoint;
  if (after) {
    const f = (release - lastIn.t) / (after.t - lastIn.t);
    end = { t: release, x: lastIn.x + (after.x - lastIn.x) * f, y: lastIn.y + (after.y - lastIn.y) * f, conf: Math.min(lastIn.conf, after.conf), source: lastIn.source };
  } else {
    end = { ...lastIn, t: release };
  }
  return [...inside, end];
}
