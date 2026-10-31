import { AlertTriangle, ArrowLeft, Check, RotateCcw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { buildAnalysis, rebuildBall } from '../analysis/analyze';
import { PoseFrame, SessionRecord } from '../analysis/types';
import { useToast } from '../components/ui';
import { runBallTracking } from '../lib/ballRunner';
import { db } from '../lib/db';
import { drawSkeleton, containRect } from '../lib/draw';
import { getLandmarker, trackPose } from '../lib/pose';
import { renderThumb } from '../lib/thumbs';
import { estimateFps, loadVideo, seekTo } from '../lib/video';
import { useStore } from '../store';

const STEPS = ['Reading video', 'Loading pose model (offline)', 'Tracking body landmarks', 'Detecting throw phases', 'Tracking ball flight', 'Saving results'];

export function ProcessingView({ id }: { id: string }) {
  const { go, refresh } = useStore();
  const toast = useToast();
  const [rec, setRec] = useState<SessionRecord | null>(null);
  const [step, setStep] = useState(0);
  const [progress, setProgress] = useState(0);
  const [detail, setDetail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [runKey, setRunKey] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    let video: HTMLVideoElement | null = null;
    (async () => {
      setError(null); setStep(0); setProgress(0);
      const alive = () => !ctrl.signal.aborted;
      const r = await db.get(id);
      if (!alive()) return;
      if (!r || !r.video) { setError('This clip could not be found.'); return; }
      setRec(r);
      try {
        video = await loadVideo(r.video);
        if (!alive()) return;
        const w = video.videoWidth, h = video.videoHeight;
        if (!w || !h) throw new Error('The video has no picture track.');
        let fps = typeof r.opts?.fps === 'number' ? r.opts.fps : null;
        let fpsNote = '';
        if (!fps) {
          const est = await estimateFps(video);
          fps = est ? Math.min(est, 120) : 30;
          fpsNote = est ? `detected ${est} fps` : 'frame rate unknown — using 30 fps';
        }
        if (video.duration > 20) throw new Error(`This clip is ${video.duration.toFixed(0)} s long. Trim it to the throw (under 20 s, ideally 2–6 s) and try again.`);
        if (!alive()) return;
        setDetail(`${w}×${h} · ${video.duration.toFixed(2)} s · ${fpsNote || `${fps} fps`}`);
        setStep(1);
        const { delegate } = await getLandmarker(r.opts?.model ?? 'full');
        if (!alive()) return;
        setStep(2);
        const ctx = canvasRef.current?.getContext('2d');
        const t0 = performance.now();
        const frames: PoseFrame[] = await trackPose(video, {
          fps, model: r.opts?.model ?? 'full', signal: ctrl.signal,
          onProgress: ({ index, total, frame }) => {
            setProgress((index + 1) / total);
            const el = (performance.now() - t0) / 1000;
            const eta = (el / (index + 1)) * (total - index - 1);
            setDetail(`Frame ${index + 1} / ${total} · ${delegate} · ~${Math.ceil(eta)} s left`);
            const c = canvasRef.current;
            if (ctx && c && video) {
              if (c.width !== 640) { c.width = 640; c.height = 360; }
              ctx.fillStyle = '#030406'; ctx.fillRect(0, 0, c.width, c.height);
              const rr = containRect(c.width, c.height, w, h);
              ctx.drawImage(video, rr.x, rr.y, rr.w, rr.h);
              if (frame.lm) drawSkeleton(ctx, frame.lm, rr, { color: '#e9eef5', armColor: '#3de0ff', width: 2 });
            }
          },
        });
        setStep(3); setProgress(0);
        const hand = r.opts?.hand && r.opts.hand !== 'auto' ? r.opts.hand : undefined;
        const analysis = buildAnalysis(frames, { width: w, height: h, fps }, { handedness: hand });
        if (!alive()) return;
        setStep(4);
        try {
          const res = await runBallTracking(video, analysis, undefined, (f) => setProgress(f));
          analysis.ballAuto = res.points;
          analysis.ballColor = res.color;
          analysis.ballSeparation = res.separation;
          rebuildBall(analysis);
        } catch (e) {
          analysis.notes.push('Automatic ball tracking failed; you can tap the ball to add keyframes.');
        }
        if (!analysis.ballColor) analysis.notes.push('Ball path is estimated from the hand landmarks (ball in hands → release; hands break is a marker). Tap the ball once in "Edit ball" and re-track to refine it from the pixels and measure the release from ball–hand separation.');
        if (!alive()) return;
        setStep(5);
        await seekTo(video, analysis.events.release / 1000);
        const thumb = renderThumb(analysis, video, analysis.events.release, r.kind === 'reference' ? '#ff9f43' : '#3de0ff');
        const { opts: _o, ...rest } = r;
        void _o;
        await db.put({ ...rest, analysis, thumb });
        await refresh();
        toast('Analysis complete');
        go({ name: 'session', id });
      } catch (e: any) {
        if (e?.name === 'AbortError' || ctrl.signal.aborted) return;
        console.error(e);
        setError(e?.message ?? String(e));
      } finally {
        if (video) { URL.revokeObjectURL(video.src); video.removeAttribute('src'); video.load(); }
      }
    })();
    return () => ctrl.abort();
  }, [id, runKey]);

  const overall = error ? 0 : (step + (step === 2 || step === 4 ? progress : 0)) / STEPS.length;

  return (
    <div className="processing fade-in">
      <div className="eyebrow">Analyzing</div>
      <h1 className="h1" style={{ margin: '4px 0 16px' }}>{rec?.name ?? 'Preparing…'}</h1>
      <div className="card card-b">
        <div className="proc-preview"><canvas ref={canvasRef} /></div>
        <div style={{ marginTop: 16 }} className="progress" aria-label="Progress"><i style={{ width: `${overall * 100}%` }} /></div>
        <div className="row" style={{ marginTop: 8 }}><span className="muted mono" style={{ fontSize: 12 }}>{detail}</span><div className="sp" /><span className="mono" style={{ fontSize: 12 }}>{Math.round(overall * 100)}%</span></div>
        <div className="steps">
          {STEPS.map((s, i) => (
            <div key={s} className={`step ${i < step ? 'done' : i === step && !error ? 'cur' : ''}`}>
              {i < step ? <Check size={16} /> : i === step && !error ? <div className="spinner" style={{ width: 16, height: 16 }} /> : <span style={{ width: 16, height: 16, borderRadius: 8, border: '1.5px solid var(--border-2)', display: 'inline-block' }} />}
              {s}{i === 2 && i === step && ` — ${Math.round(progress * 100)}%`}
            </div>
          ))}
        </div>
        {error && (
          <div className="note" style={{ marginTop: 16, borderColor: 'rgba(255,77,109,.4)', background: 'rgba(255,77,109,.06)' }}>
            <AlertTriangle size={16} color="var(--danger)" />
            <div className="grow"><b style={{ color: 'var(--text)' }}>Analysis failed</b><div>{error}</div>
              <div className="row wrap" style={{ marginTop: 10 }}>
                <button className="btn sm" onClick={() => setRunKey((k) => k + 1)}><RotateCcw size={14} />Retry</button>
                {rec?.opts?.model !== 'lite' && <button className="btn sm" onClick={async () => { if (rec) { await db.put({ ...rec, opts: { fps: rec.opts?.fps ?? 'auto', hand: rec.opts?.hand, model: 'lite' } }); setRunKey((k) => k + 1); } }}>Retry with Lite model</button>}
                <button className="btn sm ghost" onClick={() => go({ name: 'library' })}><ArrowLeft size={14} />Library</button>
              </div>
            </div>
          </div>
        )}
        {!error && <div className="row" style={{ marginTop: 16 }}><div className="sp" /><button className="btn ghost sm" onClick={() => go({ name: 'library' })}><X size={14} />Cancel</button></div>}
      </div>
    </div>
  );
}
