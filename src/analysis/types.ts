/** Core data model shared by the analysis modules and the UI. All times are in milliseconds. */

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

export type PhaseKey =
  | 'set'
  | 'load'
  | 'stride'
  | 'rotation'
  | 'acceleration'
  | 'release'
  | 'follow';

export interface Phase {
  key: PhaseKey;
  label: string;
  start: number;
  end: number;
  duration: number;
  /** 0..1 heuristic confidence. */
  confidence: number;
}

export interface ThrowEvents {
  motionStart: number;
  strideStart: number;
  footPlant: number;
  maxLayback: number;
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
  /** Mean confidence of tracked ball points after release. */
  releaseAngleSource: 'flight' | 'hand' | null;
  flightConfidence: number;
  flightPoints: number;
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
  phases: Phase[];
  /** Final merged ball path (hand estimate + flight track + manual keyframes + interpolation). */
  ball: BallPoint[];
  /** Raw automatic post-release flight track (before merge). */
  ballAuto: BallPoint[];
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

export const ANALYSIS_VERSION = 1;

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

export const PHASE_META: Record<PhaseKey, { label: string; short: string; color: string; desc: string }> = {
  set: { label: 'Set / Stance', short: 'Set', color: '#64748b', desc: 'Balanced stance before any throwing motion begins.' },
  load: { label: 'Drop / Load', short: 'Load', color: '#a78bfa', desc: 'Weight shifts back and the ball is brought to the load position.' },
  stride: { label: 'Stride', short: 'Stride', color: '#38bdf8', desc: 'Front foot lifts and strides toward the target until it plants.' },
  rotation: { label: 'Rotation / Cocking', short: 'Rotate', color: '#34d399', desc: 'Hips then shoulders rotate while the arm reaches maximum layback.' },
  acceleration: { label: 'Arm Acceleration', short: 'Accel', color: '#fbbf24', desc: 'From max layback the arm whips forward toward release.' },
  release: { label: 'Release', short: 'Release', color: '#f43f5e', desc: 'Ball leaves the hand at peak hand speed.' },
  follow: { label: 'Follow-through', short: 'Follow', color: '#fb7185', desc: 'Arm decelerates across the body; weight transfers onto front leg.' },
};

export const PHASE_ORDER: PhaseKey[] = ['set', 'load', 'stride', 'rotation', 'acceleration', 'release', 'follow'];
