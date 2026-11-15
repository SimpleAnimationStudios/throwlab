/**
 * Compare "ball path views": pure helpers for the multi-view compare ball path chart.
 * Units: x/y in torso lengths (each throw's own torso length, so different resolutions / camera distances compare),
 * +x toward the target, +y up. Times in ms on each clip's own timeline unless stated.
 */
import type { Analysis } from './types';
import { eventTime, type SyncEvent } from '../lib/compareSync';

export type PathView = 'release' | 'full' | 'side' | 'timing' | 'animated';
export const PATH_VIEWS: { value: PathView; label: string }[] = [
  { value: 'release', label: 'Release-aligned' },
  { value: 'full', label: 'Full motion' },
  { value: 'side', label: 'Side by side' },
  { value: 'timing', label: 'Timing' },
  { value: 'animated', label: 'Animated' },
];
export const isPathView = (v: unknown): v is PathView => PATH_VIEWS.some((p) => p.value === v);

export type TimeAlign = 'sync' | 'start' | 'none';
export const isTimeAlign = (v: unknown): v is TimeAlign => v === 'sync' || v === 'start' || v === 'none';
export type TimingMetric = 'distance' | 'speed';

export interface FullPoint { t: number; x: number; y: number; conf: number; flight: boolean; weak: boolean }

/** Release time actually used (manual override wins). */
export const releaseT = (a: Analysis) => a.releaseOverride ?? a.events.release;
/** Path start time (in-hands hold, or whatever start the earlier path-start options chose). */
export const pathStartT = (a: Analysis): number | null => a.ballPathStart ?? (a.ball.length ? a.ball[0].t : null);

/**
 * Full-motion normalized path: start → release (+ optional post-release flight).
 * origin 'start' = path start point at (0,0); 'release' = release point at (0,0).
 */
export function normalizeFull(a: Analysis, opts: { flight?: boolean; origin?: 'start' | 'release' } = {}): FullPoint[] {
  const pts = a.ball.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (!pts.length || !(a.torsoLen > 0) || !(a.height > 0)) return [];
  const rel = releaseT(a);
  const fl = opts.flight ? (a.ballFlight ?? []).filter((p) => p.t > pts[pts.length - 1].t) : [];
  const all = [...pts.map((p) => ({ p, flight: false })), ...fl.map((p) => ({ p, flight: true }))];
  const o = opts.origin === 'release' ? (pts.find((p) => p.t >= rel) ?? pts[pts.length - 1]) : pts[0];
  const aspect = a.width / a.height, dir = a.throwDir || 1;
  return all.map(({ p, flight }) => ({
    t: p.t,
    x: ((p.x - o.x) * aspect * dir) / a.torsoLen,
    y: -(p.y - o.y) / a.torsoLen,
    conf: p.conf,
    flight,
    weak: p.source === 'interp' || p.source === 'predicted' || p.conf < 0.35,
  }));
}

export interface SeriesPoint { t: number; s: number; x: number; y: number; v: number; flight: boolean }

/** Time series: cumulative distance along path s (torso lengths), x(t), y(t), speed v (torso lengths / s, central difference). */
export function buildSeries(pts: FullPoint[]): SeriesPoint[] {
  const out: SeriesPoint[] = [];
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    if (i > 0) s += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    out.push({ t: pts[i].t, s, x: pts[i].x, y: pts[i].y, v: 0, flight: pts[i].flight });
  }
  for (let i = 0; i < out.length; i++) {
    const a = out[Math.max(0, i - 1)], b = out[Math.min(out.length - 1, i + 1)];
    const dt = b.t - a.t;
    out[i].v = dt > 0 ? ((b.s - a.s) / dt) * 1000 : 0;
  }
  return out;
}

/** Time shift (ms on the clip's own axis) subtracted from t for the timing view. null = cannot align (falls back to 0). */
export function alignShift(a: Analysis, mode: TimeAlign, ev: SyncEvent): number {
  if (mode === 'none') return 0;
  if (mode === 'start') return pathStartT(a) ?? 0;
  return eventTime(a, ev) ?? releaseT(a);
}

/** Duration from path start to release (ms), null when no path. */
export function startToRelease(a: Analysis): number | null {
  const s = pathStartT(a);
  if (s == null || !a.ball.length) return null;
  const r = releaseT(a);
  return Number.isFinite(r) && r >= s ? r - s : null;
}

export const durationDiff = (a: number | null, b: number | null) => (a != null && b != null ? a - b : null);

export interface PathMarker { key: 'start' | 'handsBreak' | 'footPlant' | 'maxLayback' | 'release'; label: string; t: number }
export function pathMarkers(a: Analysis): PathMarker[] {
  const e = a.events;
  const raw: [PathMarker['key'], string, number | null | undefined][] = [
    ['start', 'start', pathStartT(a)],
    ['handsBreak', 'hands break', e.handsBreak],
    ['footPlant', 'foot plant', e.footPlant],
    ['maxLayback', 'max layback', e.maxLayback],
    ['release', 'release', releaseT(a)],
  ];
  return raw.filter((r) => r[2] != null && Number.isFinite(r[2])).map(([key, label, t]) => ({ key, label, t: t as number }));
}

/** Linear interpolation of a value over a time-sorted series. Clamped (holds) outside. */
export function sampleAt<T extends { t: number }>(pts: T[], t: number, get: (p: T) => number): number | null {
  if (!pts.length) return null;
  if (t <= pts[0].t) return get(pts[0]);
  if (t >= pts[pts.length - 1].t) return get(pts[pts.length - 1]);
  let lo = 0, hi = pts.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (pts[m].t <= t) lo = m; else hi = m; }
  const f = (t - pts[lo].t) / (pts[hi].t - pts[lo].t || 1);
  return get(pts[lo]) + (get(pts[hi]) - get(pts[lo])) * f;
}

export interface DotPos { x: number; y: number; hold: 'before' | 'after' | null; idx: number }
/** Moving-dot position at clip time t: before the path start it waits at the start, after the end it stays at the end. */
export function dotAt(pts: { t: number; x: number; y: number }[], t: number): DotPos | null {
  if (!pts.length) return null;
  const hold = t < pts[0].t ? 'before' : t > pts[pts.length - 1].t ? 'after' : null;
  let idx = 0;
  while (idx < pts.length - 1 && pts[idx + 1].t <= t) idx++;
  return { x: sampleAt(pts, t, (p) => p.x)!, y: sampleAt(pts, t, (p) => p.y)!, hold, idx };
}

/** Shared bounds for a set of paths (for same-scale side-by-side). */
export function pathBounds(paths: { x: number; y: number }[][], pad = 0.35) {
  let x0 = -1, x1 = 1, y0 = -1, y1 = 1;
  for (const p of paths) for (const q of p) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
  return { x0: x0 - pad, x1: x1 + pad, y0: y0 - pad, y1: y1 + pad };
}
