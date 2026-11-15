/**
 * Manual timing model for the Sequence Map (v11).
 *
 * The detector's phases / moments / events stay untouched in `a.phases`, `a.moments`, `a.events` ("auto").
 * The user's edits live in `a.manualTiming` and are layered on top by `effectiveTiming` / `withTiming`.
 * Release and the ball-path start reuse the existing overrides (`releaseOverride`, `pathStartOverride`), so
 * "Mark release here" / "Mark path start here" on the Ball tab and dragging those markers on the Sequence Map
 * are the same edit.
 *
 * Every helper here is pure: it returns a new Analysis and never mutates its input.
 */
import { rebuildBall } from './analyze';
import { pathStartInfo, reconcileRelease } from './ballPath';
import { nearestIndex } from './signal';
import {
  Analysis, MOMENT_META, Moment, MomentKey, PHASE_META, PHASE_ORDER, Phase, PhaseKey, ThrowEvents,
} from './types';

export interface TimeSpan { start: number; end: number }

/** Marker lines / moments that can be set by hand. */
export type MarkKey = 'upper90' | 'footPlant' | 'maxLayback' | 'release' | 'pathStart';
/** Anything on the Sequence Map. */
export type ItemKey = PhaseKey | MarkKey;

export interface ManualTiming {
  /** Manually set phase spans (ms from clip start). `null` = the user removed this block. */
  phases?: Partial<Record<PhaseKey, TimeSpan | null>>;
  /** Manually set moments / marker lines (ms). `null` = removed (only Upper 90 and Front-Foot Plant can be removed). */
  marks?: Partial<Record<'upper90' | 'footPlant' | 'maxLayback', number | null>>;
  /** Last edit (epoch ms), informational. */
  updatedAt?: number;
}

export type ItemStatus = 'auto' | 'manual' | 'removed' | 'missing';

export const MARK_ORDER: MarkKey[] = ['pathStart', 'footPlant', 'upper90', 'maxLayback', 'release'];
export const ITEM_ORDER: ItemKey[] = [...PHASE_ORDER.slice(0, 5), 'upper90', ...PHASE_ORDER.slice(5)];

export const MARK_META: Record<MarkKey, { label: string; short: string; color: string; removable: boolean; term?: string; desc: string }> = {
  upper90: { label: 'Upper 90 Position', short: 'Upper 90', color: MOMENT_META.upper90.color, removable: true, term: 'upper90', desc: MOMENT_META.upper90.desc },
  footPlant: { label: 'Front-Foot Plant', short: 'Plant', color: '#93c5fd', removable: true, term: 'footPlant', desc: 'Front foot lands (vertical line across all lanes).' },
  maxLayback: { label: 'Max Layback', short: 'Layback', color: '#fda4af', removable: false, term: 'maxLayback', desc: 'Throwing hand furthest back (vertical line across all lanes).' },
  release: { label: 'Release', short: 'Release', color: '#ffffff', removable: false, term: 'release', desc: 'Ball leaves the hand. The ball path ends here.' },
  pathStart: { label: 'Ball path start', short: 'Path start', color: '#c8ff3d', removable: false, desc: 'Where the drawn ball path begins (same as “Mark path start here”).' },
};

export const isPhaseKey = (k: string): k is PhaseKey => (PHASE_ORDER as string[]).includes(k);
export const isMarkKey = (k: string): k is MarkKey => k in MARK_META;
export const itemLabel = (k: ItemKey) => (isPhaseKey(k) ? PHASE_META[k].label : MARK_META[k].label);
export const itemColor = (k: ItemKey) => (isPhaseKey(k) ? PHASE_META[k].color : MARK_META[k].color);

const r2 = (t: number) => Math.round(t * 100) / 100;

// ---------------------------------------------------------------- frames

export const frameMsOf = (a: Pick<Analysis, 'fps'>) => 1000 / (a.fps || 30);
const frameTimes = (a: Pick<Analysis, 'frames' | 'fps' | 'durationMs'>) =>
  a.frames.length ? a.frames.map((f) => f.t) : Array.from({ length: Math.max(1, Math.round(a.durationMs / frameMsOf(a))) }, (_, i) => i * frameMsOf(a));

/** Last selectable time (the last frame). */
export function lastFrameT(a: Pick<Analysis, 'frames' | 'fps' | 'durationMs'>) {
  const ts = frameTimes(a);
  return ts[ts.length - 1] ?? 0;
}
/** Snap a time (ms) to the nearest video / pose frame and clamp to the clip. */
export function snapToFrame(a: Pick<Analysis, 'frames' | 'fps' | 'durationMs'>, t: number): number {
  const ts = frameTimes(a);
  return ts[nearestIndex(ts, t)];
}
/** 1-based frame number for a time (matches the "frame N/M" read-out). */
export function frameOf(a: Pick<Analysis, 'frames' | 'fps' | 'durationMs'>, t: number): number {
  return nearestIndex(frameTimes(a), t) + 1;
}
/** Time (ms) of a 1-based frame number (clamped). */
export function timeOfFrame(a: Pick<Analysis, 'frames' | 'fps' | 'durationMs'>, n: number): number {
  const ts = frameTimes(a);
  return ts[Math.max(0, Math.min(ts.length - 1, Math.round(n) - 1))];
}
/** Move a time by n frames (snapped). */
export function stepFrames(a: Pick<Analysis, 'frames' | 'fps' | 'durationMs'>, t: number, n: number): number {
  return timeOfFrame(a, frameOf(a, t) + n);
}

/** Snap and order a span; keeps at least one frame between start and end; clamps to the clip. */
export function normalizeSpan(a: Pick<Analysis, 'frames' | 'fps' | 'durationMs'>, s: TimeSpan): TimeSpan {
  let start = snapToFrame(a, Math.min(s.start, s.end)), end = snapToFrame(a, Math.max(s.start, s.end));
  if (end <= start) {
    const ne = stepFrames(a, start, 1);
    if (ne > start) end = ne; else start = stepFrames(a, end, -1);
  }
  return { start, end };
}

// ---------------------------------------------------------------- effective timing

export interface EffectiveTiming {
  phases: Phase[];
  moments: Moment[];
  events: ThrowEvents;
  pathStart: number | null;
  status: Record<ItemKey, ItemStatus>;
  /** True when any item is manual / removed. */
  edited: boolean;
}

const cache = new WeakMap<Analysis, EffectiveTiming>();

/** Auto phases / moments / events with the user's manual timings layered on top. */
export function effectiveTiming(a: Analysis): EffectiveTiming {
  const hit = cache.get(a);
  if (hit) return hit;
  const mt = a.manualTiming ?? {};
  const status = {} as Record<ItemKey, ItemStatus>;
  const phases: Phase[] = [];
  for (const k of PHASE_ORDER) {
    const auto = a.phases.find((p) => p.key === k);
    const man = mt.phases && k in mt.phases ? mt.phases[k] : undefined;
    if (man === null) { status[k] = 'removed'; continue; }
    if (man) {
      const meta = PHASE_META[k];
      phases.push({ key: k, label: meta.label, lane: meta.lane, start: man.start, end: man.end, duration: man.end - man.start, confidence: 1, manual: true, note: 'Set manually on the Sequence Map' });
      status[k] = 'manual';
    } else if (auto) { phases.push(auto); status[k] = 'auto'; } else status[k] = 'missing';
  }
  const moments: Moment[] = [];
  const u = a.moments?.find((m) => m.key === 'upper90');
  const mu = mt.marks && 'upper90' in mt.marks ? mt.marks.upper90 : undefined;
  if (mu === null) status.upper90 = 'removed';
  else if (mu != null) { moments.push({ ...(u ?? {}), key: 'upper90' as MomentKey, label: 'Upper 90 Position', lane: 'arm', t: mu, confidence: 1, approx: false, manual: true }); status.upper90 = 'manual'; }
  else if (u) { moments.push(u); status.upper90 = 'auto'; } else status.upper90 = 'missing';
  for (const m of a.moments ?? []) if (m.key !== 'upper90') moments.push(m);

  const events: ThrowEvents = { ...a.events };
  const fp = mt.marks && 'footPlant' in mt.marks ? mt.marks.footPlant : undefined;
  if (fp === null) { events.footPlant = null; status.footPlant = 'removed'; }
  else if (fp != null) { events.footPlant = fp; status.footPlant = 'manual'; }
  else status.footPlant = a.events.footPlant != null ? 'auto' : 'missing';
  const ml = mt.marks?.maxLayback;
  if (ml != null) { events.maxLayback = ml; status.maxLayback = 'manual'; } else status.maxLayback = 'auto';
  status.release = a.releaseOverride != null ? 'manual' : 'auto';
  status.pathStart = a.pathStartOverride != null ? 'manual' : 'auto';
  const edited = Object.values(status).some((s) => s === 'manual' || s === 'removed');
  const res: EffectiveTiming = { phases, moments, events, pathStart: a.ballPathStart ?? null, status, edited };
  cache.set(a, res);
  return res;
}

const viewCache = new WeakMap<Analysis, Analysis>();
/** The analysis as every view should see it: phases / moments / events replaced by the effective (manual-aware) ones. */
export function withTiming(a: Analysis): Analysis;
export function withTiming(a: Analysis | undefined): Analysis | undefined;
export function withTiming(a: Analysis | undefined): Analysis | undefined {
  if (!a) return a;
  if (!a.manualTiming) return a;
  const hit = viewCache.get(a);
  if (hit) return hit;
  const e = effectiveTiming(a);
  const v = { ...a, phases: e.phases, moments: e.moments, events: e.events };
  viewCache.set(a, v);
  return v;
}

/** Current (effective) time of a marker, or null. */
export function markTime(a: Analysis, k: MarkKey): number | null {
  const e = effectiveTiming(a);
  if (k === 'upper90') return e.moments.find((m) => m.key === 'upper90')?.t ?? null;
  if (k === 'pathStart') return a.ballPathStart ?? null;
  if (k === 'footPlant') return e.events.footPlant;
  return e.events[k];
}
/** Current (effective) span of a phase, or null. */
export function phaseSpan(a: Analysis, k: PhaseKey): TimeSpan | null {
  const p = effectiveTiming(a).phases.find((x) => x.key === k);
  return p ? { start: p.start, end: p.end } : null;
}
/** The auto-detected value of an item (null = not detected). */
export function autoValue(a: Analysis, k: ItemKey): TimeSpan | number | null {
  if (isPhaseKey(k)) { const p = a.phases.find((x) => x.key === k); return p ? { start: p.start, end: p.end } : null; }
  if (k === 'upper90') return a.moments?.find((m) => m.key === 'upper90')?.t ?? null;
  if (k === 'release') {
    if (a.releaseOverride == null) return a.events.release;
    return reconcileRelease(a.releaseInfo?.wristT ?? a.events.release, a.ballSeparation ?? null, { manualT: null, frameMs: frameMsOf(a) }).t;
  }
  if (k === 'pathStart') {
    if (a.pathStartOverride == null) return a.ballPathStart ?? null;
    return pathStartInfo(a.frames, a.events, { hand: a.handedness, torsoLen: a.torsoLen, aspect: (a.width || 16) / (a.height || 9), backstrokeStart: phaseSpan(a, 'backstroke')?.start ?? null, mode: a.pathStartMode ?? 'ballInHands', override: null }).t;
  }
  return a.events[k];
}

// ---------------------------------------------------------------- edits (pure)

const touch = (mt: ManualTiming | undefined, now: number): ManualTiming => ({ phases: { ...(mt?.phases ?? {}) }, marks: { ...(mt?.marks ?? {}) }, updatedAt: now });
const tidy = (mt: ManualTiming): ManualTiming | undefined => {
  const phases = mt.phases && Object.keys(mt.phases).length ? mt.phases : undefined;
  const marks = mt.marks && Object.keys(mt.marks).length ? mt.marks : undefined;
  return phases || marks ? { ...(phases ? { phases } : {}), ...(marks ? { marks } : {}), ...(mt.updatedAt ? { updatedAt: mt.updatedAt } : {}) } : undefined;
};
const finish = (a: Analysis, patch: Partial<Analysis>, ball: boolean): Analysis => {
  const next: Analysis = { ...a, events: { ...a.events }, ...patch };
  if (!next.manualTiming) delete next.manualTiming;
  return ball ? rebuildBall(next) : next;
};

/** Set a phase block (snapped to frames). */
export function setPhase(a: Analysis, k: PhaseKey, span: TimeSpan, now = Date.now()): Analysis {
  const s = normalizeSpan(a, span);
  const mt = touch(a.manualTiming, now);
  mt.phases![k] = { start: r2(s.start), end: r2(s.end) };
  // Backstroke start feeds the "hands break" ball-path start, so rebuild the path when it changes.
  return finish(a, { manualTiming: tidy(mt) }, k === 'backstroke');
}

/** Set a marker / moment (snapped). Release and path start go through the existing overrides and rebuild the ball path. */
export function setMark(a: Analysis, k: MarkKey, t: number, now = Date.now()): Analysis {
  const s = r2(snapToFrame(a, t));
  if (k === 'release') return finish(a, { releaseOverride: s }, true);
  if (k === 'pathStart') return finish(a, { pathStartOverride: s }, true);
  const mt = touch(a.manualTiming, now);
  mt.marks![k] = s;
  return finish(a, { manualTiming: tidy(mt) }, false);
}

/** Set any item: a span for phases, a time for markers. */
export function setItem(a: Analysis, k: ItemKey, v: TimeSpan | number, now = Date.now()): Analysis {
  if (isPhaseKey(k)) return setPhase(a, k, typeof v === 'number' ? { start: v, end: v } : v, now);
  return setMark(a, k, typeof v === 'number' ? v : v.start, now);
}

/** Remove a block / marker from the map (stored as null so it stays removed even if auto detected it). */
export function removeItem(a: Analysis, k: ItemKey, now = Date.now()): Analysis {
  if (isMarkKey(k) && !MARK_META[k].removable) return resetItem(a, k);
  const mt = touch(a.manualTiming, now);
  if (isPhaseKey(k)) mt.phases![k] = null; else (mt.marks as Record<string, number | null>)[k] = null;
  return finish(a, { manualTiming: tidy(mt) }, k === 'backstroke');
}

/** Back to the auto-detected value. */
export function resetItem(a: Analysis, k: ItemKey, now = Date.now()): Analysis {
  if (k === 'release') return finish(a, { releaseOverride: null }, true);
  if (k === 'pathStart') return finish(a, { pathStartOverride: null }, true);
  const mt = touch(a.manualTiming, now);
  if (isPhaseKey(k)) delete mt.phases![k]; else delete (mt.marks as Record<string, unknown>)[k];
  return finish(a, { manualTiming: tidy(mt) }, k === 'backstroke');
}

/** Everything back to auto, including the release and path-start overrides. */
export function resetAll(a: Analysis): Analysis {
  return finish(a, { manualTiming: undefined, releaseOverride: null, pathStartOverride: null }, true);
}

/** Default span for a block dropped on the map at time t: the auto span if known, else ~0.3 s from t. */
export function defaultSpanAt(a: Analysis, k: PhaseKey, t: number): TimeSpan {
  const auto = a.phases.find((p) => p.key === k);
  const dur = auto ? auto.end - auto.start : 300;
  const start = Math.max(0, Math.min(t, lastFrameT(a) - dur));
  return normalizeSpan(a, { start, end: start + dur });
}

// ---------------------------------------------------------------- validation (JSON / IndexedDB input)

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** Validate an untrusted manualTiming object; returns undefined when empty or invalid. */
export function parseManualTiming(raw: unknown, durationMs = Infinity): ManualTiming | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const inClip = (t: number) => t >= 0 && t <= durationMs + 1;
  const out: ManualTiming = {};
  if (typeof r.phases === 'object' && r.phases && !Array.isArray(r.phases)) {
    const ph: NonNullable<ManualTiming['phases']> = {};
    for (const k of PHASE_ORDER) {
      if (!Object.prototype.hasOwnProperty.call(r.phases, k)) continue;
      const v = (r.phases as Record<string, unknown>)[k];
      if (v === null) ph[k] = null;
      else if (typeof v === 'object' && v && fin((v as any).start) && fin((v as any).end) && (v as any).end > (v as any).start && inClip((v as any).start) && inClip((v as any).end)) ph[k] = { start: (v as any).start, end: (v as any).end };
    }
    if (Object.keys(ph).length) out.phases = ph;
  }
  if (typeof r.marks === 'object' && r.marks && !Array.isArray(r.marks)) {
    const mk: NonNullable<ManualTiming['marks']> = {};
    for (const k of ['upper90', 'footPlant', 'maxLayback'] as const) {
      if (!Object.prototype.hasOwnProperty.call(r.marks, k)) continue;
      const v = (r.marks as Record<string, unknown>)[k];
      if (v === null && k !== 'maxLayback') mk[k] = null;
      else if (fin(v) && inClip(v)) mk[k] = v;
    }
    if (Object.keys(mk).length) out.marks = mk;
  }
  if (!out.phases && !out.marks) return undefined;
  if (fin(r.updatedAt)) out.updatedAt = r.updatedAt;
  return out;
}

/** Timing read-out (ms) computed from the effective timings. */
export function timingSummary(a: Analysis) {
  const e = effectiveTiming(a);
  const ev = e.events, rel = ev.release;
  const u90 = e.moments.find((m) => m.key === 'upper90')?.t ?? null;
  const ph = (k: PhaseKey) => e.phases.find((p) => p.key === k) ?? null;
  const fs = ph('frontStride');
  return {
    strideToRelease: fs ? rel - fs.start : null,
    plantToRelease: ev.footPlant != null ? rel - ev.footPlant : null,
    upper90ToRelease: u90 != null ? rel - u90 : null,
    plantToUpper90: u90 != null && ev.footPlant != null ? u90 - ev.footPlant : null,
    laybackToRelease: rel - ev.maxLayback,
    pathStartToRelease: a.ballPathStart != null ? rel - a.ballPathStart : null,
  };
}

const recCache = new WeakMap<object, object>();
/** A read-only view of a session record whose analysis uses the effective timings (for Compare / Library / exports). */
export function viewRecord<T extends { analysis?: Analysis }>(r: T): T {
  if (!r.analysis?.manualTiming) return r;
  const hit = recCache.get(r) as T | undefined;
  if (hit) return hit;
  const v = { ...r, analysis: withTiming(r.analysis) };
  recCache.set(r, v);
  return v;
}
