import { nearestIndex } from '../analysis/signal';
import { Analysis, BallPoint, LM, Landmark } from '../analysis/types';

/** Hip centre (pixels) of an analysis at time t. */
function hipCenterPx(a: Analysis, t: number): { x: number; y: number } | null {
  const i = nearestIndex(a.frames.map((f) => f.t), t);
  const lm = a.frames[i]?.lm;
  if (!lm) return null;
  return { x: ((lm[LM.lHip].x + lm[LM.rHip].x) / 2) * a.width, y: ((lm[LM.lHip].y + lm[LM.rHip].y) / 2) * a.height };
}

export interface Transform { (x: number, y: number): { x: number; y: number } }

/**
 * Build a transform mapping reference-video normalized coordinates into athlete-video normalized coordinates,
 * anchored on hip centre at release, scaled by torso length and mirrored if the throwing directions differ.
 */
export function refToUserTransform(user: Analysis, ref: Analysis): Transform | null {
  const au = hipCenterPx(user, user.events.release), ar = hipCenterPx(ref, ref.events.release);
  if (!au || !ar) return null;
  const s = (user.torsoLen * user.height) / (ref.torsoLen * ref.height);
  const mirror = user.throwDir !== ref.throwDir ? -1 : 1;
  return (x, y) => {
    const px = x * ref.width, py = y * ref.height;
    const ux = au.x + (px - ar.x) * s * mirror, uy = au.y + (py - ar.y) * s;
    return { x: ux / user.width, y: uy / user.height };
  };
}

export function transformLandmarks(lm: Landmark[], tf: Transform): Landmark[] {
  return lm.map((l) => ({ ...l, ...tf(l.x, l.y) }));
}

export function transformPath(path: BallPoint[], tf: Transform, timeShift: number): BallPoint[] {
  return path.map((p) => ({ ...p, ...tf(p.x, p.y), t: p.t + timeShift }));
}
