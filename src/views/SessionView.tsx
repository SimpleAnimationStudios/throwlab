import { Activity, ArrowLeft, Crosshair, Download, Eraser, EyeOff, Flag, Footprints, GitCompareArrows, Info, MousePointerClick, Radar, Sparkles, Target, Trash2, Wand2 } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { buildAnalysis, rebuildBall } from '../analysis/analyze';
import { normalizePath } from '../analysis/compare';
import { activePhases } from '../analysis/phases';
import { nearestIndex } from '../analysis/signal';
import { Analysis, BallPoint, EVENT_META, Handedness, PHASE_META, PHASE_ORDER, SessionRecord } from '../analysis/types';
import { InfoButton } from '../components/Glossary';
import { OverlayToggles } from '../components/OverlayToggles';
import { PathPlot } from '../components/PathPlot';
import { SpacePlot } from '../components/SpacePlot';
import { BodyControls } from '../components/BodyControls';
import { bodyFrame, bodyPath, cameraFrame, describeRelease, figureAt, momentT, normalizeCameraFull, releaseReadout, scaleUnit } from '../analysis/bodyFrame';
import { PhaseTable } from '../components/PhaseTable';
import { Stage, StageHandle } from '../components/Stage';
import { Timeline } from '../components/Timeline';
import { DropPreview, SequenceMap, SequenceMapHandle } from '../components/SequenceMap';
import { SequencePanel } from '../components/SequencePanel';
import { ItemKey, TimeSpan, effectiveTiming, removeItem, setItem, withTiming } from '../analysis/timing';
import { Transport } from '../components/Transport';
import { ConfBadge, Empty, useToast } from '../components/ui';
import { runBallTracking } from '../lib/ballRunner';
import { exportSessionJSON } from '../lib/exporters';
import { jsonFilename } from '../lib/jsonio';
import { AttachVideoButton } from '../components/AttachVideo';
import { fmtNum, fmtSigned } from '../lib/format';
import { Settings } from '../lib/settings';
import { useClock, useTransportKeys } from '../lib/useClock';
import { downloadBlob, loadVideo } from '../lib/video';
import { renderThumb } from '../lib/thumbs';
import { useStore } from '../store';
import { useIsMobile } from '../lib/useMobile';

type Tab = 'phases' | 'ball' | 'map';

export function SessionView({ id }: { id: string }) {
  const { sessions, loaded, go } = useStore();
  const rec = sessions.find((s) => s.id === id);
  if (!loaded) return <div className="row" style={{ padding: 40, justifyContent: 'center' }}><div className="spinner" /></div>;
  if (!rec) return <div className="card"><Empty icon={<Info size={24} />} title="Clip not found" actions={<button className="btn" onClick={() => go({ name: 'library' })}>Back to library</button>}>It may have been deleted.</Empty></div>;
  if (!rec.analysis) return <div className="card"><Empty icon={<Wand2 size={24} />} title="Not analyzed yet" actions={<button className="btn primary" onClick={() => go({ name: 'process', id })}>Analyze now</button>}>This clip hasn't been analyzed.</Empty></div>;
  return <SessionInner key={rec.id} rec={rec} />;
}

function SessionInner({ rec: initial }: { rec: SessionRecord }) {
  const { go, save, settings, setSettings } = useStore();
  const toast = useToast();
  const [rec, setRec] = useState(initial);
  const a = rec.analysis!;
  // Effective analysis: auto phases / moments / events with the user's Sequence Map timings on top.
  // Everything that DISPLAYS timing (video overlay, lanes, tables, shortcuts) uses `ea`; edits go to `a`.
  const ea = useMemo(() => withTiming(a), [a]);
  const [sel, setSel] = useState<ItemKey | null>(null);
  const [preview, setPreview] = useState<DropPreview | null>(null);
  const mapRef = useRef<SequenceMapHandle>(null);
  const mobile = useIsMobile();
  // Phone: the Inventory / Selected panel of the Sequence Map lives in a bottom sheet above the dock.
  const [sheet, setSheet] = useState(false);
  const clock = useClock([0, a.durationMs - 1000 / a.fps], 1000 / a.fps, a.events.release);
  const [tab, setTab] = useState<Tab>('phases');
  const [edit, setEdit] = useState(false);
  const [tracking, setTracking] = useState<number | null>(null);
  const stageRef = useRef<StageHandle>(null);
  const overlays = settings.overlays;
  const setOv = (k: keyof Settings['overlays']) => setSettings({ overlays: { ...overlays, [k]: !overlays[k] } });
  const toggleVideo = () => setSettings({ showVideo: !settings.showVideo });
  const accent = rec.kind === 'reference' ? '#ff9f43' : '#3de0ff';
  const canEditBall = !rec.isDemo && !!rec.video;

  const attachVideo = async (f: File) => {
    let v: HTMLVideoElement | null = null;
    try {
      v = await loadVideo(f);
      const ms = v.duration * 1000;
      const r = { ...rec, video: f as Blob, videoType: f.type || rec.videoType, thumb: rec.thumb ?? renderThumb(a, null, a.events.release, accent) };
      setRec(r);
      await save(r);
      const off = Number.isFinite(ms) && Math.abs(ms - a.durationMs) > Math.max(300, a.durationMs * 0.15);
      if (off) toast(`Video attached, but its length (${(ms / 1000).toFixed(1)} s) differs from the analysis (${(a.durationMs / 1000).toFixed(1)} s) — is it the original clip?`, 'err');
      else { toast('Video attached'); setSettings({ showVideo: true }); }
    } catch (e: any) {
      toast(`Couldn’t attach video: ${e?.message ?? e}`, 'err');
    } finally { if (v) URL.revokeObjectURL(v.src); }
  };

  const persist = async (next: Analysis) => {
    const r = { ...rec, analysis: { ...next } };
    setRec(r);
    await save(r);
  };

  useTransportKeys(clock, {
    r: () => clock.seek(a.events.release), R: () => clock.seek(a.events.release),
    s: () => setOv('skeleton'), b: () => setOv('ball'), a: () => setOv('angles'), v: toggleVideo, V: toggleVideo,
    e: () => { if (canEditBall) { setEdit((x) => !x); setTab('ball'); } },
    ...Object.fromEntries(PHASE_ORDER.map((k, i) => [String(i + 1), () => { const p = ea.phases.find((x) => x.key === k); if (p) clock.seek(p.start); }])),
    m: () => setTab('map'), M: () => setTab('map'),
  });

  const cur = activePhases(ea.phases, clock.time);
  const applyTiming = async (next: Analysis, msg?: string) => { await persist(next); if (msg) toast(msg); };
  const commitItem = (k: ItemKey, v: TimeSpan | number) => applyTiming(setItem(a, k, v));
  const removeMapItem = (k: ItemKey) => { applyTiming(removeItem(a, k), 'Removed from the map'); setSel(null); };
  const frameIdx = nearestIndex(a.frames.map((f) => f.t), clock.time);
  const path = useMemo(() => normalizePath(a), [a]);

  const onTap = async (t: number, x: number, y: number) => {
    const manual: BallPoint[] = [...a.ballManual.filter((p) => Math.abs(p.t - t) > 1), { t, x, y, conf: 1, source: 'manual' as const }].sort((p, q) => p.t - q.t);
    await persist(rebuildBall({ ...a, ballManual: manual }));
    clock.step(1);
  };

  const track = async (fromManual: boolean) => {
    if (!rec.video) return;
    setTracking(0);
    let v: HTMLVideoElement | null = null;
    try {
      v = await loadVideo(rec.video);
      // The most recent tap teaches the tracker the ball's colour.
      const seed = fromManual ? [...a.ballManual].sort((p, q) => p.t - q.t).filter((p) => p.t <= a.events.release).pop() ?? [...a.ballManual].pop() : undefined;
      if (fromManual && !seed) { toast('Tap the ball on one frame first (ideally while it is in the hand)', 'err'); return; }
      const res = await runBallTracking(v, a, seed ? { t: seed.t, x: seed.x, y: seed.y } : undefined, (f) => setTracking(f));
      const next = rebuildBall({ ...a, ballAuto: res.points, ballColor: res.color ?? a.ballColor, ballSeparation: res.separation });
      await persist(next);
      const n = res.points.filter((p) => p.source === 'auto' && p.t <= next.events.release).length;
      const ri = next.releaseInfo;
      toast(n ? `Refined ${n} in-hand ball positions · release from ${ri?.source === 'ball-separation' ? 'ball–hand separation' : ri?.source === 'manual' ? 'your mark' : 'hand speed'}`
        : res.color ? 'Could not find the ball near the hand — path stays on the hand estimate' : 'No ball colour yet — tap the ball once, then “Re-track using my tap”', n ? 'ok' : 'err');
    } catch (e: any) {
      toast(`Tracking failed: ${e?.message ?? e}`, 'err');
    } finally {
      setTracking(null);
      if (v) URL.revokeObjectURL(v.src);
    }
  };

  const setHand = async (h: Handedness) => {
    const next = buildAnalysis(a.frames, { width: a.width, height: a.height, fps: a.fps }, { handedness: h, ballManual: a.ballManual });
    // Keep the user's manual timings and overrides across a re-detection.
    if (a.manualTiming || a.releaseOverride != null || a.pathStartOverride != null) {
      next.manualTiming = a.manualTiming; next.releaseOverride = a.releaseOverride ?? null; next.pathStartOverride = a.pathStartOverride ?? null;
      rebuildBall(next);
    }
    await persist(next);
    toast(`Re-analyzed as ${h}-handed`);
  };

  const timeLabel = (
    <>t <b>{(clock.time / 1000).toFixed(3)}</b>s · frame <b>{frameIdx + 1}</b>/{a.frames.length} · rel <b>{fmtSigned(clock.time - a.events.release, 0)}</b> ms</>
  );
  const ev = ea.events;
  const u90 = ea.moments.find((m) => m.key === 'upper90');
  const events: { k: string; term?: string; t: number | null; icon: JSX.Element; approx?: boolean }[] = [
    { k: EVENT_META.handsBreak.label, term: 'handsBreak', t: ev.handsBreak, icon: <Activity size={14} /> },
    { k: EVENT_META.frontFootLift.label, term: 'frontFootLift', t: ev.strideStart, icon: <Footprints size={14} /> },
    { k: EVENT_META.footPlant.label, term: 'footPlant', t: ev.footPlant, icon: <Footprints size={14} /> },
    { k: 'Upper 90 Position', term: 'upper90', t: u90?.t ?? null, icon: <Sparkles size={14} />, approx: u90?.approx },
    { k: EVENT_META.maxLayback.label, term: 'maxLayback', t: ev.maxLayback, icon: <Radar size={14} /> },
    { k: EVENT_META.release.label, term: 'release', t: ev.release, icon: <Target size={14} /> },
  ];
  const bm = a.ballMetrics;
  const flightConf = bm.pathConfidence ?? (bm.flightPoints ? bm.flightConfidence : 0);
  const ri = a.releaseInfo;
  const relSrc = ri?.source === 'ball-separation' ? 'ball–hand separation' : ri?.source === 'manual' ? 'marked manually' : 'peak hand speed';
  const markRelease = async () => { await persist(rebuildBall({ ...a, releaseOverride: Math.round(clock.time * 100) / 100 })); toast('Release marked — ball path now ends here'); };
  const markStart = async () => { await persist(rebuildBall({ ...a, pathStartOverride: Math.round(clock.time * 100) / 100 })); toast('Path start marked — ball path now starts here'); };
  const resetStart = async () => { await persist(rebuildBall({ ...a, pathStartOverride: null })); toast('Path start back to automatic'); };
  const setSmoothing = async (m: 'low' | 'medium' | 'high') => { await persist(rebuildBall({ ...a, pathSmoothing: m })); };
  const setStartMode = async (m: 'ballInHands' | 'handsBreak') => { await persist(rebuildBall({ ...a, pathStartMode: m })); };
  const psi = a.ballPathStartInfo;
  const startSrc = psi ? ({ 'ball-in-hands': 'ball held in both hands', 'motion-start': 'start of motion', 'first-pose': 'first frame with a pose', 'hands-break': 'hands break', 'pre-throw': 'pre-throw carry (1.5 s before hands break)', manual: 'marked manually' } as const)[psi.source] : '—';
  const resetRelease = async () => { await persist(rebuildBall({ ...a, releaseOverride: null })); toast('Release back to automatic'); };

  return (
    <div className="fade-in">
      <div className="session-top">
        <button className="btn ghost icon" onClick={() => go({ name: 'library', tab: rec.kind })} aria-label="Back"><ArrowLeft size={18} /></button>
        <div className="grow" style={{ minWidth: 200 }}>
          <h1 className="title">{rec.name}</h1>
          <div className="row wrap" style={{ gap: 6, marginTop: 4 }}>
            {rec.isDemo && <span className="badge demo">DEMO DATA · synthetic</span>}
            {rec.kind === 'reference' ? <span className="badge ref">Reference</span> : <span className="badge user">My throw</span>}
            <span className="badge">{a.fps} fps</span>
            <span className="badge">{a.handedness === 'right' ? 'Right' : 'Left'}-handed</span>
            <span className="badge" title="Share of frames with a detected pose">Pose {Math.round(a.detectionRate * 100)}%</span>
          </div>
        </div>
        <div className="row wrap">
          <select className="select" style={{ width: 150, height: 34 }} value={a.handedness} onChange={(e) => setHand(e.target.value as Handedness)} aria-label="Throwing hand" title="Override throwing hand and re-run phase detection">
            <option value="right">Right-handed</option><option value="left">Left-handed</option>
          </select>
          <button className="btn" onClick={() => { downloadBlob(exportSessionJSON(rec), jsonFilename(rec.name)); toast('Saved JSON (video not included)'); }} title="Save analysis as JSON (video not included)"><Download size={15} />Save JSON</button>
          {!rec.video && !rec.isDemo && <AttachVideoButton onFile={attachVideo} />}
          <button className="btn primary" onClick={() => go(rec.kind === 'reference' ? { name: 'compare', b: rec.id } : { name: 'compare', a: rec.id, b: settings.activeReferenceId ?? undefined })}><GitCompareArrows size={15} />Compare</button>
        </div>
      </div>

      <div className={`session tab-${tab}`}>
        <div className="session-main" style={{ minWidth: 0 }}>
          {!rec.video && !rec.isDemo && (
            <div className="note info" style={{ marginBottom: 10 }} data-testid="no-video-note"><EyeOff size={16} /><span>No video attached (loaded from JSON). Skeleton, ball and timeline play in Motion only mode — use <b>Attach video</b> to re-link the original clip.</span></div>
          )}
          <div className="stage-wrap">
            <Stage ref={stageRef} analysis={ea} video={rec.video} isDemo={rec.isDemo} time={clock.time} playing={clock.playing} rate={clock.rate}
              overlays={overlays} motionOnly={!settings.showVideo} showFlight={settings.showPostRelease} accent={accent} editBall={edit} onTap={onTap} maxHeight={mobile ? (tab === 'map' ? '27vh' : '34vh') : '68vh'}
              hud={edit ? <span className="hud-chip" style={{ color: 'var(--accent)' }}><MousePointerClick size={13} />Tap the ball</span> : null} />
          </div>
          {!mobile && <Transport clock={clock} timeLabel={timeLabel} onRelease={() => clock.seek(a.events.release)}
            right={<div className="toggles hide-mobile">
              <OverlayToggles overlays={overlays} showVideo={settings.showVideo} onToggle={setOv} onToggleVideo={toggleVideo} videoNote={edit && !settings.showVideo ? 'video stays visible while editing the ball' : undefined} />
            </div>} />}
          <div className="timeline-card">
            {tab === 'map' ? (
              <SequenceMap ref={mapRef} a={a} range={clock.range} time={clock.time} onSeek={(t) => { clock.pause(); clock.seek(t); }}
                selected={sel} onSelect={setSel} onCommit={commitItem} onRemove={removeMapItem} preview={preview} />
            ) : (
              <Timeline range={clock.range} time={clock.time} onSeek={clock.seek}
                tracks={[{ phases: ea.phases, moments: ea.moments, events: ev }]}
                spark={{ ts: a.frames.map((f) => f.t), vs: a.wristSpeed, color: accent, label: 'Hand speed' }} />
            )}
          </div>
          <div className="toggles" style={{ marginTop: 10 }}>
            <div className="hide-desktop row wrap" style={{ gap: 6 }}>
              <OverlayToggles overlays={overlays} showVideo={settings.showVideo} onToggle={setOv} onToggleVideo={toggleVideo} keys={false} />
            </div>
          </div>
          {a.notes.length > 0 && (
            <div className="col" style={{ marginTop: 12, gap: 8 }}>
              {a.notes.map((n, i) => <div key={i} className={`note ${n.startsWith('DEMO') ? '' : 'info'}`}><Info size={15} /><span>{n}</span></div>)}
            </div>
          )}
        </div>

        <aside className="side">
          {!mobile && <div className="tabs" role="tablist">
            <button className={tab === 'phases' ? 'active' : ''} onClick={() => setTab('phases')} data-testid="tab-phases">Phases</button>
            <button className={tab === 'ball' ? 'active' : ''} onClick={() => setTab('ball')} data-testid="tab-ball">Ball path</button>
            <button className={tab === 'map' ? 'active' : ''} onClick={() => setTab('map')} data-testid="tab-map" title="Sequence Map — set every phase and marker by hand (M)">Sequence Map{effectiveTiming(a).edited && <i className="dot" style={{ background: 'var(--accent)' }} aria-label="has manual timings" />}</button>
          </div>}

          {tab === 'phases' && (
            <>
              <div className="card">
                <div className="card-h"><h3>Throwing sequence</h3><div className="row wrap" style={{ gap: 4, justifyContent: 'flex-end' }}>{cur.map((c) => <span key={c.key} className="badge" style={{ color: PHASE_META[c.key].color }}><i className="dot" style={{ background: PHASE_META[c.key].color }} />{PHASE_META[c.key].short}</span>)}</div></div>
                <div className="card-b" style={{ overflowX: 'auto' }}><PhaseTable phases={ea.phases} moments={ea.moments} current={cur.map((c) => c.key)} onSelect={(t) => clock.seek(t)} /></div>
              </div>
              <div className="card">
                <div className="card-h"><h3>Key events</h3><span className="faint" style={{ fontSize: 11 }}>ms · rel. to release</span></div>
                <div className="card-b col" style={{ gap: 4 }}>
                  {events.map((e) => (
                    <div key={e.k} className="row" style={{ gap: 2 }}>
                      <button className="btn ghost sm grow" style={{ justifyContent: 'flex-start' }} disabled={e.t == null} onClick={() => e.t != null && clock.seek(e.t)}>
                        <span className="faint">{e.icon}</span><span className="grow" style={{ textAlign: 'left' }}>{e.k}{e.approx && <span className="faint"> · approx.</span>}</span>
                        {e.t != null ? <><span className="num">{Math.round(e.t)}</span><span className="num faint" style={{ width: 64, textAlign: 'right' }}>{fmtSigned(e.t - ev.release)}</span></> : <span className="faint">not detected</span>}
                      </button>
                      {e.term && <InfoButton term={e.term} />}
                    </div>
                  ))}
                </div>
              </div>
              {effectiveTiming(a).edited && <div className="note info" style={{ fontSize: 12 }}><Info size={15} /><span>Some timings were set by hand on the <button className="linkish" onClick={() => setTab('map')}>Sequence Map</button> (marked “manual”).</span></div>}
              <KinematicCard a={a} />
            </>
          )}

          {tab === 'ball' && (
            <>
              <div className="card">
                <div className="card-h"><h3>Ball path</h3><ConfBadge c={flightConf} prefix="Path: " /></div>
                <div className="card-b col">
                  <BodyControls />
                  {(() => {
                    const body = settings.pathCoords === 'body';
                    if (!body && settings.pathFigure === 'off') return <PathPlot paths={[{ points: path, color: accent, label: rec.name }]} tr={clock.time - a.events.release} height={230} />;
                    const bo = { anchor: settings.pathAnchor, scale: settings.pathScale };
                    const bf = body ? bodyFrame(a, bo) : cameraFrame(a);
                    const pts = body ? bodyPath(a, bo, { bf }) : normalizeCameraFull(a);
                    const ft = settings.pathFigure !== 'off' ? momentT(a, settings.pathFigureMoment, clock.time) : null;
                    const f = ft != null ? figureAt(a, bf, ft) : null;
                    const rr = body ? releaseReadout(pts, a, bo) : null;
                    return <>
                      <SpacePlot paths={[{ pts, color: accent, an: a, t: clock.time }]} figures={f ? [{ fig: f, color: accent }] : []} rings={body && settings.pathRings ? [{ x: 0, y: 0 }] : null} unit={body ? scaleUnit(bo.scale) : 'torso'} originLabel={body ? 'reference point' : 'path start'} height={340} />
                      {body && <div style={{ fontSize: 12 }} data-testid="session-release-readout">Release point: <b>{describeRelease(rr)}</b></div>}
                    </>;
                  })()}
                  <div className="row wrap" style={{ fontSize: 12, gap: 8 }} data-testid="release-info">
                    <span className="badge">{(a.pathStartMode ?? 'ballInHands') === 'ballInHands' && a.pathStartOverride == null ? 'Ball in hands → release' : a.pathStartOverride != null ? 'Marked start → release' : 'Hands break → release'}</span>
                    <span>Ends at release <b className="num">{Math.round(a.events.release)} ms</b> · {relSrc}{ri ? ` (${Math.round(ri.confidence * 100)}%)` : ''}</span>
                    {ri && ri.source !== 'wrist-speed' && <span className="faint">hand-speed peak {Math.round(ri.wristT)} ms</span>}
                    {ri?.separationT != null && ri.source !== 'ball-separation' && <span className="faint">ball separation {Math.round(ri.separationT)} ms ({Math.round(ri.separationConf * 100)}%)</span>}
                  </div>
                  <div className="legend">
                    <span><i style={{ background: accent }} />Tracked</span>
                    <span><i style={{ background: `repeating-linear-gradient(90deg, ${accent} 0 4px, transparent 4px 7px)` }} />Interpolated / uncertain</span>
                    <span><i style={{ background: '#fff', width: 8, height: 8, borderRadius: 2 }} />Manual keyframe</span>
                  </div>
                  <div className="metric-grid">
                    <Metric k="Release angle" v={fmtNum(bm.releaseAngleDeg, 1)} u="°" s={bm.releaseAngleSource === 'flight' ? 'from ball flight' : bm.releaseAngleSource === 'hand' ? 'path direction into release' : 'not measurable'} />
                    <Metric k="Release height" v={bm.releaseHeight != null ? (bm.releaseHeight * 100).toFixed(0) : '—'} u="% body" />
                    <Metric k="Path points" v={String(bm.pathPoints ?? a.ball.length)} u="" s="path start → release" />
                    <Metric k="Hands break → release path" v={fmtNum(bm.loadPathLength, 2)} u="torso" />
                  </div>
                  <div className="note info"><Info size={15} /><span>
                    {rec.isDemo ? 'Demo ball path is synthetic ground truth, cut at release.' : <>The path runs from the ball in the hands to exactly the release (post-release flight is excluded). It is drawn in time order, with spikes removed and smoothed (see Path smoothing). {a.ballColor ? 'In-hand positions are refined from the pixels near the hand where the ball was found; the rest is estimated from the hand landmarks, compensated for body movement.' : 'Positions are estimated from the hand landmarks, compensated for body movement. Tap the ball once and re-track to refine them from the pixels.'}</>}
                  </span></div>
                  <div className="row wrap" style={{ fontSize: 12, gap: 6 }} data-testid="path-start-mode">
                    <span>Path starts at:</span>
                    <button className={`btn sm ${(a.pathStartMode ?? 'ballInHands') === 'ballInHands' ? 'on' : 'ghost'}`} onClick={() => setStartMode('ballInHands')} title="From the set / carry position, before any drop or step-up (default)">Ball in hands</button>
                    <button className={`btn sm ${a.pathStartMode === 'handsBreak' ? 'on' : 'ghost'}`} onClick={() => setStartMode('handsBreak')} title="From the moment the hands separate (v3 behaviour)">Hands break</button>
                    <span className="faint num">starts {psi ? Math.round(psi.t) : '—'} ms · {startSrc}{psi ? ` · hands break ${Math.round(psi.handsBreakT)} ms (marker)` : ''}</span>
                  </div>
                  <div className="row wrap" style={{ fontSize: 12, gap: 6 }} data-testid="path-smoothing">
                    <span title="The path is put in time order (one point per frame), spikes are removed and it is smoothed over the whole clip. Raw points are kept for research.">Path smoothing:</span>
                    {(['low', 'medium', 'high'] as const).map((m) => (
                      <button key={m} className={`btn sm ${(a.pathSmoothing ?? 'medium') === m ? 'on' : 'ghost'}`} onClick={() => setSmoothing(m)}>{m[0].toUpperCase() + m.slice(1)}</button>
                    ))}
                  </div>
                  <label className="row" style={{ fontSize: 12, gap: 6, cursor: 'pointer' }}>
                    <input type="checkbox" checked={settings.showPostRelease} onChange={(e) => setSettings({ showPostRelease: e.target.checked })} />
                    Show post-release flight on the video ({bm.flightPoints} stored points; not part of the path)
                  </label>
                </div>
              </div>
              <div className="card">
                <div className="card-h"><h3>Correct the ball</h3>{a.ballManual.length > 0 && <span className="badge">{a.ballManual.length} keyframes</span>}</div>
                <div className="card-b col">
                  {!canEditBall ? <span className="muted" style={{ fontSize: 13 }}>Editing is available for real video clips.</span> : (
                    <>
                      <button className={`btn ${edit ? 'on' : ''}`} onClick={() => setEdit(!edit)}><Crosshair size={15} />{edit ? 'Editing — tap the ball on the video' : 'Edit ball (E)'}</button>
                      <span className="faint" style={{ fontSize: 12 }}>In edit mode, each tap places the ball on the current frame and advances one frame. A tap also teaches the tracker the ball's colour — then re-track.</span>
                      <div className="row wrap">
                        <button className="btn sm" disabled={tracking != null} onClick={() => track(true)}><Wand2 size={14} />Re-track using my tap</button>
                        <button className="btn sm" disabled={tracking != null} onClick={() => track(false)}><Radar size={14} />Auto-track</button>
                      </div>
                      <div className="row wrap" data-testid="start-edit">
                        <button className="btn sm" onClick={markStart} title="Set the start of the ball path to the current frame"><Flag size={14} />Mark path start here</button>
                        {a.pathStartOverride != null && <button className="btn sm ghost" onClick={resetStart}><Eraser size={14} />Auto start</button>}
                      </div>
                      <div className="row wrap" data-testid="release-edit">
                        <button className="btn sm" onClick={markRelease} title="Set the release to the current frame; the ball path will end here"><Flag size={14} />Mark release here</button>
                        {a.releaseOverride != null && <button className="btn sm ghost" onClick={resetRelease}><Eraser size={14} />Auto release</button>}
                        <span className="faint num" style={{ fontSize: 12 }}>now {Math.round(a.events.release)} ms · {relSrc}</span>
                      </div>
                      <span className="faint" style={{ fontSize: 11.5 }}>Release and path start are the same markers you can drag on the <button className="linkish" onClick={() => setTab('map')}>Sequence Map</button>.</span>
                      {tracking != null && <div className="progress"><i style={{ width: `${tracking * 100}%` }} /></div>}
                      {a.ballManual.length > 0 && (
                        <div className="col" style={{ gap: 2, maxHeight: 160, overflow: 'auto' }}>
                          {a.ballManual.map((p) => (
                            <div key={p.t} className="row" style={{ fontSize: 12 }}>
                              <button className="btn ghost sm grow" style={{ justifyContent: 'flex-start' }} onClick={() => clock.seek(p.t)}><span className="num">{Math.round(p.t)} ms</span><span className="faint num">({fmtSigned(p.t - a.events.release)})</span></button>
                              <button className="btn ghost icon sm" aria-label="Delete keyframe" onClick={() => persist(rebuildBall({ ...a, ballManual: a.ballManual.filter((q) => q.t !== p.t) }))}><Trash2 size={13} /></button>
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="row wrap">
                        <button className="btn sm ghost" disabled={!a.ballManual.length} onClick={() => persist(rebuildBall({ ...a, ballManual: [] }))}><Eraser size={14} />Clear taps</button>
                        <button className="btn sm ghost" disabled={!a.ballAuto.length} onClick={() => persist(rebuildBall({ ...a, ballAuto: [] }))}><Eraser size={14} />Clear auto track</button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </>
          )}

          {tab === 'map' && (
            <SequencePanel a={a} time={clock.time} selected={sel} onSelect={setSel} onSeek={(t) => { clock.pause(); clock.seek(t); }}
              onApply={applyTiming} hit={(x, y) => mapRef.current?.hit(x, y) ?? null} setPreview={setPreview}
              sheet={mobile ? { open: sheet, setOpen: setSheet } : undefined} />
          )}
        </aside>
      </div>
      {mobile && createPortal(
        <div className="m-dock" data-testid="m-dock">
          <Transport compact clock={clock} timeLabel={timeLabel} onRelease={() => clock.seek(a.events.release)} />
          <div className="m-tabs" role="tablist" aria-label="Clip panels">
            <button role="tab" aria-selected={tab === 'phases'} className={tab === 'phases' ? 'active' : ''} onClick={() => { setTab('phases'); setSheet(false); }} data-testid="tab-phases">Phases</button>
            <button role="tab" aria-selected={tab === 'ball'} className={tab === 'ball' ? 'active' : ''} onClick={() => { setTab('ball'); setSheet(false); }} data-testid="tab-ball">Ball path</button>
            <button role="tab" aria-selected={tab === 'map'} className={tab === 'map' ? 'active' : ''} onClick={() => setTab('map')} data-testid="tab-map">Map{effectiveTiming(a).edited && <i className="dot" style={{ background: 'var(--accent)' }} />}</button>
            {tab === 'map' && (
              <button className={`m-sheet-btn ${sheet ? 'on' : ''}`} data-testid="sheet-toggle" aria-expanded={sheet}
                onClick={() => {
                  const open = !sheet; setSheet(open);
                  // Bring the map lanes just under the sticky video so blocks can be dragged up onto them.
                  if (open) requestAnimationFrame(() => {
                    const m = document.querySelector('[data-testid=sm-ruler]'), st = document.querySelector('.session .stage-wrap'), hd = document.querySelector('.header');
                    // The video is sticky: once scrolled it sits right under the header, so aim the map's markers row just below it.
                    if (m && st && hd) window.scrollBy({ top: m.getBoundingClientRect().top - (hd.getBoundingClientRect().bottom + st.getBoundingClientRect().height + 4) });
                  });
                }}>{sheet ? 'Close' : 'Blocks'}</button>
            )}
          </div>
        </div>, document.body,
      )}
    </div>
  );
}

function Metric({ k, v, u, s }: { k: string; v: string | number; u?: string; s?: string }) {
  return <div className="metric"><div className="k">{k}</div><div className="v">{v}<small>{u}</small></div>{s && <div className="s">{s}</div>}</div>;
}

function KinematicCard({ a }: { a: Analysis }) {
  const { hipPeak, shoulderPeak, wristPeak } = a.kinematic;
  if (hipPeak == null || shoulderPeak == null) return null;
  const ordered = hipPeak <= shoulderPeak && shoulderPeak <= wristPeak;
  const rel = (t: number) => fmtSigned(t - a.events.release);
  return (
    <div className="card">
      <div className="card-h"><h3>Kinematic sequence</h3><span className={`badge ${ordered ? 'ok' : 'mid'}`}>{ordered ? 'Proximal → distal' : 'Out of order'}</span></div>
      <div className="card-b col" style={{ gap: 8 }}>
        {[['Hips peak rotation', hipPeak, '#34d399'], ['Shoulders peak rotation', shoulderPeak, '#38bdf8'], ['Hand peak speed', wristPeak, '#f43f5e']].map(([k, t, c]) => (
          <div key={k as string} className="row" style={{ fontSize: 13 }}><i className="dot" style={{ background: c as string }} /><span className="grow">{k}</span><span className="num">{rel(t as number)} ms</span></div>
        ))}
        <span className="faint" style={{ fontSize: 11.5 }}>Efficient throws peak hips first, then shoulders, then hand. Rotation speeds come from estimated depth and are approximate.</span>
      </div>
    </div>
  );
}


