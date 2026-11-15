/**
 * Sequence Map — the editable lane timeline (replaces the old Metrics tab, v11).
 *
 * Blocks (phases) sit in the approved lanes and can be dragged to move, edge-dragged to resize and nudged with the
 * keyboard; markers (Release, Front-Foot Plant, Max Layback, Ball path start) and the Upper 90 diamond can be
 * dragged. Everything snaps to video frames. Dragging any edge or marker also moves the video playhead to it, and
 * the playhead itself can be scrubbed on the ruler — so the map and the video always show the same instant.
 * Pointer events throughout (mouse, pen and touch).
 */
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Analysis, LANES, LANE_ROWS, Lane, PHASE_META, PHASE_ORDER, PhaseKey } from '../analysis/types';
import {
  ItemKey, MARK_META, MarkKey, TimeSpan, effectiveTiming, frameOf, isPhaseKey, lastFrameT, markTime, phaseSpan, snapToFrame, stepFrames,
} from '../analysis/timing';
import { InfoButton } from './Glossary';

export interface SequenceMapHandle {
  /** Time under a screen point if it is over the map (used for drops from the Inventory). */
  hit: (clientX: number, clientY: number) => number | null;
}

export interface DropPreview { key: ItemKey; t: number }

export interface SequenceMapProps {
  a: Analysis;
  range: [number, number];
  time: number;
  onSeek: (t: number) => void;
  selected: ItemKey | null;
  onSelect: (k: ItemKey | null) => void;
  /** Commit a new value for an item (already frame-snapped). */
  onCommit: (k: ItemKey, v: TimeSpan | number) => void;
  onRemove: (k: ItemKey) => void;
  preview?: DropPreview | null;
}

const LINE_MARKS: MarkKey[] = ['pathStart', 'footPlant', 'maxLayback', 'release'];
type DragMode = 'move' | 'start' | 'end' | 'mark' | 'scrub';
interface Drag { key: ItemKey | null; mode: DragMode; x0: number; orig: TimeSpan | number | null; moved: boolean }

export const SequenceMap = forwardRef<SequenceMapHandle, SequenceMapProps>(function SequenceMap(p, ref) {
  const { a, selected, onSelect } = p;
  const eff = effectiveTiming(a);
  const last = lastFrameT(a);
  // Zoom: whole clip, or the throw (path start → a little after release).
  const [zoom, setZoom] = useState<'throw' | 'clip'>('throw');
  const [b0, b1] = useMemo((): [number, number] => {
    if (zoom === 'clip') return p.range;
    const starts = [...eff.phases.map((x) => x.start), a.ballPathStart ?? Infinity, eff.events.footPlant ?? Infinity];
    const lo = Math.max(p.range[0], Math.min(...starts.filter(Number.isFinite)) - 300);
    const hi = Math.min(p.range[1], Math.max(eff.events.release, ...eff.phases.map((x) => x.end)) + 400);
    return hi - lo > 200 ? [lo, hi] : p.range;
  }, [zoom, p.range, eff, a.ballPathStart]);
  // Extra zoom (buttons, pinch, Ctrl/trackpad wheel). The window pages to keep the playhead in view, but never while dragging.
  const [zf, setZf] = useState(1);
  const [center, setCenter] = useState(p.time);
  const vspan = (b1 - b0) / zf;
  const r0 = zf <= 1 ? b0 : Math.max(b0, Math.min(b1 - vspan, center - vspan / 2));
  const r1 = zf <= 1 ? b1 : r0 + vspan;
  useEffect(() => {
    if (zf <= 1 || drag.current) return;
    if (p.time < r0 + vspan * 0.1 || p.time > r1 - vspan * 0.1) setCenter(p.time);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.time, zf]);
  const zoomBy = (f: number) => { setCenter(p.time); setZf((z) => Math.max(1, Math.min(16, z * f))); };
  const span = Math.max(1, r1 - r0);
  const pct = (t: number) => ((t - r0) / span) * 100;
  const areaRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<{ key: ItemKey; v: TimeSpan | number } | null>(null);
  const drag = useRef<Drag | null>(null);
  const pinch = useRef<{ pts: Map<number, number>; d0: number; z0: number } | null>(null);
  const touches = useRef(new Map<number, number>());
  const draftRef = useRef<{ key: ItemKey; v: TimeSpan | number } | null>(null);
  const [areaW, setAreaW] = useState(600);
  useEffect(() => {
    if (!areaRef.current) return;
    const ro = new ResizeObserver((e) => setAreaW(e[0].contentRect.width || 600));
    ro.observe(areaRef.current);
    return () => ro.disconnect();
  }, []);

  const timeAtX = (x: number) => {
    const r = areaRef.current!.getBoundingClientRect();
    return r0 + ((x - r.left) / Math.max(1, r.width)) * span;
  };
  useImperativeHandle(ref, () => ({
    hit: (x, y) => {
      const root = rootRef.current, area = areaRef.current;
      if (!root || !area) return null;
      const rr = root.getBoundingClientRect(), ar = area.getBoundingClientRect();
      if (y < rr.top || y > rr.bottom || x < ar.left - 20 || x > ar.right + 20) return null;
      return Math.max(0, Math.min(last, timeAtX(x)));
    },
  }));

  const valueOf = (k: ItemKey): TimeSpan | number | null => {
    if (draft && draft.key === k) return draft.v;
    return isPhaseKey(k) ? phaseSpan(a, k) : markTime(a, k);
  };

  // ---------------------------------------------------------------- pointer drag
  const begin = (e: React.PointerEvent, key: ItemKey | null, mode: DragMode) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    drag.current = { key, mode, x0: e.clientX, orig: key ? valueOf(key) : null, moved: false };
    if (key) { onSelect(key); (e.currentTarget as HTMLElement).closest<HTMLElement>('[data-item]')?.focus({ preventScroll: true }); }
    if (mode === 'scrub') p.onSeek(snapToFrame(a, timeAtX(e.clientX)));
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    e.stopPropagation();
    if (d.mode === 'scrub') { p.onSeek(snapToFrame(a, timeAtX(e.clientX))); return; }
    if (!d.key || d.orig == null) return;
    if (!d.moved && Math.abs(e.clientX - d.x0) < 3) return;
    d.moved = true;
    const dt = ((e.clientX - d.x0) / Math.max(1, areaRef.current!.getBoundingClientRect().width)) * span;
    let v: TimeSpan | number, seekT: number;
    if (typeof d.orig === 'number') {
      v = snapToFrame(a, Math.max(0, Math.min(last, d.orig + dt))); seekT = v;
    } else {
      const o = d.orig, minLen = 1000 / (a.fps || 30);
      if (d.mode === 'move') {
        const len = o.end - o.start;
        const s = snapToFrame(a, Math.max(0, Math.min(last - len, o.start + dt)));
        v = { start: s, end: s + len }; seekT = s;
      } else if (d.mode === 'start') {
        const s = snapToFrame(a, Math.max(0, Math.min(o.end - minLen, o.start + dt)));
        v = { start: s, end: o.end }; seekT = s;
      } else {
        const en = snapToFrame(a, Math.min(last, Math.max(o.start + minLen, o.end + dt)));
        v = { start: o.start, end: en }; seekT = en;
      }
    }
    draftRef.current = { key: d.key, v };
    setDraft({ key: d.key, v });
    p.onSeek(seekT); // the video follows the edge / marker being dragged
  };
  const end = (e?: React.PointerEvent) => {
    e?.stopPropagation();
    const d = drag.current;
    drag.current = null;
    const dr = draftRef.current;
    if (d?.key && d.moved && dr && dr.key === d.key) p.onCommit(d.key, dr.v);
    else if (d?.key && !d.moved && d.mode !== 'scrub') {
      // A tap selects and jumps the video to the item.
      const v = valueOf(d.key);
      if (v != null) p.onSeek(typeof v === 'number' ? v : d.mode === 'end' ? v.end : v.start);
    }
    draftRef.current = null;
    setDraft(null);
  };
  const handlers = (key: ItemKey | null, mode: DragMode) => ({
    onPointerDown: (e: React.PointerEvent) => begin(e, key, mode),
    onPointerMove: move, onPointerUp: end, onPointerCancel: () => { drag.current = null; draftRef.current = null; setDraft(null); },
  });

  // ---------------------------------------------------------------- pinch to zoom (two fingers anywhere on the map)
  const pinchDown = (e: React.PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    touches.current.set(e.pointerId, e.clientX);
    if (touches.current.size === 2) {
      const [x1, x2] = [...touches.current.values()];
      pinch.current = { pts: new Map(touches.current), d0: Math.max(20, Math.abs(x1 - x2)), z0: zf };
      drag.current = null; draftRef.current = null; setDraft(null); // a pinch cancels any block drag
      setCenter(timeAtX((x1 + x2) / 2));
    }
  };
  const pinchMove = (e: React.PointerEvent) => {
    if (e.pointerType !== 'touch' || !touches.current.has(e.pointerId)) return;
    touches.current.set(e.pointerId, e.clientX);
    const pc = pinch.current;
    if (!pc) return;
    e.stopPropagation();
    const [x1, x2] = [...touches.current.values()];
    setZf(Math.max(1, Math.min(16, pc.z0 * (Math.abs(x1 - x2) / pc.d0))));
  };
  const pinchUp = (e: React.PointerEvent) => {
    touches.current.delete(e.pointerId);
    if (touches.current.size < 2) pinch.current = null;
  };
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return; // trackpad pinch arrives as ctrl+wheel
      e.preventDefault();
      setZf((z) => Math.max(1, Math.min(16, z * Math.exp(-e.deltaY / 200))));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // ---------------------------------------------------------------- keyboard
  const onKey = (e: React.KeyboardEvent, k: ItemKey) => {
    const n = e.shiftKey ? 10 : 1;
    const dir = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    const v = valueOf(k);
    if (dir && v != null) {
      e.preventDefault(); e.stopPropagation();
      if (typeof v === 'number') { const t = stepFrames(a, v, dir * n); p.onCommit(k, t); p.onSeek(t); return; }
      if (e.altKey && e.ctrlKey) { const s = stepFrames(a, v.start, dir * n); p.onCommit(k, { start: s, end: v.end }); p.onSeek(s); return; }
      if (e.altKey) { const en = stepFrames(a, v.end, dir * n); p.onCommit(k, { start: v.start, end: en }); p.onSeek(en); return; }
      const s = stepFrames(a, v.start, dir * n), len = v.end - v.start;
      p.onCommit(k, { start: s, end: s + len }); p.onSeek(s); return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); p.onRemove(k); return; }
    if (e.key === 'Escape') { e.stopPropagation(); onSelect(null); (e.currentTarget as HTMLElement).blur(); return; }
    if (e.key === 'Enter') { e.preventDefault(); if (v != null) p.onSeek(typeof v === 'number' ? v : v.start); }
  };

  // ---------------------------------------------------------------- render helpers
  const statusCls = (k: ItemKey) => (draft?.key === k ? 'manual' : eff.status[k]);
  const block = (k: PhaseKey) => {
    const v = valueOf(k) as TimeSpan | null;
    if (!v) return null;
    if (v.end <= r0 || v.start >= r1) return null;
    const s = Math.max(v.start, r0), en = Math.min(v.end, r1);
    const meta = PHASE_META[k];
    const w = Math.max(0.6, pct(en) - pct(s));
    const px = (w / 100) * areaW;
    const st = statusCls(k);
    const label = px > meta.label.length * 6.4 + 30 ? meta.label : px > meta.short.length * 6 + 18 ? meta.short : '';
    return (
      <div key={k} data-item={k} data-testid={`sm-block-${k}`} tabIndex={0} role="button"
        aria-label={`${meta.label}, ${(v.start / 1000).toFixed(3)} to ${(v.end / 1000).toFixed(3)} seconds, ${st}. Arrow keys move, Alt+arrows resize the end, Ctrl+Alt+arrows the start, Delete removes.`}
        className={`sm-block ${st} ${selected === k ? 'sel' : ''} ${px < 30 ? 'tight' : ''}`} style={{ left: `${pct(s)}%`, width: `${w}%`, ['--c' as string]: meta.color }}
        onKeyDown={(e) => onKey(e, k)} onFocus={() => onSelect(k)} {...handlers(k, 'move')}
        title={`${meta.label}: ${(v.start / 1000).toFixed(3)}–${(v.end / 1000).toFixed(3)} s (frames ${frameOf(a, v.start)}–${frameOf(a, v.end)}) · ${st === 'manual' ? 'set by you' : 'auto-detected'}`}>
        <span className="sm-h l" {...handlers(k, 'start')} aria-hidden />
        {label && <span className="sm-lbl">{st === 'manual' && <b className="sm-pin">M</b>}{label}</span>}
        <span className="sm-h r" {...handlers(k, 'end')} aria-hidden />
      </div>
    );
  };

  const u90 = valueOf('upper90') as number | null;
  const marks = LINE_MARKS.map((k) => ({ k, t: valueOf(k) as number | null })).filter((m) => m.t != null && m.t >= r0 && m.t <= r1) as { k: MarkKey; t: number }[];
  // Stagger marker flags that would overlap.
  const flagLevel = useMemo(() => {
    const out: Record<string, number> = {};
    const ends: number[] = [];
    for (const m of [...marks].sort((x, y) => x.t - y.t)) {
      const x = (pct(m.t) / 100) * areaW, w = MARK_META[m.k].short.length * 6.3 + 30;
      let lv = ends.findIndex((e) => x - w / 2 > e + 2);
      if (lv < 0) { lv = ends.length; ends.push(0); }
      ends[lv] = x + w / 2; out[m.k] = lv;
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marks.map((m) => `${m.k}${m.t}`).join(), areaW, r0, span]);
  const levels = Math.max(1, ...Object.values(flagLevel).map((l) => l + 1));
  const ticks = Array.from({ length: 7 }, (_, i) => r0 + (span * i) / 6);
  const prev = p.preview;

  return (
    <div className="sm" ref={rootRef} data-testid="sequence-map" data-zoom={zf.toFixed(2)}
      onPointerDownCapture={pinchDown} onPointerMoveCapture={pinchMove} onPointerUpCapture={pinchUp} onPointerCancelCapture={pinchUp}>
      <div className="sm-top">
        <span className="faint sm-hint">Drag blocks to move · drag an edge to resize · drag a marker flag · tap the ruler to scrub · pinch or +/− to zoom · snaps to frames</span>
        <div className="row" style={{ gap: 6 }}>
          <div className="seg" role="group" aria-label="Zoom level">
            <button data-testid="sm-zoom-out" aria-label="Zoom out" disabled={zf <= 1} onClick={() => zoomBy(1 / 2)}>−</button>
            <button data-testid="sm-zoom-in" aria-label="Zoom in" disabled={zf >= 16} onClick={() => zoomBy(2)}>+</button>
          </div>
          <div className="seg" role="group" aria-label="Zoom">
            <button className={zoom === 'throw' ? 'active' : ''} onClick={() => { setZoom('throw'); setZf(1); }}>Throw</button>
            <button className={zoom === 'clip' ? 'active' : ''} onClick={() => { setZoom('clip'); setZf(1); }}>Whole clip</button>
          </div>
        </div>
      </div>
      <div className="sm-body">
      <div className="sm-grid">
        <div className="sm-lab">Markers</div>
        <div className="sm-ruler" style={{ height: levels * 22 + 4 }} {...handlers(null, 'scrub')} data-testid="sm-ruler">
          {marks.map((m) => (
            <div key={m.k} data-item={m.k} tabIndex={0} role="button" data-testid={`sm-mark-${m.k}`}
              aria-label={`${MARK_META[m.k].label} at ${(m.t / 1000).toFixed(3)} seconds, ${statusCls(m.k)}. Arrow keys nudge.`}
              className={`sm-flag ${statusCls(m.k)} ${selected === m.k ? 'sel' : ''}`} style={{ left: `${pct(m.t)}%`, top: flagLevel[m.k] * 22, ['--c' as string]: MARK_META[m.k].color }}
              onKeyDown={(e) => onKey(e, m.k)} onFocus={() => onSelect(m.k)} {...handlers(m.k, 'mark')} title={`${MARK_META[m.k].label}: ${(m.t / 1000).toFixed(3)} s (frame ${frameOf(a, m.t)}) · ${statusCls(m.k) === 'manual' ? 'set by you' : 'auto'}`}>
              {statusCls(m.k) === 'manual' && <b className="sm-pin">M</b>}{MARK_META[m.k].short}
              {MARK_META[m.k].term && <InfoButton term={MARK_META[m.k].term!} size={11} />}
            </div>
          ))}
        </div>
        {LANES.map((ln) => (
          <LaneRows key={ln.key} lane={ln.key} label={ln.label}>
            {(row) => {
              const keys = PHASE_ORDER.filter((k) => PHASE_META[k].lane === ln.key && PHASE_META[k].row === row);
              const empty = keys.filter((k) => valueOf(k) == null);
              return (
                <div className="sm-row" {...handlers(null, 'scrub')}>
                  {keys.map(block)}
                  {ln.key === 'arm' && row === 0 && u90 != null && u90 >= r0 && u90 <= r1 && (
                    <div data-item="upper90" tabIndex={0} role="button" data-testid="sm-mark-upper90"
                      aria-label={`Upper 90 Position at ${(u90 / 1000).toFixed(3)} seconds, ${statusCls('upper90')}`}
                      className={`sm-diamond ${statusCls('upper90')} ${selected === 'upper90' ? 'sel' : ''}`} style={{ left: `${pct(u90)}%` }}
                      onKeyDown={(e) => onKey(e, 'upper90')} onFocus={() => onSelect('upper90')} {...handlers('upper90', 'mark')} title={`Upper 90 Position: ${(u90 / 1000).toFixed(3)} s (frame ${frameOf(a, u90)})`} />
                  )}
                  {prev && keys.includes(prev.key as PhaseKey) && (() => {
                    const len = (phaseSpan(a, prev.key as PhaseKey)?.end ?? 0) - (phaseSpan(a, prev.key as PhaseKey)?.start ?? 0) || 300;
                    return <div className="sm-ghost" style={{ left: `${pct(prev.t)}%`, width: `${Math.max(0.6, pct(prev.t + len) - pct(prev.t))}%`, ['--c' as string]: PHASE_META[prev.key as PhaseKey].color }} />;
                  })()}
                  {prev && prev.key === 'upper90' && ln.key === 'arm' && row === 0 && <div className="sm-diamond ghostd" style={{ left: `${pct(prev.t)}%` }} />}
                  {empty.length > 0 && empty.length === keys.length && <div className="sm-empty">{empty.map((k) => `${PHASE_META[k].label} — ${eff.status[k] === 'removed' ? 'removed' : 'not placed'}`).join(' · ')} · drag it in from the Inventory</div>}
                </div>
              );
            }}
          </LaneRows>
        ))}
      </div>
      <div className="sm-overlay" aria-hidden>
        <div />
        <div className="sm-overlay-area" ref={areaRef}>
          {marks.map((m) => <div key={m.k} className={`sm-line mk-${m.k}`} style={{ left: `${pct(m.t)}%`, ['--c' as string]: MARK_META[m.k].color }} />)}
          {prev && !isPhaseKey(prev.key) && prev.key !== 'upper90' && <div className="sm-line ghostl" style={{ left: `${pct(prev.t)}%`, ['--c' as string]: MARK_META[prev.key as MarkKey].color }} />}
          {p.time >= r0 && p.time <= r1 && <div className="sm-head" style={{ left: `${pct(p.time)}%` }}><span>{(p.time / 1000).toFixed(3)}s · f{frameOf(a, p.time)}</span></div>}
        </div>
      </div>
      </div>
      <div className="sm-axis"><div /><div className="ticks">{ticks.map((t, i) => <span key={i}>{(t / 1000).toFixed(2)}s</span>)}</div></div>
      <div className="sm-legend">
        <span><i className="sm-sw manual" />Set by you (manual)</span>
        <span><i className="sm-sw auto" />Auto-detected</span>
        {zf > 1 && <span className="faint">Zoom {zf.toFixed(1)}×</span>}
        <span className="faint sm-hint">Keys on a selected item: ←/→ move 1 frame (Shift = 10) · Alt+←/→ end edge · Ctrl+Alt+←/→ start edge · Delete removes · Enter jumps the video</span>
      </div>
    </div>
  );
});

function LaneRows({ lane, label, children }: { lane: Lane; label: string; children: (row: number) => JSX.Element }) {
  return (
    <>
      <div className="sm-lab lane"><span>{label}</span></div>
      <div className={`sm-lane lane-${lane}`}>{Array.from({ length: LANE_ROWS[lane] }, (_, r) => <div key={r} style={{ display: 'contents' }}>{children(r)}</div>)}</div>
    </>
  );
}
