/**
 * Sequence Map side panel: Inventory (drag or tap blocks onto the map), Inspector (typed start / end in seconds
 * and frames, set at playhead, nudge, reset, remove), the list of every item with its auto / manual state,
 * "Reset all to auto" and the timing read-out computed from the map.
 */
import { Crosshair, Eraser, GripVertical, Minus, Plus, RotateCcw, SkipBack, SkipForward, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Analysis, PHASE_META, PhaseKey } from '../analysis/types';
import {
  ITEM_ORDER, ItemKey, ItemStatus, MARK_META, MARK_ORDER, MarkKey, TimeSpan, autoValue, defaultSpanAt, effectiveTiming, frameOf, isPhaseKey,
  itemColor, itemLabel, markTime, phaseSpan, removeItem, resetAll, resetItem, setItem, snapToFrame, stepFrames, timeOfFrame, timingSummary,
} from '../analysis/timing';
import { fmtNum, fmtSigned } from '../lib/format';
import { InfoButton } from './Glossary';
import type { DropPreview } from './SequenceMap';

export interface SequencePanelProps {
  a: Analysis;
  time: number;
  selected: ItemKey | null;
  onSelect: (k: ItemKey | null) => void;
  onSeek: (t: number) => void;
  /** Persist an edited analysis; msg is shown as a toast. */
  onApply: (next: Analysis, msg?: string) => void;
  /** Hit-test a screen point against the map. */
  hit: (x: number, y: number) => number | null;
  setPreview: (p: DropPreview | null) => void;
  /** Phone: show Inventory / Selected in a bottom sheet instead of side cards. */
  sheet?: { open: boolean; setOpen: (o: boolean) => void };
}

const sec = (t: number | null | undefined) => (t == null ? '—' : (t / 1000).toFixed(3));
const STATUS_TXT: Record<ItemStatus, string> = { auto: 'Auto', manual: 'Manual', removed: 'Removed', missing: 'Not detected' };
const termOf = (k: ItemKey) => (isPhaseKey(k) ? k : MARK_META[k].term);
const PALETTE: { group: string; keys: ItemKey[] }[] = [
  { group: 'Footwork', keys: ['base', 'frontStride'] },
  { group: 'Body', keys: ['shoulderRotation', 'hipDrive'] },
  { group: 'Arm', keys: ['backstroke', 'upper90', 'elbowPath', 'elbowExtension'] },
  { group: 'Marker lines', keys: ['footPlant', 'maxLayback', 'release', 'pathStart'] },
];

export function SequencePanel(p: SequencePanelProps) {
  const { a, selected } = p;
  const eff = effectiveTiming(a);
  const [confirmAll, setConfirmAll] = useState(false);
  useEffect(() => { if (!confirmAll) return; const id = setTimeout(() => setConfirmAll(false), 4000); return () => clearTimeout(id); }, [confirmAll]);

  const place = (k: ItemKey, t: number) => {
    const next = isPhaseKey(k) ? setItem(a, k, defaultSpanAt(a, k, t)) : setItem(a, k, t);
    p.onApply(next, `${itemLabel(k)} placed at ${sec(snapToFrame(a, t))} s`);
    p.onSelect(k);
  };

  const [sheetTab, setSheetTab] = useState<'blocks' | 'selected'>('blocks');
  useEffect(() => { if (p.sheet?.open) setSheetTab(selected ? 'selected' : 'blocks'); }, [selected, p.sheet?.open]);
  const chips = (g: (typeof PALETTE)[number]) => g.keys.map((k) => <PaletteChip key={k} k={k} status={eff.status[k]} {...p} onPlace={place} />);

  return (
    <>
      {!p.sheet && (
        <div className="card" data-testid="sm-inventory">
          <div className="card-h"><h3>Inventory</h3><span className="faint" style={{ fontSize: 11 }}>drag onto the map · tap = at playhead</span></div>
          <div className="card-b col" style={{ gap: 8 }}>
            {PALETTE.map((g) => (
              <div key={g.group} className="sm-pal-group">
                <div className="sm-pal-h">{g.group}</div>
                <div className="row wrap" style={{ gap: 6 }}>{chips(g)}</div>
              </div>
            ))}
          </div>
        </div>
      )}
      {p.sheet?.open && createPortal(
        <div className="m-sheet" data-testid="m-sheet" role="dialog" aria-label="Sequence Map blocks">
          <div className="m-sheet-h">
            <div className="seg" role="tablist">
              <button role="tab" className={sheetTab === 'blocks' ? 'active' : ''} onClick={() => setSheetTab('blocks')}>Blocks</button>
              <button role="tab" className={sheetTab === 'selected' ? 'active' : ''} onClick={() => setSheetTab('selected')} data-testid="sheet-selected">{selected ? itemLabel(selected) : 'Selected'}</button>
            </div>
            <span className="grow" />
            <button className="btn ghost icon" aria-label="Close" onClick={() => p.sheet!.setOpen(false)}>×</button>
          </div>
          {sheetTab === 'blocks' ? (
            <div className="m-sheet-b" data-testid="sm-inventory">
              <div className="faint" style={{ fontSize: 12 }}>Drag up onto the map · tap = drop at playhead · swipe for more</div>
              <div className="m-chips">
                {PALETTE.map((g) => <div key={g.group} className="m-chip-group"><span className="sm-pal-h">{g.group}</span><div className="m-chip-row">{chips(g)}</div></div>)}
              </div>
            </div>
          ) : <div className="m-sheet-b"><Inspector {...p} /></div>}
        </div>, document.body,
      )}

      {!(p.sheet?.open) && <Inspector {...p} />}

      <div className="card" data-testid="sm-list">
        <div className="card-h">
          <h3>Your map</h3>
          <button className={`btn sm ${confirmAll ? 'on' : 'ghost'}`} data-testid="sm-reset-all" disabled={!eff.edited && !confirmAll}
            onClick={() => { if (!confirmAll) { setConfirmAll(true); return; } setConfirmAll(false); p.onApply(resetAll(a), 'All timings back to auto-detected'); }}>
            <RotateCcw size={13} />{confirmAll ? 'Tap again to reset all' : 'Reset all to auto'}
          </button>
        </div>
        <div className="card-b" style={{ overflowX: 'auto' }}>
          <table className="ptable sm-table">
            <thead><tr><th>Item</th><th className="r">Start</th><th className="r">End</th><th className="r">Dur.</th><th className="r">Source</th></tr></thead>
            <tbody>
              {[...ITEM_ORDER, ...MARK_ORDER.filter((k) => k !== 'upper90')].map((k) => {
                const v = isPhaseKey(k) ? phaseSpan(a, k) : markTime(a, k as MarkKey);
                const st = eff.status[k];
                return (
                  <tr key={k} className={`${v == null ? 'missing' : ''} ${selected === k ? 'cur' : ''}`} onClick={() => { p.onSelect(k); if (v != null) p.onSeek(typeof v === 'number' ? v : v.start); }}>
                    <td><div className="pname">{isPhaseKey(k) ? <i className="dot" style={{ background: itemColor(k) }} /> : <i className={k === 'upper90' ? 'diamond' : 'sm-tick'} style={{ background: itemColor(k) }} />}{itemLabel(k)}{termOf(k) && <InfoButton term={termOf(k)!} />}</div></td>
                    {v == null ? <td colSpan={3} className="r faint">{st === 'removed' ? 'removed' : 'not placed'}</td>
                      : typeof v === 'number' ? <><td className="r num">{sec(v)}</td><td className="r faint">—</td><td className="r faint">—</td></>
                      : <><td className="r num">{sec(v.start)}</td><td className="r num">{sec(v.end)}</td><td className="r num" style={{ color: 'var(--text)', fontWeight: 650 }}>{Math.round(v.end - v.start)}</td></>}
                    <td className="r"><span className={`sm-st ${st}`}>{STATUS_TXT[st]}</span></td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot><tr><td colSpan={5} className="faint" style={{ paddingTop: 8, fontSize: 11 }}>Times in seconds from clip start, duration in ms. Manual times are used by the video overlay, the ball path, Compare and saved files. Phases in different lanes may overlap.</td></tr></tfoot>
          </table>
        </div>
      </div>

      <TimingReadout a={a} />
    </>
  );
}

function PaletteChip({ a, k, status, hit, setPreview, onPlace, time, onSelect }: { k: ItemKey; status: ItemStatus; onPlace: (k: ItemKey, t: number) => void } & SequencePanelProps) {
  const [ghost, setGhost] = useState<{ x: number; y: number; over: boolean } | null>(null);
  const st = useRef<{ x: number; y: number; moved: boolean; id: number } | null>(null);
  const isMark = !isPhaseKey(k);
  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    st.current = { x: e.clientX, y: e.clientY, moved: false, id: e.pointerId };
  };
  const onMove = (e: React.PointerEvent) => {
    const s = st.current;
    if (!s) return;
    if (!s.moved && Math.hypot(e.clientX - s.x, e.clientY - s.y) < 6) return;
    s.moved = true;
    const t = hit(e.clientX, e.clientY);
    setGhost({ x: e.clientX, y: e.clientY, over: t != null });
    setPreview(t != null ? { key: k, t: snapToFrame(a, t) } : null);
  };
  const onUp = (e: React.PointerEvent) => {
    const s = st.current;
    st.current = null;
    setGhost(null); setPreview(null);
    if (!s) return;
    if (!s.moved) { onPlace(k, time); return; }
    const t = hit(e.clientX, e.clientY);
    if (t != null) onPlace(k, t); else onSelect(k);
  };
  return (
    <>
      <button type="button" className={`sm-chip ${status} ${isMark ? 'mark' : ''}`} style={{ ['--c' as string]: itemColor(k) }} data-testid={`sm-chip-${k}`}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { st.current = null; setGhost(null); setPreview(null); }}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPlace(k, time); } }}
        title={`${itemLabel(k)} — drag onto the map, or tap to place at the playhead (${status === 'manual' ? 'set by you' : status === 'auto' ? 'auto-detected' : status === 'removed' ? 'removed' : 'not detected'})`}>
        <GripVertical size={12} className="faint" />
        {isMark ? <i className={k === 'upper90' ? 'diamond' : 'sm-tick'} style={{ background: itemColor(k) }} /> : <i className="dot" style={{ background: itemColor(k) }} />}
        {itemLabel(k)}
        <span className={`sm-st ${status}`}>{status === 'manual' ? 'M' : status === 'auto' ? 'A' : status === 'removed' ? '×' : '+'}</span>
      </button>
      {ghost && createPortal(<div className={`sm-drag-ghost ${ghost.over ? 'over' : ''}`} style={{ left: ghost.x, top: ghost.y, ['--c' as string]: itemColor(k) }}>{itemLabel(k)}{ghost.over ? '' : ' — drop on the map'}</div>, document.body)}
    </>
  );
}

/** Seconds + frame inputs with nudge buttons for one time value. */
function TimeField({ a, label, t, onSet, testid }: { a: Analysis; label: string; t: number; onSet: (t: number) => void; testid: string }) {
  const [s, setS] = useState(sec(t));
  const [f, setF] = useState(String(frameOf(a, t)));
  useEffect(() => { setS(sec(t)); setF(String(frameOf(a, t))); }, [t, a]);
  const commitS = () => { const v = parseFloat(s.replace(',', '.')); if (Number.isFinite(v)) onSet(v * 1000); else setS(sec(t)); };
  const commitF = () => { const v = parseInt(f, 10); if (Number.isFinite(v)) onSet(timeOfFrame(a, v)); else setF(String(frameOf(a, t))); };
  const key = (fn: () => void) => (e: React.KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); fn(); } e.stopPropagation(); };
  return (
    <div className="sm-tf" data-testid={testid}>
      <span className="sm-tf-l">{label}</span>
      <button className="btn ghost icon sm" aria-label={`${label} one frame earlier`} onClick={() => onSet(stepFrames(a, t, -1))}><Minus size={13} /></button>
      <label className="sm-in"><input className="input num" inputMode="decimal" value={s} onChange={(e) => setS(e.target.value)} onBlur={commitS} onKeyDown={key(commitS)} aria-label={`${label} in seconds`} /><span>s</span></label>
      <label className="sm-in f"><span>f</span><input className="input num" inputMode="numeric" value={f} onChange={(e) => setF(e.target.value)} onBlur={commitF} onKeyDown={key(commitF)} aria-label={`${label} frame number`} /></label>
      <button className="btn ghost icon sm" aria-label={`${label} one frame later`} onClick={() => onSet(stepFrames(a, t, 1))}><Plus size={13} /></button>
    </div>
  );
}

function Inspector({ a, time, selected, onSelect, onSeek, onApply }: SequencePanelProps) {
  if (!selected) {
    return (
      <div className="card" data-testid="sm-inspector">
        <div className="card-h"><h3>Selected</h3></div>
        <div className="card-b faint" style={{ fontSize: 12.5 }}>Tap a block or marker on the map (or in the list below) to type exact times, set it at the video playhead, reset it to auto or remove it.</div>
      </div>
    );
  }
  const k = selected;
  const eff = effectiveTiming(a);
  const st = eff.status[k];
  const v: TimeSpan | number | null = isPhaseKey(k) ? phaseSpan(a, k) : markTime(a, k as MarkKey);
  const auto = autoValue(a, k);
  const removable = isPhaseKey(k) || MARK_META[k as MarkKey].removable;
  const set = (nv: TimeSpan | number, msg?: string) => { onApply(setItem(a, k, nv), msg); };
  const autoTxt = auto == null ? 'not detected' : typeof auto === 'number' ? `${sec(auto)} s` : `${sec(auto.start)}–${sec(auto.end)} s`;
  const fs = (1000 / (a.fps || 30)).toFixed(1);
  return (
    <div className="card" data-testid="sm-inspector">
      <div className="card-h">
        <h3 className="row" style={{ gap: 6, textTransform: 'none', letterSpacing: 0, color: 'var(--text)' }}>
          {isPhaseKey(k) ? <i className="dot" style={{ background: itemColor(k) }} /> : <i className={k === 'upper90' ? 'diamond' : 'sm-tick'} style={{ background: itemColor(k) }} />}
          {itemLabel(k)}{termOf(k) && <InfoButton term={termOf(k)!} />}
        </h3>
        <span className={`sm-st ${st}`} data-testid="sm-inspector-status">{STATUS_TXT[st]}</span>
      </div>
      <div className="card-b col" style={{ gap: 8 }}>
        <span className="faint" style={{ fontSize: 11.5 }}>{isPhaseKey(k) ? PHASE_META[k as PhaseKey].desc : MARK_META[k as MarkKey].desc}</span>
        {v == null ? (
          <div className="row wrap" style={{ gap: 6 }}>
            <span className="muted" style={{ fontSize: 12.5 }}>{st === 'removed' ? 'Removed from the map.' : 'Not on the map yet.'}</span>
            <button className="btn sm" onClick={() => set(isPhaseKey(k) ? defaultSpanAt(a, k, time) : time, `${itemLabel(k)} placed at the playhead`)}><Crosshair size={13} />Place at playhead</button>
          </div>
        ) : typeof v === 'number' ? (
          <>
            <TimeField a={a} label="Time" t={v} onSet={(t) => set(t)} testid="sm-tf-time" />
            <div className="row wrap" style={{ gap: 6 }}>
              <button className="btn sm" data-testid="sm-at-playhead" onClick={() => set(time, `${itemLabel(k)} set to ${sec(snapToFrame(a, time))} s`)}><Crosshair size={13} />Set at playhead</button>
              <button className="btn sm ghost" onClick={() => onSeek(v)}>Jump video here</button>
            </div>
          </>
        ) : (
          <>
            <TimeField a={a} label="Start" t={v.start} onSet={(t) => set({ start: t, end: Math.max(t + 1, v.end) })} testid="sm-tf-start" />
            <TimeField a={a} label="End" t={v.end} onSet={(t) => set({ start: Math.min(v.start, t - 1), end: t })} testid="sm-tf-end" />
            <div className="faint num" style={{ fontSize: 12 }}>Duration <b style={{ color: 'var(--text)' }}>{Math.round(v.end - v.start)} ms</b> · {frameOf(a, v.end) - frameOf(a, v.start)} frames ({fs} ms each)</div>
            <div className="row wrap" style={{ gap: 6 }}>
              <button className="btn sm" data-testid="sm-start-at-playhead" disabled={time >= v.end} onClick={() => set({ start: time, end: v.end }, `${itemLabel(k)} now starts at ${sec(snapToFrame(a, time))} s`)}><SkipBack size={13} />Start at playhead</button>
              <button className="btn sm" data-testid="sm-end-at-playhead" disabled={time <= v.start} onClick={() => set({ start: v.start, end: time }, `${itemLabel(k)} now ends at ${sec(snapToFrame(a, time))} s`)}><SkipForward size={13} />End at playhead</button>
            </div>
            <div className="row wrap" style={{ gap: 6 }}>
              <button className="btn sm ghost" onClick={() => onSeek(v.start)}>Jump to start</button>
              <button className="btn sm ghost" onClick={() => onSeek(v.end)}>Jump to end</button>
            </div>
          </>
        )}
        <div className="row wrap" style={{ gap: 6, borderTop: '1px solid var(--border)', paddingTop: 8 }}>
          <span className="faint" style={{ fontSize: 12 }} data-testid="sm-auto-value">Auto: {autoTxt}</span>
          <span className="grow" />
          <button className="btn sm ghost" data-testid="sm-reset-item" disabled={st === 'auto' || st === 'missing'} onClick={() => onApply(resetItem(a, k), `${itemLabel(k)} back to auto`)}><Eraser size={13} />Reset to auto</button>
          {removable && <button className="btn sm ghost" data-testid="sm-remove-item" disabled={v == null} onClick={() => { onApply(removeItem(a, k), `${itemLabel(k)} removed`); onSelect(null); }}><Trash2 size={13} />Remove</button>}
        </div>
      </div>
    </div>
  );
}

function TimingReadout({ a }: { a: Analysis }) {
  const s = timingSummary(a);
  const bm = a.ballMetrics;
  const ms = (v: number | null) => (v == null ? '—' : Math.round(v));
  const rows: [string, string | number, string, string?][] = [
    ['Front stride → release', ms(s.strideToRelease), 'ms'],
    ['Plant → release', ms(s.plantToRelease), 'ms', 'lower = quicker'],
    ['Upper 90 → release', ms(s.upper90ToRelease), 'ms'],
    ['Plant → Upper 90', s.plantToUpper90 == null ? '—' : fmtSigned(s.plantToUpper90), 'ms', '+ = Upper 90 after plant'],
    ['Layback → release', ms(s.laybackToRelease), 'ms', 'Elbow Path'],
    ['Path start → release', ms(s.pathStartToRelease), 'ms', 'ball path length in time'],
    ['Peak hand speed', fmtNum(a.peakWristSpeed, 1), 'torso/s'],
    ['Release angle', fmtNum(bm.releaseAngleDeg, 1), '°'],
  ];
  return (
    <div className="card" data-testid="sm-readout">
      <div className="card-h"><h3>Timing from your map</h3><span className="faint" style={{ fontSize: 11 }}>updates as you edit</span></div>
      <div className="card-b metric-grid">
        {rows.map(([k, v, u, sub]) => <div key={k} className="metric"><div className="k">{k}</div><div className="v">{v}<small>{u}</small></div>{sub && <div className="s">{sub}</div>}</div>)}
      </div>
    </div>
  );
}
