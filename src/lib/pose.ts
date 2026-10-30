/** MediaPipe Pose Landmarker wrapper. WASM + model files are served locally from /mediapipe and /models. */
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import { Landmark, PoseFrame } from '../analysis/types';
import { seekTo } from './video';

type Model = 'lite' | 'full';
let cached: { model: Model; p: Promise<{ lm: PoseLandmarker; delegate: 'GPU' | 'CPU' }> } | null = null;
let tsCounter = 0;

const asset = (p: string) => new URL(p, document.baseURI).href;

export function getLandmarker(model: Model): Promise<{ lm: PoseLandmarker; delegate: 'GPU' | 'CPU' }> {
  if (cached && cached.model === model) return cached.p;
  if (cached) { const old = cached.p; old.then((o) => o.lm.close()).catch(() => {}); cached = null; }
  const p = createLandmarker(model);
  cached = { model, p };
  p.catch(() => { if (cached?.p === p) cached = null; });
  return p;
}

async function createLandmarker(model: Model): Promise<{ lm: PoseLandmarker; delegate: 'GPU' | 'CPU' }> {
  const fileset = await FilesetResolver.forVisionTasks(asset('mediapipe/wasm'));
  const make = (delegate: 'GPU' | 'CPU') => PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: asset(`models/pose_landmarker_${model}.task`), delegate },
    runningMode: 'VIDEO',
    numPoses: 1,
    minPoseDetectionConfidence: 0.5,
    minPosePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
  let lm: PoseLandmarker, delegate: 'GPU' | 'CPU' = 'GPU';
  try {
    lm = await make('GPU');
  } catch {
    delegate = 'CPU';
    lm = await make('CPU');
  }
  return { lm, delegate };
}

export interface PoseProgress {
  index: number;
  total: number;
  frame: PoseFrame;
}

export async function trackPose(
  video: HTMLVideoElement,
  opts: { fps: number; model: Model; signal?: AbortSignal; onProgress?: (p: PoseProgress) => void },
): Promise<PoseFrame[]> {
  const { lm } = await getLandmarker(opts.model);
  const dur = video.duration;
  const total = Math.max(1, Math.floor(dur * opts.fps));
  const frames: PoseFrame[] = [];
  const dt = 1000 / opts.fps;
  for (let i = 0; i < total; i++) {
    if (opts.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    const t = i * dt;
    await seekTo(video, (t + dt * 0.4) / 1000);
    tsCounter += Math.ceil(dt);
    const res = lm.detectForVideo(video, tsCounter);
    const pose = res.landmarks?.[0];
    const frame: PoseFrame = {
      t: Number(t.toFixed(2)),
      lm: pose ? pose.map((p): Landmark => ({ x: +p.x.toFixed(5), y: +p.y.toFixed(5), z: +p.z.toFixed(5), v: +(p.visibility ?? 1).toFixed(3) })) : null,
    };
    frames.push(frame);
    opts.onProgress?.({ index: i, total, frame });
  }
  return frames;
}
