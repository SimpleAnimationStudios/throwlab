/**
 * Body-relative ball path ("body frame").
 * Every ball point is expressed relative to a fixed point on the thrower (the ANCHOR, e.g. head center)
 * and divided by a body length (the SCALE, e.g. torso length), so throws filmed at different distances,
 * positions, zooms or with a step-up / camera pan plot at the same scale and overlap meaningfully.
 *   rel(t) = mirror((ball(t) - anchor(t)) / scale)    +x toward the target, +y up.
 * Image x is multiplied by width/height so x and y share one unit. Left-handers are mirrored with throwDir.
 * The anchor is median+mean smoothed over time and held over frames where the pose is lost.
 * The scale is ONE number per clip (robust median over frames), so the body unit never "breathes".
 * The background stick figure uses exactly the same transform (see figureAt).
 */
import type { Analysis, Landmark, PoseFrame } from './types';

export type PathCoords = 'body' | 'camera';
export type AnchorKey = 'head' | 'ear' | 'nose' | 'shoulder' | 'shoulderCenter' | 'hip';
export type ScaleKey = 'torso' | 'shoulders' | 'arm' | 'head';
export type FigureMode = 'off' | 'you' | 'ref' | 'both';
export type FigureMoment = 'release' | 'handsBreak' | 'pathStart' | 'maxLayback' | 'playhead';

export const ANCHORS: { value: AnchorKey; label: string }[] = [
  { value: 'head', label: 'Head center' },
  { value: 'ear', label: 'Throwing-side ear' },
  { value: 'nose', label: 'Nose' },
  { value: 'shoulder', label: 'Throwing shoulder' },
  { value: 'shoulderCenter', label: 'Shoulder center' },
  { value: 'hip', label: 'Hip center' },
];
export const SCALES: { value: ScaleKey; label: string; unit: string }[] = [
  { value: 'torso', label: 'Torso length', unit: 'torso' },
  { value: 'shoulders', label: 'Shoulder width', unit: 'shoulder w.' },
  { value: 'arm', label: 'Arm length', unit: 'arm' },
  { value: 'head', label: 'Head size', unit: 'head' },
];
export const FIGURE_MOMENTS: { value: FigureMoment; label: string }[] = [
  { value: 'release', label: 'Release' },
  { value: 'handsBreak', label: 'Hands break' },
  { value: 'pathStart', label: 'Path start' },
  { value: 'maxLayback', label: 'Max layback' },
  { value: 'playhead', label: 'Follow playhead' },
];
export const isAnchor = (v: unknown): v is AnchorKey => ANCHORS.some((a) => a.value === v);
export const isScale = (v: unknown): v is ScaleKey => SCALES.some((a) => a.value === v);
export const isFigureMode = (v: unknown): v is FigureMode => v === 'off' || v === 'you' || v === 'ref' || v === 'both';
export const isFigureMoment = (v: unknown): v is FigureMoment => FIGURE_MOMENTS.some((a) => a.value === v);
export const anchorLabel = (k: AnchorKey) => ANCHORS.find((a) => a.value === k)!.label;
export const scaleUnit = (k: ScaleKey) => SCALES.find((a) => a.value === k)!.unit;

export interface BodyOpts { anchor: AnchorKey; scale: ScaleKey }
export const DEFAULT_BODY: BodyOpts = { anchor: 'head', scale: 'torso' };

const VIS = 0.3;
type P = { x: number; y: number };
const ok = (l?: Landmark) => !!l && Number.isFinite(l.x) && Number.isFinite(l.y) && (l.v ?? 1) >= VIS;
const mean = (ps: (P | null)[]): P | null => { const q = ps.filter(Boolean) as P[]; return q.length ? { x: q.reduce((s, p) => s + p.x, 0) / q.length, y: q.reduce((s, p) => s + p.y, 0) / q.length } : null; };

/** Throwing-side landmark indices (MediaPipe). */
function side(hand: 'right' | 'left') {
  const r = hand === 'right';
  return { ear: r ? 8 : 7, offEar: r ? 7 : 8, sh: r ? 12 : 11, el: r ? 14 : 13, wr: r ? 16 : 15 };
}

/** Raw anchor point in aspect-corrected image units (x*aspect, y down). null if not visible. */
export function rawAnchor(lm: Landmark[] | null, key: AnchorKey, hand: 'right' | 'left', aspect: number): P | null {
  if (!lm) return null;
  const pt = (i: number): P | null => (ok(lm[i]) ? { x: lm[i].x * aspect, y: lm[i].y } : null);
  const s = side(hand);
  switch (key) {
    case 'ear': return pt(s.ear);
    case 'nose': return pt(0);
    case 'head': return mean([pt(7), pt(8), pt(0)]);
    case 'shoulder': return pt(s.sh);
    case 'shoulderCenter': { const a = pt(11), b = pt(12); return a && b ? mean([a, b]) : null; }
    case 'hip': { const a = pt(23), b = pt(24); return a && b ? mean([a, b]) : null; }
  }
}

/** Raw body length for one frame (aspect-corrected units). null if not measurable. */
export function rawScale(lm: Landmark[] | null, key: ScaleKey, hand: 'right' | 'left', aspect: number): number | null {
  if (!lm) return null;
  const pt = (i: number): P | null => (ok(lm[i]) ? { x: lm[i].x * aspect, y: lm[i].y } : null);
  const d = (a: P | null, b: P | null) => (a && b ? Math.hypot(a.x - b.x, a.y - b.y) : null);
  const s = side(hand);
  switch (key) {
    case 'torso': { const sc = pt(11) && pt(12) ? mean([pt(11), pt(12)]) : null, hc = pt(23) && pt(24) ? mean([pt(23), pt(24)]) : null; return d(sc, hc); }
    case 'shoulders': return d(pt(11), pt(12));
    case 'arm': { const a = d(pt(s.sh), pt(s.el)), b = d(pt(s.el), pt(s.wr)); return a != null && b != null ? a + b : null; }
    case 'head': { const e = d(pt(7), pt(8)); const ec = mean([pt(7), pt(8)]); const n = d(ec, pt(0)); return e != null ? Math.max(e, (n ?? 0) * 2) : n != null ? n * 2 : null; }
  }
}

const median = (v: number[]) => { if (!v.length) return NaN; const s = [...v].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** Fill gaps by holding the last (or first) valid value; then median(5) + moving-average(5) smoothing. */
export function smoothHold(vals: (P | null)[], win = 2): (P | null)[] {
  const n = vals.length; const out: (P | null)[] = new Array(n).fill(null);
  let first = vals.findIndex(Boolean); if (first < 0) return out;
  let last: P = vals[first]!;
  const filled: P[] = vals.map((v, i) => { if (v) last = v; return i < first ? vals[first]! : v ?? last; });
  // symmetric windows that shrink at the clip edges (no bias on steady motion such as a step-up or pan)
  const w = (i: number) => Math.min(win, i, n - 1 - i);
  const med: P[] = filled.map((_, i) => { const xs: number[] = [], ys: number[] = []; for (let k = i - w(i); k <= i + w(i); k++) { xs.push(filled[k].x); ys.push(filled[k].y); } return { x: median(xs), y: median(ys) }; });
  for (let i = 0; i < n; i++) { let sx = 0, sy = 0, c = 0; for (let k = i - w(i); k <= i + w(i); k++) { sx += med[k].x; sy += med[k].y; c++; } out[i] = { x: sx / c, y: sy / c }; }
  return out;
}

export interface BodyFrame { t: number[]; anchor: (P | null)[]; scale: number; aspect: number; dir: number; hand: 'right' | 'left' }

/** Per-clip body frame: smoothed anchor track + one robust scale. Falls back to torsoLen (and then head center/torso) when needed. */
export function bodyFrame(a: Pick<Analysis, 'frames' | 'handedness' | 'width' | 'height' | 'throwDir' | 'torsoLen'>, o: BodyOpts): BodyFrame {
  const aspect = (a.width || 16) / (a.height || 9);
  const hand = a.handedness === 'left' ? 'left' : 'right';
  const frames: PoseFrame[] = a.frames || [];
  let raw = frames.map((f) => rawAnchor(f.lm, o.anchor, hand, aspect));
  if (!raw.some(Boolean) && o.anchor !== 'head') raw = frames.map((f) => rawAnchor(f.lm, 'head', hand, aspect));
  const sc = frames.map((f) => rawScale(f.lm, o.scale, hand, aspect)).filter((v): v is number => v != null && v > 1e-4);
  let scale = median(sc);
  if (!(scale > 0)) scale = a.torsoLen > 0 ? a.torsoLen : 0.2;
  return { t: frames.map((f) => f.t), anchor: smoothHold(raw), scale, aspect, dir: a.throwDir || (hand === 'left' ? -1 : 1), hand };
}

/**
 * Camera (raw) frame expressed as a BodyFrame: a FIXED origin at the first ball point and the clip torso length.
 * toBody(cameraFrame(a)) reproduces normalizeFull() exactly, so the figure can share the camera transform too.
 */
export function cameraFrame(a: Pick<Analysis, 'ball' | 'handedness' | 'width' | 'height' | 'throwDir' | 'torsoLen'>): BodyFrame {
  const aspect = (a.width || 16) / (a.height || 9);
  const p0 = (a.ball || []).find((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  const o = p0 ? { x: p0.x * aspect, y: p0.y } : null;
  return { t: [0], anchor: [o], scale: a.torsoLen > 0 ? a.torsoLen : 0.2, aspect, dir: a.throwDir || 1, hand: a.handedness === 'left' ? 'left' : 'right' };
}

/** Anchor at time t (linear interpolation of the smoothed track; holds outside). */
export function anchorAt(bf: BodyFrame, t: number): P | null {
  const n = bf.t.length; if (!n || !bf.anchor[0]) return null;
  if (t <= bf.t[0]) return bf.anchor[0];
  if (t >= bf.t[n - 1]) return bf.anchor[n - 1];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (bf.t[m] <= t) lo = m; else hi = m; }
  const A = bf.anchor[lo]!, B = bf.anchor[hi]!, f = (t - bf.t[lo]) / (bf.t[hi] - bf.t[lo] || 1);
  return { x: A.x + (B.x - A.x) * f, y: A.y + (B.y - A.y) * f };
}

/** THE transform: normalized image point (0..1) at time t → body-relative coordinates. Path and figure both use it. */
export function toBody(bf: BodyFrame, x: number, y: number, t: number): P | null {
  const A = anchorAt(bf, t); if (!A) return null;
  return { x: ((x * bf.aspect - A.x) * bf.dir) / bf.scale, y: -(y - A.y) / bf.scale };
}

export interface RelPoint { t: number; x: number; y: number; conf: number; flight: boolean; weak: boolean }

/** Ball path in body-relative coordinates (start → release, optional dimmed post-release flight). */
export function bodyPath(a: Analysis, o: BodyOpts, opts: { flight?: boolean; bf?: BodyFrame } = {}): RelPoint[] {
  const pts = (a.ball || []).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (!pts.length) return [];
  const bf = opts.bf ?? bodyFrame(a, o);
  const fl = opts.flight ? (a.ballFlight ?? []).filter((p) => p.t > pts[pts.length - 1].t) : [];
  const out: RelPoint[] = [];
  for (const [p, flight] of [...pts.map((p) => [p, false] as const), ...fl.map((p) => [p, true] as const)]) {
    const q = toBody(bf, p.x, p.y, p.t); if (!q) continue;
    out.push({ t: p.t, x: q.x, y: q.y, conf: p.conf, flight, weak: p.source === 'interp' || p.source === 'predicted' || p.conf < 0.35 });
  }
  return out;
}

/** Camera (raw) path through the same BodyFrame machinery (origin = first ball point, torso units). */
export function normalizeCameraFull(a: Analysis, flight = false): RelPoint[] {
  const pts = (a.ball || []).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (!pts.length) return [];
  const bf = cameraFrame(a);
  return bodyPath(a, DEFAULT_BODY, { flight, bf });
}

// ---------------- stick figure ----------------
export interface Figure { t: number; segs: [P, P][]; head: { c: P; r: number } | null; joints: P[] }
const BONES: [number, number][] = [[11, 12], [11, 23], [12, 24], [23, 24], [11, 13], [13, 15], [12, 14], [14, 16], [23, 25], [25, 27], [24, 26], [26, 28]];

/** Nearest pose frame to t (within maxGap ms) that has landmarks. */
export function poseNear(frames: PoseFrame[], t: number, maxGap = 150): PoseFrame | null {
  let best: PoseFrame | null = null, bd = Infinity;
  for (const f of frames) { if (!f.lm) continue; const d = Math.abs(f.t - t); if (d < bd) { bd = d; best = f; } }
  return best && bd <= maxGap ? best : null;
}

/** Stick figure at time t in the SAME coordinates as bodyPath (toBody with the same body frame and time). */
export function figureAt(a: Analysis, bf: BodyFrame, t: number): Figure | null {
  const f = poseNear(a.frames || [], t); if (!f || !f.lm) return null;
  const lm = f.lm;
  const P = (i: number) => (ok(lm[i]) ? toBody(bf, lm[i].x, lm[i].y, t) : null);
  const segs: [P, P][] = [];
  for (const [i, j] of BONES) { const p = P(i), q = P(j); if (p && q) segs.push([p, q]); }
  const s1 = P(11), s2 = P(12), sc = s1 && s2 ? { x: (s1.x + s2.x) / 2, y: (s1.y + s2.y) / 2 } : null;
  const hc = mean([P(7), P(8), P(0)]);
  if (sc && hc) segs.push([sc, hc]);
  const er = (() => { const e1 = P(7), e2 = P(8); return e1 && e2 ? Math.hypot(e1.x - e2.x, e1.y - e2.y) / 2 : null; })();
  const r = Math.max(0.12, Math.min(0.35, er ?? (sc && hc ? Math.hypot(sc.x - hc.x, sc.y - hc.y) * 0.45 : 0.18)));
  const joints = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28].map(P).filter(Boolean) as P[];
  return { t, segs, head: hc ? { c: hc, r } : null, joints };
}

/** Time of the selected figure moment (null = not available). */
export function momentT(a: Analysis, m: FigureMoment, playhead: number): number | null {
  const e = a.events;
  const v = m === 'release' ? (a.releaseOverride ?? e.release) : m === 'handsBreak' ? e.handsBreak : m === 'maxLayback' ? e.maxLayback : m === 'pathStart' ? (a.ballPathStart ?? a.ball?.[0]?.t ?? null) : playhead;
  return v != null && Number.isFinite(v) ? v : null;
}

/** Translate a figure (used when a view shifts the path, e.g. release-aligned). */
export const shiftFigure = (f: Figure, dx: number, dy: number): Figure => ({
  t: f.t, segs: f.segs.map(([p, q]) => [{ x: p.x + dx, y: p.y + dy }, { x: q.x + dx, y: q.y + dy }]),
  head: f.head && { c: { x: f.head.c.x + dx, y: f.head.c.y + dy }, r: f.head.r }, joints: f.joints.map((p) => ({ x: p.x + dx, y: p.y + dy })),
});

// ---------------- readouts ----------------
export interface ReleaseReadout { x: number; y: number; unit: string; anchor: string }
/** Release point relative to the anchor (scale units). Positive x = ahead (toward target), positive y = above. */
export function releaseReadout(path: RelPoint[], a: Analysis, o: BodyOpts): ReleaseReadout | null {
  const main = path.filter((p) => !p.flight); if (!main.length) return null;
  const rel = a.releaseOverride ?? a.events.release;
  const p = main.find((q) => q.t >= rel - 0.5) ?? main[main.length - 1];
  return { x: p.x, y: p.y, unit: scaleUnit(o.scale), anchor: anchorLabel(o.anchor) };
}
export function describeRelease(r: ReleaseReadout | null): string {
  if (!r) return '—';
  const v = `${Math.abs(r.y).toFixed(2)} ${r.unit} ${r.y >= 0 ? 'above' : 'below'}`;
  const h = `${Math.abs(r.x).toFixed(2)} ${r.x >= 0 ? 'ahead of' : 'behind'}`;
  return `${v} and ${h} ${r.anchor.toLowerCase()}`;
}
export const releaseDiff = (a: ReleaseReadout | null, b: ReleaseReadout | null) => (a && b ? { x: a.x - b.x, y: a.y - b.y, dist: Math.hypot(a.x - b.x, a.y - b.y) } : null);

/** Path length (scale units) and highest point relative to the anchor. */
export function bodyPathStats(path: RelPoint[]) {
  const m = path.filter((p) => !p.flight);
  let len = 0; for (let i = 1; i < m.length; i++) len += Math.hypot(m[i].x - m[i - 1].x, m[i].y - m[i - 1].y);
  return { length: len, maxY: m.length ? Math.max(...m.map((p) => p.y)) : null, minX: m.length ? Math.min(...m.map((p) => p.x)) : null };
}

// ---------------- measurement (used by scripts/anchorJitter.ts and tests) ----------------
/** Mean frame-to-frame second difference of a raw anchor, in clip-median torso lengths (lower = steadier), plus visibility rate. */
export function anchorJitter(frames: PoseFrame[], key: AnchorKey, hand: 'right' | 'left', aspect: number, torso: number) {
  const r = frames.map((f) => rawAnchor(f.lm, key, hand, aspect));
  let s = 0, n = 0;
  for (let i = 2; i < r.length; i++) { const a = r[i - 2], b = r[i - 1], c = r[i]; if (a && b && c) { s += Math.hypot(c.x - 2 * b.x + a.x, c.y - 2 * b.y + a.y) / torso; n++; } }
  return { jitter: n ? s / n : NaN, visible: r.filter(Boolean).length / (r.length || 1) };
}
/** Coefficient of variation (MAD/median) of a per-frame body length (lower = steadier unit) plus visibility rate. */
export function scaleStability(frames: PoseFrame[], key: ScaleKey, hand: 'right' | 'left', aspect: number) {
  const v = frames.map((f) => rawScale(f.lm, key, hand, aspect)).filter((x): x is number => x != null && x > 1e-4);
  const m = median(v); const mad = median(v.map((x) => Math.abs(x - m)));
  return { cv: m > 0 ? (1.4826 * mad) / m : NaN, visible: v.length / (frames.length || 1) };
}
