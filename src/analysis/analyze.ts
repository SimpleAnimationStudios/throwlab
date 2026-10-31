import { handPath, mergeTrack } from './ballTrack';
import { computeBallMetrics, metricContext } from './metrics';
import { VideoMeta, detectPhases } from './phases';
import { ANALYSIS_VERSION, Analysis, BallPoint, Handedness, PoseFrame } from './types';

export interface BuildOptions {
  ballAuto?: BallPoint[];
  ballManual?: BallPoint[];
  ballColor?: [number, number, number];
  handedness?: Handedness;
  /** Bypass hand estimate & tracking and use this path as-is (demo data). */
  syntheticBall?: BallPoint[];
}

/** Run phase detection and assemble a full Analysis object from pose frames. */
export function buildAnalysis(frames: PoseFrame[], meta: VideoMeta, opts: BuildOptions = {}): Analysis {
  const det = detectPhases(frames, meta, opts.handedness);
  const durationMs = frames.length ? frames[frames.length - 1].t + 1000 / meta.fps : 0;
  const a: Analysis = {
    version: ANALYSIS_VERSION,
    fps: meta.fps,
    durationMs,
    width: meta.width,
    height: meta.height,
    handedness: det.handedness,
    frames,
    events: det.events,
    phases: det.phases,
    moments: det.moments,
    ball: [],
    ballAuto: opts.ballAuto ?? [],
    ballManual: opts.ballManual ?? [],
    ballColor: opts.ballColor,
    wristSpeed: det.wristSpeed.map((v) => Number(v.toFixed(3))),
    ballMetrics: { releaseAngleDeg: null, releaseAngleSource: null, releaseHeight: null, apexRise: null, loadPathLength: null, flightConfidence: 0, flightPoints: 0 },
    peakWristSpeed: det.peakWristSpeed,
    maxSeparationDeg: det.maxSeparationDeg,
    kinematic: det.kinematic,
    torsoLen: det.torsoLen,
    throwDir: det.throwDir,
    detectionRate: det.detectionRate,
    notes: det.notes,
  };
  if (opts.syntheticBall) {
    a.ball = opts.syntheticBall;
    a.ballMetrics = computeBallMetrics(a.ball, metricContext(a));
    return a;
  }
  return rebuildBall(a);
}

/** Recompute merged ball path and metrics after the auto track or manual keyframes change. */
export function rebuildBall(a: Analysis): Analysis {
  const hand = handPath(a.frames, a.handedness, a.events.motionStart, a.events.release);
  const flight = a.ballAuto.filter((p) => p.t > a.events.release);
  const base = [...hand, ...flight];
  a.ball = mergeTrack(base, a.ballManual, a.frames.map((f) => f.t));
  a.ballMetrics = computeBallMetrics(a.ball, metricContext(a));
  return a;
}
