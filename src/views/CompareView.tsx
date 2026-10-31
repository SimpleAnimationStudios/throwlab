import { ArrowLeftRight, Columns2, Download, GitCompareArrows, ImageDown, Layers, Lightbulb, Plus, Sparkles, Star } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { compareAnalyses } from '../analysis/compare';
import { LANES, MOMENT_META, PHASE_META, SessionRecord } from '../analysis/types';
import { InfoButton } from '../components/Glossary';
import { OverlayToggles } from '../components/OverlayToggles';
import { PathPlot } from '../components/PathPlot';
import { Stage, StageHandle } from '../components/Stage';
import { Timeline } from '../components/Timeline';
import { Transport } from '../components/Transport';
import { ConfBadge, Empty, Segmented, useToast } from '../components/ui';
import { exportComparisonJSON, renderComparisonPNG } from '../lib/exporters';
import { fmtNum, fmtSigned } from '../lib/format';
import { useClock, useTransportKeys } from '../lib/useClock';
import { downloadBlob } from '../lib/video';
import { useStore } from '../store';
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
  return <CompareInner key={`${A.id}|${B.id}`} A={A} B={B} all={analyzed} />;
}

function CompareInner({ A, B, all }: { A: SessionRecord; B: SessionRecord; all: SessionRecord[] }) {
  const { go, settings, setSettings } = useStore();
  const toast = useToast();
  const a = A.analysis!, b = B.analysis!;
  const cmp = useMemo(() => compareAnalyses(a, b, B.athlete || B.name), [a, b]);
  const relA = a.events.release, relB = b.events.release;
  const lo = Math.max(-relA, -relB), hi = Math.min(a.durationMs - 1000 / a.fps - relA, b.durationMs - 1000 / b.fps - relB);
  const frameMs = Math.min(1000 / a.fps, 1000 / b.fps);
  const clock = useClock([lo, Math.max(lo + frameMs, hi)], frameMs, 0);
  const [mode, setMode] = useState<'side' | 'overlay'>('side');
  const [tab, setTab] = useState<'timing' | 'path' | 'insights'>('timing');
  const [busy, setBusy] = useState(false);
  const sa = useRef<StageHandle>(null), sb = useRef<StageHandle>(null);
  const overlays = settings.overlays;
  const motionOnly = !settings.showVideo;
  const setOv = (k: 'skeleton' | 'ball' | 'angles') => setSettings({ overlays: { ...overlays, [k]: !overlays[k] } });
  const toggleVideo = () => setSettings({ showVideo: !settings.showVideo });
  useTransportKeys(clock, {
    r: () => clock.seek(0), o: () => setMode((m) => (m === 'side' ? 'overlay' : 'side')),
    s: () => setOv('skeleton'), b: () => setOv('ball'), a: () => setOv('angles'), v: toggleVideo, V: toggleVideo,
  });

  const anyDemo = A.isDemo || B.isDemo;
  const opt = (s: SessionRecord) => <option key={s.id} value={s.id}>{s.kind === 'reference' ? '★ ' : ''}{s.name}</option>;
  const tauFmt = (t: number) => `${t > 0 ? '+' : ''}${Math.round(t)}ms`;
  const isActive = settings.activeReferenceId === B.id;

  const exportPNG = async () => {
    setBusy(true);
    try {
      const blob = await renderComparisonPNG({ a: A, b: B, cmp, tr: clock.time, videoA: sa.current?.getVideo() ?? null, videoB: sb.current?.getVideo() ?? null });
      downloadBlob(blob, `${slug(A.name)}-vs-${slug(B.name)}.png`);
    } catch (e: any) { toast(`Export failed: ${e?.message ?? e}`, 'err'); }
    setBusy(false);
  };

  return (
    <div className="fade-in">
      <div className="page-head">
        <div className="grow">
          <div className="eyebrow">Compare · aligned on release</div>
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

      <div className="row wrap" style={{ margin: '14px 0 10px' }}>
        <Segmented value={mode} onChange={setMode} ariaLabel="View mode" options={[{ value: 'side', label: <><Columns2 size={14} />Side by side</> }, { value: 'overlay', label: <><Layers size={14} />Overlay</> }]} />
        <span className="faint" style={{ fontSize: 12 }}>{mode === 'overlay'
          ? (motionOnly ? 'Motion only: your skeleton (white, cyan arm) and ball (cyan) vs the reference ghost (dashed orange), scaled to your torso and anchored at the hips at release.' : 'Reference skeleton & ball path drawn over your video, scaled to your torso and anchored at the hips at release.')
          : 'Both clips play on one clock, synced so release happens at the same instant.'}{motionOnly && mode === 'side' ? ' Motion only: videos hidden.' : ''}</span>
      </div>

      {mode === 'side' ? (
        <div className="cmp-stages">
          <Stage ref={sa} analysis={a} video={A.video} isDemo={A.isDemo} time={clock.time + relA} playing={clock.playing} rate={clock.rate} overlays={overlays} motionOnly={motionOnly} accent={USER} trailColor={USER} maxHeight="52vh"
            label={<span className="badge user">{A.name}</span>} />
          <Stage ref={sb} analysis={b} video={B.video} isDemo={B.isDemo} time={clock.time + relB} playing={clock.playing} rate={clock.rate} overlays={overlays} motionOnly={motionOnly} accent={REF} trailColor={REF} maxHeight="52vh"
            label={<span className="badge ref">{B.name}</span>} />
        </div>
      ) : (
        <Stage ref={sa} analysis={a} video={A.video} isDemo={A.isDemo} time={clock.time + relA} playing={clock.playing} rate={clock.rate} overlays={overlays} motionOnly={motionOnly} accent={USER} trailColor={USER}
          ghost={{ analysis: b, color: REF }} maxHeight="64vh" label={<span className="row" style={{ gap: 6 }}><span className="badge user">{A.name}</span><span className="badge ref">ghost: {B.name}</span></span>} />
      )}

      <Transport clock={clock} onRelease={() => clock.seek(0)}
        timeLabel={<>τ <b>{fmtSigned(clock.time, 0)}</b> ms from release</>}
        right={<div className="toggles hide-mobile"><OverlayToggles overlays={overlays} showVideo={settings.showVideo} onToggle={setOv} onToggleVideo={toggleVideo} /></div>} />
      <div className="timeline-card">
        <Timeline range={clock.range} time={clock.time} onSeek={clock.seek} axisFormat={tauFmt}
          tracks={[
            { phases: a.phases, moments: a.moments, events: a.events, shift: -relA, label: A.athlete || A.name },
            { phases: b.phases, moments: b.moments, events: b.events, shift: -relB, label: B.athlete || B.name },
          ]} />
      </div>
      <div className="toggles hide-desktop cmp-mobile-toggles" style={{ marginTop: 10 }}>
        <OverlayToggles overlays={overlays} showVideo={settings.showVideo} onToggle={setOv} onToggleVideo={toggleVideo} keys={false} />
      </div>

      <div className="cmp-layout">
        <div className="card">
          <div className="card-h"><h3>Ball path · release-aligned</h3><span className="row" style={{ gap: 6 }}><ConfBadge c={a.ballMetrics.flightConfidence} prefix="You " /><ConfBadge c={b.ballMetrics.flightConfidence} prefix="Ref " /></span></div>
          <div className="card-b">
            <PathPlot id="cmp" paths={[{ points: cmp.pathB, color: REF, label: B.name }, { points: cmp.pathA, color: USER, label: A.name }]} tr={clock.time} height={300} />
            <div className="legend" style={{ marginTop: 8 }}>
              <span><i style={{ background: USER }} />{A.name}</span><span><i style={{ background: REF }} />{B.name}</span>
              <span className="faint">body-relative · 1 grid = 1 torso length · target to the right</span>
            </div>
            <div className="metric-grid" style={{ marginTop: 12 }}>
              <PM k="Path deviation (time-synced)" v={cmp.path.timeRms} />
              <PM k="Shape difference" v={cmp.path.shapeRms} />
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
              <div className="card-h"><h3>Phase timing</h3><span className="faint" style={{ fontSize: 11 }}>ms · Δ = you − ref</span></div>
              <div className="card-b" style={{ overflowX: 'auto' }}>
                <table className="ptable cmp-table">
                  <thead><tr><th>Phase</th><th className="r">You</th><th className="r">Ref</th><th className="r" title="Duration difference">Δ dur</th><th className="r" title="Start difference, relative to release (− = you start earlier)">Δ start</th><th className="r" title="End difference, relative to release (− = you finish earlier)">Δ end</th></tr></thead>
                  <tbody>
                    {LANES.map((ln) => (
                      <Fragment key={ln.key}>
                        <tr className="lane-h"><td colSpan={6}>{ln.label}</td></tr>
                        {cmp.phases.filter((p) => p.lane === ln.key).map((p) => (
                          <tr key={p.key} className={`${p.verdict === 'missing' ? 'missing' : ''} ${p.approx ? 'approx' : ''}`} onClick={() => p.startRelA != null && clock.seek(p.startRelA)} style={{ cursor: 'pointer' }}>
                            <td><span className="pname"><i className="dot" style={{ background: PHASE_META[p.key].color }} />{PHASE_META[p.key].short}<InfoButton term={p.key} />{p.approx && <span className="approx-tag">approx.</span>}</span></td>
                            <td className="r num">{p.durA != null ? Math.round(p.durA) : <span className="faint" title="not detected">n/d</span>}</td>
                            <td className="r num">{p.durB != null ? Math.round(p.durB) : <span className="faint" title="not detected">n/d</span>}</td>
                            <td className={`r num ${p.verdict === 'similar' || p.delta == null ? 'delta-zero' : p.delta > 0 ? 'delta-pos' : 'delta-neg'}`}>{p.delta != null ? fmtSigned(p.delta) : '—'}</td>
                            <td className="r num">{p.startDelta != null ? fmtSigned(p.startDelta) : '—'}</td>
                            <td className="r num">{p.endDelta != null ? fmtSigned(p.endDelta) : '—'}</td>
                          </tr>
                        ))}
                        {ln.key === 'arm' && (
                          <tr className={cmp.upper90.delta == null ? 'missing' : 'approx'} onClick={() => cmp.upper90.a != null && clock.seek(cmp.upper90.a)} style={{ cursor: 'pointer' }}>
                            <td><span className="pname"><i className="diamond" style={{ background: MOMENT_META.upper90.color }} />Upper 90<InfoButton term="upper90" /><span className="approx-tag">approx.</span></span></td>
                            <td className="r num" title="ms before release">{cmp.upper90.a != null ? fmtSigned(cmp.upper90.a) : 'n/d'}</td>
                            <td className="r num" title="ms before release">{cmp.upper90.b != null ? fmtSigned(cmp.upper90.b) : 'n/d'}</td>
                            <td className="r faint">—</td>
                            <td className="r num" title="Upper 90 time relative to release, you − ref">{cmp.upper90.delta != null ? fmtSigned(cmp.upper90.delta) : '—'}</td>
                            <td className="r faint">—</td>
                          </tr>
                        )}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
                <div className="faint" style={{ fontSize: 11.5, marginTop: 8 }}>
                  All times relative to Release. <span className="delta-neg">Green</span> = your phase is shorter, <span className="delta-pos">red</span> = longer; grey = within one frame or 8%. Upper 90 row: time before release (moment, no duration). n/d = not detected.
                </div>
                <h4 className="cmp-sub">Overlaps</h4>
                <table className="ptable cmp-table">
                  <thead><tr><th>Phases running together</th><th className="r">You</th><th className="r">Ref</th><th className="r">Δ</th></tr></thead>
                  <tbody>
                    {cmp.overlaps.map((o) => (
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
