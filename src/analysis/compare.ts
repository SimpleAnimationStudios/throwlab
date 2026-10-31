/**
 * Comparison math between an athlete's throw (A) and a reference throw (B).
 * Everything is aligned on the release instant, and ball paths are expressed in a body-centric frame:
 *   origin = release point, +x = toward the target, +y = up, unit = the athlete's own torso length.
 * This makes paths comparable across camera distance, framing and throwing direction.
 */
import { PHASE_META, PHASE_ORDER, Analysis, BallPoint, Lane, PhaseKey } from './types';
import { overlapMs } from './phases';

export interface NormPoint { tr: number; x: number; y: number; conf: number; source: BallPoint['source'] }

export function normalizePath(a: Analysis): NormPoint[] {
  const aspect = a.width / a.height;
  // v3 paths end exactly at release, so the release point is the last path point.
  const rel = a.ball.find((p) => p.t >= a.events.release) ?? a.ball[a.ball.length - 1];
  if (!rel) return [];
  return a.ball.map((p) => ({
    tr: p.t - a.events.release,
    x: ((p.x - rel.x) * aspect * a.throwDir) / a.torsoLen,
    y: -(p.y - rel.y) / a.torsoLen,
    conf: p.conf,
    source: p.source,
  }));
}

export type Verdict = 'faster' | 'slower' | 'similar' | 'missing';

export interface PhaseDelta {
  key: PhaseKey;
  label: string;
  lane: Lane;
  /** Durations (ms); null = phase not detected in that throw. */
  durA: number | null;
  durB: number | null;
  /** Start / end relative to release (ms, negative = before release). */
  startRelA: number | null;
  startRelB: number | null;
  endRelA: number | null;
  endRelB: number | null;
  /** A − B (ms). Negative duration delta = athlete's phase is shorter; negative start delta = athlete starts it earlier. */
  delta: number | null;
  deltaPct: number | null;
  startDelta: number | null;
  endDelta: number | null;
  verdict: Verdict;
  /** Either side flagged approximate (low confidence). */
  approx: boolean;
}

const sub = (x: number | null, y: number | null) => (x != null && y != null ? x - y : null);

export function phaseDeltas(a: Analysis, b: Analysis, anchors?: { a: number; b: number }): PhaseDelta[] {
  const ra = anchors ? anchors.a : a.events.release, rb = anchors ? anchors.b : b.events.release;
  const tol = 1000 / Math.min(a.fps, b.fps);
  return PHASE_ORDER.map((key) => {
    const pa = a.phases.find((p) => p.key === key) ?? null;
    const pb = b.phases.find((p) => p.key === key) ?? null;
    const durA = pa ? pa.duration : null, durB = pb ? pb.duration : null;
    const startRelA = pa ? pa.start - ra : null, startRelB = pb ? pb.start - rb : null;
    const endRelA = pa ? pa.end - ra : null, endRelB = pb ? pb.end - rb : null;
    const delta = sub(durA, durB);
    const deltaPct = delta != null && durB ? (delta / durB) * 100 : null;
    let verdict: Verdict = 'missing';
    if (delta != null && durB != null) {
      const thr = Math.max(tol, 0.08 * durB);
      verdict = Math.abs(delta) <= thr ? 'similar' : delta < 0 ? 'faster' : 'slower';
    }
    return {
      key, label: PHASE_META[key].label, lane: PHASE_META[key].lane,
      durA, durB, startRelA, startRelB, endRelA, endRelB,
      delta, deltaPct, startDelta: sub(startRelA, startRelB), endDelta: sub(endRelA, endRelB),
      verdict, approx: !!(pa?.approx || pb?.approx),
    };
  });
}

/** Phase pairs whose overlap is meaningful for a QB (cross-lane and in-lane). */
export const OVERLAP_PAIRS: { a: PhaseKey; b: PhaseKey; label: string; hint: string }[] = [
  { a: 'backstroke', b: 'frontStride', label: 'Backstroke ∩ Front Stride', hint: 'How much of the ball\'s trip back happens while the front foot is still striding.' },
  { a: 'hipDrive', b: 'frontStride', label: 'Hip Drive ∩ Front Stride', hint: 'Hips starting to open before the front foot is down.' },
  { a: 'hipDrive', b: 'shoulderRotation', label: 'Hip Drive ∩ Shoulder Rotation', hint: 'Time hips and shoulders are turning together — small = hips lead (separation), large = turning as one block.' },
  { a: 'elbowPath', b: 'elbowExtension', label: 'Elbow Path ∩ Elbow Extension', hint: 'How much of the forward elbow path is spent straightening the arm.' },
];

export interface OverlapDelta { label: string; hint: string; a: number | null; b: number | null; delta: number | null }

export function overlapDeltas(a: Analysis, b: Analysis): OverlapDelta[] {
  const ov = (x: Analysis, k1: PhaseKey, k2: PhaseKey): number | null => {
    const p = x.phases.find((q) => q.key === k1), q = x.phases.find((r) => r.key === k2);
    return p && q ? overlapMs(p, q) : null;
  };
  return OVERLAP_PAIRS.map((pr) => {
    const va = ov(a, pr.a, pr.b), vb = ov(b, pr.a, pr.b);
    return { label: pr.label, hint: pr.hint, a: va, b: vb, delta: sub(va, vb) };
  });
}

/** Upper 90 time relative to release (ms, negative = before release); null if not detected. */
export function upper90Rel(a: Analysis, anchor?: number): number | null {
  const m = a.moments?.find((x) => x.key === 'upper90');
  return m ? m.t - (anchor ?? a.events.release) : null;
}

function interpAt(pts: NormPoint[], tr: number): { x: number; y: number } | null {
  if (!pts.length || tr < pts[0].tr || tr > pts[pts.length - 1].tr) return null;
  for (let i = 0; i < pts.length - 1; i++) {
    const p = pts[i], q = pts[i + 1];
    if (tr >= p.tr && tr <= q.tr) {
      const f = q.tr === p.tr ? 0 : (tr - p.tr) / (q.tr - p.tr);
      return { x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f };
    }
  }
  return { x: pts[pts.length - 1].x, y: pts[pts.length - 1].y };
}

/** Resample a polyline to n points equally spaced by arc length. */
export function resampleByArc(pts: { x: number; y: number }[], n: number): { x: number; y: number }[] {
  if (pts.length < 2) return pts.slice();
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const L = cum[cum.length - 1];
  if (L === 0) return new Array(n).fill(0).map(() => ({ ...pts[0] }));
  const out: { x: number; y: number }[] = [];
  let j = 0;
  for (let k = 0; k < n; k++) {
    const s = (L * k) / (n - 1);
    while (j < cum.length - 2 && cum[j + 1] < s) j++;
    const f = (s - cum[j]) / (cum[j + 1] - cum[j] || 1);
    out.push({ x: pts[j].x + (pts[j + 1].x - pts[j].x) * f, y: pts[j].y + (pts[j + 1].y - pts[j].y) * f });
  }
  return out;
}

export interface PathDeviation {
  /** RMS distance (torso lengths) between paths sampled at equal times relative to release. */
  timeRms: number | null;
  /** RMS distance (torso lengths) after arc-length resampling (pure shape difference). */
  shapeRms: number | null;
  /** Largest time-aligned gap and when it happens (ms relative to release). */
  maxGap: number | null;
  maxGapAt: number | null;
  window: [number, number] | null;
}

export function pathDeviation(pa: NormPoint[], pb: NormPoint[], win: [number, number] = [-700, 200], stepMs = 10): PathDeviation {
  const empty: PathDeviation = { timeRms: null, shapeRms: null, maxGap: null, maxGapAt: null, window: null };
  if (pa.length < 2 || pb.length < 2) return empty;
  const lo = Math.max(win[0], pa[0].tr, pb[0].tr);
  const hi = Math.min(win[1], pa[pa.length - 1].tr, pb[pb.length - 1].tr);
  if (hi - lo < stepMs * 2) return empty;
  let acc = 0, n = 0, maxGap = 0, maxAt = lo;
  const segA: { x: number; y: number }[] = [], segB: { x: number; y: number }[] = [];
  for (let t = lo; t <= hi + 1e-6; t += stepMs) {
    const p = interpAt(pa, t), q = interpAt(pb, t);
    if (!p || !q) continue;
    segA.push(p); segB.push(q);
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    acc += d * d; n++;
    if (d > maxGap) { maxGap = d; maxAt = t; }
  }
  if (!n) return empty;
  const ra = resampleByArc(segA, 60), rb = resampleByArc(segB, 60);
  let s = 0;
  for (let i = 0; i < ra.length; i++) s += (ra[i].x - rb[i].x) ** 2 + (ra[i].y - rb[i].y) ** 2;
  return { timeRms: Math.sqrt(acc / n), shapeRms: Math.sqrt(s / ra.length), maxGap, maxGapAt: maxAt, window: [lo, hi] };
}

export interface MetricDelta {
  key: string;
  label: string;
  unit: string;
  a: number | null;
  b: number | null;
  delta: number | null;
  digits: number;
  /** Optional hint text for UI tooltips. */
  hint?: string;
}

export interface Comparison {
  phases: PhaseDelta[];
  overlaps: OverlapDelta[];
  upper90: { a: number | null; b: number | null; delta: number | null };
  metrics: MetricDelta[];
  path: PathDeviation;
  pathA: NormPoint[];
  pathB: NormPoint[];
  /** Offset to add to A-time to get the release-aligned B-time. */
  alignOffset: number;
  insights: string[];
}

function md(key: string, label: string, unit: string, a: number | null, b: number | null, digits = 0, hint?: string): MetricDelta {
  return { key, label, unit, a, b, delta: a != null && b != null ? a - b : null, digits, hint };
}

/** anchors: optional sync-point times (ms) in each clip; phase start/end and Upper 90 are then relative to that point (default: release). */
export function compareAnalyses(a: Analysis, b: Analysis, refName = 'the reference', anchors?: { a: number; b: number }): Comparison {
  const phases = phaseDeltas(a, b, anchors);
  const pathA = normalizePath(a), pathB = normalizePath(b);
  const path = pathDeviation(pathA, pathB);
  const ea = a.events, eb = b.events;
  const rel = (x: number | null, r: number) => (x != null ? r - x : null);
  const u90 = { a: upper90Rel(a, anchors?.a), b: upper90Rel(b, anchors?.b), delta: null as number | null };
  u90.delta = sub(u90.a, u90.b);
  const overlaps = overlapDeltas(a, b);
  const metrics: MetricDelta[] = [
    md('motion', 'Hands break → release', 'ms', rel(ea.handsBreak ?? ea.motionStart, ea.release), rel(eb.handsBreak ?? eb.motionStart, eb.release), 0, 'Total time from separating the hands to letting the ball go.'),
    md('strideRel', 'Front Stride start → release', 'ms', rel(ea.strideStart, ea.release), rel(eb.strideStart, eb.release)),
    md('plantRel', 'Front-Foot Plant → release', 'ms', rel(ea.footPlant, ea.release), rel(eb.footPlant, eb.release), 0, 'Shorter usually means a quicker, more connected delivery.'),
    md('u90Rel', 'Upper 90 → release', 'ms', upper90Rel(a) != null ? -upper90Rel(a)! : null, upper90Rel(b) != null ? -upper90Rel(b)! : null, 0, 'How long the ball takes from the Upper 90 Position to release (approx.).'),
    md('laybackRel', 'Max Layback → release', 'ms', ea.release - ea.maxLayback, eb.release - eb.maxLayback),
    md('relAngle', 'Release angle', '°', a.ballMetrics.releaseAngleDeg, b.ballMetrics.releaseAngleDeg, 1, 'Launch angle above horizontal.'),
    md('relHeight', 'Release height', '% body', a.ballMetrics.releaseHeight != null ? a.ballMetrics.releaseHeight * 100 : null, b.ballMetrics.releaseHeight != null ? b.ballMetrics.releaseHeight * 100 : null, 0),
    md('loadPath', 'Ball path length (hands break → release)', 'torso', a.ballMetrics.loadPathLength, b.ballMetrics.loadPathLength, 2, 'A long path can mean a big, looping backstroke; a short one a compact release.'),
    md('handSpeed', 'Peak hand speed', 'torso/s', a.peakWristSpeed, b.peakWristSpeed, 1),
    md('separation', 'Hip–shoulder separation (approx.)', '°', a.maxSeparationDeg, b.maxSeparationDeg, 0, 'Estimated from monocular depth; treat as a rough indicator.'),
  ];

  const insights = qbInsights(phases, overlaps, u90, metrics, refName, { a: a.kinematic, b: b.kinematic });
  if (path.shapeRms != null) insights.push(`Ball path shape vs ${refName}: ${path.shapeRms.toFixed(2)} torso lengths RMS${path.shapeRms < 0.25 ? ' — very similar paths' : path.shapeRms < 0.6 ? ' — moderately different' : ' — clearly different paths'}.`);
  if (!insights.length) insights.push(`Timing and ball path are very close to ${refName}.`);

  return { phases, overlaps, upper90: u90, metrics, path, pathA, pathB, alignOffset: eb.release - ea.release, insights };
}

const ms = (v: number) => `${Math.abs(Math.round(v))} ms`;

/** Short, QB-language observations. Only uses values that were actually detected in both throws. */
export function qbInsights(
  phases: PhaseDelta[], overlaps: OverlapDelta[], u90: { a: number | null; b: number | null; delta: number | null },
  metrics: MetricDelta[], refName: string,
  kin?: { a: { hipPeak: number | null; shoulderPeak: number | null }; b: { hipPeak: number | null; shoulderPeak: number | null } },
): string[] {
  const out: string[] = [];
  const P = (k: PhaseKey) => phases.find((p) => p.key === k)!;
  const M = (k: string) => metrics.find((x) => x.key === k)!;
  const T = 30; // ms — below this, differences are within a couple of frames

  const bs = P('backstroke');
  if (bs.delta != null && Math.abs(bs.delta) >= T)
    out.push(bs.delta > 0
      ? `Backstroke is ${ms(bs.delta)} longer than ${refName} — the ball takes longer to get back; check for a long or looping take-back.`
      : `Backstroke is ${ms(bs.delta)} shorter than ${refName} — a quicker, more compact take-back.`);
  if (bs.endDelta != null && Math.abs(bs.endDelta) >= T)
    out.push(`The ball finishes the Backstroke ${ms(bs.endDelta)} ${bs.endDelta < 0 ? 'earlier' : 'later'} (relative to release) than ${refName}.`);

  const pr = M('plantRel');
  if (pr.delta != null && Math.abs(pr.delta) >= T)
    out.push(pr.delta > 0
      ? `Front foot hits the ground ${ms(pr.delta)} earlier relative to release than ${refName} — the arm is late catching up to the feet.`
      : `Plant-to-release is ${ms(pr.delta)} quicker than ${refName} — feet and arm are firing closer together.`);

  if (u90.delta != null && Math.abs(u90.delta) >= T)
    out.push(u90.delta < 0
      ? `Upper 90 Position arrives ${ms(u90.delta)} earlier before release than ${refName} — the ball sits at Upper 90 longer before it comes forward (approx.).`
      : `Upper 90 Position arrives ${ms(u90.delta)} later (closer to release) than ${refName} — the arm gets up late (approx.).`);

  const hs = overlaps.find((o) => o.label.startsWith('Hip Drive ∩ Shoulder'))!;
  // Hip→shoulder lead = time from peak hip turn speed to peak shoulder turn speed (not phase starts:
  // Shoulder Rotation starts with the coil, so its start says nothing about sequencing).
  const leadA = kin && kin.a.hipPeak != null && kin.a.shoulderPeak != null ? kin.a.shoulderPeak - kin.a.hipPeak : null;
  const leadB = kin && kin.b.hipPeak != null && kin.b.shoulderPeak != null ? kin.b.shoulderPeak - kin.b.hipPeak : null;
  if (leadA != null && leadB != null) {
    if (leadA <= 0)
      out.push(`Shoulders peak ${leadA === 0 ? 'with' : `${ms(leadA)} before`} the hips (${refName}: hips first by ${Math.round(leadB)} ms) — the shoulders are opening early; let the hips pull them (approx.).`);
    else if (Math.abs(leadA - leadB) >= T)
      out.push(leadA < leadB
        ? `Hips peak ${Math.round(leadA)} ms before the shoulders vs ${Math.round(leadB)} ms for ${refName} — less hip–shoulder separation; shoulders open sooner (approx.).`
        : `Hips peak ${Math.round(leadA)} ms before the shoulders vs ${Math.round(leadB)} ms for ${refName} — more hip–shoulder separation (approx.).`);
  } else if (hs.delta != null && Math.abs(hs.delta) >= T) {
    out.push(`Hips and shoulders turn together for ${ms(hs.delta)} ${hs.delta > 0 ? 'longer' : 'less'} than ${refName} (approx.).`);
  }

  const bf = overlaps.find((o) => o.label.startsWith('Backstroke ∩ Front'))!;
  if (bf.delta != null && Math.abs(bf.delta) >= T)
    out.push(`Backstroke and Front Stride overlap ${ms(bf.delta)} ${bf.delta > 0 ? 'more' : 'less'} than ${refName} — ${bf.delta > 0 ? 'arm and feet are more in sync' : 'the arm is getting back before or after the stride rather than with it'}.`);

  const ee = P('elbowExtension');
  if (ee.delta != null && Math.abs(ee.delta) >= T)
    out.push(`Elbow Extension takes ${ms(ee.delta)} ${ee.delta > 0 ? 'longer' : 'less'} than ${refName}${ee.delta > 0 ? ' — the arm straightens early or slowly' : ' — a snappier finish to release'}.`);

  // "Not detected" notices are always kept (they explain gaps in the table); timing insights fill the rest.
  const miss: string[] = [];
  for (const p of phases) if (p.verdict === 'missing' && (p.durA != null) !== (p.durB != null))
    miss.push(`${p.label} was not detected in ${p.durA == null ? 'the athlete\'s throw' : refName}, so it isn't compared.`);
  return [...out.slice(0, Math.max(3, 6 - miss.length)), ...miss];
}
