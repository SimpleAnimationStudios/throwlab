import { ReactNode, useMemo, useRef } from 'react';
import { PHASE_META, Phase, PhaseKey } from '../analysis/types';

export interface TimelineRow {
  label?: ReactNode;
  phases: Phase[];
  /** Added to phase times to map into the timeline axis (e.g. −release for release-aligned views). */
  shift?: number;
  dimOutside?: boolean;
}

export interface TimelineProps {
  range: [number, number];
  time: number;
  onSeek: (t: number) => void;
  rows: TimelineRow[];
  markers?: { t: number; label: string; color?: string }[];
  spark?: { ts: number[]; vs: number[]; color?: string; label?: string };
  axisFormat?: (t: number) => string;
  legend?: boolean;
  onPhaseClick?: (key: PhaseKey) => void;
  activeKey?: PhaseKey | null;
}

export function Timeline({ range, time, onSeek, rows, markers = [], spark, axisFormat, legend = true, onPhaseClick, activeKey }: TimelineProps) {
  const [r0, r1] = range;
  const span = Math.max(1, r1 - r0);
  const pct = (t: number) => ((t - r0) / span) * 100;
  const areaRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const overlayRef = useRef<HTMLDivElement>(null);
  const off = rows.some((r) => r.label) ? 102 : 0;
  const fmt = axisFormat ?? ((t: number) => `${(t / 1000).toFixed(2)}s`);

  const seekFromEvent = (e: React.PointerEvent) => {
    const el = overlayRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const f = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(r0 + f * span);
  };

  const sparkPath = useMemo(() => {
    if (!spark || spark.ts.length < 2) return null;
    const max = Math.max(...spark.vs, 1e-6);
    return spark.ts.map((t, i) => `${i ? 'L' : 'M'}${(((t - r0) / span) * 1000).toFixed(1)},${(34 - (spark.vs[i] / max) * 30).toFixed(1)}`).join(' ');
  }, [spark, r0, span]);

  const ticks = useMemo(() => {
    const n = 6;
    return Array.from({ length: n + 1 }, (_, i) => r0 + (span * i) / n);
  }, [r0, span]);

  return (
    <div>
      <div
        ref={areaRef}
        className="tl"
        role="slider"
        aria-label="Timeline"
        aria-valuemin={r0}
        aria-valuemax={r1}
        aria-valuenow={Math.round(time)}
        tabIndex={0}
        onPointerDown={(e) => { dragging.current = true; (e.target as HTMLElement).setPointerCapture?.(e.pointerId); seekFromEvent(e); }}
        onPointerMove={(e) => { if (dragging.current) seekFromEvent(e); }}
        onPointerUp={() => { dragging.current = false; }}
        onPointerCancel={() => { dragging.current = false; }}
      >
        <div className="col" style={{ gap: 6 }}>
          {rows.map((row, ri) => (
            <div key={ri} className={row.label ? 'dtl-row' : ''}>
              {row.label && <div className="who">{row.label}</div>}
              <div className={row.label ? 'dtl-track' : 'tl-track'}>
                {row.phases.map((p) => {
                  const s = p.start + (row.shift ?? 0), e = p.end + (row.shift ?? 0);
                  const left = pct(s), w = Math.max(0.25, pct(e) - pct(s));
                  return (
                    <div
                      key={p.key}
                      className={`tl-seg ${activeKey && activeKey !== p.key ? 'dim' : ''}`}
                      style={{ left: `${left}%`, width: `${w}%`, background: PHASE_META[p.key].color }}
                      title={`${p.label}: ${Math.round(p.duration)} ms`}
                    >
                      {w > 7 ? PHASE_META[p.key].short : ''}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
          {spark && sparkPath && (
            <svg className="tl-spark" viewBox="0 0 1000 36" preserveAspectRatio="none" aria-label={spark.label}>
              <defs>
                <linearGradient id="sparkfill" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0" stopColor={spark.color ?? '#3de0ff'} stopOpacity="0.35" />
                  <stop offset="1" stopColor={spark.color ?? '#3de0ff'} stopOpacity="0" />
                </linearGradient>
              </defs>
              <path d={`${sparkPath} L1000,36 L0,36 Z`} fill="url(#sparkfill)" />
              <path d={sparkPath} fill="none" stroke={spark.color ?? '#3de0ff'} strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
            </svg>
          )}
        </div>
        <div ref={overlayRef} style={{ position: 'absolute', top: 0, bottom: 0, left: off, right: 0, pointerEvents: 'none' }}>
          {markers.map((m, i) => (
            <div key={i} className="tl-marker" style={{ left: `${pct(m.t)}%`, borderColor: m.color }} title={m.label} />
          ))}
          <div className="tl-head" style={{ left: `${Math.max(0, Math.min(100, pct(time)))}%` }} />
        </div>
      </div>
      <div className="tl-axis" style={off ? { paddingLeft: off } : undefined}>
        {ticks.map((t, i) => <span key={i}>{fmt(t)}</span>)}
      </div>
      {legend && (
        <div className="tl-legend">
          {(rows[0]?.phases ?? []).map((p) => (
            <span key={p.key} onClick={() => onPhaseClick?.(p.key)}><i className="dot" style={{ background: PHASE_META[p.key].color }} />{PHASE_META[p.key].short}</span>
          ))}
          {spark?.label && <span style={{ cursor: 'default' }}><i style={{ width: 14, height: 2, background: spark.color ?? '#3de0ff', display: 'inline-block' }} />{spark.label}</span>}
        </div>
      )}
    </div>
  );
}
