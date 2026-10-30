import { ballAt } from '../analysis/ballTrack';
import { BallPoint, Handedness, LM, Landmark } from '../analysis/types';

export interface Rect { x: number; y: number; w: number; h: number }

export const POSE_EDGES: [number, number][] = [
  [11, 12], [11, 23], [12, 24], [23, 24],
  [11, 13], [13, 15], [15, 19], [12, 14], [14, 16], [16, 20],
  [23, 25], [25, 27], [27, 29], [29, 31], [27, 31], [24, 26], [26, 28], [28, 30], [30, 32], [28, 32],
];

/** Rectangle occupied by media of size (mw, mh) when contained in a box (bw, bh). */
export function containRect(bw: number, bh: number, mw: number, mh: number): Rect {
  const s = Math.min(bw / mw, bh / mh);
  const w = mw * s, h = mh * s;
  return { x: (bw - w) / 2, y: (bh - h) / 2, w, h };
}

export interface SkeletonStyle {
  color: string;
  armColor?: string;
  hand?: Handedness;
  alpha?: number;
  width?: number;
  joints?: boolean;
}

export function drawSkeleton(ctx: CanvasRenderingContext2D, lm: Landmark[], r: Rect, st: SkeletonStyle) {
  const P = (i: number) => ({ x: r.x + lm[i].x * r.w, y: r.y + lm[i].y * r.h, v: lm[i].v });
  const lw = st.width ?? Math.max(2, r.h / 220);
  ctx.save();
  ctx.globalAlpha = st.alpha ?? 1;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const throwEdges = st.hand === 'left' ? new Set(['11-13', '13-15', '15-19']) : new Set(['12-14', '14-16', '16-20']);
  for (const [a, b] of POSE_EDGES) {
    const pa = P(a), pb = P(b);
    if (pa.v < 0.3 || pb.v < 0.3) continue;
    const isArm = st.armColor && throwEdges.has(`${a}-${b}`);
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = lw + 2.5;
    ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
    ctx.strokeStyle = isArm ? st.armColor! : st.color;
    ctx.lineWidth = isArm ? lw * 1.35 : lw;
    ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
  }
  // Head
  const n = P(LM.nose);
  if (n.v > 0.3) {
    ctx.strokeStyle = st.color; ctx.lineWidth = lw;
    ctx.beginPath(); ctx.arc(n.x, n.y, r.h * 0.028, 0, Math.PI * 2); ctx.stroke();
  }
  if (st.joints !== false) {
    for (const i of [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) {
      const p = P(i);
      if (p.v < 0.3) continue;
      ctx.fillStyle = '#05070a';
      ctx.beginPath(); ctx.arc(p.x, p.y, lw * 1.6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = st.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, lw * 1.05, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
}

function angleAt(a: Landmark, b: Landmark, c: Landmark, aspect: number) {
  const v1 = { x: (a.x - b.x) * aspect, y: a.y - b.y }, v2 = { x: (c.x - b.x) * aspect, y: c.y - b.y };
  const d = (v1.x * v2.x + v1.y * v2.y) / (Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y) || 1);
  return (Math.acos(Math.max(-1, Math.min(1, d))) * 180) / Math.PI;
}

export function drawAngles(ctx: CanvasRenderingContext2D, lm: Landmark[], r: Rect, hand: Handedness, aspect: number) {
  const S = hand === 'right' ? LM.rShoulder : LM.lShoulder, E = hand === 'right' ? LM.rElbow : LM.lElbow, W = hand === 'right' ? LM.rWrist : LM.lWrist;
  const FH = hand === 'right' ? LM.lHip : LM.rHip, FK = hand === 'right' ? LM.lKnee : LM.rKnee, FA = hand === 'right' ? LM.lAnkle : LM.rAnkle;
  const tag = (i: number, text: string) => {
    const p = { x: r.x + lm[i].x * r.w, y: r.y + lm[i].y * r.h };
    ctx.save();
    ctx.font = `600 ${Math.max(11, r.h / 45)}px "JetBrains Mono", monospace`;
    const w = ctx.measureText(text).width + 10;
    ctx.fillStyle = 'rgba(5,7,10,0.8)';
    ctx.strokeStyle = 'rgba(255,255,255,0.15)';
    const bx = p.x + 10, by = p.y - 22;
    ctx.beginPath(); ctx.roundRect(bx, by, w, 20, 5); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#e9eef5';
    ctx.fillText(text, bx + 5, by + 14);
    ctx.restore();
  };
  if (lm[E].v > 0.4) tag(E, `elbow ${angleAt(lm[S], lm[E], lm[W], aspect).toFixed(0)}°`);
  if (lm[FK].v > 0.4) tag(FK, `knee ${angleAt(lm[FH], lm[FK], lm[FA], aspect).toFixed(0)}°`);
}

export interface TrailStyle {
  color: string;
  /** Show the whole path faintly (including the future). */
  ghost?: boolean;
  /** Draw ball marker at time t. */
  marker?: boolean;
  width?: number;
}

export function drawBallTrail(ctx: CanvasRenderingContext2D, path: BallPoint[], t: number, r: Rect, st: TrailStyle) {
  if (path.length < 2) return;
  const X = (p: BallPoint) => r.x + p.x * r.w, Y = (p: BallPoint) => r.y + p.y * r.h;
  const lw = st.width ?? Math.max(2, r.h / 200);
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (st.ghost) {
    ctx.globalAlpha = 0.22; ctx.strokeStyle = st.color; ctx.lineWidth = lw; ctx.setLineDash([2, 6]);
    ctx.beginPath(); path.forEach((p, i) => (i ? ctx.lineTo(X(p), Y(p)) : ctx.moveTo(X(p), Y(p)))); ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.globalAlpha = 1;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    if (b.t > t) break;
    const weak = b.source === 'interp' || b.source === 'predicted' || b.conf < 0.35;
    ctx.setLineDash(weak ? [4, 5] : []);
    ctx.strokeStyle = st.color;
    ctx.globalAlpha = 0.35 + 0.65 * Math.min(1, b.conf + 0.2);
    ctx.lineWidth = lw;
    ctx.beginPath(); ctx.moveTo(X(a), Y(a)); ctx.lineTo(X(b), Y(b)); ctx.stroke();
  }
  ctx.setLineDash([]);
  for (const p of path) {
    if (p.t > t) break;
    if (p.source === 'manual') {
      ctx.globalAlpha = 1; ctx.fillStyle = '#fff'; ctx.strokeStyle = st.color; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.rect(X(p) - 4, Y(p) - 4, 8, 8); ctx.fill(); ctx.stroke();
    }
  }
  if (st.marker !== false) {
    const cur = ballAt(path, t);
    if (cur) {
      const R = Math.max(5, r.h / 70);
      ctx.globalAlpha = 1;
      ctx.shadowColor = st.color; ctx.shadowBlur = 14;
      ctx.fillStyle = st.color;
      ctx.beginPath(); ctx.ellipse(X(cur), Y(cur), R * 1.25, R * 0.8, -0.5, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(X(cur) - R * 0.5, Y(cur) + R * 0.1); ctx.lineTo(X(cur) + R * 0.5, Y(cur) - R * 0.25); ctx.stroke();
    }
  }
  ctx.restore();
}

/** Synthetic "field" background for demo sessions (no video). */
export function drawDemoBackground(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#0a1016'); g.addColorStop(0.62, '#0c1611'); g.addColorStop(1, '#0d2016');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  ctx.save();
  const horizon = h * 0.62;
  ctx.strokeStyle = 'rgba(255,255,255,0.06)'; ctx.lineWidth = 1;
  for (let i = -12; i <= 24; i++) {
    const xTop = w / 2 + i * w * 0.06, xBot = w / 2 + i * w * 0.16;
    ctx.beginPath(); ctx.moveTo(xTop, horizon); ctx.lineTo(xBot, h); ctx.stroke();
  }
  for (let k = 0; k < 6; k++) {
    const y = horizon + (h - horizon) * Math.pow(k / 6, 1.6);
    ctx.strokeStyle = `rgba(255,255,255,${0.04 + k * 0.01})`;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  ctx.font = `800 ${h * 0.16}px Inter Variable, sans-serif`;
  ctx.textAlign = 'right';
  ctx.fillText('DEMO', w - w * 0.03, h * 0.22);
  ctx.restore();
}
