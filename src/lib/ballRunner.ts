/** Glue between the video element and the pure ball tracker: extracts frames around release and runs tracking. */
import { RGBAFrame, handBallPoint, sampleColor, trackFlight } from '../analysis/ballTrack';
import { nearestIndex } from '../analysis/signal';
import { Analysis, BallPoint, LM } from '../analysis/types';
import { seekTo } from './video';

export interface Seed { t: number; x: number; y: number }

export async function extractFrames(video: HTMLVideoElement, times: number[], fps: number, width = 640): Promise<RGBAFrame[]> {
  const scale = Math.min(1, width / video.videoWidth);
  const W = Math.round(video.videoWidth * scale), H = Math.round(video.videoHeight * scale);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const out: RGBAFrame[] = [];
  for (const t of times) {
    await seekTo(video, (t + (1000 / fps) * 0.4) / 1000);
    ctx.drawImage(video, 0, 0, W, H);
    out.push({ t, width: W, height: H, data: ctx.getImageData(0, 0, W, H).data });
  }
  return out;
}

/**
 * Track the ball flight starting at the release frame, or from a user seed (tap) if provided.
 * Returns the new auto points (to replace existing auto points after the start time) and the colour used.
 */
export async function runBallTracking(video: HTMLVideoElement, a: Analysis, seed?: Seed, onProgress?: (f: number) => void): Promise<{ points: BallPoint[]; color?: [number, number, number]; startT: number }> {
  const ts = a.frames.map((f) => f.t);
  const dtMs = 1000 / a.fps;
  const startT = seed ? seed.t : a.events.release;
  const si = nearestIndex(ts, startT);
  const ei = Math.min(ts.length - 1, si + Math.ceil((0.7 * 1000) / dtMs));
  if (ei - si < 2) return { points: [], startT };
  const times = ts.slice(si, ei + 1);
  const frames: RGBAFrame[] = [];
  const chunk = 6;
  for (let i = 0; i < times.length; i += chunk) {
    frames.push(...(await extractFrames(video, times.slice(i, i + chunk), a.fps)));
    onProgress?.(Math.min(1, (i + chunk) / times.length));
  }
  let start: { x: number; y: number } | null = null;
  let color = a.ballColor;
  if (seed) {
    start = { x: seed.x, y: seed.y };
    color = sampleColor(frames[0], seed.x, seed.y, Math.max(2, Math.round(frames[0].width / 220)));
  } else {
    const hb = handBallPoint(a.frames[si].lm, a.handedness);
    if (hb) start = hb;
  }
  if (!start) return { points: [], startT };
  // Initial velocity from the previous known ball positions (per frame).
  const prev = a.ball.filter((p) => p.t < startT - 1).slice(-2);
  let vel = { x: 0, y: 0 };
  if (prev.length) {
    const p = prev[prev.length - 1];
    const k = Math.max(1, Math.round((startT - p.t) / dtMs));
    vel = { x: (start.x - p.x) / k, y: (start.y - p.y) / k };
  }
  const W = a.handedness === 'right' ? LM.rWrist : LM.lWrist;
  const points = trackFlight(frames, {
    startIndex: 0,
    start,
    startVel: vel,
    colorRef: color,
    exclude: (k) => {
      const lm = a.frames[si + k]?.lm;
      return lm ? [{ x: lm[W].x, y: lm[W].y, r: 0.05 }] : [];
    },
  });
  return { points, color, startT };
}
