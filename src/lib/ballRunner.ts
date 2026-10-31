/** Glue between the video element and the pure ball tracker: extracts frames around release and runs tracking. */
import { RGBAFrame, handBallPoint, trackFlight } from '../analysis/ballTrack';
import { learnBallColor, pathStartTime, trackThrowBall } from '../analysis/ballPath';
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
 * Track the ball through the throwing motion (ball in hands → release) and measure when it leaves the hand.
 * With a ball colour (learnt from a tap: `seed`, or stored in the analysis) the hand-anchored colour tracker
 * refines the in-hand path and measures ball–hand separation. Without a colour only the legacy motion tracker
 * runs after the wrist-speed release, and its separation is never trusted for the release (confidence capped).
 * Returned points replace the analysis' auto points; `rebuildBall` then trims the path at the reconciled release.
 */
export async function runBallTracking(video: HTMLVideoElement, a: Analysis, seed?: Seed, onProgress?: (f: number) => void): Promise<{ points: BallPoint[]; color?: [number, number, number]; startT: number; separation: { t: number; conf: number } | null }> {
  const ts = a.frames.map((f) => f.t);
  const dtMs = 1000 / a.fps;
  const wristT = a.releaseInfo?.wristT ?? a.events.release;
  const pathStart = Math.max(a.ballPathStart ?? pathStartTime(a.events), wristT - 10000);
  const si = Math.max(0, nearestIndex(ts, pathStart) - 1);
  const ri = nearestIndex(ts, wristT);
  const ei = Math.min(ts.length - 1, ri + Math.ceil((0.5 * 1000) / dtMs));
  if (ei - si < 3) return { points: [], startT: pathStart, separation: null };
  const times = ts.slice(si, ei + 1);
  const frames: RGBAFrame[] = [];
  const chunk = 6;
  for (let i = 0; i < times.length; i += chunk) {
    frames.push(...(await extractFrames(video, times.slice(i, i + chunk), a.fps)));
    onProgress?.(Math.min(1, (i + chunk) / times.length));
  }
  let color = a.ballColor;
  if (seed) {
    const k = nearestIndex(times, seed.t);
    if (k >= 0 && Math.abs(times[k] - seed.t) < dtMs) color = learnBallColor(frames[k], seed.x, seed.y);
    else {
      const [sf] = await extractFrames(video, [seed.t], a.fps);
      color = learnBallColor(sf, seed.x, seed.y);
    }
  }
  const pose = a.frames.slice(si, ei + 1);
  if (color) {
    const r = trackThrowBall(frames, pose, { hand: a.handedness, torsoLen: a.torsoLen, wristReleaseIndex: ri - si, startIndex: Math.max(0, nearestIndex(times, pathStart)), colorRef: color });
    return { points: [...r.inHand, ...r.flight], color, startT: pathStart, separation: r.separation };
  }
  // No colour: legacy motion tracker after the wrist-speed release (post-release points only, low trust).
  const k0 = ri - si;
  const hb = handBallPoint(a.frames[ri].lm, a.handedness);
  if (!hb) return { points: [], startT: pathStart, separation: null };
  const prevHb = handBallPoint(a.frames[Math.max(0, ri - 1)].lm, a.handedness);
  const vel = prevHb ? { x: hb.x - prevHb.x, y: hb.y - prevHb.y } : { x: 0, y: 0 };
  const W = a.handedness === 'right' ? LM.rWrist : LM.lWrist;
  const points = trackFlight(frames.slice(k0), {
    startIndex: 0, start: hb, startVel: vel,
    exclude: (k) => { const lm = a.frames[ri + k]?.lm; return lm ? [{ x: lm[W].x, y: lm[W].y, r: 0.05 }] : []; },
  });
  return { points, startT: pathStart, separation: null };
}
