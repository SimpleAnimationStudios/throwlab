/**
 * Pragmatic in-browser ball tracking.
 *
 * Before release the ball is in the hand, so its position is estimated from the throwing hand landmarks
 * (wrist → index finger, extended). After release a motion-blob tracker takes over: three-frame differencing
 * isolates moving pixels, connected components inside a search window around a constant-velocity prediction
 * are scored by distance to the prediction (and colour similarity if the user seeded the ball colour by tapping it),
 * and an alpha-beta filter updates position/velocity. Manual keyframes always win, and short gaps between reliable
 * points are linearly interpolated (flagged as 'interp').
 */
import { BallPoint, Handedness, LM, Landmark, PoseFrame } from './types';

export interface RGBAFrame {
  t: number;
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface Pt { x: number; y: number }

/** Estimated ball centre while it is held in the throwing hand (normalized image coords). */
export function handBallPoint(lm: Landmark[] | null, hand: Handedness): (Pt & { conf: number }) | null {
  if (!lm) return null;
  const w = lm[hand === 'right' ? LM.rWrist : LM.lWrist];
  const idx = lm[hand === 'right' ? LM.rIndex : LM.lIndex];
  const el = lm[hand === 'right' ? LM.rElbow : LM.lElbow];
  if (!w || w.v < 0.2) return null;
  if (idx && idx.v > 0.3) {
    return { x: w.x + (idx.x - w.x) * 1.15, y: w.y + (idx.y - w.y) * 1.15, conf: Math.min(w.v, idx.v) * 0.85 };
  }
  if (el && el.v > 0.3) return { x: w.x + (w.x - el.x) * 0.3, y: w.y + (w.y - el.y) * 0.3, conf: w.v * 0.6 };
  return { x: w.x, y: w.y, conf: w.v * 0.5 };
}

/** Ball path while in the hand between two times (inclusive). */
export function handPath(frames: PoseFrame[], hand: Handedness, fromT: number, toT: number): BallPoint[] {
  const out: BallPoint[] = [];
  for (const f of frames) {
    if (f.t < fromT || f.t > toT) continue;
    const p = handBallPoint(f.lm, hand);
    if (p) out.push({ t: f.t, x: p.x, y: p.y, conf: Number(p.conf.toFixed(2)), source: 'hand' });
  }
  return out;
}

export function luminance(f: RGBAFrame): Uint8Array {
  const n = f.width * f.height;
  const out = new Uint8Array(n);
  const d = f.data;
  for (let i = 0, j = 0; i < n; i++, j += 4) out[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8;
  return out;
}

/** Mean colour in a small disc around a normalized point. */
export function sampleColor(f: RGBAFrame, x: number, y: number, radiusPx = 4): [number, number, number] {
  const cx = Math.round(x * f.width), cy = Math.round(y * f.height);
  let r = 0, g = 0, b = 0, c = 0;
  for (let dy = -radiusPx; dy <= radiusPx; dy++) {
    for (let dx = -radiusPx; dx <= radiusPx; dx++) {
      if (dx * dx + dy * dy > radiusPx * radiusPx) continue;
      const px = cx + dx, py = cy + dy;
      if (px < 0 || py < 0 || px >= f.width || py >= f.height) continue;
      const j = (py * f.width + px) * 4;
      r += f.data[j]; g += f.data[j + 1]; b += f.data[j + 2]; c++;
    }
  }
  return c ? [r / c, g / c, b / c] : [0, 0, 0];
}

export interface FlightOptions {
  /** Index into frames of the frame where the ball position is known (release or a manual seed). */
  startIndex: number;
  /** Known ball position at startIndex (normalized). */
  start: Pt;
  /** Initial velocity estimate in normalized units per frame. */
  startVel: Pt;
  /** Optional target colour sampled from the ball. */
  colorRef?: [number, number, number];
  /** Optional regions to avoid at each frame index (e.g. throwing hand), normalized centre + radius (fraction of height). */
  exclude?: (frameIndex: number) => Array<Pt & { r: number }>;
  maxMisses?: number;
  diffThreshold?: number;
}

interface Blob { cx: number; cy: number; area: number; r: number; g: number; b: number }

export function trackFlight(frames: RGBAFrame[], opts: FlightOptions): BallPoint[] {
  const out: BallPoint[] = [];
  if (!frames.length || opts.startIndex >= frames.length - 1) return out;
  const W = frames[0].width, H = frames[0].height;
  const lum = frames.map(luminance);
  const maxMisses = opts.maxMisses ?? 4;
  const baseTh = opts.diffThreshold ?? 22;
  let pos = { x: opts.start.x * W, y: opts.start.y * H };
  let vel = { x: opts.startVel.x * W, y: opts.startVel.y * H };
  let misses = 0;
  let pending: BallPoint[] = [];
  const mask = new Uint8Array(W * H);
  const seen = new Uint8Array(W * H);
  const maxArea = Math.pow(Math.max(6, 0.07 * Math.min(W, H) * 1.6), 2);
  const minArea = 3;

  for (let k = opts.startIndex + 1; k < frames.length; k++) {
    const pred = { x: pos.x + vel.x, y: pos.y + vel.y };
    if (pred.x < -10 || pred.y < -10 || pred.x > W + 10 || pred.y > H + 10) break;
    const speed = Math.hypot(vel.x, vel.y);
    const r = Math.min(Math.max(speed * 0.9 + 10 + misses * 10, 14), 0.3 * Math.max(W, H));
    const x0 = Math.max(1, Math.floor(pred.x - r)), x1 = Math.min(W - 2, Math.ceil(pred.x + r));
    const y0 = Math.max(1, Math.floor(pred.y - r)), y1 = Math.min(H - 2, Math.ceil(pred.y + r));
    const Lk = lum[k], Lp = lum[k - 1], Ln = k + 1 < frames.length ? lum[k + 1] : null;
    // Motion mask in the window (three-frame difference when a next frame exists).
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * W + x;
        const d1 = Math.abs(Lk[i] - Lp[i]);
        const d2 = Ln ? Math.abs(Lk[i] - Ln[i]) : d1;
        mask[i] = Math.min(d1, d2) > baseTh ? 1 : 0;
        seen[i] = 0;
      }
    }
    // Connected components.
    const blobs: Blob[] = [];
    const stack: number[] = [];
    const rgb = frames[k].data;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i0 = y * W + x;
        if (!mask[i0] || seen[i0]) continue;
        let area = 0, sx = 0, sy = 0, sr = 0, sg = 0, sb = 0;
        stack.length = 0; stack.push(i0); seen[i0] = 1;
        while (stack.length) {
          const i = stack.pop()!;
          const px = i % W, py = (i - px) / W;
          area++; sx += px; sy += py;
          sr += rgb[i * 4]; sg += rgb[i * 4 + 1]; sb += rgb[i * 4 + 2];
          const nb = [i - 1, i + 1, i - W, i + W];
          for (const j of nb) {
            const jx = j % W, jy = (j - jx) / W;
            if (jx < x0 || jx > x1 || jy < y0 || jy > y1) continue;
            if (mask[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
          }
        }
        if (area >= minArea && area <= maxArea) blobs.push({ cx: sx / area, cy: sy / area, area, r: sr / area, g: sg / area, b: sb / area });
      }
    }
    const excl = opts.exclude ? opts.exclude(k) : [];
    let best: Blob | null = null, bestScore = Infinity;
    for (const b of blobs) {
      const d = Math.hypot(b.cx - pred.x, b.cy - pred.y) / r;
      let score = d;
      if (opts.colorRef) {
        const [cr, cg, cb] = opts.colorRef;
        const cd = Math.hypot(b.r - cr, b.g - cg, b.b - cb) / 441;
        score += cd * 1.2;
      }
      for (const e of excl) {
        const ed = Math.hypot(b.cx - e.x * W, b.cy - e.y * H) / (e.r * H);
        if (ed < 1) score += (1 - ed) * 0.8;
      }
      // Very large blobs are more likely body parts.
      score += Math.min(0.4, b.area / maxArea);
      if (score < bestScore) { bestScore = score; best = b; }
    }
    if (best && bestScore < 1.25) {
      const res = { x: best.cx - pred.x, y: best.cy - pred.y };
      const alpha = 0.85, beta = 0.45;
      pos = { x: pred.x + alpha * res.x, y: pred.y + alpha * res.y };
      vel = { x: vel.x + beta * res.x, y: vel.y + beta * res.y };
      misses = 0;
      // Commit coasted points now that we re-acquired.
      out.push(...pending); pending = [];
      const conf = Math.max(0.2, Math.min(0.95, 1 - bestScore * 0.55)) * (opts.colorRef ? 1 : 0.9);
      out.push({ t: frames[k].t, x: best.cx / W, y: best.cy / H, conf: Number(conf.toFixed(2)), source: 'auto' });
    } else {
      misses++;
      pos = pred;
      pending.push({ t: frames[k].t, x: pred.x / W, y: pred.y / H, conf: 0.15, source: 'predicted' });
      if (misses > maxMisses) break;
    }
  }
  return out;
}

const RELIABLE = (p: BallPoint) => p.source === 'manual' || p.source === 'hand' || p.source === 'synthetic' || (p.source === 'auto' && p.conf >= 0.3);

/**
 * Merge hand path, auto flight track and manual keyframes into one path sorted by time.
 * Manual points replace any point within half a frame. Non-reliable points between reliable neighbours
 * (and missing frames inside short gaps) are replaced by linear interpolation.
 */
export function mergeTrack(base: BallPoint[], manual: BallPoint[], frameTimes: number[], maxGapFrames = 8): BallPoint[] {
  const dt = frameTimes.length > 1 ? frameTimes[1] - frameTimes[0] : 33;
  const pts = base.filter((p) => !manual.some((m) => Math.abs(m.t - p.t) < dt / 2));
  pts.push(...manual.map((m) => ({ ...m, source: 'manual' as const, conf: 1 })));
  pts.sort((a, b) => a.t - b.t);
  const reliable = pts.filter(RELIABLE);
  if (reliable.length < 2) return pts;
  const out: BallPoint[] = [];
  for (let i = 0; i < reliable.length; i++) {
    const a = reliable[i];
    out.push(a);
    const b = reliable[i + 1];
    if (!b) break;
    const gapFrames = Math.round((b.t - a.t) / dt) - 1;
    if (gapFrames <= 0) continue;
    if (gapFrames > maxGapFrames) {
      // keep whatever unreliable points exist, don't invent a long gap
      out.push(...pts.filter((p) => p.t > a.t && p.t < b.t));
      continue;
    }
    for (const ft of frameTimes) {
      if (ft <= a.t + dt / 2 || ft >= b.t - dt / 2) continue;
      const f = (ft - a.t) / (b.t - a.t);
      out.push({ t: ft, x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, conf: Number((Math.min(a.conf, b.conf) * 0.6).toFixed(2)), source: 'interp' });
    }
  }
  // trailing unreliable points (coasting) are kept only if followed by nothing — drop them for honesty
  return out.sort((a, b) => a.t - b.t);
}

/** Position of the ball path at time t (linear interpolation; null outside path). */
export function ballAt(path: BallPoint[], t: number): BallPoint | null {
  if (!path.length || t < path[0].t || t > path[path.length - 1].t) return null;
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i], b = path[i + 1];
    if (t >= a.t && t <= b.t) {
      const f = b.t === a.t ? 0 : (t - a.t) / (b.t - a.t);
      return { t, x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, conf: Math.min(a.conf, b.conf), source: f < 0.5 ? a.source : b.source };
    }
  }
  return path[path.length - 1];
}
