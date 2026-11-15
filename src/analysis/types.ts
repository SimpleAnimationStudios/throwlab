/** Core data model shared by the analysis modules and the UI. All times are in milliseconds. */
import type { PathSmoothing } from './smoothPath';
import type { PathStartInfo, PathStartMode, ReleaseInfo } from './ballPath';
import type { ManualTiming } from './timing';

/** A single pose landmark in normalized image coordinates (0..1), MediaPipe convention. */
export interface Landmark {
  x: number;
  y: number;
  /** Relative depth (MediaPipe: roughly same scale as x, smaller = closer to camera). */
  z: number;
  /** Visibility / presence confidence 0..1. */
  v: number;
}

export interface PoseFrame {
  /** Timestamp of the frame in ms from start of clip. */
  t: number;
  /** 33 MediaPipe landmarks or null if no person was detected. */
  lm: Landmark[] | null;
}

export type Handedness = 'right' | 'left';

/** The three swimlanes of the throwing timeline. Phases in different lanes may overlap in time. */
export type Lane = 'footwork' | 'body' | 'arm';

/**
 * Throwing phases (the user's own terminology, approved Oct 30 2026).
 * Footwork: Base, Front Stride · Body: Shoulder Rotation (incl. early coil), Hip Drive ·
 * Arm: Backstroke, Elbow Path, Elbow Extension. "Upper 90 Position" is a single moment (see MomentKey).
 */
export type PhaseKey =
  | 'base'
  | 'frontStride'
  | 'shoulderRotation'
  | 'hipDrive'
  | 'backstroke'
  | 'elbowPath'
  | 'elbowExtension';

/** Instant (zero-duration) positions shown as markers on a lane. */
export type MomentKey = 'upper90';

/** Event lines drawn across all lanes. */
export type EventKey = 'release' | 'footPlant' | 'maxLayback' | 'frontFootLift' | 'handsBreak';

export interface Phase {
  key: PhaseKey;
  label: string;
  lane: Lane;
  start: number;
  end: number;
  duration: number;
  /** 0..1 heuristic confidence. */
  confidence: number;
  /** True when the detector itself considers the boundaries approximate (shown faded with "approx."). */
  approx?: boolean;
  /** Extra detail, e.g. whether the shoulder coil was seen. */
  note?: string;
  /** Set by hand on the Sequence Map (effective timing only; never stored in `phases`). */
  manual?: boolean;
}

export interface Moment {
  key: MomentKey;
  label: string;
  lane: Lane;
  t: number;
  confidence: number;
  approx?: boolean;
  /** 2-D elbow angle (shoulder–elbow–wrist) at the moment, degrees. Foreshortened; approximate. */
  elbowAngleDeg?: number | null;
  /** Elbow height relative to the throwing shoulder in torso lengths (+ = above). */
  elbowHeight?: number | null;
  /** Set by hand on the Sequence Map (effective timing only). */
  manual?: boolean;
}

/**
 * Detected instants (ms). Fields are null when the detector could not find them —
 * values are never invented. motionStart / followEnd are internal helpers (ball path window, clip range).
 */
export interface ThrowEvents {
  motionStart: number;
  /** Feet settle into the Base (start of Base). */
  baseStart: number | null;
  handsBreak: number | null;
  /** Front foot lifts (start of Front Stride). */
  strideStart: number | null;
  /** Front-foot plant (end of Front Stride). */
  footPlant: number | null;
  /** End of Backstroke (turnaround: forearm stops going back and starts rising). */
  backstrokeEnd: number | null;
  maxLayback: number;
  /** Minimum 2-D elbow angle after the backstroke (start of Elbow Extension). */
  maxElbowFlex: number | null;
  release: number;
  followEnd: number;
}

export type BallSource = 'hand' | 'auto' | 'manual' | 'interp' | 'predicted' | 'synthetic';

export interface BallPoint {
  t: number;
  /** Normalized image coordinates (0..1). */
  x: number;
  y: number;
  conf: number;
  source: BallSource;
}

export interface BallMetrics {
  /** Launch angle above horizontal, degrees (positive = upward). null if not measurable. */
  releaseAngleDeg: number | null;
  /** Release height above the ankles in body heights (0..~1.3). */
  releaseHeight: number | null;
  /** Apex rise above release point, in torso lengths. */
  apexRise: number | null;
  /** Hand/ball path length from load to release in torso lengths. */
  loadPathLength: number | null;
  /** 'hand' = from the ball path in the last ~70 ms before release (default since v3); 'flight' = legacy. */
  releaseAngleSource: 'flight' | 'hand' | null;
  /** Mean confidence of stored post-release points (informational; not part of the path since v3). */
  flightConfidence: number;
  /** Number of stored post-release points (hidden unless "Show post-release flight" is on). */
  flightPoints: number;
  /** Number of points in the throwing-motion path (path start → release). */
  pathPoints?: number;
  /** Mean confidence of the path points. */
  pathConfidence?: number;
}

export interface Analysis {
  version: number;
  fps: number;
  durationMs: number;
  width: number;
  height: number;
  handedness: Handedness;
  frames: PoseFrame[];
  events: ThrowEvents;
  /** Detected phases only. A phase that could not be detected is absent (UI shows it as "not detected"). */
  phases: Phase[];
  /** Detected moments (Upper 90 Position). Absent when not detected. */
  moments: Moment[];
  /**
   * Final ball path: starts when the ball is in the hands (v4 default; Hands Break in v3), ends EXACTLY at release.
   * Hand estimate (motion-compensated) + pixel-refined detections + manual keyframes + interpolation.
   */
  ball: BallPoint[];
  /** Raw automatic detections (in-hand refinements and post-release points), before merge. */
  ballAuto: BallPoint[];
  /** Post-release points (auto + manual), kept for reference only; drawn only with "Show post-release flight". */
  ballFlight?: BallPoint[];
  /** Start time of the ball path (ms). */
  ballPathStart?: number;
  /** Ball–hand separation measured in the pixels by the tracker (null = not measured). */
  ballSeparation?: { t: number; conf: number } | null;
  /** Which release was used and why. */
  releaseInfo?: ReleaseInfo;
  /** Researcher's manual "Mark release" (ms); wins over automatic release. */
  releaseOverride?: number | null;
  /** v4: where the ball path starts. Default 'ballInHands' (set / carry, before any step-up); 'handsBreak' = v3. */
  pathStartMode?: PathStartMode;
  /** Researcher's manual "Mark path start" (ms); wins over the automatic start. */
  pathStartOverride?: number | null;
  /** How the path start was chosen (derived; recomputed on load). */
  ballPathStartInfo?: PathStartInfo;
  /** v5: path smoothing level (default 'medium'). Display and metrics use the smoothed path. */
  pathSmoothing?: PathSmoothing;
  /** v5: the unsmoothed merged path (start → release), kept for reference / research. Derived; recomputed on load. */
  ballRaw?: BallPoint[];
  /**
   * v11 (optional, no version bump): the user's manual Sequence Map timings, layered over the auto-detected
   * phases / moments / events by analysis/timing.ts. Release and path start use releaseOverride / pathStartOverride.
   */
  manualTiming?: ManualTiming;
  /** User-placed keyframes. */
  ballManual: BallPoint[];
  /** Optional ball colour sampled from a user tap. */
  ballColor?: [number, number, number];
  /** Per-frame throwing-hand speed (torso lengths / s), aligned with frames. */
  wristSpeed: number[];
  ballMetrics: BallMetrics;
  /** Peak throwing wrist speed in torso lengths per second. */
  peakWristSpeed: number;
  /** Max hip-shoulder separation in degrees (approximate, from 2.5D landmarks). */
  maxSeparationDeg: number | null;
  /** Timing of peak angular velocity of hips, shoulders (trunk) and peak hand speed (kinematic sequence). */
  kinematic: { hipPeak: number | null; shoulderPeak: number | null; wristPeak: number };
  /** Mean torso length in normalized image units (used to scale-normalize). */
  torsoLen: number;
  /** Direction of throw in image x: +1 = to the right, -1 = to the left. */
  throwDir: 1 | -1;
  /** Overall pose detection rate 0..1. */
  detectionRate: number;
  notes: string[];
}

export type SessionKind = 'session' | 'reference';

export interface SessionRecord {
  id: string;
  name: string;
  kind: SessionKind;
  createdAt: number;
  athlete?: string;
  notes?: string;
  isDemo?: boolean;
  video?: Blob;
  videoType?: string;
  thumb?: string;
  analysis?: Analysis;
  /** Options chosen at capture time for the (pending) analysis. */
  opts?: { fps: 'auto' | number; model: 'lite' | 'full'; hand?: 'auto' | Handedness };
}

/**
 * v1 = old 7-phase sequential model (set/load/stride/...); v2 = 3-lane overlapping model;
 * v4 = ball path starts with the ball in the hands (set / carry / step-up), hands break is a marker; start mode + override.
 * v5 = ball path cleaned: chronological, one point per frame, outliers removed, Kalman/RTS-smoothed (pathSmoothing).
 * v3 = ball path trimmed to hands break → release, reconciled release (releaseInfo), post-release kept in ballFlight.
 */
export const ANALYSIS_VERSION = 5;

/** MediaPipe Pose landmark indices used by the analysis. */
export const LM = {
  nose: 0,
  lShoulder: 11,
  rShoulder: 12,
  lElbow: 13,
  rElbow: 14,
  lWrist: 15,
  rWrist: 16,
  lIndex: 19,
  rIndex: 20,
  lHip: 23,
  rHip: 24,
  lKnee: 25,
  rKnee: 26,
  lAnkle: 27,
  rAnkle: 28,
  lHeel: 29,
  rHeel: 30,
  lFoot: 31,
  rFoot: 32,
} as const;

export interface PhaseMeta { label: string; short: string; color: string; lane: Lane; /** Fixed sub-row inside the lane (overlapping phases in one lane stack). */ row: number; desc: string }

export const LANES: { key: Lane; label: string }[] = [
  { key: 'footwork', label: 'Footwork' },
  { key: 'body', label: 'Body' },
  { key: 'arm', label: 'Arm' },
];
/** Number of sub-rows per lane (phases that overlap inside one lane sit on different rows). */
export const LANE_ROWS: Record<Lane, number> = { footwork: 1, body: 2, arm: 2 };

export const PHASE_META: Record<PhaseKey, PhaseMeta> = {
  base: { label: 'Base', short: 'Base', color: '#93c5fd', lane: 'footwork', row: 0, desc: 'Balanced throwing platform before the front foot lifts.' },
  frontStride: { label: 'Front Stride', short: 'Front Stride', color: '#3b82f6', lane: 'footwork', row: 0, desc: 'Front foot lifts and steps toward the target, ending at front-foot plant.' },
  shoulderRotation: { label: 'Shoulder Rotation', short: 'Shoulder Rot.', color: '#34d399', lane: 'body', row: 0, desc: 'Early coil away from the target, then the shoulders turn toward it after the hips.' },
  hipDrive: { label: 'Hip Drive', short: 'Hip Drive', color: '#a3e635', lane: 'body', row: 1, desc: 'Back leg drives the back hip forward and around; the hips open toward the target.' },
  backstroke: { label: 'Backstroke', short: 'Backstroke', color: '#fbbf24', lane: 'arm', row: 0, desc: 'Ball taken back from the chest after the hands break, until it turns to rise.' },
  elbowPath: { label: 'Elbow Path', short: 'Elbow Path', color: '#f472b6', lane: 'arm', row: 0, desc: 'Forward path of the elbow, leading the hand, from max layback to release.' },
  elbowExtension: { label: 'Elbow Extension', short: 'Elbow Ext.', color: '#f43f5e', lane: 'arm', row: 1, desc: 'Elbow straightens from its most-bent point through release.' },
};

export const MOMENT_META: Record<MomentKey, PhaseMeta> = {
  upper90: { label: 'Upper 90 Position', short: 'Upper 90', color: '#fb923c', lane: 'arm', row: 0, desc: 'The moment the ball has come out of the backstroke and the arm is at ~90° behind the head.' },
};

export const EVENT_META: Record<EventKey, { label: string; short: string; color: string; dash: string }> = {
  release: { label: 'Release', short: 'Release', color: '#ffffff', dash: 'solid' },
  footPlant: { label: 'Front-Foot Plant', short: 'Plant', color: '#93c5fd', dash: 'dashed' },
  maxLayback: { label: 'Max Layback', short: 'Layback', color: '#fda4af', dash: 'dotted' },
  frontFootLift: { label: 'Front-Foot Lift', short: 'Lift', color: '#93c5fd', dash: 'dotted' },
  handsBreak: { label: 'Hands Break', short: 'Break', color: '#fde68a', dash: 'dotted' },
};

export const PHASE_ORDER: PhaseKey[] = ['base', 'frontStride', 'shoulderRotation', 'hipDrive', 'backstroke', 'elbowPath', 'elbowExtension'];
