import { forwardRef, ReactNode, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { nearestIndex } from '../analysis/signal';
import { phaseAt } from '../analysis/phases';
import { Analysis, PHASE_META } from '../analysis/types';
import { refToUserTransform, transformLandmarks, transformPath } from '../lib/align';
import { containRect, drawAngles, drawBallTrail, drawDemoBackground, drawSkeleton } from '../lib/draw';
import { Settings } from '../lib/settings';

export interface StageHandle {
  getVideo: () => HTMLVideoElement | null;
}

export interface StageProps {
  analysis: Analysis;
  video?: Blob;
  isDemo?: boolean;
  time: number;
  playing: boolean;
  rate: number;
  overlays: Settings['overlays'];
  accent?: string;
  trailColor?: string;
  ghost?: { analysis: Analysis; color: string } | null;
  editBall?: boolean;
  onTap?: (t: number, x: number, y: number) => void;
  hud?: ReactNode;
  label?: ReactNode;
  maxHeight?: string;
}

export const Stage = forwardRef<StageHandle, StageProps>(function Stage(props, ref) {
  const { analysis: a, video, isDemo } = props;
  const wrapRef = useRef<HTMLDivElement>(null);
  const vRef = useRef<HTMLVideoElement>(null);
  const bgRef = useRef<HTMLCanvasElement>(null);
  const ovRef = useRef<HTMLCanvasElement>(null);
  const pRef = useRef(props);
  pRef.current = props;
  const url = useMemo(() => (video ? URL.createObjectURL(video) : null), [video]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  useImperativeHandle(ref, () => ({ getVideo: () => vRef.current }), []);
  const frameMs = 1000 / a.fps;
  const times = useMemo(() => a.frames.map((f) => f.t), [a]);
  const ghostTf = useMemo(() => (props.ghost ? refToUserTransform(a, props.ghost.analysis) : null), [a, props.ghost]);
  const ghostPath = useMemo(() => (props.ghost && ghostTf ? transformPath(props.ghost.analysis.ball, ghostTf, a.events.release - props.ghost.analysis.events.release) : null), [props.ghost, ghostTf, a]);
  const aspect = Math.min(2.2, Math.max(0.75, a.width / a.height));

  // Keep the <video> element in sync with the external clock.
  useEffect(() => {
    const v = vRef.current;
    if (!v) return;
    const maxT = Math.max(0, a.durationMs - frameMs);
    const clipT = Math.max(0, Math.min(maxT, props.time));
    const target = (clipT + frameMs * 0.4) / 1000;
    const inRange = props.time >= 0 && props.time <= maxT;
    if (props.playing && inRange) {
      if (Math.abs(v.playbackRate - props.rate) > 1e-3) v.playbackRate = props.rate;
      if (v.paused) { v.currentTime = target; v.play().catch(() => {}); }
      else if (Math.abs(v.currentTime - target) > 0.15 && !v.seeking) v.currentTime = target;
    } else {
      if (!v.paused) v.pause();
      if (Math.abs(v.currentTime - target) > (0.25 * frameMs) / 1000 && !v.seeking) v.currentTime = target;
    }
  }, [props.time, props.playing, props.rate, a.durationMs, frameMs]);

  // Re-seek after a seek finishes if the clock moved on meanwhile (fast scrubbing).
  useEffect(() => {
    const v = vRef.current;
    if (!v) return;
    const onSeeked = () => {
      const p = pRef.current;
      if (p.playing) return;
      const maxT = Math.max(0, a.durationMs - frameMs);
      const target = (Math.max(0, Math.min(maxT, p.time)) + frameMs * 0.4) / 1000;
      if (Math.abs(v.currentTime - target) > (0.25 * frameMs) / 1000) v.currentTime = target;
    };
    v.addEventListener('seeked', onSeeked);
    return () => v.removeEventListener('seeked', onSeeked);
  }, [url, a.durationMs, frameMs]);

  // Drawing loop.
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const wrap = wrapRef.current, ov = ovRef.current;
      if (!wrap || !ov) return;
      const p = pRef.current;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const bw = wrap.clientWidth, bh = wrap.clientHeight;
      if (ov.width !== Math.round(bw * dpr) || ov.height !== Math.round(bh * dpr)) {
        ov.width = Math.round(bw * dpr); ov.height = Math.round(bh * dpr);
        if (bgRef.current) { bgRef.current.width = ov.width; bgRef.current.height = ov.height; }
      }
      const ctx = ov.getContext('2d')!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, bw, bh);
      const r = containRect(bw, bh, a.width, a.height);
      const v = vRef.current;
      let t = Math.max(0, Math.min(a.durationMs, p.time));
      if (v && p.playing && !v.paused) t = v.currentTime * 1000 - frameMs * 0.4;
      if (bgRef.current) {
        const bctx = bgRef.current.getContext('2d')!;
        bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawDemoBackground(bctx, bw, bh);
      }
      const i = nearestIndex(times, t);
      const lm = a.frames[i]?.lm;
      if (p.ghost && ghostTf) {
        const g = p.ghost.analysis;
        const tg = g.events.release + (t - a.events.release);
        const gi = nearestIndex(g.frames.map((f) => f.t), tg);
        const glm = g.frames[gi]?.lm;
        if (glm && tg >= g.frames[0].t - frameMs && tg <= g.durationMs) drawSkeleton(ctx, transformLandmarks(glm, ghostTf), r, { color: p.ghost.color, alpha: 0.75, joints: false });
        if (ghostPath && p.overlays.ball) drawBallTrail(ctx, ghostPath, t, r, { color: p.ghost.color, ghost: true });
      }
      if (lm && (p.overlays.skeleton || isDemo)) {
        drawSkeleton(ctx, lm, r, { color: isDemo ? '#e9eef5' : 'rgba(233,238,245,0.9)', armColor: p.accent ?? '#3de0ff', hand: a.handedness });
      }
      if (lm && p.overlays.angles) drawAngles(ctx, lm, r, a.handedness, a.width / a.height);
      if (p.overlays.ball) drawBallTrail(ctx, a.ball, t, r, { color: p.trailColor ?? '#c8ff3d', ghost: true });
      if (p.editBall) {
        ctx.strokeStyle = 'rgba(200,255,61,0.6)'; ctx.setLineDash([6, 6]); ctx.lineWidth = 1.5;
        ctx.strokeRect(r.x + 1, r.y + 1, r.w - 2, r.h - 2); ctx.setLineDash([]);
      }
      // Phase chip is rendered via DOM below; update its text without React re-render cost.
      const chip = wrap.querySelector<HTMLElement>('[data-phase-chip]');
      if (chip && p.overlays.phaseLabel) {
        const ph = phaseAt(a.phases, t);
        const label = ph ? PHASE_META[ph.key].label : t < a.phases[0].start ? '—' : 'After follow-through';
        if (chip.dataset.v !== label) {
          chip.dataset.v = label;
          chip.innerHTML = `<span class="dot" style="background:${ph ? PHASE_META[ph.key].color : '#6c7a8e'}"></span>${label}`;
        }
        chip.style.display = '';
      } else if (chip) chip.style.display = 'none';
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [a, times, ghostTf, ghostPath, isDemo, frameMs]);

  const onPointerDown = (e: React.PointerEvent) => {
    if (!props.editBall || !props.onTap || !wrapRef.current) return;
    const rect = wrapRef.current.getBoundingClientRect();
    const r = containRect(rect.width, rect.height, a.width, a.height);
    const x = (e.clientX - rect.left - r.x) / r.w, y = (e.clientY - rect.top - r.y) / r.h;
    if (x < 0 || y < 0 || x > 1 || y > 1) return;
    const snapped = times[nearestIndex(times, props.time)];
    props.onTap(snapped, x, y);
  };

  return (
    <div
      ref={wrapRef}
      className={`stage ${props.editBall ? 'editing' : ''}`}
      style={{ aspectRatio: String(aspect), maxHeight: props.maxHeight }}
      onPointerDown={onPointerDown}
    >
      {url ? (
        <video ref={vRef} src={url} muted playsInline preload="auto" style={{ position: 'absolute', inset: 0 }} />
      ) : (
        <canvas ref={bgRef} className="bg" style={{ position: 'absolute', inset: 0 }} />
      )}
      <canvas ref={ovRef} className="ov" />
      <div className="stage-hud">
        <span className="hud-chip" data-phase-chip />
        {props.hud}
      </div>
      {props.label && <div className="stage-hud right">{props.label}</div>}
      {isDemo && <div className="demo-ribbon"><span className="badge demo">DEMO DATA · synthetic</span></div>}
    </div>
  );
});
