/** Video element helpers: loading blobs, robust seeking, frame-rate estimation and thumbnails. */

export async function loadVideo(src: Blob | string): Promise<HTMLVideoElement> {
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  v.crossOrigin = 'anonymous';
  v.src = typeof src === 'string' ? src : URL.createObjectURL(src);
  await new Promise<void>((resolve, reject) => {
    const ok = () => { cleanup(); resolve(); };
    const bad = () => { cleanup(); reject(new Error('This video format could not be decoded by the browser. Try MP4 (H.264) or WebM.')); };
    const cleanup = () => { v.removeEventListener('loadeddata', ok); v.removeEventListener('error', bad); };
    v.addEventListener('loadeddata', ok);
    v.addEventListener('error', bad);
  });
  await fixDuration(v);
  return v;
}

/** MediaRecorder WebM files often report duration = Infinity until seeked to the end. */
export async function fixDuration(v: HTMLVideoElement) {
  if (Number.isFinite(v.duration) && v.duration > 0) return;
  await new Promise<void>((resolve) => {
    const done = () => { v.removeEventListener('durationchange', check); clearTimeout(to); resolve(); };
    const check = () => { if (Number.isFinite(v.duration)) done(); };
    const to = setTimeout(done, 4000);
    v.addEventListener('durationchange', check);
    v.currentTime = 1e101;
  });
  await seekTo(v, 0);
}

export function seekTo(v: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve) => {
    const target = Math.max(0, Math.min(t, (Number.isFinite(v.duration) ? v.duration : t) - 0.001));
    if (Math.abs(v.currentTime - target) < 1e-4 && v.readyState >= 2) { resolve(); return; }
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      v.removeEventListener('seeked', onSeeked);
      clearTimeout(to);
      resolve();
    };
    const onSeeked = () => {
      // Wait for the decoded frame to be presented when possible.
      const anyV = v as any;
      if (typeof anyV.requestVideoFrameCallback === 'function') {
        let fired = false;
        anyV.requestVideoFrameCallback(() => { fired = true; done(); });
        setTimeout(() => { if (!fired) done(); }, 120);
      } else done();
    };
    const to = setTimeout(done, 4000);
    v.addEventListener('seeked', onSeeked);
    v.currentTime = target;
  });
}

const STANDARD_FPS = [24, 25, 30, 48, 50, 60, 90, 120, 240];

/** Estimate native frame rate using requestVideoFrameCallback during a short muted playback. */
export async function estimateFps(v: HTMLVideoElement, maxMs = 1200): Promise<number | null> {
  const anyV = v as any;
  if (typeof anyV.requestVideoFrameCallback !== 'function') return null;
  const deltas: number[] = [];
  let last: { t: number; n: number } | null = null;
  const prevRate = v.playbackRate;
  v.playbackRate = 1;
  try {
    await v.play();
  } catch {
    return null;
  }
  await new Promise<void>((resolve) => {
    const start = performance.now();
    const cb = (_: number, meta: any) => {
      if (last && meta.presentedFrames === last.n + 1 && meta.mediaTime > last.t) deltas.push(meta.mediaTime - last.t);
      last = { t: meta.mediaTime, n: meta.presentedFrames };
      if (deltas.length >= 24 || performance.now() - start > maxMs || v.ended) resolve();
      else anyV.requestVideoFrameCallback(cb);
    };
    anyV.requestVideoFrameCallback(cb);
    setTimeout(resolve, maxMs + 300);
  });
  v.pause();
  v.playbackRate = prevRate;
  await seekTo(v, 0);
  if (deltas.length < 5) return null;
  deltas.sort((a, b) => a - b);
  const med = deltas[deltas.length >> 1];
  const raw = 1 / med;
  let best = STANDARD_FPS[0];
  for (const f of STANDARD_FPS) if (Math.abs(f - raw) < Math.abs(best - raw)) best = f;
  return Math.abs(best - raw) / best < 0.15 ? best : Math.round(raw);
}

export function captureFrame(v: HTMLVideoElement, width = 480, quality = 0.8): string {
  const c = document.createElement('canvas');
  const s = width / v.videoWidth;
  c.width = width;
  c.height = Math.round(v.videoHeight * s);
  const ctx = c.getContext('2d')!;
  ctx.drawImage(v, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', quality);
}

export function downloadBlob(blob: Blob, filename: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
