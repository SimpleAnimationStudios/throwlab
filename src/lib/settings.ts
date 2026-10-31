import type { PairSync, SyncEvent, SyncMode } from './compareSync';

export interface Settings {
  activeReferenceId: string | null;
  model: 'lite' | 'full';
  onboarded: boolean;
  overlays: { skeleton: boolean; ball: boolean; angles: boolean; phaseLabel: boolean };
  /** false = "Motion only": the video image is hidden (it keeps playing in sync) and only the overlays are drawn on a clean backdrop. */
  showVideo: boolean;
  /** Draw stored post-release points (dimmed) after the release. Default OFF: the ball path ends at release. */
  showPostRelease: boolean;
  /** Compare: sync mode, auto-sync event, per-pair manual offsets/marks (key `${a}|${b}`). */
  compareSyncMode: SyncMode;
  compareSyncEvent: SyncEvent;
  comparePairs: Record<string, PairSync>;
}

const KEY = 'throwlab.settings.v1';
const DEFAULTS: Settings = {
  activeReferenceId: null,
  model: 'full',
  onboarded: false,
  overlays: { skeleton: true, ball: true, angles: false, phaseLabel: true },
  showVideo: true,
  showPostRelease: false,
  compareSyncMode: 'auto',
  compareSyncEvent: 'release',
  comparePairs: {},
};

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    const s = JSON.parse(raw);
    return { ...DEFAULTS, ...s, showVideo: s.showVideo !== false, showPostRelease: s.showPostRelease === true,
      compareSyncMode: ['auto', 'manual', 'independent'].includes(s.compareSyncMode) ? s.compareSyncMode : 'auto',
      compareSyncEvent: ['release', 'footPlant', 'maxLayback', 'handsBreak', 'pathStart'].includes(s.compareSyncEvent) ? s.compareSyncEvent : 'release',
      comparePairs: s.comparePairs && typeof s.comparePairs === 'object' ? s.comparePairs : {}, overlays: { ...DEFAULTS.overlays, ...(s.overlays || {}) } };
  } catch {
    return DEFAULTS;
  }
}

export function saveSettings(s: Settings) {
  localStorage.setItem(KEY, JSON.stringify(s));
}
