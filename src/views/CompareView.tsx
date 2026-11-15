import { AlertTriangle, Crosshair, Hand, PlaySquare, Wand2, ArrowLeftRight, Columns2, Download, GitCompareArrows, ImageDown, Layers, Lightbulb, Plus, Sparkles, Star } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { compareAnalyses } from '../analysis/compare';
import { viewRecord } from '../analysis/timing';
import { LANES, MOMENT_META, PHASE_META, SessionRecord } from '../analysis/types';
import { InfoButton } from '../components/Glossary';
import { OverlayToggles } from '../components/OverlayToggles';
import { ComparePathViews } from '../components/ComparePathViews';
import { Stage, StageHandle } from '../components/Stage';
import { Timeline } from '../components/Timeline';
import { Transport } from '../components/Transport';
import { ConfBadge, Empty, Segmented, useToast } from '../components/ui';
import { exportComparisonJSON, renderComparisonPNG } from '../lib/exporters';
import { fmtNum, fmtSigned } from '../lib/format';
import { useClock, useTransportKeys } from '../lib/useClock';
import { downloadBlob } from '../lib/video';
import { clipTimes, computeAutoSync, offsetFromMarks, pairKey, PairSync, snapFrame, SYNC_EVENTS, SyncEvent, syncEventLabel, SyncMode, SyncState, tauForClip, unionRange } from '../lib/compareSync';
import { useStore } from '../store';
import { useIsMobile } from '../lib/useMobile';
import { slug } from './LibraryView';

const USER = '#3de0ff', REF = '#ff9f43';

export function CompareView({ a, b }: { a?: string; b?: string }) {
  const { sessions, loaded, settings, go, loadDemo } = useStore();
  const analyzed = sessions.filter((s) => s.analysis);
  const mine = analyzed.filter((s) => s.kind === 'session');
  const refs = analyzed.filter((s) => s.kind === 'reference');
  const A = analyzed.find((s) => s.id === a) ?? mine[0];
  const B = analyzed.find((s) => s.id === b) ?? analyzed.find((s) => s.id === settings.activeReferenceId) ?? refs.find((r) => r.id !== A?.id);

  useEffect(() => {
    if (loaded && A && B && (A.id !== a || B.id !== b)) go({ name: 'compare', a: A.id, b: B.id }, true);
  }, [loaded, A?.id, B?.id]);

  if (!loaded) return <div className="row" style={{ padding: 40, justifyContent: 'center' }}><div className="spinner" /></div>;
  if (!A || !B || A.id === B.id) {
    return (
      <div className="fade-in">
        <div className="eyebrow">Compare</div>
        <h1 className="h1" style={{ margin: '4px 0 18px' }}>Compare against a reference QB</h1>
        <div className="card">
          <Empty icon={<GitCompareArrows size={24} />} title={!A ? 'You need an analyzed throw' : 'Add a reference quarterback'}
            actions={<>
              {!A ? <button className="btn primary" onClick={() => go({ name: 'capture', kind: 'session' })}><Plus size={15} />Record or upload a throw</button>
                : <button className="btn primary" onClick={() => go({ name: 'capture', kind: 'reference' })}><Plus size={15} />Upload a reference</button>}
              <button className="btn" onClick={() => loadDemo()}><Sparkles size={15} />Load demo data</button>
            </>}>
            Comparison lines up two throws on the moment of release, then shows how each phase's timing and the ball path differ.
          </Empty>
        </div>
      </div>
    );
  }
  // Manual Sequence Map timings replace the detected ones everywhere in Compare (sync, lanes, deltas, exports).
  return <CompareInner key={`${A.id}|${B.id}`} A={viewRecord(A)} B={viewRecord(B)} all={analyzed} />;
}

function CompareInner({ A, B, all }: { A: SessionRecord; B: SessionRecord; all: SessionRecord[] }) {
  const { go, settings, setSettings } = useStore();
  const toast = useToast();
  const a = A.analysis!, b = B.analysis!;
  const mobile = useIsMobile();
  const relA = a.events.release, relB = b.events.release;
  // ---- Sync model (see lib/compareSync.ts): master τ on A's axis from A's sync point; full clips, union range. ----
  const mode = settings.compareSyncMode, ev = settings.compareSyncEvent;
  const pk = pairKey(A.id, B.id);
  const pair: PairSync = settings.comparePairs?.[pk] ?? {};
  const auto = useMemo(() => computeAutoSync(a, b, ev), [a, b, ev]);
  const sync: SyncState = mode === 'independent' ? { mode, syncA: 0, offset: 0 }
    : mode === 'auto' ? { mode, syncA: auto.syncA, offset: auto.offset }
    : { mode, syncA: pair.markA ?? auto.syncA, offset: pair.offset ?? auto.offset };
  const range = unionRange(a.durationMs, b.durationMs, sync);
  const frameMs = Math.min(1000 / a.fps, 1000 / b.fps);
  const clock = useClock(range, frameMs, mode === 'independent' ? range[0] : 0);
  const tau = Math.max(range[0], Math.min(range[1], clock.time));
  const ct = clipTimes(tau, sync, a.durationMs, b.durationMs);
  // Seek requests that depend on a range change are applied after the re-render.
  const pendingSeek = useRef<number | null>(null);
  useEffect(() => { if (pendingSeek.current != null) { clock.seek(pendingSeek.current); pendingSeek.current = null; } }, [range[0], range[1], sync.syncA, sync.offset, mode]);
  const seekLater = (t: number) => { pendingSeek.current = t; clock.seek(t); };
  const anchors = mode === 'independent' ? { a: relA, b: relB } : { a: sync.syncA, b: sync.syncA + sync.offset };
  const anchorLabel = mode === 'independent' ? 'Release' : mode === 'auto' ? syncEventLabel(auto.used) : 'your sync point';
  const cmpRel = useMemo(() => compareAnalyses(a, b, B.athlete || B.name), [a, b]);
  const cmpSync = useMemo(() => compareAnalyses(a, b, B.athlete || B.name, anchors), [a, b, anchors.a, anchors.b]);
  const cmp = cmpRel;
  const setPair = (p: PairSync) => setSettings({ comparePairs: { ...(settings.comparePairs ?? {}), [pk]: { ...pair, ...p } } });
  const setMode = (m: SyncMode) => {
    if (m === 'manual' && pair.offset == null) setPair({ offset: sync.offset, markA: pair.markA ?? sync.syncA });
    const keepA = ct.a.t;
    setSettings({ compareSyncMode: m });
    pendingSeek.current = m === 'independent' ? keepA : keepA - (m === 'manual' ? (pair.markA ?? sync.syncA) : auto.syncA);
  };
  const toManual = (p: PairSync) => {
    const next = { offset: sync.offset, markA: pair.markA ?? sync.syncA, ...pair, ...p };
    setSettings({ compareSyncMode: 'manual', comparePairs: { ...(settings.comparePairs ?? {}), [pk]: next } });
    return next;
  };
  const nudge = (ms: number) => { const off = (mode === 'manual' ? sync.offset : sync.offset) + ms; const next = toManual({ offset: off }); pendingSeek.current = ct.a.t - (next.markA ?? 0); };
  const setOffset = (off: number) => nudge(off - sync.offset);
  const markSync = (which: 'a' | 'b' | 'both') => {
    const mA = which === 'b' ? (pair.markA ?? null) : snapFrame(ct.a.t, a.fps);
    const mB = which === 'a' ? (pair.markB ?? null) : snapFrame(ct.b.t, b.fps);
    const p: PairSync = { markA: mA, markB: mB };
    if (mA != null && mB != null) p.offset = offsetFromMarks(mA, mB);
    const next = toManual(p);
    pendingSeek.current = ct.a.t - (next.markA ?? sync.syncA);
    toast(mA != null && mB != null ? `Sync point set: ${A.name} ${Math.round(mA)} ms ↔ ${B.name} ${Math.round(mB)} ms` : `Sync point set on ${which === 'a' ? A.name : B.name}; now set it on the other clip`);
  };
  /** Per-clip timeline seek. Manual: moves only that clip (changes the offset). Otherwise: moves the master clock. */
  const seekClip = (which: 'a' | 'b', t: number) => {
    t = Math.max(0, Math.min(which === 'a' ? a.durationMs : b.durationMs, t));
    if (mode !== 'manual') { clock.pause(); clock.seek(tauForClip(which, t, sync)); return; }
    clock.pause();
    if (which === 'b') { setPair({ offset: t - ct.a.t }); pendingSeek.current = tau; }
    else { setPair({ offset: ct.b.t - t }); seekLater(t - sync.syncA); }
  };
  const [view, setView] = useState<'side' | 'overlay'>('side');
  const [tab, setTab] = useState<'timing' | 'path' | 'insights'>('timing');
  const [busy, setBusy] = useState(false);
  const sa = useRef<StageHandle>(null), sb = useRef<StageHandle>(null);
  const overlays = settings.overlays;
  const motionOnly = !settings.showVideo;
  const setOv = (k: 'skeleton' | 'ball' | 'angles') => setSettings({ overlays: { ...overlays, [k]: !overlays[k] } });
  const toggleVideo = () => setSettings({ showVideo: !settings.showVideo });
  useTransportKeys(clock, {
    r: () => clock.seek(relA - sync.syncA), o: () => setView((m) => (m === 'side' ? 'overlay' : 'side')),
    s: () => markSync('both'), S: () => markSync('both'),
    '[': () => nudge(-1000 / b.fps), ']': () => nudge(1000 / b.fps),
    b: () => setOv('ball'), a: () => setOv('angles'), v: toggleVideo, V: toggleVideo,
  });
  const driftTol = 1 / Math.max(a.fps, b.fps); // ~1 frame
  const holdTag = (h: 'start' | 'end' | null) => h ? <span className="badge" style={{ marginLeft: 6 }}>{h === 'start' ? 'waiting · first frame' : 'ended · last frame'}</span> : null;

  const anyDemo = A.isDemo || B.isDemo;
  const opt = (s: SessionRecord) => <option key={s.id} value={s.id}>{s.kind === 'reference' ? '★ ' : ''}{s.name}</option>;
  const tauFmt = (t: number) => `${t > 0 ? '+' : ''}${Math.round(t)}ms`;
  const isActive = settings.activeReferenceId === B.id;

  const exportPNG = async () => {
    setBusy(true);
    try {
      const blob = await renderComparisonPNG({ a: A, b: B, cmp, tr: ct.a.t - relA, videoA: sa.current?.getVideo() ?? null, videoB: sb.current?.getVideo() ?? null });
      downloadBlob(blob, `${slug(A.name)}-vs-${slug(B.name)}.png`);
    } catch (e: any) { toast(`Export failed: ${e?.message ?? e}`, 'err'); }
    setBusy(false);
  };

  return (
    <div className="fade-in">
      <div className="page-head">
        <div className="grow">
          <div className="eyebrow">Compare · {mode === 'independent' ? 'full footage, unsynced' : mode === 'auto' ? `auto-synced on ${syncEventLabel(auto.used)}` : 'manually synced'}</div>
          <h1 className="h1" style={{ marginTop: 4 }}>Timing & ball path</h1>
        </div>
        {anyDemo && <span className="badge demo">DEMO DATA · synthetic</span>}
        <button className="btn" onClick={() => downloadBlob(exportComparisonJSON(A, B, cmp), `${slug(A.name)}-vs-${slug(B.name)}.json`)}><Download size={15} />JSON</button>
        <button className="btn" onClick={exportPNG} disabled={busy}>{busy ? <div className="spinner" style={{ width: 15, height: 15 }} /> : <ImageDown size={15} />}PNG report</button>
      </div>

      <div className="cmp-pickers card card-b">
        <div className="field" style={{ margin: 0 }}>
          <label className="label"><i className="dot" style={{ background: USER }} /> Athlete</label>
          <select className="select" value={A.id} onChange={(e) => go({ name: 'compare', a: e.target.value, b: B.id }, true)}>{all.filter((s) => s.id !== B.id).map(opt)}</select>
        </div>
        <button className="btn icon vs" title="Swap" aria-label="Swap athlete and reference" onClick={() => go({ name: 'compare', a: B.id, b: A.id }, true)}><ArrowLeftRight size={16} /></button>
        <div className="field" style={{ margin: 0 }}>
          <label className="label"><i className="dot" style={{ background: REF }} /> Reference</label>
          <select className="select" value={B.id} onChange={(e) => go({ name: 'compare', a: A.id, b: e.target.value }, true)}>{all.filter((s) => s.id !== A.id).map(opt)}</select>
        </div>
        <button className={`btn ${isActive ? 'on' : ''}`} onClick={() => { setSettings({ activeReferenceId: B.id }); toast(`${B.name} is now your active reference`); }} disabled={isActive || B.kind !== 'reference'} title={B.kind !== 'reference' ? 'Only reference clips can be the active reference' : ''}>
          <Star size={15} fill={isActive ? 'currentColor' : 'none'} />{isActive ? 'Active reference' : 'Set active'}
        </button>
      </div>

      <div className="card card-b cmp-sync" data-testid="cmp-sync" data-mode={mode} data-offset={sync.offset} data-synca={sync.syncA} style={{ marginTop: 14 }}>
        <div className="row wrap" style={{ gap: 10 }}>
          <span data-testid="sync-mode"><Segmented<SyncMode> value={mode} onChange={setMode} ariaLabel="Sync mode" options={[
            { value: 'auto', label: <><Wand2 size={14} />Auto sync</> },
            { value: 'manual', label: <><Hand size={14} />Manual sync</> },
            { value: 'independent', label: <><PlaySquare size={14} />Full footage</> },
          ]} /></span>
          {mode === 'auto' && (
            <label className="row" style={{ gap: 6, fontSize: 13 }}>Align on
              <select className="select" data-testid="sync-event" style={{ width: 'auto' }} value={ev} onChange={(e) => setSettings({ compareSyncEvent: e.target.value as SyncEvent })}>
                {SYNC_EVENTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
          )}
          {mode !== 'independent' && <span className="badge" data-testid="sync-offset" title="Reference clip time minus athlete clip time at the aligned instant">offset {fmtSigned(sync.offset, 0)} ms</span>}
          <span className="sp" />
          <Segmented value={view} onChange={setView} ariaLabel="View mode" options={[{ value: 'side', label: <><Columns2 size={14} />Side by side</> }, { value: 'overlay', label: <><Layers size={14} />Overlay</> }]} />
        </div>
        {mode === 'auto' && auto.notice && <div className="note warn" data-testid="sync-notice" style={{ marginTop: 10 }}><AlertTriangle size={15} /><span>{auto.notice} <button className="btn sm" onClick={() => setMode('manual')}>Switch to Manual</button></span></div>}
        {mode === 'manual' && (
          <div className="row wrap" style={{ gap: 6, marginTop: 10 }} data-testid="manual-controls">
            <button className="btn sm" onClick={() => markSync('a')} title="Use the athlete clip's current frame as its sync point"><Crosshair size={14} />Set sync point · {A.name}</button>
            <button className="btn sm" onClick={() => markSync('b')} title="Use the reference clip's current frame as its sync point"><Crosshair size={14} />Set sync point · {B.name}</button>
            <button className="btn sm primary" onClick={() => markSync('both')} title="Sync the two frames shown now (S)">Sync these frames (S)</button>
            <span className="faint" style={{ fontSize: 12 }}>Nudge reference:</span>
            {([[-10, '−10f'], [-1, '−1f'], [1, '+1f'], [10, '+10f']] as const).map(([n, l]) => <button key={l} className="btn sm" onClick={() => nudge(n * 1000 / b.fps)}>{l}</button>)}
            <button className="btn sm" onClick={() => nudge(-100)}>−100ms</button><button className="btn sm" onClick={() => nudge(100)}>+100ms</button>
            <label className="row" style={{ gap: 4, fontSize: 12 }}>Offset
              <input className="input" data-testid="offset-input" type="number" step={Math.round(1000 / b.fps)} style={{ width: 90 }} value={Math.round(sync.offset)} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) setOffset(v); }} />ms</label>
            <button className="btn sm ghost" onClick={() => { setPair({ offset: auto.offset, markA: auto.syncA, markB: auto.syncB }); pendingSeek.current = ct.a.t - auto.syncA; }}>Reset to auto</button>
          </div>
        )}
        <div className="faint" style={{ fontSize: 12, marginTop: 8 }}>
          {mode === 'auto' && `Both full clips play on one clock, aligned so ${syncEventLabel(auto.used)} happens at the same instant. The clip that reaches the sync point sooner waits on its first frame; the one that ends first holds its last frame.`}
          {mode === 'manual' && `Scrub each clip on its own timeline (only that clip moves) to the frames you want to line up, then press “Sync these frames”. [ / ] nudge the reference by one frame. The offset is saved for this pair.`}
          {mode === 'independent' && 'Both full clips play from their own starts at the same time, with no alignment. One play / pause / restart and one speed for both.'}
          {view === 'overlay' ? ' Overlay: reference ghost is drawn release-aligned over your video.' : ''}{motionOnly ? ' Motion only: videos hidden.' : ''}
        </div>
      </div>

      {view === 'side' ? (
        <div className={`cmp-stages mode-${mode}`}>
          {([['a', A, a, sa, USER, 'user'], ['b', B, b, sb, REF, 'ref']] as const).map(([w, R, an, r, col, cls]) => {
            const c = w === 'a' ? ct.a : ct.b;
            return (
              <div key={w} className="col" style={{ gap: 0, minWidth: 0 }} data-testid={`clip-${w}`} data-clip-time={c.t}>
                <Stage ref={r} analysis={an} video={R.video} isDemo={R.isDemo} time={c.t} playing={clock.playing && !c.hold} rate={clock.rate} overlays={overlays} motionOnly={motionOnly} accent={col} trailColor={col} maxHeight={mobile ? '30vh' : '48vh'} driftTol={driftTol}
                  label={<span className="row" style={{ gap: 4 }}><span className={`badge ${cls}`}>{R.name}</span>{holdTag(c.hold)}</span>} />
                <div className="timeline-card" style={{ marginTop: 6 }}>
                  <div className="row" style={{ fontSize: 11.5, padding: '2px 4px', gap: 8 }}><span className="faint">Full clip · {(an.durationMs / 1000).toFixed(2)} s · {Math.round(an.fps)} fps</span><span className="sp" /><span className="num">{(c.t / 1000).toFixed(3)} s</span></div>
                  <Timeline range={[0, an.durationMs]} time={c.t} onSeek={(t) => seekClip(w, t)} axisFormat={(t) => `${(t / 1000).toFixed(1)}s`} legend={false}
                    tracks={[{ phases: an.phases, moments: an.moments, events: an.events, shift: 0, label: R.athlete || R.name }]} />
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="cmp-stages one"><Stage ref={sa} analysis={a} video={A.video} isDemo={A.isDemo} time={ct.a.t} playing={clock.playing && !ct.a.hold} rate={clock.rate} overlays={overlays} motionOnly={motionOnly} accent={USER} trailColor={USER} driftTol={driftTol}
          ghost={{ analysis: b, color: REF }} maxHeight={mobile ? '36vh' : '64vh'} label={<span className="row" style={{ gap: 6 }}><span className="badge user">{A.name}</span><span className="badge ref">ghost: {B.name}</span></span>} /></div>
      )}

      {(() => {
        const tl = mode === 'independent' ? <>t <b>{(tau / 1000).toFixed(3)}</b> s</> : <>τ <b>{fmtSigned(tau, 0)}</b> ms from {mode === 'auto' ? syncEventLabel(auto.used) : 'sync point'}</>;
        return mobile
          ? createPortal(<div className="m-dock" data-testid="m-dock"><Transport compact clock={clock} onRelease={() => clock.seek(relA - sync.syncA)} timeLabel={tl} /></div>, document.body)
          : <Transport clock={clock} onRelease={() => clock.seek(relA - sync.syncA)} timeLabel={tl}
              right={<div className="toggles hide-mobile"><OverlayToggles overlays={overlays} showVideo={settings.showVideo} onToggle={setOv} onToggleVideo={toggleVideo} /></div>} />;
      })()}
      <div className="timeline-card" data-testid="master-timeline">
        <div className="faint" style={{ fontSize: 11.5, padding: '2px 4px' }}>{mode === 'independent' ? 'Shared timeline · both clips from their starts' : 'Aligned timeline · union of both full clips (0 = sync point)'}</div>
        <Timeline range={range} time={tau} onSeek={clock.seek} axisFormat={mode === 'independent' ? (t) => `${(t / 1000).toFixed(1)}s` : tauFmt}
          tracks={[
            { phases: a.phases, moments: a.moments, events: a.events, shift: -sync.syncA, label: A.athlete || A.name },
            { phases: b.phases, moments: b.moments, events: b.events, shift: -(sync.syncA + sync.offset), label: B.athlete || B.name },
          ]} />
      </div>
      <div className="toggles hide-desktop cmp-mobile-toggles" style={{ marginTop: 10 }}>
        <OverlayToggles overlays={overlays} showVideo={settings.showVideo} onToggle={setOv} onToggleVideo={toggleVideo} keys={false} />
      </div>

      <div className="cmp-layout">
        <div className="card">
          <div className="card-h"><h3>Ball path</h3><span className="row" style={{ gap: 6 }}><ConfBadge c={a.ballMetrics.flightConfidence} prefix="You " /><ConfBadge c={b.ballMetrics.flightConfidence} prefix="Ref " /></span></div>
          <div className="card-b">
            <ComparePathViews A={{ an: a, name: A.name, color: USER, t: ct.a.t }} B={{ an: b, name: B.name, color: REF, t: ct.b.t }} relPathA={cmp.pathA} relPathB={cmp.pathB}
              view={settings.comparePathView} onView={(v) => setSettings({ comparePathView: v })}
              align={settings.compareTimeAlign} onAlign={(v) => setSettings({ compareTimeAlign: v })}
              metric={settings.compareTimingMetric} onMetric={(v) => setSettings({ compareTimingMetric: v })}
              flight={settings.comparePathFlight} onFlight={(v) => setSettings({ comparePathFlight: v })}
              syncEvent={auto.used} independent={mode === 'independent'} clock={clock} />
            <div className="legend" style={{ marginTop: 8 }}>
              <span><i style={{ background: USER }} />{A.name}</span><span><i style={{ background: REF }} />{B.name}</span>
              <span className="faint">body-relative · 1 grid = 1 torso length · target to the right</span>
            </div>
            <div className="faint" style={{ fontSize: 11, marginTop: 10 }}>Path metrics below are release-aligned (unchanged definitions).</div>
            <div className="metric-grid" style={{ marginTop: 12 }}>
              <PM k="Path deviation (release-aligned, time-synced)" v={cmp.path.timeRms} />
              <PM k="Shape difference (release-aligned)" v={cmp.path.shapeRms} />
              <PM k="Largest gap" v={cmp.path.maxGap} s={cmp.path.maxGapAt != null ? `at ${fmtSigned(cmp.path.maxGapAt)} ms` : undefined} />
              <div className="metric"><div className="k">Release angle Δ</div><div className="v">{fmtSigned(cmp.metrics.find((m) => m.key === 'relAngle')?.delta ?? null, 1)}<small>°</small></div></div>
            </div>
          </div>
        </div>

        <aside className="side">
          <div className="tabs" role="tablist">
            <button className={tab === 'timing' ? 'active' : ''} onClick={() => setTab('timing')}>Phase timing</button>
            <button className={tab === 'path' ? 'active' : ''} onClick={() => setTab('path')}>Metrics</button>
            <button className={tab === 'insights' ? 'active' : ''} onClick={() => setTab('insights')}>Insights</button>
          </div>
          {tab === 'timing' && (
            <div className="card">
              <div className="card-h"><h3>Phase timing</h3><span className="faint" style={{ fontSize: 11 }}>ms · rel. {anchorLabel} · Δ = you − ref</span></div>
              <div className="card-b" style={{ overflowX: 'auto' }}>
                <table className="ptable cmp-table">
                  <thead><tr><th>Phase</th><th className="r">You</th><th className="r">Ref</th><th className="r" title="Duration difference">Δ dur</th><th className="r" title="Start difference, relative to the sync point (− = you start earlier)">Δ start</th><th className="r" title="End difference, relative to the sync point (− = you finish earlier)">Δ end</th></tr></thead>
                  <tbody>
                    {LANES.map((ln) => (
                      <Fragment key={ln.key}>
                        <tr className="lane-h"><td colSpan={6}>{ln.label}</td></tr>
                        {cmpSync.phases.filter((p) => p.lane === ln.key).map((p) => (
                          <tr key={p.key} className={`${p.verdict === 'missing' ? 'missing' : ''} ${p.approx ? 'approx' : ''}`} onClick={() => p.startRelA != null && clock.seek(p.startRelA! + anchors.a - sync.syncA)} style={{ cursor: 'pointer' }}>
                            <td><span className="pname"><i className="dot" style={{ background: PHASE_META[p.key].color }} />{PHASE_META[p.key].short}<InfoButton term={p.key} />{p.approx && <span className="approx-tag">approx.</span>}</span></td>
                            <td className="r num">{p.durA != null ? Math.round(p.durA) : <span className="faint" title="not detected">n/d</span>}</td>
                            <td className="r num">{p.durB != null ? Math.round(p.durB) : <span className="faint" title="not detected">n/d</span>}</td>
                            <td className={`r num ${p.verdict === 'similar' || p.delta == null ? 'delta-zero' : p.delta > 0 ? 'delta-pos' : 'delta-neg'}`}>{p.delta != null ? fmtSigned(p.delta) : '—'}</td>
                            <td className="r num">{p.startDelta != null ? fmtSigned(p.startDelta) : '—'}</td>
                            <td className="r num">{p.endDelta != null ? fmtSigned(p.endDelta) : '—'}</td>
                          </tr>
                        ))}
                        {ln.key === 'arm' && (
                          <tr className={cmpSync.upper90.delta == null ? 'missing' : 'approx'} onClick={() => cmpSync.upper90.a != null && clock.seek(cmpSync.upper90.a! + anchors.a - sync.syncA)} style={{ cursor: 'pointer' }}>
                            <td><span className="pname"><i className="diamond" style={{ background: MOMENT_META.upper90.color }} />Upper 90<InfoButton term="upper90" /><span className="approx-tag">approx.</span></span></td>
                            <td className="r num" title="ms before release">{cmpSync.upper90.a != null ? fmtSigned(cmpSync.upper90.a) : 'n/d'}</td>
                            <td className="r num" title="ms before release">{cmpSync.upper90.b != null ? fmtSigned(cmpSync.upper90.b) : 'n/d'}</td>
                            <td className="r faint">—</td>
                            <td className="r num" title="Upper 90 time relative to release, you − ref">{cmpSync.upper90.delta != null ? fmtSigned(cmpSync.upper90.delta) : '—'}</td>
                            <td className="r faint">—</td>
                          </tr>
                        )}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
                <div className="faint" style={{ fontSize: 11.5, marginTop: 8 }}>
                  All times relative to {anchorLabel}. <span className="delta-neg">Green</span> = your phase is shorter, <span className="delta-pos">red</span> = longer; grey = within one frame or 8%. Upper 90 row: time before release (moment, no duration). n/d = not detected.
                </div>
                <h4 className="cmp-sub">Overlaps</h4>
                <table className="ptable cmp-table">
                  <thead><tr><th>Phases running together</th><th className="r">You</th><th className="r">Ref</th><th className="r">Δ</th></tr></thead>
                  <tbody>
                    {cmpSync.overlaps.map((o) => (
                      <tr key={o.label} title={o.hint} style={{ cursor: 'default' }}>
                        <td>{o.label}</td>
                        <td className="r num">{o.a != null ? Math.round(o.a) : 'n/d'}</td>
                        <td className="r num">{o.b != null ? Math.round(o.b) : 'n/d'}</td>
                        <td className="r num">{o.delta != null ? fmtSigned(o.delta) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="faint" style={{ fontSize: 11.5, marginTop: 6 }}>ms that both phases are active at the same time. Hover a row for what it means.</div>
              </div>
            </div>
          )}
          {tab === 'path' && (
            <div className="card">
              <div className="card-h"><h3>Key metrics</h3></div>
              <div className="card-b">
                <table className="ptable">
                  <thead><tr><th>Metric</th><th className="r">You</th><th className="r">Ref</th><th className="r">Δ</th></tr></thead>
                  <tbody>
                    {cmp.metrics.map((m) => (
                      <tr key={m.key} title={m.hint}>
                        <td>{m.label} <span className="faint" style={{ fontSize: 10.5 }}>{m.unit}</span></td>
                        <td className="r num">{fmtNum(m.a, m.digits)}</td><td className="r num">{fmtNum(m.b, m.digits)}</td>
                        <td className="r num">{fmtSigned(m.delta, m.digits)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {tab === 'insights' && (
            <div className="card">
              <div className="card-h"><h3>What stands out</h3></div>
              <div className="card-b">
                <ul className="insights">{cmp.insights.map((s, i) => <li key={i}><Lightbulb size={15} /><span>{s}</span></li>)}</ul>
                <div className="faint" style={{ fontSize: 11.5, marginTop: 10 }}>Generated from the measurements above — a starting point for coaching, not a diagnosis.</div>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function PM({ k, v, s }: { k: string; v: number | null; s?: string }) {
  return <div className="metric"><div className="k">{k}</div><div className="v">{fmtNum(v, 2)}<small>torso</small></div>{s && <div className="s">{s}</div>}</div>;
}
