import { createPortal } from 'react-dom';
import { ArrowRightLeft, Camera, Download, FlaskConical, GitCompareArrows, Pencil, Star, Trash2, Upload, Users, Video } from 'lucide-react';
import { useState } from 'react';
import { SessionKind, SessionRecord } from '../analysis/types';
import { MiniLanes } from '../components/Timeline';
import { withTiming } from '../analysis/timing';
import { Empty, Modal, Segmented, useToast } from '../components/ui';
import { fmtDate } from '../lib/format';
import { downloadBlob } from '../lib/video';
import { exportSessionJSON } from '../lib/exporters';
import { jsonFilename } from '../lib/jsonio';
import { ImportDialog, LoadJsonButton, SaveLibraryDialog, useJsonImport } from '../components/JsonIO';
import { FileJson, Save } from 'lucide-react';
import { useStore } from '../store';

export function LibraryView({ initialTab }: { initialTab?: SessionKind }) {
  const { sessions, loaded, go, loadDemo, settings, setSettings, save, remove } = useStore();
  const toast = useToast();
  const [tab, setTab] = useState<SessionKind>(initialTab ?? 'session');
  const [renaming, setRenaming] = useState<SessionRecord | null>(null);
  const [deleting, setDeleting] = useState<SessionRecord | null>(null);
  const [savingLib, setSavingLib] = useState(false);
  const [dragging, setDragging] = useState(false);
  const imp = useJsonImport();
  const isFileDrag = (e: React.DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
  const mine = sessions.filter((s) => s.kind === 'session');
  const refs = sessions.filter((s) => s.kind === 'reference');
  const list = tab === 'session' ? mine : refs;
  const hasDemo = sessions.some((s) => s.isDemo);
  const activeRef = refs.find((r) => r.id === settings.activeReferenceId);
  const analyzed = mine.filter((s) => s.analysis);
  const plants = analyzed.map((s) => withTiming(s.analysis!).events).filter((e) => e.footPlant != null).map((e) => e.release - e.footPlant!);
  const bestPlant = plants.length ? Math.min(...plants) : null;

  const tryDemo = async () => { await loadDemo(); toast('Demo data loaded — clearly marked as synthetic.'); };

  return (
    <div className="fade-in"
      onDragOver={(e) => { if (isFileDrag(e)) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target || !e.relatedTarget) setDragging(false); }}
      onDrop={(e) => { if (!isFileDrag(e)) return; e.preventDefault(); setDragging(false); const f = e.dataTransfer.files[0]; if (f) imp.open(f); }}>
      {dragging && createPortal(<div className="drop-zone" aria-hidden><div><FileJson size={26} />Drop a ThrowLab .json file to import</div></div>, document.body)}
      <section className="hero">
        <div className="card hero-main">
          <HeroArt />
          <div className="eyebrow">Quarterback mechanics lab</div>
          <h1>Every throw, measured<br />frame by frame.</h1>
          <p>Film your throw from the side. ThrowLab maps the timing of each phase, traces the ball's path, and shows exactly where you differ from the quarterbacks you study.</p>
          <div className="row wrap">
            <button className="btn primary lg" onClick={() => go({ name: 'capture', kind: 'session' })}><Camera size={18} />Record or upload a throw</button>
            <button className="btn lg" onClick={() => go({ name: 'capture', kind: 'reference' })}><Users size={18} />Add reference QB</button>
            {!hasDemo && <button className="btn ghost lg" onClick={tryDemo}><FlaskConical size={18} />Try demo data</button>}
          </div>
        </div>
        <div className="col" style={{ gap: 12 }}>
          <div className="hero-stats">
            <div className="card stat"><span className="k">Throws</span><span className="v">{mine.length}</span></div>
            <div className="card stat"><span className="k">References</span><span className="v">{refs.length}</span></div>
            <div className="card stat"><span className="k">Best plant→rel.</span><span className="v">{bestPlant != null ? Math.round(bestPlant) : '—'}<small style={{ fontSize: 12, color: 'var(--text-3)' }}>{bestPlant != null ? ' ms' : ''}</small></span></div>
          </div>
          <div className="card card-b grow" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="row"><Star size={16} color="var(--ref)" /><b>Active reference</b></div>
            {activeRef ? (
              <div className="row">
                {activeRef.thumb && <img src={activeRef.thumb} alt="" style={{ width: 88, borderRadius: 8, border: '1px solid var(--border)' }} />}
                <div className="grow">
                  <div style={{ fontWeight: 650 }}>{activeRef.name}</div>
                  <div className="faint" style={{ fontSize: 12 }}>{activeRef.athlete || 'Reference'} {activeRef.isDemo && <span className="badge demo" style={{ marginLeft: 6 }}>Demo</span>}</div>
                </div>
                <button className="btn sm" onClick={() => go({ name: 'compare' })}><GitCompareArrows size={14} />Compare</button>
              </div>
            ) : (
              <div className="muted" style={{ fontSize: 13 }}>No reference selected. Upload a clip of a quarterback you want to model, then mark it with <Star size={12} style={{ verticalAlign: -1 }} />.</div>
            )}
          </div>
        </div>
      </section>

      <div className="section-h">
        <h2 className="h2">Library</h2>
        <Segmented<SessionKind> value={tab} onChange={setTab} ariaLabel="Library type" options={[
          { value: 'session', label: <>My throws <span className="faint">{mine.length}</span></> },
          { value: 'reference', label: <>References <span className="faint">{refs.length}</span></> },
        ]} />
        <div className="sp" />
        {hasDemo && <span className="badge demo">Demo items are synthetic</span>}
        <div className="row" style={{ gap: 6 }}>
          <LoadJsonButton onFile={imp.open} />
          <button className="btn sm" disabled={!sessions.some((s) => s.analysis)} onClick={() => setSavingLib(true)} title="Save all or selected clips to a JSON file"><Save size={14} />Save library</button>
        </div>
      </div>

      {!loaded ? (
        <div className="row" style={{ padding: 40, justifyContent: 'center' }}><div className="spinner" /></div>
      ) : list.length === 0 ? (
        <div className="card">
          {tab === 'session' ? (
            <Empty icon={<Video size={26} />} title="No throws yet" actions={<>
              <button className="btn primary" onClick={() => go({ name: 'capture', kind: 'session' })}><Camera size={16} />Record a throw</button>
              <button className="btn" onClick={() => go({ name: 'capture', kind: 'session' })}><Upload size={16} />Upload video</button>
              <LoadJsonButton onFile={imp.open} className="btn" />
              {!hasDemo && <button className="btn ghost" onClick={tryDemo}><FlaskConical size={16} />Load demo data</button>}
            </>}>Record yourself throwing from the side, or upload a clip from your camera roll. Analysis runs entirely on this device.</Empty>
          ) : (
            <Empty icon={<Users size={26} />} title="No reference quarterbacks" actions={<>
              <button className="btn primary" onClick={() => go({ name: 'capture', kind: 'reference' })}><Upload size={16} />Upload reference clip</button>
              {!hasDemo && <button className="btn ghost" onClick={tryDemo}><FlaskConical size={16} />Load demo data</button>}
            </>}>Add side-on clips of quarterbacks you want to model. They're analyzed the same way as your throws so you can compare timing and ball path.</Empty>
          )}
        </div>
      ) : (
        <div className="grid-cards">
          {list.map((s) => (
            <SessionCard key={s.id} s={s} active={s.id === settings.activeReferenceId}
              onOpen={() => go(s.analysis ? { name: 'session', id: s.id } : { name: 'process', id: s.id })}
              onStar={() => { setSettings({ activeReferenceId: s.id }); toast(`${s.name} is now the active reference`); }}
              onCompare={() => go(s.kind === 'reference' ? { name: 'compare', b: s.id } : { name: 'compare', a: s.id })}
              onRename={() => setRenaming(s)}
              onMove={async () => { await save({ ...s, kind: s.kind === 'session' ? 'reference' : 'session' }); toast(s.kind === 'session' ? 'Moved to references' : 'Moved to my throws'); }}
              onExport={() => { downloadBlob(exportSessionJSON(s), jsonFilename(s.name)); toast('Saved JSON (video not included)'); }}
              onDelete={() => setDeleting(s)} />
          ))}
        </div>
      )}

      {savingLib && <SaveLibraryDialog onClose={() => setSavingLib(false)} />}
      {imp.pending && <ImportDialog file={imp.pending.file} parsed={imp.pending.parsed} onClose={imp.close} />}
      {renaming && <RenameModal s={renaming} onClose={() => setRenaming(null)} onSave={async (name, athlete) => { await save({ ...renaming, name, athlete }); setRenaming(null); }} />}
      {deleting && (
        <Modal title="Delete this clip?" onClose={() => setDeleting(null)} footer={<>
          <button className="btn ghost" onClick={() => setDeleting(null)}>Cancel</button>
          <button className="btn danger" onClick={async () => { await remove(deleting.id); setDeleting(null); toast('Deleted'); }}><Trash2 size={15} />Delete</button>
        </>}>
          <p className="muted" style={{ margin: 0 }}>“{deleting.name}” and its analysis will be removed from this device. This can't be undone.</p>
        </Modal>
      )}
    </div>
  );
}

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'throwlab';

function SessionCard({ s, active, onOpen, onStar, onCompare, onRename, onMove, onExport, onDelete }: {
  s: SessionRecord; active: boolean; onOpen: () => void; onStar: () => void; onCompare: () => void; onRename: () => void; onMove: () => void; onExport: () => void; onDelete: () => void;
}) {
  const a = withTiming(s.analysis);
  const stop = (fn: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); fn(); };
  const r0 = a && a.phases.length ? Math.min(...a.phases.map((p) => p.start)) : 0;
  const r1 = a ? Math.max(a.events.release + 120, ...a.phases.map((p) => p.end)) : 1;
  return (
    <article className="card scard fade-in" onClick={onOpen} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(); }} aria-label={s.name}>
      <div className="scard-thumb">
        {s.thumb ? <img src={s.thumb} alt="" /> : <div style={{ display: 'grid', placeItems: 'center', height: '100%', color: 'var(--text-3)' }}><Video size={28} /></div>}
        <div className="tags">
          {s.isDemo && <span className="badge demo">Demo</span>}
          {s.kind === 'reference' ? <span className="badge ref">Reference</span> : <span className="badge user">My throw</span>}
          {!a && <span className="badge mid">Needs analysis</span>}
          {a && !s.video && !s.isDemo && <span className="badge">No video</span>}
        </div>
        {s.kind === 'reference' && (
          <button className={`btn icon sm active-ref ${active ? 'on' : ''}`} onClick={stop(onStar)} title={active ? 'Active reference' : 'Set as active reference'} aria-label="Set as active reference" style={active ? { color: 'var(--ref)', borderColor: 'rgba(255,159,67,.5)', background: 'rgba(255,159,67,.15)' } : undefined}>
            <Star size={14} fill={active ? 'currentColor' : 'none'} />
          </button>
        )}
      </div>
      <div className="scard-body">
        <div className="scard-title" title={s.name}>{s.name}</div>
        <div className="faint" style={{ fontSize: 12 }}>{s.athlete ? `${s.athlete} · ` : ''}{fmtDate(s.createdAt)}{a ? ` · ${a.fps} fps` : ''}</div>
        {a && (
          <>
            <div title="Phase timing — Footwork, Body, Arm lanes; white line = Release"><MiniLanes phases={a.phases} moments={a.moments ?? []} events={a.events} range={[r0, r1]} /></div>
            <div className="row" style={{ fontSize: 12, gap: 14 }}>
              <span className="muted">Plant→rel <b className="num" style={{ color: 'var(--text)' }}>{a.events.footPlant != null ? Math.round(a.events.release - a.events.footPlant) : '—'}</b> ms</span>
              <span className="muted">Break→rel <b className="num" style={{ color: 'var(--text)' }}>{Math.round(a.events.release - (a.events.handsBreak ?? a.events.motionStart))}</b> ms</span>
            </div>
          </>
        )}
        <div className="row" style={{ gap: 4, marginTop: 2 }}>
          {a && <button className="btn sm" onClick={stop(onCompare)}><GitCompareArrows size={13} />Compare</button>}
          <div className="sp" />
          <button className="btn ghost icon sm" onClick={stop(onRename)} title="Rename" aria-label="Rename"><Pencil size={14} /></button>
          <button className="btn ghost icon sm" onClick={stop(onMove)} title={s.kind === 'session' ? 'Move to references' : 'Move to my throws'} aria-label="Move"><ArrowRightLeft size={14} /></button>
          {a && <button className="btn ghost icon sm" onClick={stop(onExport)} title="Save JSON" aria-label="Save JSON"><Download size={14} /></button>}
          <button className="btn ghost icon sm danger" onClick={stop(onDelete)} title="Delete" aria-label="Delete"><Trash2 size={14} /></button>
        </div>
      </div>
    </article>
  );
}

function RenameModal({ s, onClose, onSave }: { s: SessionRecord; onClose: () => void; onSave: (name: string, athlete: string) => void }) {
  const [name, setName] = useState(s.name);
  const [athlete, setAthlete] = useState(s.athlete ?? '');
  return (
    <Modal title="Edit details" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!name.trim()} onClick={() => onSave(name.trim(), athlete.trim())}>Save</button></>}>
      <div className="field"><label className="label">Name</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus /></div>
      <div className="field"><label className="label">Athlete</label><input className="input" value={athlete} onChange={(e) => setAthlete(e.target.value)} placeholder="e.g. your name or the reference QB" /></div>
    </Modal>
  );
}

function HeroArt() {
  return (
    <svg className="hero-art" viewBox="0 0 400 300" aria-hidden>
      <defs>
        <linearGradient id="ha" x1="0" x2="1"><stop offset="0" stopColor="#3de0ff" stopOpacity="0" /><stop offset="1" stopColor="#3de0ff" /></linearGradient>
      </defs>
      {[0, 1, 2, 3, 4, 5].map((i) => <line key={i} x1={40 + i * 60} x2={40 + i * 60} y1="20" y2="290" stroke="rgba(255,255,255,0.05)" />)}
      <path d="M60 240 C 120 120, 200 40, 300 70 S 380 140, 395 160" fill="none" stroke="url(#ha)" strokeWidth="3" strokeDasharray="3 8" strokeLinecap="round" />
      <path d="M60 250 C 130 140, 210 70, 310 95" fill="none" stroke="#ff9f43" strokeOpacity="0.55" strokeWidth="2" strokeDasharray="2 7" strokeLinecap="round" />
      <ellipse cx="300" cy="70" rx="14" ry="9" transform="rotate(-20 300 70)" fill="#c8ff3d" />
    </svg>
  );
}
