import type { PathView, TimeAlign, TimingMetric } from '../analysis/pathViews';
import { isPathView, isTimeAlign } from '../analysis/pathViews';
import { isAnchor, isFigureMode, isFigureMoment, isScale, type AnchorKey, type FigureMode, type FigureMoment, type PathCoords, type ScaleKey } from '../analysis/bodyFrame';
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
  /** Compare ball path chart view. */
  comparePathView: PathView;
  /** Timing view: time alignment. */
  compareTimeAlign: TimeAlign;
  compareTimingMetric: TimingMetric;
  /** Full-motion views: draw post-release flight dimmed. */
  comparePathFlight: boolean;
  /** Ball path graphs: body-relative (default) or raw camera coordinates. */
  pathCoords: PathCoords;
  pathAnchor: AnchorKey;
  pathScale: ScaleKey;
  /** Faint stick figure behind the path graphs. */
  pathFigure: FigureMode;
  pathFigureMoment: FigureMoment;
  /** Faint distance rings (0.5 / 1 / 1.5 scale units) around the reference point. */
  pathRings: boolean;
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
  comparePathView: 'release',
  compareTimeAlign: 'sync',
  compareTimingMetric: 'distance',
  comparePathFlight: false,
  pathCoords: 'body',
  pathAnchor: 'head',
  pathScale: 'torso',
  pathFigure: 'both',
  pathFigureMoment: 'release',
  pathRings: true,
};

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    const s = JSON.parse(raw);
    return { ...DEFAULTS, ...s, showVideo: s.showVideo !== false, showPostRelease: s.showPostRelease === true,
      compareSyncMode: ['auto', 'manual', 'independent'].includes(s.compareSyncMode) ? s.compareSyncMode : 'auto',
      compareSyncEvent: ['release', 'footPlant', 'maxLayback', 'handsBreak', 'pathStart'].includes(s.compareSyncEvent) ? s.compareSyncEvent : 'release',
      comparePairs: s.comparePairs && typeof s.comparePairs === 'object' ? s.comparePairs : {},
      comparePathView: isPathView(s.comparePathView) ? s.comparePathView : 'release',
      compareTimeAlign: isTimeAlign(s.compareTimeAlign) ? s.compareTimeAlign : 'sync',
      compareTimingMetric: s.compareTimingMetric === 'speed' ? 'speed' : 'distance',
      comparePathFlight: s.comparePathFlight === true,
      pathCoords: s.pathCoords === 'camera' ? 'camera' : 'body',
      pathAnchor: isAnchor(s.pathAnchor) ? s.pathAnchor : 'head',
      pathScale: isScale(s.pathScale) ? s.pathScale : 'torso',
      pathFigure: isFigureMode(s.pathFigure) ? s.pathFigure : 'both',
      pathFigureMoment: isFigureMoment(s.pathFigureMoment) ? s.pathFigureMoment : 'release',
      pathRings: s.pathRings !== false, overlays: { ...DEFAULTS.overlays, ...(s.overlays || {}) } };
  } catch {
    return DEFAULTS;
  }
}

export function saveSettings(s: Settings) {
  localStorage.setItem(KEY, JSON.stringify(s));
}
