/**
 * Ball-path cleaning (v5). Turns the merged per-frame ball estimates (hand estimate, pixel detections, manual taps,
 * interpolation) into one clean, chronological, smooth track:
 *   1. order + one point per video frame (priority manual > auto > synthetic > hand > interp > predicted),
 *   2. Hampel outlier rejection (rolling median ± k·MAD, per axis, in torso lengths; manual points are never touched),
 *   3. offline Kalman + Rauch–Tung–Striebel smoother with a constant-velocity model. Measurement noise depends on
 *      the point source (taps are trusted, hand-landmark estimates are noisy); process noise grows with the local
 *      speed so the slow carry at the chest is smoothed heavily while the fast arm action into release still follows.
 * Everything is computed offline over the whole clip (we have all frames), so smoothing adds no lag.
 */
import { BallPoint, BallSource } from './types';

export type PathSmoothing = 'off' | 'low' | 'medium' | 'high';
export const SMOOTHING_LEVELS: PathSmoothing[] = ['low', 'medium', 'high'];

export interface CleanOptions {
  level?: PathSmoothing;
  /** video width / height (x is normalized by width, y by height). */
  aspect: number;
  /** torso length in normalized image-height units. */
  torsoLen: number;
  frameMs: number;
}

const PRIORITY: Record<BallSource, number> = { manual: 6, auto: 5, synthetic: 4, hand: 3, interp: 2, predicted: 1 };
/** Measurement std-dev (torso lengths) per source. */
const MEAS_SD: Record<BallSource, number> = { manual: 0.01, auto: 0.02, synthetic: 0.02, hand: 0.08, interp: 0.12, predicted: 0.15 };
/** Base process noise (accel spectral density, torso²/s³) and Hampel half-window per level. */
const LEVEL: Record<Exclude<PathSmoothing, 'off'>, { q: number; hw: number }> = {
  low: { q: 1500, hw: 2 },
  medium: { q: 250, hw: 3 },
  high: { q: 50, hw: 4 },
};

/** Sort by time and keep exactly one point per frame (highest-priority source, then highest confidence). */
export function orderAndDedupe(pts: BallPoint[], frameMs: number): BallPoint[] {
  const by = new Map<number, BallPoint>();
  for (const p of pts) {
    if (!Number.isFinite(p.t) || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const k = Math.round(p.t / frameMs);
    const o = by.get(k);
    if (!o || PRIORITY[p.source] > PRIORITY[o.source] || (PRIORITY[p.source] === PRIORITY[o.source] && p.conf > o.conf)) by.set(k, p);
  }
  return [...by.values()].sort((a, b) => a.t - b.t);
}

function med(a: number[]): number { const s = [...a].sort((x, y) => x - y); const n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; }

/** Hampel filter on both axes jointly; returns a copy with outliers replaced by the local median. */
export function hampel(pts: BallPoint[], hw: number, unit: { sx: number; sy: number }, k = 3.5, floor = 0.1): { out: BallPoint[]; outliers: number } {
  let outliers = 0;
  const out = pts.map((p, i) => {
    if (p.source === 'manual') return p;
    const lo = Math.max(0, i - hw), hi = Math.min(pts.length - 1, i + hw);
    if (hi - lo < 2) return p;
    const win = pts.slice(lo, hi + 1);
    const mx = med(win.map((q) => q.x)), my = med(win.map((q) => q.y));
    const d = win.map((q) => Math.hypot((q.x - mx) * unit.sx, (q.y - my) * unit.sy));
    const mad = 1.4826 * med(d);
    const di = Math.hypot((p.x - mx) * unit.sx, (p.y - my) * unit.sy);
    if (di > Math.max(floor, k * mad)) { outliers++; return { ...p, x: mx, y: my, conf: Number((p.conf * 0.7).toFixed(2)) }; }
    return p;
  });
  return { out, outliers };
}

/** Kalman (constant velocity) + RTS smoother on one axis. z in torso units, r = measurement variance per point. */
function rts(t: number[], z: number[], r: number[], q: number[]): number[] {
  const n = z.length;
  if (n < 3) return z.slice();
  type S = { x: [number, number]; P: [number, number, number, number] };
  const fwd: S[] = [], pred: S[] = [];
  let x: [number, number] = [z[0], 0];
  let P: [number, number, number, number] = [r[0], 0, 0, 25];
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      const dt = Math.max(1e-3, (t[i] - t[i - 1]) / 1000);
      const qq = q[i];
      x = [x[0] + dt * x[1], x[1]];
      const [p00, p01, p10, p11] = P;
      P = [
        p00 + dt * (p10 + p01) + dt * dt * p11 + qq * dt ** 3 / 3,
        p01 + dt * p11 + qq * dt * dt / 2,
        p10 + dt * p11 + qq * dt * dt / 2,
        p11 + qq * dt,
      ];
    }
    pred.push({ x: [...x] as [number, number], P: [...P] as S['P'] });
    const s = P[0] + r[i];
    const k0 = P[0] / s, k1 = P[2] / s;
    const y = z[i] - x[0];
    x = [x[0] + k0 * y, x[1] + k1 * y];
    P = [(1 - k0) * P[0], (1 - k0) * P[1], P[2] - k1 * P[0], P[3] - k1 * P[1]];
    fwd.push({ x: [...x] as [number, number], P: [...P] as S['P'] });
  }
  const xs = fwd.map((f) => [...f.x] as [number, number]);
  for (let i = n - 2; i >= 0; i--) {
    const dt = Math.max(1e-3, (t[i + 1] - t[i]) / 1000);
    const Pf = fwd[i].P, Pp = pred[i + 1].P;
    // C = Pf F^T Pp^-1 ; F = [[1,dt],[0,1]]
    const a00 = Pf[0] + Pf[1] * dt, a01 = Pf[1], a10 = Pf[2] + Pf[3] * dt, a11 = Pf[3];
    const det = Pp[0] * Pp[3] - Pp[1] * Pp[2];
    if (!(Math.abs(det) > 1e-18)) continue;
    const i00 = Pp[3] / det, i01 = -Pp[1] / det, i10 = -Pp[2] / det, i11 = Pp[0] / det;
    const c00 = a00 * i00 + a01 * i10, c01 = a00 * i01 + a01 * i11, c10 = a10 * i00 + a11 * i10, c11 = a10 * i01 + a11 * i11;
    const d0 = xs[i + 1][0] - pred[i + 1].x[0], d1 = xs[i + 1][1] - pred[i + 1].x[1];
    xs[i] = [fwd[i].x[0] + c00 * d0 + c01 * d1, fwd[i].x[1] + c10 * d0 + c11 * d1];
  }
  return xs.map((v) => v[0]);
}

/** Full cleaning pipeline. Output: chronological, one point per frame, outliers removed, smoothed. */
export function cleanBallPath(pts: BallPoint[], o: CleanOptions): BallPoint[] {
  const level = o.level ?? 'medium';
  const ordered = orderAndDedupe(pts, o.frameMs);
  if (level === 'off' || ordered.length < 4 || !(o.torsoLen > 0)) return ordered;
  const L = LEVEL[level];
  const sx = (o.aspect || 1) / o.torsoLen, sy = 1 / o.torsoLen; // normalized → torso lengths
  const { out: h } = hampel(ordered, L.hw, { sx, sy });
  const t = h.map((p) => p.t);
  const X = h.map((p) => p.x * sx), Y = h.map((p) => p.y * sy);
  const r = h.map((p) => (MEAS_SD[p.source] / Math.max(0.35, Math.min(1, p.conf + 0.3))) ** 2);
  // Local speed (torso/s) from a 7-frame moving average (robust to landmark noise) → process-noise scaling:
  // a slow carry at the chest gets heavy smoothing, the fast arm action into release stays responsive.
  const ma = (v: number[]) => v.map((_, i) => { const s = v.slice(Math.max(0, i - 3), i + 4); return s.reduce((x, y) => x + y, 0) / s.length; });
  const mX = ma(X), mY = ma(Y);
  const spd = h.map((_, i) => {
    const a = Math.max(0, i - 2), b = Math.min(h.length - 1, i + 2);
    const dt = (t[b] - t[a]) / 1000;
    return dt > 0 ? Math.hypot(mX[b] - mX[a], mY[b] - mY[a]) / dt : 0;
  });
  const q = spd.map((s) => L.q * (0.1 + (s / 2) ** 2));
  const xs = rts(t, X, r, q), ys = rts(t, Y, r, q);
  return h.map((p, i) => (p.source === 'manual' ? p : { ...p, x: xs[i] / sx, y: ys[i] / sy }));
}

// ------------------------------------------------------------------ cleanliness metrics (tests / diagnostics)

export interface PathStats {
  chronological: boolean;
  /** Mean |second difference| per frame, torso lengths (jitter). */
  jitter: number;
  /** Number of direction reversals (consecutive displacement vectors pointing > 120° apart, both ≥ minStep). */
  reversals: number;
  points: number;
}

export function pathStats(pts: BallPoint[], aspect: number, torsoLen: number, minStep = 0.004): PathStats {
  const sx = aspect / torsoLen, sy = 1 / torsoLen;
  let chron = true;
  for (let i = 1; i < pts.length; i++) if (!(pts[i].t > pts[i - 1].t)) chron = false;
  let j = 0, n = 0, rev = 0;
  for (let i = 2; i < pts.length; i++) {
    const ax = (pts[i - 1].x - pts[i - 2].x) * sx, ay = (pts[i - 1].y - pts[i - 2].y) * sy;
    const bx = (pts[i].x - pts[i - 1].x) * sx, by = (pts[i].y - pts[i - 1].y) * sy;
    j += Math.hypot(bx - ax, by - ay); n++;
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    if (la >= minStep && lb >= minStep && (ax * bx + ay * by) / (la * lb) < -0.5) rev++;
  }
  return { chronological: chron, jitter: n ? j / n : 0, reversals: rev, points: pts.length };
}
