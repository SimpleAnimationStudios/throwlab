/**
 * Compare-mode synchronisation (pure, unit-tested).
 *
 * Master time τ (ms) lives on clip A's axis, measured from A's sync point (`syncA`):
 *   tA = τ + syncA,  tB = τ + syncA + offset   (offset = B-time − A-time at the aligned instant)
 * Auto: offset = event(B) − event(A). Manual: user-set offset. Independent: offset 0, syncA 0
 * (both clips play from their own starts).
 * The master range is the UNION of both full clips; a clip outside its own range holds its first/last frame.
 */
import type { Analysis } from '../analysis/types';

export type SyncMode = 'auto' | 'manual' | 'independent';
export type SyncEvent = 'release' | 'footPlant' | 'maxLayback' | 'handsBreak' | 'pathStart';

export const SYNC_EVENTS: { value: SyncEvent; label: string }[] = [
  { value: 'release', label: 'Release' },
  { value: 'footPlant', label: 'Front-foot plant' },
  { value: 'maxLayback', label: 'Max layback' },
  { value: 'handsBreak', label: 'Hands break / start of motion' },
  { value: 'pathStart', label: 'Ball path start' },
];
export const syncEventLabel = (e: SyncEvent) => SYNC_EVENTS.find((x) => x.value === e)?.label ?? e;

/** Time (ms) of a sync event in a clip; null when it was not detected. Never invented. */
export function eventTime(a: Analysis, ev: SyncEvent): number | null {
  const e = a.events;
  const ok = (v: number | null | undefined) => (v != null && Number.isFinite(v) ? v : null);
  switch (ev) {
    case 'release': return ok(a.releaseOverride ?? e.release);
    case 'footPlant': return ok(e.footPlant);
    case 'maxLayback': return ok(e.maxLayback);
    case 'handsBreak': return ok(e.handsBreak) ?? ok(e.motionStart);
    case 'pathStart': return ok(a.ballPathStart) ?? (a.ball.length ? a.ball[0].t : null);
  }
}

export interface AutoSync {
  /** Event actually used for alignment. */
  used: SyncEvent;
  syncA: number;
  syncB: number;
  offset: number;
  /** Set when the requested event was missing in one/both clips. */
  notice: string | null;
}

/** Auto alignment with graceful fallback: requested event → release → clip starts. */
export function computeAutoSync(a: Analysis, b: Analysis, ev: SyncEvent): AutoSync {
  const ta = eventTime(a, ev), tb = eventTime(b, ev);
  if (ta != null && tb != null) return { used: ev, syncA: ta, syncB: tb, offset: tb - ta, notice: null };
  const which = ta == null && tb == null ? 'either clip' : ta == null ? 'the athlete clip' : 'the reference clip';
  const ra = eventTime(a, 'release'), rb = eventTime(b, 'release');
  if (ev !== 'release' && ra != null && rb != null)
    return { used: 'release', syncA: ra, syncB: rb, offset: rb - ra, notice: `${syncEventLabel(ev)} was not detected in ${which}, so the clips are aligned on Release instead. Use Manual to pick the frames yourself.` };
  return { used: ev, syncA: 0, syncB: 0, offset: 0, notice: `${syncEventLabel(ev)} was not detected in ${which}; clips are aligned at their starts. Use Manual to pick the frames yourself.` };
}

export interface SyncState { mode: SyncMode; syncA: number; offset: number }

/** Master range (τ) spanning the full union of both clips. */
export function unionRange(durA: number, durB: number, s: SyncState): [number, number] {
  const lo = Math.min(0, -s.offset) - s.syncA + 0; // +0 normalises −0
  const hi = Math.max(durA, durB - s.offset) - s.syncA;
  return [lo, Math.max(lo + 1, hi)];
}

export interface ClipTime { t: number; hold: 'start' | 'end' | null }

/** Clip time for master τ; clamps to [0, dur] and reports which end is being held. */
export function clipTimes(tau: number, s: SyncState, durA: number, durB: number): { a: ClipTime; b: ClipTime } {
  const c = (t: number, d: number): ClipTime => (t < 0 ? { t: 0, hold: 'start' } : t > d ? { t: d, hold: 'end' } : { t, hold: null });
  return { a: c(tau + s.syncA, durA), b: c(tau + s.syncA + s.offset, durB) };
}

/** Master τ that puts clip A (or B) at clip time t. */
export const tauForClip = (which: 'a' | 'b', t: number, s: SyncState) => t - s.syncA - (which === 'b' ? s.offset : 0);

/** Snap a value to a clip's frame grid. */
export const snapFrame = (t: number, fps: number) => Math.round((t * fps) / 1000) * (1000 / fps);

/** Manual offset after the user marked sync frames in each clip. */
export const offsetFromMarks = (markA: number, markB: number) => markB - markA;

/** Nudge an offset by n frames of clip B (or by ms). */
export const nudgeOffset = (offset: number, frames: number, fpsB: number) => offset + (frames * 1000) / fpsB;

/** Drift check: is the element more than `frames` frames away from where it should be? */
export const drifted = (actualMs: number, targetMs: number, fps: number, frames = 1) => Math.abs(actualMs - targetMs) > (frames * 1000) / fps;

export interface PairSync { offset?: number; markA?: number | null; markB?: number | null }
export const pairKey = (a: string, b: string) => `${a}|${b}`;
