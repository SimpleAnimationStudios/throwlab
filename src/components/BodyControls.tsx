import { useStore } from '../store';
import { ANCHORS, FIGURE_MOMENTS, SCALES, type AnchorKey, type FigureMode, type FigureMoment, type ScaleKey } from '../analysis/bodyFrame';
import { Segmented } from './ui';

/** Shared controls for the ball path graphs: coordinates, reference point, scale, background figure. */
export function BodyControls({ compare }: { compare?: boolean }) {
  const { settings: s, setSettings } = useStore();
  const body = s.pathCoords === 'body';
  const figOpts: { value: FigureMode; label: string }[] = compare
    ? [{ value: 'off', label: 'Off' }, { value: 'you', label: 'Your throw' }, { value: 'ref', label: 'Reference' }, { value: 'both', label: 'Both' }]
    : [{ value: 'off', label: 'Off' }, { value: 'both', label: 'On' }];
  const figVal: FigureMode = compare ? s.pathFigure : s.pathFigure === 'off' ? 'off' : 'both';
  return (
    <div className="col" style={{ gap: 6, marginBottom: 10, fontSize: 12 }} data-testid="body-controls">
      <div className="row wrap" style={{ gap: 8, alignItems: 'center' }}>
        <span className="faint">Path coordinates</span>
        <Segmented ariaLabel="Path coordinates" value={s.pathCoords} onChange={(v) => setSettings({ pathCoords: v })} options={[{ value: 'body', label: 'Body-relative' }, { value: 'camera', label: 'Camera (raw)' }]} />
        {body && <>
          <label className="faint">Reference point <select data-testid="anchor-select" value={s.pathAnchor} onChange={(e) => setSettings({ pathAnchor: e.target.value as AnchorKey })}>{ANCHORS.map((a) => <option key={a.value} value={a.value}>{a.label}{a.value === 'head' ? ' (default)' : ''}</option>)}</select></label>
          <label className="faint">Scale <select data-testid="scale-select" value={s.pathScale} onChange={(e) => setSettings({ pathScale: e.target.value as ScaleKey })}>{SCALES.map((a) => <option key={a.value} value={a.value}>{a.label}{a.value === 'torso' ? ' (default)' : ''}</option>)}</select></label>
          <label className="faint"><input type="checkbox" checked={s.pathRings} onChange={(e) => setSettings({ pathRings: e.target.checked })} data-testid="rings-toggle" /> distance rings</label>
        </>}
      </div>
      <div className="row wrap" style={{ gap: 8, alignItems: 'center' }}>
        <span className="faint">Background figure</span>
        <Segmented ariaLabel="Background figure" value={figVal} onChange={(v) => setSettings({ pathFigure: v })} options={figOpts} />
        {figVal !== 'off' && <label className="faint">Pose moment <select data-testid="moment-select" value={s.pathFigureMoment} onChange={(e) => setSettings({ pathFigureMoment: e.target.value as FigureMoment })}>{FIGURE_MOMENTS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</select></label>}
      </div>
      <div className="faint" data-testid="body-explain">{body
        ? 'Body-relative: the ball is measured from the thrower’s head (or the point you pick) and sized by their body, so different QBs, cameras and step-ups plot at the same scale.'
        : 'Camera (raw): image positions from the first ball point, sized by torso length. Step-ups and camera moves stay in the path.'}</div>
    </div>
  );
}
