import { useMemo } from 'react';
import { NormPoint } from '../analysis/compare';

export interface PlotPath { points: NormPoint[]; color: string; label: string }

/**
 * Body-centric ball path plot: origin = release point, +x toward target, +y up, units = torso lengths.
 * The current playhead position (ms relative to release) is marked on each path.
 */
export function PathPlot({ paths, tr, height = 260, id = 'pp' }: { paths: PlotPath[]; tr?: number; height?: number; id?: string }) {
  const W = 600, H = Math.round(height * (600 / 380));
  const bounds = useMemo(() => {
    let x0 = -1, x1 = 1, y0 = -1, y1 = 1;
    for (const p of paths) for (const q of p.points) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
    const pad = 0.35;
    x0 -= pad; x1 += pad; y0 -= pad; y1 += pad;
    // equal aspect
    const sx = W / (x1 - x0), sy = H / (y1 - y0);
    const s = Math.min(sx, sy);
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    return { s, cx, cy };
  }, [paths, H]);
  const X = (x: number) => W / 2 + (x - bounds.cx) * bounds.s;
  const Y = (y: number) => H / 2 - (y - bounds.cy) * bounds.s;
  const grid: number[] = [];
  const gx0 = Math.floor(bounds.cx - W / 2 / bounds.s), gx1 = Math.ceil(bounds.cx + W / 2 / bounds.s);
  for (let g = gx0; g <= gx1; g++) grid.push(g);
  const gy0 = Math.floor(bounds.cy - H / 2 / bounds.s), gy1 = Math.ceil(bounds.cy + H / 2 / bounds.s);
  const gridY: number[] = [];
  for (let g = gy0; g <= gy1; g++) gridY.push(g);

  const segs = (pts: NormPoint[]) => {
    const out: { d: string; weak: boolean; flight: boolean }[] = [];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const weak = b.source === 'interp' || b.source === 'predicted' || b.conf < 0.35;
      const flight = b.tr > 0;
      const last = out[out.length - 1];
      const seg = `L${X(b.x).toFixed(1)},${Y(b.y).toFixed(1)}`;
      if (last && last.weak === weak && last.flight === flight) last.d += seg;
      else out.push({ d: `M${X(a.x).toFixed(1)},${Y(a.y).toFixed(1)}${seg}`, weak, flight });
    }
    return out;
  };

  const markerAt = (pts: NormPoint[]) => {
    if (tr == null || !pts.length || tr < pts[0].tr || tr > pts[pts.length - 1].tr) return null;
    for (let i = 1; i < pts.length; i++) {
      if (pts[i].tr >= tr) {
        const a = pts[i - 1], b = pts[i];
        const f = (tr - a.tr) / (b.tr - a.tr || 1);
        return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
      }
    }
    return null;
  };

  return (
    <svg className="plot" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Ball path plot">
      <defs>
        {paths.map((_p, i) => (
          <filter key={i} id={`${id}-glow${i}`} x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3" result="b" />
            <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        ))}
      </defs>
      {grid.map((g) => <line key={`x${g}`} x1={X(g)} x2={X(g)} y1={0} y2={H} stroke={g === 0 ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.05)'} />)}
      {gridY.map((g) => <line key={`y${g}`} y1={Y(g)} y2={Y(g)} x1={0} x2={W} stroke={g === 0 ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.05)'} />)}
      <text x={W - 10} y={Y(0) - 8} textAnchor="end" fill="#6c7a8e" fontSize="12" fontFamily="JetBrains Mono, monospace">toward target →</text>
      <text x={X(0) + 8} y={16} fill="#6c7a8e" fontSize="12" fontFamily="JetBrains Mono, monospace">↑ up · grid = 1 torso</text>
      {paths.map((p, i) => (
        <g key={i} filter={`url(#${id}-glow${i})`}>
          {segs(p.points).map((s, k) => (
            <path key={k} d={s.d} fill="none" stroke={p.color} strokeWidth={s.flight ? 3.2 : 2.4} strokeOpacity={s.weak ? 0.55 : s.flight ? 1 : 0.85} strokeDasharray={s.weak ? '5 6' : undefined} strokeLinecap="round" strokeLinejoin="round" />
          ))}
        </g>
      ))}
      {paths.map((p, i) => {
        const first = p.points[0];
        const apex = p.points.filter((q) => q.tr > 0).reduce<NormPoint | null>((m, q) => (!m || q.y > m.y ? q : m), null);
        const m = markerAt(p.points);
        return (
          <g key={`m${i}`}>
            {first && <circle cx={X(first.x)} cy={Y(first.y)} r={4} fill="#06080c" stroke={p.color} strokeWidth={2} />}
            {apex && apex.y > 0.05 && <g><circle cx={X(apex.x)} cy={Y(apex.y)} r={3.5} fill={p.color} /><text x={X(apex.x) + 6} y={Y(apex.y) - 6} fill={p.color} fontSize="11" fontFamily="JetBrains Mono, monospace">apex</text></g>}
            {m && <circle cx={X(m.x)} cy={Y(m.y)} r={7} fill={p.color} stroke="#fff" strokeWidth={2} />}
          </g>
        );
      })}
      <g>
        <circle cx={X(0)} cy={Y(0)} r={9} fill="none" stroke="#fff" strokeOpacity="0.8" strokeWidth={1.5} />
        <line x1={X(0) - 14} x2={X(0) + 14} y1={Y(0)} y2={Y(0)} stroke="#fff" strokeOpacity="0.8" />
        <line y1={Y(0) - 14} y2={Y(0) + 14} x1={X(0)} x2={X(0)} stroke="#fff" strokeOpacity="0.8" />
        <text x={X(0) + 12} y={Y(0) + 22} fill="#e9eef5" fontSize="12" fontWeight="600" fontFamily="Inter Variable, sans-serif">release</text>
      </g>
    </svg>
  );
}
