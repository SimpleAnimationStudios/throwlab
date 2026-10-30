export interface Settings {
  activeReferenceId: string | null;
  model: 'lite' | 'full';
  onboarded: boolean;
  overlays: { skeleton: boolean; ball: boolean; angles: boolean; phaseLabel: boolean };
}

const KEY = 'throwlab.settings.v1';
const DEFAULTS: Settings = {
  activeReferenceId: null,
  model: 'full',
  onboarded: false,
  overlays: { skeleton: true, ball: true, angles: false, phaseLabel: true },
};

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    const s = JSON.parse(raw);
    return { ...DEFAULTS, ...s, overlays: { ...DEFAULTS.overlays, ...(s.overlays || {}) } };
  } catch {
    return DEFAULTS;
  }
}

export function saveSettings(s: Settings) {
  localStorage.setItem(KEY, JSON.stringify(s));
}
