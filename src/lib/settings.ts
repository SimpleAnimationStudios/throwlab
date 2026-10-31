export interface Settings {
  activeReferenceId: string | null;
  model: 'lite' | 'full';
  onboarded: boolean;
  overlays: { skeleton: boolean; ball: boolean; angles: boolean; phaseLabel: boolean };
  /** false = "Motion only": the video image is hidden (it keeps playing in sync) and only the overlays are drawn on a clean backdrop. */
  showVideo: boolean;
  /** Draw stored post-release points (dimmed) after the release. Default OFF: the ball path ends at release. */
  showPostRelease: boolean;
}

const KEY = 'throwlab.settings.v1';
const DEFAULTS: Settings = {
  activeReferenceId: null,
  model: 'full',
  onboarded: false,
  overlays: { skeleton: true, ball: true, angles: false, phaseLabel: true },
  showVideo: true,
  showPostRelease: false,
};

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    const s = JSON.parse(raw);
    return { ...DEFAULTS, ...s, showVideo: s.showVideo !== false, showPostRelease: s.showPostRelease === true, overlays: { ...DEFAULTS.overlays, ...(s.overlays || {}) } };
  } catch {
    return DEFAULTS;
  }
}

export function saveSettings(s: Settings) {
  localStorage.setItem(KEY, JSON.stringify(s));
}
