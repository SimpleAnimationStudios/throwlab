import { ballAt } from './ballTrack';
import { nearestIndex } from './signal';
import { Analysis, BallMetrics, BallPoint, LM, PoseFrame } from './types';

const FLIGHT_SOURCES = new Set(['auto', 'manual', 'interp', 'synthetic']);

export interface MetricContext {
  frames: PoseFrame[];
  release: number;
  motionStart: number;
  torsoLen: number;
  aspect: number;
  throwDir: 1 | -1;
}

/** Least-squares slope of v against t. */
function slope(ts: number[], vs: number[]): number {
  const n = ts.length;
  const mt = ts.reduce((a, b) => a + b, 0) / n, mv = vs.reduce((a, b) => a + b, 0) / n;
  let num = 0, den = 0;
  for (let i = 0; i < n; i++) { num += (ts[i] - mt) * (vs[i] - mv); den += (ts[i] - mt) ** 2; }
  return den ? num / den : 0;
}

export function computeBallMetrics(ball: BallPoint[], ctx: MetricContext): BallMetrics {
  const { release, torsoLen, aspect, throwDir, frames } = ctx;
  const rel = ballAt(ball, release) ?? ball.filter((p) => p.t <= release).pop() ?? null;
  const flight = ball.filter((p) => p.t > release && FLIGHT_SOURCES.has(p.source));

  let releaseAngleDeg: number | null = null;
  let releaseAngleSource: BallMetrics['releaseAngleSource'] = null;
  const early = flight.filter((p) => p.t <= release + 160).slice(0, 6);
  if (rel && early.length >= 2) {
    const pts = [rel, ...early];
    const vx = slope(pts.map((p) => p.t), pts.map((p) => p.x * aspect)) * throwDir;
    const vy = slope(pts.map((p) => p.t), pts.map((p) => p.y));
    releaseAngleDeg = (Math.atan2(-vy, vx) * 180) / Math.PI;
    releaseAngleSource = 'flight';
  } else {
    const hand = ball.filter((p) => p.t <= release && p.t >= release - 70);
    if (hand.length >= 2) {
      const vx = slope(hand.map((p) => p.t), hand.map((p) => p.x * aspect)) * throwDir;
      const vy = slope(hand.map((p) => p.t), hand.map((p) => p.y));
      releaseAngleDeg = (Math.atan2(-vy, vx) * 180) / Math.PI;
      releaseAngleSource = 'hand';
    }
  }

  let releaseHeight: number | null = null;
  const fi = nearestIndex(frames.map((f) => f.t), release);
  const lm = fi >= 0 ? frames[fi].lm : null;
  if (rel && lm) {
    const ankleY = (lm[LM.lAnkle].y + lm[LM.rAnkle].y) / 2;
    const bodyH = (ankleY - lm[LM.nose].y) * 1.08;
    if (bodyH > 0.05) releaseHeight = (ankleY - rel.y) / bodyH;
  }

  let apexRise: number | null = null;
  if (rel && flight.length >= 2) {
    const minY = Math.min(...flight.map((p) => p.y));
    apexRise = Math.max(0, (rel.y - minY) / torsoLen);
  }

  let loadPathLength: number | null = null;
  const load = ball.filter((p) => p.t >= ctx.motionStart && p.t <= release);
  if (load.length >= 2) {
    let L = 0;
    for (let i = 1; i < load.length; i++) L += Math.hypot((load[i].x - load[i - 1].x) * aspect, load[i].y - load[i - 1].y);
    loadPathLength = L / torsoLen;
  }

  // Few flight samples ⇒ low confidence regardless of per-point scores.
  const fc = flight.length ? (flight.reduce((a, p) => a + p.conf, 0) / flight.length) * Math.min(1, flight.length / 8) : 0;
  return {
    releaseAngleDeg, releaseAngleSource, releaseHeight, apexRise, loadPathLength,
    flightConfidence: Number(fc.toFixed(2)), flightPoints: flight.length,
  };
}

export function metricContext(a: Analysis): MetricContext {
  return {
    frames: a.frames, release: a.events.release, motionStart: a.ballPathStartInfo?.handsBreakT ?? a.events.handsBreak ?? a.events.motionStart, // path length measured hands break → release
    torsoLen: a.torsoLen, aspect: a.width / a.height, throwDir: a.throwDir,
  };
}
