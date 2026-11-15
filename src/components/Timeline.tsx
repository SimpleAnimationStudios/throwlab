import { ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Fragment } from 'react';
import { EVENT_META, LANES, LANE_ROWS, Lane, MOMENT_META, Moment, PHASE_META, PHASE_ORDER, Phase, ThrowEvents } from '../analysis/types';
import { InfoButton } from './Glossary';

/** One throw drawn on the lane timeline. In compare mode the second track is drawn as a ghost. */
export interface TLTrack {
  phases: Phase[];
  moments: Moment[];
  events: ThrowEvents;
  /** Added to all times to map onto the axis (e.g. −release for release-aligned views). */
  shift?: number;
  label?: string;
}

export interface TimelineProps {
  range: [number, number];
  time: number;
  onSeek: (t: number) => void;
  /** [athlete] or [athlete, reference]. */
  tracks: TLTrack[];
  spark?: { ts: number[]; vs: number[]; color?: string; label?: string };
  axisFormat?: (t: number) => string;
  legend?: boolean;
  /** Show "not detected" placeholders for missing phases (single-track view). */
  showMissing?: boolean;
}

const LINE_EVENTS = ['footPlant', 'maxLayback', 'release'] as const;

function useWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver((e) => setW(e[0].contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

export function Timeline({ range, time, onSeek, tracks, spark, axisFormat, legend = true, showMissing = true }: TimelineProps) {
  const [r0, r1] = range;
  const span = Math.max(1, r1 - r0);
  const pct = (t: number) => ((t - r0) / span) * 100;
  const dragging = useRef(false);
  const [areaRef, areaW] = useWidth<HTMLDivElement>();
  const fmt = axisFormat ?? ((t: number) => `${(t / 1000).toFixed(2)}s`);
  const cmp = tracks.length > 1;
  const A = tracks[0];

  const seekFromEvent = (e: React.PointerEvent) => {
    const el = areaRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const f = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(r0 + f * span);
  };

  const sparkPath = useMemo(() => {
    if (!spark || spark.ts.length < 2) return null;
    const max = Math.max(...spark.vs, 1e-6);
    return spark.ts.map((t, i) => `${i ? 'L' : 'M'}${(((t - r0) / span) * 1000).toFixed(1)},${(30 - (spark.vs[i] / max) * 26).toFixed(1)}`).join(' ');
  }, [spark, r0, span]);

  const ticks = useMemo(() => Array.from({ length: 7 }, (_, i) => r0 + (span * i) / 6), [r0, span]);

  // Event tags along the top (staggered when close). Upper 90 gets a tag too (it is drawn as a diamond).
  const tags = useMemo(() => {
    const sh = A.shift ?? 0;
    const list: { key: string; label: string; t: number; color: string; approx?: boolean }[] = [];
    for (const k of LINE_EVENTS) {
      const t = A.events[k];
      if (t != null) list.push({ key: k, label: EVENT_META[k].short, t: t + sh, color: EVENT_META[k].color });
    }
    const u = A.moments.find((m) => m.key === 'upper90');
    if (u) list.push({ key: 'upper90', label: 'U90', t: u.t + sh, color: MOMENT_META.upper90.color, approx: u.approx });
    list.sort((x, y) => x.t - y.t);
    // Greedy packing in pixels: each tag goes on the first level where it doesn't collide (tags are centred on their time).
    const W = areaW > 0 ? areaW : 800;
    const lastEnd: number[] = [];
    return list.map((tg) => {
      const p = pct(tg.t);
      const w = tg.label.length * 6.4 + 28, x0 = (p / 100) * W - w / 2;
      let level = lastEnd.findIndex((e) => x0 >= e + 3);
      if (level < 0) { level = lastEnd.length; lastEnd.push(0); }
      lastEnd[level] = x0 + w;
      return { ...tg, p, level };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [A, r0, span, areaW]);
  const tagLevels = Math.max(1, ...tags.map((t) => t.level + 1));

  const bar = (p: Phase, shift: number, ghost: boolean) => {
    const s0 = p.start + shift, e0 = p.end + shift;
    if (e0 <= r0 || s0 >= r1) return null; // entirely outside the visible window
    const s = Math.max(s0, r0), e = Math.min(e0, r1); // clip to the window (compare range can be shorter than a clip)
    const left = pct(s), w = Math.max(0.3, pct(e) - pct(s));
    const px = (w / 100) * areaW;
    const meta = PHASE_META[p.key];
    const text = px > meta.label.length * 6.6 + 14 ? meta.label : px > meta.short.length * 6.2 + 8 ? meta.short : '';
    const outTxt = `${meta.label}${p.approx ? ' · approx.' : ''}`;
    const outside = !ghost && !cmp && !text;
    const outRight = ((100 - pct(e)) / 100) * areaW > outTxt.length * 6.2 + 10;
    return (
      <Fragment key={`${p.key}-${ghost ? 'g' : 'a'}`}>
      <div
        className={`ltl-bar ${ghost ? 'ghost' : ''} ${p.approx ? 'approx' : ''} ${s0 < r0 ? 'clip-l' : ''}`}
        style={{ left: `${left}%`, width: `${w}%`, ['--c' as string]: meta.color }}
        title={`${ghost ? 'Reference · ' : ''}${meta.label}: ${Math.round(p.start)}–${Math.round(p.end)} ms (${Math.round(p.duration)} ms)${p.manual ? ' · set manually' : ''}${p.approx ? ' · approx. (low confidence)' : ''}${s0 < r0 ? ' · starts before the shared window' : ''}`}
      >
        {!ghost && text && <span>{text}{p.approx && px > meta.label.length * 6.6 + 60 ? <em> approx.</em> : null}</span>}
      </div>
      {outside && <span className="ltl-out" style={{ ...(outRight ? { left: `calc(${pct(e)}% + 5px)` } : { right: `calc(${100 - left}% + 5px)` }), ['--c' as string]: meta.color }}>{outTxt}</span>}
      </Fragment>
    );
  };

  const diamond = (m: Moment, shift: number, ghost: boolean) => (m.t + shift < r0 || m.t + shift > r1) ? null : (
    <div key={`u90-${ghost ? 'g' : 'a'}`} className={`ltl-diamond ${ghost ? 'ghost' : ''} ${m.approx ? 'approx' : ''}`}
      style={{ left: `${pct(m.t + shift)}%`, ['--c' as string]: MOMENT_META.upper90.color }}
      title={`${ghost ? 'Reference · ' : ''}Upper 90 Position at ${Math.round(m.t)} ms${m.elbowAngleDeg != null ? ` · 2-D elbow ≈${Math.round(m.elbowAngleDeg)}°` : ''}${m.approx ? ' · approx.' : ''}`} />
  );

  const rowsFor = (lane: Lane): ReactNode[] => {
    const n = LANE_ROWS[lane];
    const keys = PHASE_ORDER.filter((k) => PHASE_META[k].lane === lane);
    return Array.from({ length: n }, (_, row) => {
      const rowKeys = keys.filter((k) => PHASE_META[k].row === row);
      const missing = showMissing && !cmp ? rowKeys.filter((k) => !A.phases.some((p) => p.key === k)) : [];
      return (
        <div key={row} className={`ltl-row ${cmp ? 'cmp' : ''}`}>
          {tracks.map((tr, ti) => tr.phases.filter((p) => rowKeys.includes(p.key)).map((p) => bar(p, tr.shift ?? 0, ti > 0)))}
          {lane === 'arm' && row === MOMENT_META.upper90.row && tracks.map((tr, ti) => {
            const m = tr.moments.find((x) => x.key === 'upper90');
            return m ? diamond(m, tr.shift ?? 0, ti > 0) : null;
          })}
          {missing.length > 0 && <div className="ltl-missing">{missing.map((k) => PHASE_META[k].label).join(' · ')} — not detected</div>}
        </div>
      );
    });
  };

  return (
    <div className={`ltl ${cmp ? 'is-cmp' : ''}`}>
      <div
        className="ltl-body"
        role="slider"
        aria-label="Timeline"
        aria-valuemin={r0}
        aria-valuemax={r1}
        aria-valuenow={Math.round(time)}
        tabIndex={0}
        onPointerDown={(e) => { dragging.current = true; (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); seekFromEvent(e); }}
        onPointerMove={(e) => { if (dragging.current) seekFromEvent(e); }}
        onPointerUp={() => { dragging.current = false; }}
        onPointerCancel={() => { dragging.current = false; }}
      >
        <div className="ltl-grid">
          <div className="ltl-lab ltl-tagslab" />
          <div className="ltl-tags" style={{ height: tagLevels * 17 + 2 }}>
            {tags.map((tg) => (
              <span key={tg.key} className={`ltl-tag ${tg.key === 'upper90' ? 'u90' : ''} ${tg.approx ? 'approx' : ''}`}
                style={{ left: `${tg.p}%`, top: tg.level * 17, ['--c' as string]: tg.color }}>
                {tg.label}<InfoButton term={tg.key} size={11} />
              </span>
            ))}
          </div>
          {LANES.map((ln) => (
            <div key={ln.key} className="ltl-lane-wrap" data-lane={ln.key}>
              <div className="ltl-lab"><span>{ln.label}</span></div>
              <div className={`ltl-lane lane-${ln.key}`}>{rowsFor(ln.key)}</div>
            </div>
          ))}
          {spark && sparkPath && (
            <>
              <div className="ltl-lab small"><span>{spark.label}</span></div>
              <svg className="ltl-spark" viewBox="0 0 1000 32" preserveAspectRatio="none" aria-label={spark.label}>
                <path d={`${sparkPath} L1000,32 L0,32 Z`} fill={spark.color ?? '#3de0ff'} fillOpacity="0.14" />
                <path d={sparkPath} fill="none" stroke={spark.color ?? '#3de0ff'} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
              </svg>
            </>
          )}
        </div>
        <div ref={areaRef} className="ltl-overlay">
          {tracks.map((tr, ti) => LINE_EVENTS.map((k) => {
            const t = tr.events[k];
            if (t == null) return null;
            if (ti > 0 && k === 'release') return null; // release is the shared sync line
            return <div key={`${ti}-${k}`} className={`ltl-line ev-${k} ${ti > 0 ? 'ghost' : ''}`} style={{ left: `${pct(t + (tr.shift ?? 0))}%`, top: ti > 0 ? tagLevels * 17 + 2 : 0 }} />;
          }))}
          <div className="ltl-head" style={{ left: `${Math.max(0, Math.min(100, pct(time)))}%` }} />
        </div>
      </div>
      <div className="ltl-axis"><div /><div className="ticks">{ticks.map((t, i) => <span key={i}>{fmt(t)}</span>)}</div></div>
      {legend && <TimelineLegend compare={cmp} labels={tracks.map((t) => t.label ?? '')} />}
    </div>
  );
}

export function TimelineLegend({ compare, labels }: { compare?: boolean; labels?: string[] }) {
  return (
    <div className="ltl-legend">
      {LANES.map((ln) => (
        <div key={ln.key} className="lg-group">
          <b>{ln.label}</b>
          {PHASE_ORDER.filter((k) => PHASE_META[k].lane === ln.key).map((k) => (
            <span key={k}><i className="dot" style={{ background: PHASE_META[k].color }} />{PHASE_META[k].label}<InfoButton term={k} size={12} /></span>
          ))}
          {ln.key === 'arm' && <span><i className="diamond" style={{ background: MOMENT_META.upper90.color }} />Upper 90<InfoButton term="upper90" size={12} /></span>}
        </div>
      ))}
      <div className="lg-group">
        <b>Lines</b>
        {LINE_EVENTS.map((k) => (
          <span key={k}><i className={`lg-line ev-${k}`} />{EVENT_META[k].label}<InfoButton term={k} size={12} /></span>
        ))}
      </div>
      <div className="lg-note faint">
        Faded / hatched = approx. (low confidence).{compare ? ` Solid = ${labels?.[0] || 'athlete'}, ghost = ${labels?.[1] || 'reference'}; synced on Release.` : ''}
      </div>
    </div>
  );
}

/** Tiny three-lane strip for library cards. */
export function MiniLanes({ phases, moments, events, range }: { phases: Phase[]; moments: Moment[]; events: ThrowEvents; range: [number, number] }) {
  const span = Math.max(1, range[1] - range[0]);
  const pct = (t: number) => ((t - range[0]) / span) * 100;
  const u = moments.find((m) => m.key === 'upper90');
  return (
    <div className="mini-lanes" aria-hidden>
      {LANES.map((ln) => (
        <div key={ln.key} className="ml-lane">
          {phases.filter((p) => p.lane === ln.key).map((p) => (
            <i key={p.key} className={p.approx ? 'approx' : ''} style={{ left: `${pct(p.start)}%`, width: `${Math.max(0.5, pct(p.end) - pct(p.start))}%`, background: PHASE_META[p.key].color, top: `${(PHASE_META[p.key].row / LANE_ROWS[ln.key]) * 100}%`, height: `${100 / LANE_ROWS[ln.key]}%` }} />
          ))}
          {ln.key === 'arm' && u && <b style={{ left: `${pct(u.t)}%` }} />}
        </div>
      ))}
      <s style={{ left: `${pct(events.release)}%` }} />
    </div>
  );
}
