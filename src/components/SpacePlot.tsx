import type { Analysis } from '../analysis/types';
import type { Figure } from '../analysis/bodyFrame';
import { dotAt, pathBounds, pathMarkers, sampleAt, type FullPoint, type PathMarker } from '../analysis/pathViews';

export const MONO = 'JetBrains Mono, monospace';
export const MK_COLOR: Record<PathMarker['key'], string> = { start: '#9aa7b8', handsBreak: '#ffd84d', footPlant: '#7bd88f', maxLayback: '#c792ea', release: '#ffffff' };

export interface SP { pts: FullPoint[]; color: string; an: Analysis; t?: number }
export interface FigLayer { fig: Figure; color: string; label?: string }

/** Faint stick figure drawn with the plot's own X/Y mapping (same transform as the path). */
export function FigureG({ f, color, X, Y, s }: { f: Figure; color: string; X: (x: number) => number; Y: (y: number) => number; s: number }) {
  return (
    <g data-testid="bg-figure" opacity={0.18} stroke={color} fill="none" strokeLinecap="round" strokeLinejoin="round" pointerEvents="none">
      {f.segs.map(([a, b], i) => <line key={i} x1={X(a.x)} y1={Y(a.y)} x2={X(b.x)} y2={Y(b.y)} strokeWidth={5} />)}
      {f.head && <circle cx={X(f.head.c.x)} cy={Y(f.head.c.y)} r={Math.max(4, f.head.r * s)} strokeWidth={3.5} />}
      {f.joints.map((j, i) => <circle key={`j${i}`} cx={X(j.x)} cy={Y(j.y)} r={3} fill={color} stroke="none" />)}
    </g>
  );
}

export function SpacePlot({ paths, bounds, small, originLabel, animate, figures = [], rings, unit = 'torso', height }: {
  paths: SP[]; bounds?: ReturnType<typeof pathBounds>; small?: boolean; originLabel?: string; animate?: boolean;
  figures?: FigLayer[]; rings?: { x: number; y: number }[] | null; unit?: string; height?: number;
}) {
  const W = 600, H = height ?? (small ? 420 : 380);
  const figPts = figures.map((f) => [...f.fig.joints, ...(f.fig.head ? [{ x: f.fig.head.c.x, y: f.fig.head.c.y + f.fig.head.r }] : [])]);
  const bb = bounds ?? pathBounds([...paths.map((p) => p.pts), ...figPts]);
  const s = Math.min(W / (bb.x1 - bb.x0), H / (bb.y1 - bb.y0));
  const cx = (bb.x0 + bb.x1) / 2, cy = (bb.y0 + bb.y1) / 2;
  const X = (x: number) => W / 2 + (x - cx) * s, Y = (y: number) => H / 2 - (y - cy) * s;
  const gx: number[] = [], gy: number[] = [];
  for (let g = Math.floor(cx - W / 2 / s); g <= Math.ceil(cx + W / 2 / s); g++) gx.push(g);
  for (let g = Math.floor(cy - H / 2 / s); g <= Math.ceil(cy + H / 2 / s); g++) gy.push(g);
  const line = (pts: FullPoint[]) => pts.map((q, i) => `${i ? 'L' : 'M'}${X(q.x).toFixed(1)},${Y(q.y).toFixed(1)}`).join('');
  return (
    <svg className="plot" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Ball path plot" data-testid="space-plot">
      {gx.map((g) => <line key={`x${g}`} x1={X(g)} x2={X(g)} y1={0} y2={H} stroke={g === 0 ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.05)'} />)}
      {gy.map((g) => <line key={`y${g}`} y1={Y(g)} y2={Y(g)} x1={0} x2={W} stroke={g === 0 ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.05)'} />)}
      {rings?.map((c, i) => <g key={`r${i}`} data-testid="rings">{[0.5, 1, 1.5].map((r) => <circle key={r} cx={X(c.x)} cy={Y(c.y)} r={r * s} fill="none" stroke="rgba(255,255,255,0.09)" strokeDasharray="2 5" />)}
        {i === 0 && <text x={X(c.x) + s + 3} y={Y(c.y) - 3} fill="#5b6778" fontSize="10" fontFamily={MONO}>1 {unit}</text>}</g>)}
      {figures.map((f, i) => <FigureG key={`f${i}`} f={f.fig} color={f.color} X={X} Y={Y} s={s} />)}
      <text x={W - 10} y={H - 10} textAnchor="end" fill="#6c7a8e" fontSize="12" fontFamily={MONO}>toward target →</text>
      <text x={8} y={16} fill="#6c7a8e" fontSize="12" fontFamily={MONO}>↑ up · grid = 1 {unit}</text>
      {originLabel && <text x={X(0) + 8} y={Y(0) + 18} fill="#9aa7b8" fontSize="11" fontFamily={MONO}>{originLabel}</text>}
      {paths.map((p, i) => {
        if (!p.pts.length) return null;
        const main = p.pts.filter((q) => !q.flight), fl = p.pts.filter((q, k) => q.flight || (k + 1 < p.pts.length && p.pts[k + 1].flight));
        const dot = p.t != null ? dotAt(p.pts, p.t) : null;
        const done = animate && dot ? p.pts.slice(0, dot.idx + 1).concat([{ ...p.pts[dot.idx], x: dot.x, y: dot.y }]) : null;
        return (
          <g key={i}>
            <path d={line(main)} fill="none" stroke={p.color} strokeWidth={2.4} strokeOpacity={animate ? 0.22 : 0.9} strokeLinecap="round" strokeLinejoin="round" />
            {fl.length > 1 && <path d={line(fl)} fill="none" stroke={p.color} strokeWidth={2} strokeOpacity={0.3} strokeDasharray="4 6" />}
            {done && done.length > 1 && <path d={line(done)} fill="none" stroke={p.color} strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" data-testid="trail" />}
            {pathMarkers(p.an).map((m) => {
              const x = sampleAt(p.pts, m.t, (q) => q.x), y = sampleAt(p.pts, m.t, (q) => q.y);
              if (x == null || y == null || m.t < p.pts[0].t - 1 || m.t > p.pts[p.pts.length - 1].t + 1) return null;
              return <g key={m.key}><circle cx={X(x)} cy={Y(y)} r={m.key === 'release' ? 6 : 4} fill={m.key === 'start' ? '#06080c' : MK_COLOR[m.key]} stroke={p.color} strokeWidth={2} /><title>{m.label}</title>
                {(m.key === 'release' || m.key === 'start') && <text x={X(x) + 8} y={Y(y) - 8} fill={p.color} fontSize="11" fontFamily={MONO}>{m.label}</text>}</g>;
            })}
            {dot && <circle cx={X(dot.x)} cy={Y(dot.y)} r={7} fill={p.color} stroke="#fff" strokeWidth={2} opacity={dot.hold ? 0.55 : 1} data-testid="dot" />}
          </g>
        );
      })}
    </svg>
  );
}
