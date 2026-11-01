import { Pause, Play, RotateCcw } from 'lucide-react';
import { useMemo } from 'react';
import type { Analysis } from '../analysis/types';
import { PathPlot } from './PathPlot';
import { Segmented } from './ui';
import type { NormPoint } from '../analysis/compare';
import type { Clock } from '../lib/useClock';
import { syncEventLabel, type SyncEvent } from '../lib/compareSync';
import {
  PATH_VIEWS, alignShift, buildSeries, durationDiff, normalizeFull, pathBounds, pathMarkers, releaseT, sampleAt, startToRelease,
  type FullPoint, type PathView, type SeriesPoint, type TimeAlign, type TimingMetric,
} from '../analysis/pathViews';

import { SpacePlot, MONO, MK_COLOR, type FigLayer } from './SpacePlot';
import { BodyControls } from './BodyControls';
import { useStore } from '../store';
import {
  bodyFrame, bodyPath, bodyPathStats, cameraFrame, describeRelease, figureAt, momentT, releaseDiff, releaseReadout, scaleUnit, shiftFigure,
  type BodyFrame, type BodyOpts, type RelPoint,
} from '../analysis/bodyFrame';

export interface Side { an: Analysis; name: string; color: string; t: number /* current clip time */ }

interface Props {
  A: Side; B: Side; relPathA: NormPoint[]; relPathB: NormPoint[];
  view: PathView; onView: (v: PathView) => void;
  align: TimeAlign; onAlign: (a: TimeAlign) => void;
  metric: TimingMetric; onMetric: (m: TimingMetric) => void;
  flight: boolean; onFlight: (f: boolean) => void;
  syncEvent: SyncEvent; independent: boolean; clock: Clock;
}

const fmt = (ms: number | null) => (ms == null ? '—' : `${Math.round(ms)} ms`);
const fmtS = (ms: number | null) => (ms == null ? '—' : `${ms > 0 ? '+' : ''}${Math.round(ms)} ms`);

const shiftPts = (pts: FullPoint[], dx: number, dy: number) => pts.map((q) => ({ ...q, x: q.x + dx, y: q.y + dy }));

export function ComparePathViews(p0: Props) {
  const { settings: st } = useStore();
  const body = st.pathCoords === 'body';
  const bo: BodyOpts = { anchor: st.pathAnchor, scale: st.pathScale };
  const unit = body ? scaleUnit(bo.scale) : 'torso';
  const p = { ...p0, unit, bodyMode: body };
  const { A, B } = p;
  const bfA = useMemo<BodyFrame>(() => (body ? bodyFrame(A.an, bo) : cameraFrame(A.an)), [A.an, body, bo.anchor, bo.scale]);
  const bfB = useMemo<BodyFrame>(() => (body ? bodyFrame(B.an, bo) : cameraFrame(B.an)), [B.an, body, bo.anchor, bo.scale]);
  const fullA = useMemo<FullPoint[]>(() => (body ? bodyPath(A.an, bo, { flight: p.flight, bf: bfA }) : normalizeFull(A.an, { flight: p.flight })), [A.an, p.flight, bfA]);
  const fullB = useMemo<FullPoint[]>(() => (body ? bodyPath(B.an, bo, { flight: p.flight, bf: bfB }) : normalizeFull(B.an, { flight: p.flight })), [B.an, p.flight, bfB]);
  const rrA = releaseReadout(fullA as RelPoint[], A.an, bo), rrB = releaseReadout(fullB as RelPoint[], B.an, bo);
  const fig = (side: Side, bf: BodyFrame, who: 'you' | 'ref', dx = 0, dy = 0): FigLayer[] => {
    if (st.pathFigure === 'off' || (st.pathFigure !== 'both' && st.pathFigure !== who)) return [];
    const t = momentT(side.an, p.view === 'animated' ? 'playhead' : st.pathFigureMoment, side.t);
    const f = t != null ? figureAt(side.an, bf, t) : null;
    return f ? [{ fig: dx || dy ? shiftFigure(f, dx, dy) : f, color: side.color }] : [];
  };
  const figs = (dA = [0, 0], dB = [0, 0]) => [...fig(B, bfB, 'ref', dB[0], dB[1]), ...fig(A, bfA, 'you', dA[0], dA[1])];
  // anchor position in plot coords (0,0 in body mode; in camera mode the anchor is wherever the head is at the figure time)
  const ringC = (sh: number[] = [0, 0]) => (body && st.pathRings ? [{ x: sh[0], y: sh[1] }] : null);
  const relShiftA = rrA ? [-rrA.x, -rrA.y] : [0, 0], relShiftB = rrB ? [-rrB.x, -rrB.y] : [0, 0];
  const statsA = bodyPathStats(fullA as RelPoint[]), statsB = bodyPathStats(fullB as RelPoint[]);
  const dRel = releaseDiff(rrA, rrB);
  const missing = [!fullA.length && A.name, !fullB.length && B.name].filter(Boolean) as string[];
  const noRel = [!Number.isFinite(releaseT(A.an)) && A.name, !Number.isFinite(releaseT(B.an)) && B.name].filter(Boolean) as string[];
  const dA = startToRelease(A.an), dB = startToRelease(B.an);

  return (
    <div data-testid="path-views" data-view={p.view}>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        <Segmented ariaLabel="Ball path view" value={p.view} options={PATH_VIEWS} onChange={p.onView} />
        {(p.view === 'full' || p.view === 'side' || p.view === 'animated') && (
          <label className="faint" style={{ fontSize: 12 }}><input type="checkbox" checked={p.flight} onChange={(e) => p.onFlight(e.target.checked)} data-testid="flight-toggle" /> show post-release flight (dimmed)</label>
        )}
      </div>
      <BodyControls compare />
      {missing.length > 0 && <div className="note warn" data-testid="path-missing">No ball path for {missing.join(' and ')}: tap the ball on the clip and re-track. Only the other throw is drawn.</div>}
      {noRel.length > 0 && <div className="note warn">No release detected for {noRel.join(' and ')}; use “Mark release here” in that session.</div>}

      {p.view === 'release' && (
        <>
          {body || st.pathFigure !== 'off'
            ? <SpacePlot paths={[{ pts: shiftPts(fullB, relShiftB[0], relShiftB[1]), color: B.color, an: B.an, t: B.t }, { pts: shiftPts(fullA, relShiftA[0], relShiftA[1]), color: A.color, an: A.an, t: A.t }]}
                figures={figs(relShiftA, relShiftB)} rings={null} unit={unit} originLabel="release (both)" />
            : <PathPlot id="cmp" paths={[{ points: p.relPathB, color: B.color, label: B.name }, { points: p.relPathA, color: A.color, label: A.name }]} tr={A.t - releaseT(A.an)} height={300} />}
          <div className="faint" style={{ fontSize: 12, marginTop: 6 }}>Both paths (and figures) are moved so their release points meet at the origin. Good for comparing release-point shape; hides differences in where and when each throw started. Use Full motion to see each path against the body.</div>
        </>
      )}
      {p.view === 'full' && (
        <>
          <SpacePlot paths={[{ pts: fullB, color: B.color, an: B.an, t: B.t }, { pts: fullA, color: A.color, an: A.an, t: A.t }]} figures={figs()} rings={ringC()} unit={unit} originLabel={body ? `${bo.anchor === 'head' ? 'head' : 'reference point'} (both)` : 'path start (both)'} />
          <div className="faint" style={{ fontSize: 12, marginTop: 6 }}>{body ? 'Each whole path from its own start to its own release, measured from the same body point on each thrower, so the paths line up on the body.' : 'Each whole path from its own start (ball in hands) to its own release, from a shared origin at the start. Releases land wherever they really are.'}</div>
        </>
      )}
      {p.view === 'side' && (
        <div className="cmp-side-plots" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          {[{ s: A, pts: fullA }, { s: B, pts: fullB }].map(({ s, pts }) => (
            <div key={s.name} data-testid="side-plot">
              <div style={{ color: s.color, fontSize: 12, fontWeight: 600, marginBottom: 4 }}>{s.name} · {fmt(startToRelease(s.an))} start → release</div>
              {pts.length ? <SpacePlot paths={[{ pts, color: s.color, an: s.an, t: s.t }]} figures={s === A ? fig(A, bfA, 'you') : fig(B, bfB, 'ref')} rings={ringC()} unit={unit} bounds={pathBounds([fullA, fullB, ...figs().map((f) => f.fig.joints)])} small originLabel={body ? 'reference point' : 'start'} /> : <div className="note warn">No ball path.</div>}
            </div>
          ))}
          <div className="faint" style={{ fontSize: 12, gridColumn: '1 / -1' }}>Same scale on both charts (1 grid = 1 {unit} of that thrower).</div>
        </div>
      )}
      {p.view === 'timing' && <TimingView {...p} fullA={fullA} fullB={fullB} />}
      {p.view === 'animated' && <AnimatedView {...p} fullA={fullA} fullB={fullB} figures={figs()} rings={ringC()} />}

      <div className="metric-grid" style={{ marginTop: 12 }} data-testid="path-durations">
        <div className="metric"><div className="k">You · start → release</div><div className="v">{fmt(dA)}</div></div>
        <div className="metric"><div className="k">Ref · start → release</div><div className="v">{fmt(dB)}</div></div>
        <div className="metric"><div className="k">Δ duration (you − ref)</div><div className="v" data-testid="dur-diff">{fmtS(durationDiff(dA, dB))}</div></div>
      </div>
      {body && (
        <div className="metric-grid" style={{ marginTop: 8 }} data-testid="release-readout">
          <div className="metric"><div className="k">You · release point</div><div className="v" style={{ fontSize: 13 }}>{describeRelease(rrA)}</div></div>
          <div className="metric"><div className="k">Ref · release point</div><div className="v" style={{ fontSize: 13 }}>{describeRelease(rrB)}</div></div>
          <div className="metric"><div className="k">Δ release (you − ref)</div><div className="v" style={{ fontSize: 13 }} data-testid="release-diff">{dRel ? `${dRel.y >= 0 ? '+' : ''}${dRel.y.toFixed(2)} up · ${dRel.x >= 0 ? '+' : ''}${dRel.x.toFixed(2)} ahead (${unit})` : '—'}</div></div>
          <div className="metric"><div className="k">Path length (body units)</div><div className="v" style={{ fontSize: 13 }}>{statsA.length.toFixed(2)} vs {statsB.length.toFixed(2)} {unit}</div></div>
          <div className="metric"><div className="k">Highest ball point vs ref. point</div><div className="v" style={{ fontSize: 13 }}>{statsA.maxY?.toFixed(2) ?? '—'} vs {statsB.maxY?.toFixed(2) ?? '—'} {unit}</div></div>
        </div>
      )}
    </div>
  );
}

// ---------------- timing view ----------------
function TimingView(p: Props & { unit: string; bodyMode: boolean; fullA: FullPoint[]; fullB: FullPoint[] }) {
  const sA = useMemo(() => buildSeries(p.fullA.filter((q) => !q.flight)), [p.fullA]);
  const sB = useMemo(() => buildSeries(p.fullB.filter((q) => !q.flight)), [p.fullB]);
  const shA = alignShift(p.A.an, p.align, p.syncEvent), shB = alignShift(p.B.an, p.align, p.syncEvent);
  const curves = [{ s: sB, sh: shB, side: p.B }, { s: sA, sh: shA, side: p.A }];
  const alignLabel = p.align === 'sync' ? `0 = ${syncEventLabel(p.syncEvent)}` : p.align === 'start' ? '0 = path start' : 'true clip time (no alignment)';
  return (
    <div data-testid="timing-view">
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
        <Segmented ariaLabel="Time alignment" value={p.align} onChange={p.onAlign} options={[{ value: 'sync', label: `Align on ${syncEventLabel(p.syncEvent)}` }, { value: 'start', label: 'Align on start' }, { value: 'none', label: 'True duration' }]} />
        <Segmented ariaLabel="Timing metric" value={p.metric} onChange={p.onMetric} options={[{ value: 'distance', label: 'Distance' }, { value: 'speed', label: 'Speed' }]} />
      </div>
      <TimePlot curves={curves} get={p.metric === 'speed' ? (q) => q.v : (q) => q.s} yLabel={p.metric === 'speed' ? `ball speed (${p.unit}/s)` : `distance along path (${p.unit})`} xLabel={`ms · ${alignLabel}`} H={260} markers />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 8 }}>
        <TimePlot curves={curves} get={(q) => q.x} yLabel={!p.bodyMode ? 'x(t) toward target' : 'x(t) ahead of ref. point'} xLabel="ms" H={170} />
        <TimePlot curves={curves} get={(q) => q.y} yLabel={!p.bodyMode ? 'y(t) up' : 'y(t) above ref. point'} xLabel="ms" H={170} />
      </div>
      <div className="faint" style={{ fontSize: 12, marginTop: 6 }}>Markers: ○ start · <span style={{ color: MK_COLOR.handsBreak }}>●</span> hands break · <span style={{ color: MK_COLOR.footPlant }}>●</span> front-foot plant · <span style={{ color: MK_COLOR.maxLayback }}>●</span> max layback · ◉ release. Curves end at each throw's own release.</div>
    </div>
  );
}

function TimePlot({ curves, get, yLabel, xLabel, H, markers }: { curves: { s: SeriesPoint[]; sh: number; side: Side }[]; get: (q: SeriesPoint) => number; yLabel: string; xLabel: string; H: number; markers?: boolean }) {
  const W = 600, L = 44, R = 10, T = 18, Bm = 26;
  let t0 = Infinity, t1 = -Infinity, v0 = 0, v1 = 0.5;
  for (const c of curves) for (const q of c.s) { t0 = Math.min(t0, q.t - c.sh); t1 = Math.max(t1, q.t - c.sh); v0 = Math.min(v0, get(q)); v1 = Math.max(v1, get(q)); }
  if (!Number.isFinite(t0)) return <div className="note warn">No ball path to plot.</div>;
  if (t1 - t0 < 100) t1 = t0 + 100;
  const X = (t: number) => L + ((t - t0) / (t1 - t0)) * (W - L - R), Y = (v: number) => T + (1 - (v - v0) / (v1 - v0 || 1)) * (H - T - Bm);
  const step = [50, 100, 200, 250, 500, 1000].find((s) => (t1 - t0) / s <= 8) ?? 2000;
  const ticks: number[] = []; for (let t = Math.ceil(t0 / step) * step; t <= t1; t += step) ticks.push(t);
  return (
    <svg className="plot" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={yLabel} data-testid="time-plot">
      {ticks.map((t) => <g key={t}><line x1={X(t)} x2={X(t)} y1={T} y2={H - Bm} stroke={t === 0 ? 'rgba(255,255,255,0.3)' : 'rgba(255,255,255,0.06)'} /><text x={X(t)} y={H - 8} textAnchor="middle" fill="#6c7a8e" fontSize="10" fontFamily={MONO}>{t}</text></g>)}
      <line x1={L} x2={W - R} y1={Y(0)} y2={Y(0)} stroke="rgba(255,255,255,0.12)" />
      <text x={L} y={12} fill="#6c7a8e" fontSize="11" fontFamily={MONO}>{yLabel}</text>
      <text x={W - R} y={12} textAnchor="end" fill="#6c7a8e" fontSize="10" fontFamily={MONO}>{xLabel}</text>
      {curves.map((c, i) => (
        <g key={i}>
          <path d={c.s.map((q, k) => `${k ? 'L' : 'M'}${X(q.t - c.sh).toFixed(1)},${Y(get(q)).toFixed(1)}`).join('')} fill="none" stroke={c.side.color} strokeWidth={2.2} />
          {markers && pathMarkers(c.side.an).map((m) => {
            const v = sampleAt(c.s, m.t, get);
            if (v == null || !c.s.length || m.t < c.s[0].t - 1 || m.t > c.s[c.s.length - 1].t + 1) return null;
            return <g key={m.key}><circle cx={X(m.t - c.sh)} cy={Y(v)} r={m.key === 'release' ? 5.5 : 4} fill={m.key === 'start' ? '#06080c' : MK_COLOR[m.key]} stroke={c.side.color} strokeWidth={1.8} /><title>{`${c.side.name}: ${m.label} @ ${Math.round(m.t - c.sh)} ms`}</title></g>;
          })}
          {c.s.length > 0 && c.side.t >= c.s[0].t && c.side.t <= c.s[c.s.length - 1].t && <line x1={X(c.side.t - c.sh)} x2={X(c.side.t - c.sh)} y1={T} y2={H - Bm} stroke={c.side.color} strokeOpacity={0.5} strokeDasharray="3 4" />}
        </g>
      ))}
    </svg>
  );
}

// ---------------- animated view ----------------
function AnimatedView(p: Props & { unit: string; bodyMode: boolean; fullA: FullPoint[]; fullB: FullPoint[]; figures: FigLayer[]; rings: { x: number; y: number }[] | null }) {
  const c = p.clock;
  const st = (side: Side, pts: FullPoint[]) => {
    if (!pts.length) return 'no path';
    const rel = releaseT(side.an);
    const s = pts[0].t;
    if (side.t < s) return `waiting · starts in ${Math.round(s - side.t)} ms`;
    if (side.t >= rel) return `released (+${Math.round(side.t - rel)} ms)`;
    return `${Math.round(side.t - s)} ms since start · ${Math.round(rel - side.t)} ms to release`;
  };
  return (
    <div data-testid="animated-view">
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
        <button className="btn sm" onClick={c.toggle} data-testid="anim-play">{c.playing ? <Pause size={14} /> : <Play size={14} />}{c.playing ? 'Pause' : 'Play'}</button>
        <button className="btn sm" onClick={() => { c.pause(); c.seek(c.range[0]); }} data-testid="anim-restart"><RotateCcw size={14} />Restart</button>
        <select value={c.rate} onChange={(e) => c.setRate(Number(e.target.value))} aria-label="Speed">{[0.1, 0.25, 0.5, 1].map((r) => <option key={r} value={r}>{r}×</option>)}</select>
        <input type="range" min={c.range[0]} max={c.range[1]} step={c.frameMs} value={c.time} onChange={(e) => { c.pause(); c.seek(Number(e.target.value)); }} style={{ flex: 1, minWidth: 160 }} aria-label="Animation time" />
      </div>
      <SpacePlot animate paths={[{ pts: p.fullB, color: p.B.color, an: p.B.an, t: p.B.t }, { pts: p.fullA, color: p.A.color, an: p.A.an, t: p.A.t }]} figures={p.figures} rings={p.rings} unit={p.unit} originLabel={p.bodyMode ? 'reference point (both)' : 'path start (both)'} />
      <div className="row" style={{ gap: 16, flexWrap: 'wrap', fontSize: 12, marginTop: 6 }} data-testid="anim-readout">
        <span style={{ color: p.A.color }}>{p.A.name}: {Math.round(p.A.t)} ms · {st(p.A, p.fullA)}</span>
        <span style={{ color: p.B.color }}>{p.B.name}: {Math.round(p.B.t)} ms · {st(p.B, p.fullB)}</span>
      </div>
      <div className="faint" style={{ fontSize: 12, marginTop: 4 }}>Uses each clip's real timing and the compare sync above ({p.independent ? 'Full footage: both from their own starts' : `synced on ${syncEventLabel(p.syncEvent)}`}). Shares the video playhead, so it moves when the videos play.</div>
    </div>
  );
}
