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
  /** Dashed limbs (used for the reference ghost in motion-only mode). */
  dash?: number[];
  /** Multiplier on the default line width (motion-only mode draws thicker). */
  scale?: number;
}

export function drawSkeleton(ctx: CanvasRenderingContext2D, lm: Landmark[], r: Rect, st: SkeletonStyle) {
  const P = (i: number) => ({ x: r.x + lm[i].x * r.w, y: r.y + lm[i].y * r.h, v: lm[i].v });
  const lw = (st.width ?? Math.max(2, r.h / 220)) * (st.scale ?? 1);
  ctx.save();
  ctx.globalAlpha = st.alpha ?? 1;
  if (st.dash) ctx.setLineDash(st.dash.map((d) => d * lw));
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
  ctx.setLineDash([]);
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

export function drawAngles(ctx: CanvasRenderingContext2D, lm: Landmark[], r: Rect, hand: Handedness, aspect: number, scale = 1) {
  const S = hand === 'right' ? LM.rShoulder : LM.lShoulder, E = hand === 'right' ? LM.rElbow : LM.lElbow, W = hand === 'right' ? LM.rWrist : LM.lWrist;
  const FH = hand === 'right' ? LM.lHip : LM.rHip, FK = hand === 'right' ? LM.lKnee : LM.rKnee, FA = hand === 'right' ? LM.lAnkle : LM.rAnkle;
  const arc = (a: number, b: number, c: number) => {
    // Small arc at the vertex so the measured angle is visible, not just labelled.
    const B = { x: r.x + lm[b].x * r.w, y: r.y + lm[b].y * r.h };
    const a1 = Math.atan2(r.y + lm[a].y * r.h - B.y, r.x + lm[a].x * r.w - B.x);
    const a2 = Math.atan2(r.y + lm[c].y * r.h - B.y, r.x + lm[c].x * r.w - B.x);
    let d = a2 - a1; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    ctx.save();
    ctx.strokeStyle = 'rgba(200,255,61,0.85)'; ctx.lineWidth = 2 * scale;
    ctx.beginPath(); ctx.arc(B.x, B.y, Math.max(12, r.h / 28), a1, a1 + d, d < 0); ctx.stroke();
    ctx.restore();
  };
  const tag = (i: number, text: string) => {
    const p = { x: r.x + lm[i].x * r.w, y: r.y + lm[i].y * r.h };
    ctx.save();
    const fs = Math.max(11, r.h / 45) * scale, bh = Math.round(fs + 9);
    ctx.font = `600 ${fs}px "JetBrains Mono", monospace`;
    const w = ctx.measureText(text).width + 10;
    ctx.fillStyle = 'rgba(5,7,10,0.85)';
    ctx.strokeStyle = scale > 1 ? 'rgba(200,255,61,0.55)' : 'rgba(255,255,255,0.15)';
    // Flip the tag to the left of the joint if it would run off the frame's right edge.
    const bx = p.x + 10 + w > r.x + r.w ? Math.max(r.x, p.x - 10 - w) : p.x + 10;
    const by = Math.max(r.y, p.y - bh - 2);
    ctx.beginPath(); ctx.roundRect(bx, by, w, bh, 5); ctx.fill(); ctx.stroke();
    ctx.fillStyle = scale > 1 ? '#f4ffd6' : '#e9eef5';
    ctx.fillText(text, bx + 5, by + bh / 2 + fs * 0.36);
    ctx.restore();
  };
  if (scale > 1 && lm[E].v > 0.4 && lm[S].v > 0.3 && lm[W].v > 0.3) arc(S, E, W);
  if (scale > 1 && lm[FK].v > 0.4 && lm[FH].v > 0.3 && lm[FA].v > 0.3) arc(FH, FK, FA);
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
  /** Multiplier on default line width / marker size (motion-only mode). */
  scale?: number;
}

/**
 * Draw the ball path up to time t as ONE smooth curve (quadratic segments through the midpoints of the cleaned,
 * chronological points) with small evenly spaced dots (~every 100 ms) instead of a dot/segment per noisy frame.
 */
export function drawBallTrail(ctx: CanvasRenderingContext2D, path: BallPoint[], t: number, r: Rect, st: TrailStyle) {
  if (path.length < 2) return;
  const X = (p: { x: number }) => r.x + p.x * r.w, Y = (p: { y: number }) => r.y + p.y * r.h;
  const sc = st.scale ?? 1;
  const lw = (st.width ?? Math.max(2, r.h / 200)) * sc;
  const curve = (pts: { x: number; y: number }[]) => {
    ctx.beginPath();
    ctx.moveTo(X(pts[0]), Y(pts[0]));
    if (pts.length === 2) { ctx.lineTo(X(pts[1]), Y(pts[1])); return; }
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (X(pts[i]) + X(pts[i + 1])) / 2, my = (Y(pts[i]) + Y(pts[i + 1])) / 2;
      ctx.quadraticCurveTo(X(pts[i]), Y(pts[i]), mx, my);
    }
    const l = pts[pts.length - 1];
    ctx.lineTo(X(l), Y(l));
  };
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (st.ghost) {
    ctx.globalAlpha = sc > 1 ? 0.35 : 0.22; ctx.strokeStyle = st.color; ctx.lineWidth = lw; ctx.setLineDash([2, 6]);
    curve(path); ctx.stroke();
    ctx.setLineDash([]);
  }
  const done: { t: number; x: number; y: number }[] = path.filter((p) => p.t <= t);
  const cur = ballAt(path, t);
  if (cur && done.length && t > done[done.length - 1].t) done.push(cur);
  if (done.length >= 2) {
    ctx.globalAlpha = 0.95; ctx.strokeStyle = st.color; ctx.lineWidth = lw;
    curve(done); ctx.stroke();
    // Evenly spaced dots (~100 ms apart).
    ctx.fillStyle = st.color;
    let next = path[0].t;
    for (const p of path) {
      if (p.t > t) break;
      if (p.t + 0.5 < next) continue;
      next = p.t + 100;
      ctx.beginPath(); ctx.arc(X(p), Y(p), Math.max(1.5, lw * 0.9), 0, Math.PI * 2); ctx.fill();
    }
  }
  for (const p of path) {
    if (p.t > t) break;
    if (p.source === 'manual') {
      ctx.globalAlpha = 1; ctx.fillStyle = '#fff'; ctx.strokeStyle = st.color; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.rect(X(p) - 4, Y(p) - 4, 8, 8); ctx.fill(); ctx.stroke();
    }
  }
  if (st.marker !== false && cur) {
    const R = Math.max(5, r.h / 70) * Math.sqrt(sc);
    ctx.globalAlpha = 1;
    ctx.shadowColor = st.color; ctx.shadowBlur = 14;
    ctx.fillStyle = st.color;
    ctx.beginPath(); ctx.ellipse(X(cur), Y(cur), R * 1.25, R * 0.8, -0.5, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(X(cur) - R * 0.5, Y(cur) + R * 0.1); ctx.lineTo(X(cur) + R * 0.5, Y(cur) - R * 0.25); ctx.stroke();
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

/**
 * Clean "Motion only" backdrop: dark field with a subtle grid aligned to the
 * video frame `r` (so overlay geometry keeps its true scale/aspect) plus an
 * optional ground line at normalized height `groundY`.
 */
export function drawMotionBackground(ctx: CanvasRenderingContext2D, w: number, h: number, r: Rect, groundY?: number | null) {
  ctx.save();
  ctx.fillStyle = '#05080c'; ctx.fillRect(0, 0, w, h);
  const g = ctx.createRadialGradient(r.x + r.w / 2, r.y + r.h * 0.45, 0, r.x + r.w / 2, r.y + r.h * 0.45, Math.max(r.w, r.h) * 0.75);
  g.addColorStop(0, '#111a24'); g.addColorStop(1, '#070b10');
  ctx.fillStyle = g; ctx.fillRect(r.x, r.y, r.w, r.h);
  // Grid: square cells sized from the frame height, anchored at the frame's centre.
  const cell = r.h / 10;
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
  ctx.lineWidth = 1;
  for (let k = -Math.ceil(r.w / cell); k <= Math.ceil(r.w / cell); k++) {
    const x = Math.round(cx + k * cell) + 0.5;
    ctx.strokeStyle = k % 5 === 0 ? 'rgba(255,255,255,0.075)' : 'rgba(255,255,255,0.035)';
    ctx.beginPath(); ctx.moveTo(x, r.y); ctx.lineTo(x, r.y + r.h); ctx.stroke();
  }
  for (let k = -6; k <= 6; k++) {
    const y = Math.round(cy + k * cell) + 0.5;
    ctx.strokeStyle = k % 5 === 0 ? 'rgba(255,255,255,0.075)' : 'rgba(255,255,255,0.035)';
    ctx.beginPath(); ctx.moveTo(r.x, y); ctx.lineTo(r.x + r.w, y); ctx.stroke();
  }
  if (groundY != null && groundY > 0.3 && groundY < 1.05) {
    const y = r.y + Math.min(1, groundY) * r.h;
    const tg = ctx.createLinearGradient(0, y, 0, r.y + r.h);
    tg.addColorStop(0, 'rgba(52,211,153,0.10)'); tg.addColorStop(1, 'rgba(52,211,153,0.02)');
    ctx.fillStyle = tg; ctx.fillRect(r.x, y, r.w, r.y + r.h - y);
    ctx.strokeStyle = 'rgba(52,211,153,0.35)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(r.x, y); ctx.lineTo(r.x + r.w, y); ctx.stroke();
  }
  ctx.restore();
  // Faint frame outline so the video's extent stays visible.
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.10)'; ctx.lineWidth = 1;
  ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
  ctx.restore();
}

/** Estimated ground level (normalized y) from foot landmarks: a high percentile of per-frame lowest foot point. */
export function estimateGroundY(frames: { lm: Landmark[] | null }[]): number | null {
  const ys: number[] = [];
  for (const f of frames) {
    if (!f.lm) continue;
    let m = -Infinity;
    for (const i of [27, 28, 29, 30, 31, 32]) { const p = f.lm[i]; if (p && p.v >= 0.5) m = Math.max(m, p.y); }
    if (m > -Infinity) ys.push(m);
  }
  if (ys.length < 3) return null;
  ys.sort((a, b) => a - b);
  return ys[Math.min(ys.length - 1, Math.floor(ys.length * 0.9))];
}
