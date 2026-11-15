import { mergeTrack } from './ballTrack';
import { cleanBallPath } from './smoothPath';
import { handPathCompensated, pathStartInfo, reconcileRelease, trimToRelease } from './ballPath';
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
    ballSeparation: null,
    releaseOverride: null,
    pathStartMode: 'ballInHands',
    pathStartOverride: null,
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
  if (opts.syntheticBall) a.ballAuto = opts.syntheticBall;
  return rebuildBall(a);
}

/** Move the release instant (and the phase ends tied to it). Idempotent. */
function applyRelease(a: Analysis, t: number) {
  const old = a.events.release;
  if (Math.abs(old - t) < 1e-6) return;
  a.events = { ...a.events, release: t, followEnd: Math.max(a.events.followEnd, t) };
  a.phases = a.phases.map((p) => {
    if (Math.abs(p.end - old) > 0.5) return p;
    const start = Math.min(p.start, t);
    return { ...p, start, end: t, duration: t - start };
  });
}

/** Recompute merged ball path and metrics after the auto track or manual keyframes change. */
export function rebuildBall(a: Analysis): Analysis {
  const dt = 1000 / (a.fps || 30);
  const wristT = a.releaseInfo?.wristT ?? a.events.release;
  const info = reconcileRelease(wristT, a.ballSeparation ?? null, { manualT: a.releaseOverride, frameMs: dt });
  applyRelease(a, info.t);
  a.releaseInfo = info;
  const rel = info.t;
  // A manual Backstroke (Sequence Map) wins over the detected one; a removed one falls back to hands break / auto.
  const mbs = a.manualTiming?.phases?.backstroke;
  const bs = mbs ?? a.phases.find((p) => p.key === 'backstroke');
  const ps = pathStartInfo(a.frames, a.events, { hand: a.handedness, torsoLen: a.torsoLen, aspect: (a.width || 16) / (a.height || 9), backstrokeStart: bs?.start ?? null, mode: a.pathStartMode ?? 'ballInHands', override: a.pathStartOverride });
  const start = ps.t;
  a.ballPathStart = start;
  a.ballPathStartInfo = ps;
  const synthetic = a.ballAuto.length > 0 && a.ballAuto.every((p) => p.source === 'synthetic');
  const autoIn = a.ballAuto.filter((p) => p.source !== 'predicted' && p.t >= start - 0.5 && p.t <= rel + dt + 0.5);
  const hand = synthetic ? [] : handPathCompensated(a.frames, a.handedness, start, rel + dt, { torsoLen: a.torsoLen, aspect: (a.width || 16) / (a.height || 9), untilT: ps.handsBreakT }).filter((h) => !autoIn.some((q) => Math.abs(q.t - h.t) < dt / 2));
  const manualIn = a.ballManual.filter((p) => p.t >= start - 0.5 && p.t <= rel + dt + 0.5);
  const merged = mergeTrack([...hand, ...autoIn], manualIn, a.frames.map((f) => f.t));
  // v5: keep the raw merged path for reference; display + metrics use the cleaned (ordered, outlier-free, smoothed) one.
  const aspect = (a.width || 16) / (a.height || 9);
  const co = { level: a.pathSmoothing ?? 'medium', aspect, torsoLen: a.torsoLen, frameMs: dt } as const;
  a.ballRaw = trimToRelease(merged, start, rel);
  a.ball = trimToRelease(cleanBallPath(merged.filter((p) => p.t >= start - 0.5 && p.t <= rel + dt + 0.5), co), start, rel);
  a.ballFlight = cleanBallPath([
    ...a.ballAuto.filter((p) => p.t > rel + 0.5 && p.source !== 'predicted'),
    ...a.ballManual.filter((p) => p.t > rel + 0.5).map((p) => ({ ...p, source: 'manual' as const, conf: 1 })),
  ], co);
  const m = computeBallMetrics(a.ball, metricContext(a));
  const fl = a.ballFlight;
  a.ballMetrics = {
    ...m,
    flightPoints: fl.length,
    flightConfidence: fl.length ? Number((fl.reduce((s, p) => s + p.conf, 0) / fl.length).toFixed(2)) : 0,
    pathPoints: a.ball.length,
    pathConfidence: a.ball.length ? Number((a.ball.reduce((s, p) => s + p.conf, 0) / a.ball.length).toFixed(2)) : 0,
  };
  return a;
}
