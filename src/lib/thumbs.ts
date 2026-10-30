import { nearestIndex } from '../analysis/signal';
import { Analysis } from '../analysis/types';
import { containRect, drawBallTrail, drawDemoBackground, drawSkeleton } from './draw';

/** Render a 16:9 thumbnail: video frame (or demo field) + skeleton + ball path at time t. */
export function renderThumb(a: Analysis, video: HTMLVideoElement | null, t: number, accent = '#3de0ff', W = 480): string {
  const H = Math.round((W * 9) / 16);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#030406'; ctx.fillRect(0, 0, W, H);
  const r = containRect(W, H, a.width, a.height);
  if (video) ctx.drawImage(video, r.x, r.y, r.w, r.h);
  else drawDemoBackground(ctx, W, H);
  const i = nearestIndex(a.frames.map((f) => f.t), t);
  const lm = a.frames[i]?.lm;
  if (lm) drawSkeleton(ctx, lm, r, { color: video ? 'rgba(233,238,245,0.85)' : '#e9eef5', armColor: accent, hand: a.handedness, width: 2 });
  drawBallTrail(ctx, a.ball, a.ball.length ? a.ball[a.ball.length - 1].t : t, r, { color: '#c8ff3d', width: 2, marker: false });
  return c.toDataURL('image/jpeg', 0.82);
}
