/**
 * Comparison math between an athlete's throw (A) and a reference throw (B).
 * Everything is aligned on the release instant, and ball paths are expressed in a body-centric frame:
 *   origin = release point, +x = toward the target, +y = up, unit = the athlete's own torso length.
 * This makes paths comparable across camera distance, framing and throwing direction.
 */
import { PHASE_META, PHASE_ORDER, Analysis, BallPoint, PhaseKey } from './types';

export interface NormPoint { tr: number; x: number; y: number; conf: number; source: BallPoint['source'] }

export function normalizePath(a: Analysis): NormPoint[] {
  const aspect = a.width / a.height;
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

export type Verdict = 'faster' | 'slower' | 'similar';

export interface PhaseDelta {
  key: PhaseKey;
  label: string;
  durA: number;
  durB: number;
  /** A − B in ms (negative = athlete's phase is shorter). */
  delta: number;
  deltaPct: number | null;
  /** Phase start relative to release, A and B. */
  startRelA: number;
  startRelB: number;
  verdict: Verdict;
}

export function phaseDeltas(a: Analysis, b: Analysis): PhaseDelta[] {
  const tol = Math.max(1000 / Math.min(a.fps, b.fps), 0);
  return PHASE_ORDER.map((key) => {
    const pa = a.phases.find((p) => p.key === key)!;
    const pb = b.phases.find((p) => p.key === key)!;
    const delta = pa.duration - pb.duration;
    const deltaPct = pb.duration > 0 ? (delta / pb.duration) * 100 : null;
    const thr = Math.max(tol, 0.08 * pb.duration);
    const verdict: Verdict = Math.abs(delta) <= thr ? 'similar' : delta < 0 ? 'faster' : 'slower';
    return {
      key, label: PHASE_META[key].label, durA: pa.duration, durB: pb.duration, delta, deltaPct,
      startRelA: pa.start - a.events.release, startRelB: pb.start - b.events.release, verdict,
    };
  });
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

export function compareAnalyses(a: Analysis, b: Analysis, refName = 'the reference'): Comparison {
  const phases = phaseDeltas(a, b);
  const pathA = normalizePath(a), pathB = normalizePath(b);
  const path = pathDeviation(pathA, pathB);
  const ea = a.events, eb = b.events;
  const metrics: MetricDelta[] = [
    md('motion', 'Motion start → release', 'ms', ea.release - ea.motionStart, eb.release - eb.motionStart, 0, 'Total time of the throwing motion.'),
    md('strideRel', 'Stride start → release', 'ms', ea.release - ea.strideStart, eb.release - eb.strideStart),
    md('plantRel', 'Foot plant → release', 'ms', ea.release - ea.footPlant, eb.release - eb.footPlant, 0, 'Shorter usually means a quicker, more connected delivery.'),
    md('laybackRel', 'Max layback → release', 'ms', ea.release - ea.maxLayback, eb.release - eb.maxLayback),
    md('relAngle', 'Release angle', '°', a.ballMetrics.releaseAngleDeg, b.ballMetrics.releaseAngleDeg, 1, 'Launch angle above horizontal.'),
    md('relHeight', 'Release height', '% body', a.ballMetrics.releaseHeight != null ? a.ballMetrics.releaseHeight * 100 : null, b.ballMetrics.releaseHeight != null ? b.ballMetrics.releaseHeight * 100 : null, 0),
    md('apex', 'Ball rise after release', 'torso', a.ballMetrics.apexRise, b.ballMetrics.apexRise, 2),
    md('loadPath', 'Ball path length (load → release)', 'torso', a.ballMetrics.loadPathLength, b.ballMetrics.loadPathLength, 2, 'Long paths can indicate a wind-up; short paths a compact release.'),
    md('handSpeed', 'Peak hand speed', 'torso/s', a.peakWristSpeed, b.peakWristSpeed, 1),
    md('separation', 'Hip–shoulder separation (approx.)', '°', a.maxSeparationDeg, b.maxSeparationDeg, 0, 'Estimated from monocular depth; treat as a rough indicator.'),
  ];

  const insights: string[] = [];
  const sig = phases.filter((p) => p.verdict !== 'similar' && p.key !== 'set' && p.key !== 'release');
  sig.sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta));
  for (const p of sig.slice(0, 3)) {
    insights.push(`${p.label}: ${Math.abs(Math.round(p.delta))} ms ${p.delta < 0 ? 'shorter' : 'longer'} than ${refName}${p.deltaPct != null ? ` (${p.deltaPct > 0 ? '+' : ''}${p.deltaPct.toFixed(0)}%)` : ''}.`);
  }
  const m = (k: string) => metrics.find((x) => x.key === k)!;
  const pr = m('plantRel');
  if (pr.delta != null && Math.abs(pr.delta) >= 25) insights.push(`Foot plant to release is ${Math.abs(Math.round(pr.delta))} ms ${pr.delta > 0 ? 'slower' : 'quicker'} than ${refName}.`);
  const ra = m('relAngle');
  if (ra.delta != null && Math.abs(ra.delta) >= 3) insights.push(`Release angle is ${Math.abs(ra.delta).toFixed(1)}° ${ra.delta > 0 ? 'higher' : 'lower'} than ${refName}.`);
  const rh = m('relHeight');
  if (rh.delta != null && Math.abs(rh.delta) >= 4) insights.push(`Release point is ${Math.abs(rh.delta).toFixed(0)}% of body height ${rh.delta > 0 ? 'higher' : 'lower'}.`);
  if (path.shapeRms != null) insights.push(`Ball path shape deviation: ${path.shapeRms.toFixed(2)} torso lengths RMS${path.shapeRms < 0.25 ? ' — very similar paths' : path.shapeRms < 0.6 ? ' — moderately different' : ' — clearly different paths'}.`);
  if (!insights.length) insights.push(`Timing and ball path are very close to ${refName}.`);

  return { phases, metrics, path, pathA, pathB, alignOffset: eb.release - ea.release, insights };
}
