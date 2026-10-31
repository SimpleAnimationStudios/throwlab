import { Settings } from '../lib/settings';

export type OverlayKey = 'skeleton' | 'ball' | 'angles';

/**
 * Overlay toggle buttons (Skeleton / Ball / Angles / Video).
 * "Video" off = Motion only: the video image is hidden and only the overlays play.
 */
export function OverlayToggles({ overlays, showVideo, onToggle, onToggleVideo, keys = true, videoNote }: {
  overlays: Settings['overlays'];
  showVideo: boolean;
  onToggle: (k: OverlayKey) => void;
  onToggleVideo: () => void;
  /** Show the keyboard shortcut in the tooltip. */
  keys?: boolean;
  /** Extra tooltip text for the Video button (e.g. why it is temporarily forced on). */
  videoNote?: string;
}) {
  const k = (s: string) => (keys ? ` (${s})` : '');
  return (
    <>
      <button className={`btn sm ${overlays.skeleton ? 'on' : ''}`} aria-pressed={overlays.skeleton} onClick={() => onToggle('skeleton')} title={`Skeleton${k('S')}`}>Skeleton</button>
      <button className={`btn sm ${overlays.ball ? 'on' : ''}`} aria-pressed={overlays.ball} onClick={() => onToggle('ball')} title={`Ball trail${k('B')}`}>Ball</button>
      <button className={`btn sm ${overlays.angles ? 'on' : ''}`} aria-pressed={overlays.angles} onClick={() => onToggle('angles')} title={`Joint angles${k('A')}`}>Angles</button>
      <button className={`btn sm ${showVideo ? 'on' : ''}`} aria-pressed={showVideo} data-testid="toggle-video" onClick={onToggleVideo}
        title={`${showVideo ? 'Hide the video and show motion only (skeleton, ball, angles)' : 'Show the video again'}${k('V')}${videoNote ? ` — ${videoNote}` : ''}`}>Video</button>
    </>
  );
}
