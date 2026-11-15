import { Camera, CameraOff, Circle, FileVideo, RefreshCcw, Video, Square, SwitchCamera, Upload, User, Users, Wand2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { SessionKind } from '../analysis/types';
import { Segmented, useToast } from '../components/ui';
import { newId } from '../lib/db';
import { useStore } from '../store';

type Mode = 'record' | 'upload';
const MAX_REC_S = 15;

function pickMime(): string | undefined {
  const c = ['video/mp4;codecs=avc1', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'];
  if (typeof MediaRecorder === 'undefined') return undefined;
  return c.find((m) => MediaRecorder.isTypeSupported(m));
}

export function CaptureView({ initialKind }: { initialKind?: SessionKind }) {
  const { save, go, settings, setSettings, setHelpOpen } = useStore();
  const toast = useToast();
  const [kind, setKind] = useState<SessionKind>(initialKind ?? 'session');
  const [mode, setMode] = useState<Mode>(initialKind === 'reference' ? 'upload' : 'record');
  const [name, setName] = useState('');
  const [athlete, setAthlete] = useState('');
  const [fps, setFps] = useState<'auto' | number>('auto');
  const [hand, setHand] = useState<'auto' | 'right' | 'left'>('auto');
  const [clip, setClip] = useState<{ blob: Blob; name: string; url: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { setKind(initialKind ?? 'session'); if (initialKind === 'reference') setMode('upload'); }, [initialKind]);
  useEffect(() => () => { if (clip) URL.revokeObjectURL(clip.url); }, [clip]);

  const setFile = (f: File) => {
    if (!f.type.startsWith('video/') && !/\.(mp4|mov|webm|m4v|mkv)$/i.test(f.name)) { toast('Please choose a video file', 'err'); return; }
    if (f.size > 500 * 1024 * 1024) { toast('That file is over 500 MB — trim it to the throw first', 'err'); return; }
    setClip({ blob: f, name: f.name, url: URL.createObjectURL(f) });
    if (!name) setName(f.name.replace(/\.[^.]+$/, '').slice(0, 60));
  };

  const analyze = async () => {
    if (!clip) return;
    setBusy(true);
    const id = newId();
    const defaultName = kind === 'reference' ? `${athlete || 'Reference QB'} — ${new Date().toLocaleDateString()}` : `Throw — ${new Date().toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`;
    await save({
      id, kind, name: name.trim() || defaultName, athlete: athlete.trim() || undefined, createdAt: Date.now(),
      video: clip.blob, videoType: clip.blob.type, opts: { fps, model: settings.model, hand },
    });
    go({ name: 'process', id });
  };

  return (
    <div className="fade-in">
      <div className="section-h" style={{ marginBottom: 18 }}>
        <div>
          <div className="eyebrow">New clip</div>
          <h1 className="h1">{kind === 'reference' ? 'Add a reference quarterback' : 'Capture your throw'}</h1>
        </div>
        <div className="sp" />
        <Segmented<Mode> value={mode} onChange={(m) => { setMode(m); setClip(null); }} ariaLabel="Capture mode" options={[
          { value: 'record', label: <><Camera size={14} />Record</> }, { value: 'upload', label: <><Upload size={14} />Upload</> },
        ]} />
      </div>
      <div className="capture">
        <div>
          {mode === 'record' ? (
            <Recorder onFile={setFile} onClip={(blob) => { const ext = blob.type.includes('mp4') ? 'mp4' : 'webm'; setClip({ blob, name: `recording.${ext}`, url: URL.createObjectURL(blob) }); }} clipUrl={clip?.url ?? null} onRetake={() => setClip(null)} />
          ) : clip ? (
            <div className="col">
              <div className="cam"><video src={clip.url} controls playsInline muted /></div>
              <div className="row"><FileVideo size={16} className="faint" /><span className="muted grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{clip.name} · {(clip.blob.size / 1e6).toFixed(1)} MB</span><button className="btn sm" onClick={() => setClip(null)}><RefreshCcw size={14} />Choose another</button></div>
            </div>
          ) : (
            <DropZone onFile={setFile} />
          )}
        </div>
        <aside className="card card-b">
          <div className="field">
            <label className="label">This clip is</label>
            <div className="kindpick">
              <button className={kind === 'session' ? 'active' : ''} onClick={() => setKind('session')}><b><User size={14} style={{ verticalAlign: -2 }} /> My throw</b><span>Analyze and track progress</span></button>
              <button className={kind === 'reference' ? 'active' : ''} onClick={() => setKind('reference')}><b><Users size={14} style={{ verticalAlign: -2 }} /> Reference QB</b><span>A quarterback to compare against</span></button>
            </div>
          </div>
          <div className="field"><label className="label" htmlFor="nm">Name</label><input id="nm" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === 'reference' ? 'e.g. Quick game – 3-step' : 'e.g. Tuesday warm-up #3'} /></div>
          <div className="field"><label className="label" htmlFor="ath">{kind === 'reference' ? 'Quarterback' : 'Athlete (optional)'}</label><input id="ath" className="input" value={athlete} onChange={(e) => setAthlete(e.target.value)} placeholder={kind === 'reference' ? 'Name of the reference QB' : 'Your name'} /></div>
          <div className="divider" />
          <div className="row" style={{ gap: 10 }}>
            <div className="field grow"><label className="label">Pose model</label>
              <select className="select" value={settings.model} onChange={(e) => setSettings({ model: e.target.value as 'lite' | 'full' })}>
                <option value="full">Full — most accurate</option><option value="lite">Lite — fastest</option>
              </select></div>
            <div className="field" style={{ width: 120 }}><label className="label">Analysis fps</label>
              <select className="select" value={String(fps)} onChange={(e) => setFps(e.target.value === 'auto' ? 'auto' : Number(e.target.value))}>
                <option value="auto">Auto</option><option value="30">30</option><option value="60">60</option><option value="120">120</option>
              </select></div>
          </div>
          <div className="field"><label className="label">Throwing hand</label>
            <Segmented value={hand} onChange={setHand} options={[{ value: 'auto', label: 'Auto-detect' }, { value: 'right', label: 'Right' }, { value: 'left', label: 'Left' }]} />
          </div>
          <button className="btn primary lg" style={{ width: '100%' }} disabled={!clip || busy} onClick={analyze}>
            {busy ? <div className="spinner" /> : <Wand2 size={18} />}Analyze clip
          </button>
          <p className="faint" style={{ fontSize: 12, margin: '10px 0 0' }}>Processed on this device — the video is never uploaded. Short clips (2–6 s) analyze fastest.</p>
          <button className="btn ghost sm" style={{ marginTop: 6 }} onClick={() => setHelpOpen(true)}>Filming tips</button>
        </aside>
      </div>
    </div>
  );
}

function DropZone({ onFile }: { onFile: (f: File) => void }) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className={`drop card ${over ? 'over' : ''}`} style={{ aspectRatio: '16/9', display: 'grid', placeItems: 'center' }}
      onClick={() => input.current?.click()}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) onFile(f); }}>
      <div className="col" style={{ alignItems: 'center' }}>
        <div className="empty" style={{ padding: 0 }}><div className="ico"><Upload size={24} /></div></div>
        <h3 className="h2">Drop a video here</h3>
        <p className="muted" style={{ margin: 0 }}>or tap to choose from your files or camera roll · MP4, MOV, WebM</p>
        <span className="faint" style={{ fontSize: 12 }}>Side-on view · full body visible · steady camera</span>
      </div>
      <input ref={input} type="file" accept="video/*" hidden data-testid="file-input" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.currentTarget.value = ''; }} />
    </div>
  );
}

function Recorder({ onClip, onFile, clipUrl, onRetake }: { onClip: (b: Blob) => void; onFile: (f: File) => void; clipUrl: string | null; onRetake: () => void }) {
  const vRef = useRef<HTMLVideoElement>(null);
  const camApp = useRef<HTMLInputElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [err, setErr] = useState<string | null>(null);
  const [count, setCount] = useState<number | null>(null);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [delay, setDelay] = useState(3);
  const recRef = useRef<MediaRecorder | null>(null);
  const info = stream?.getVideoTracks()[0]?.getSettings();

  const start = async (f = facing) => {
    setErr(null);
    stream?.getTracks().forEach((t) => t.stop());
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: f, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 60 } } });
      setStream(s);
    } catch (e: any) {
      setErr(e?.name === 'NotAllowedError' ? 'Camera permission was denied. Allow camera access in your browser settings, or upload a video instead.' : `Camera unavailable: ${e?.message ?? e}. You can upload a video instead.`);
    }
  };
  useEffect(() => { if (vRef.current && stream) { vRef.current.srcObject = stream; vRef.current.play().catch(() => {}); } }, [stream, clipUrl]);
  useEffect(() => () => { stream?.getTracks().forEach((t) => t.stop()); }, [stream]);

  useEffect(() => {
    if (!recording) return;
    const t0 = performance.now();
    const id = setInterval(() => {
      const s = (performance.now() - t0) / 1000;
      setElapsed(s);
      if (s >= MAX_REC_S) stop();
    }, 100);
    return () => clearInterval(id);
  }, [recording]);

  const beginRecording = () => {
    if (!stream) return;
    const mime = pickMime();
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 10_000_000 });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => { const b = new Blob(chunks, { type: rec.mimeType || mime || 'video/webm' }); onClip(b); setRecording(false); };
    rec.start(250);
    recRef.current = rec;
    setElapsed(0);
    setRecording(true);
  };
  const record = () => {
    if (delay === 0) { beginRecording(); return; }
    let n = delay;
    setCount(n);
    const id = setInterval(() => {
      n -= 1;
      if (n <= 0) { clearInterval(id); setCount(null); beginRecording(); } else setCount(n);
    }, 1000);
  };
  const stop = () => { recRef.current?.state === 'recording' && recRef.current.stop(); };

  if (clipUrl) {
    return (
      <div className="col">
        <div className="cam"><video src={clipUrl} controls playsInline muted autoPlay loop /></div>
        <div className="row"><span className="badge ok">Recorded</span><span className="muted">Review the clip, then analyze it — or retake.</span><div className="sp" /><button className="btn sm" onClick={onRetake}><RefreshCcw size={14} />Retake</button></div>
      </div>
    );
  }

  return (
    <div className="col">
      <div className="cam">
        {stream ? <video ref={vRef} playsInline muted /> : (
          <div className="cam-empty" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
            <div className="col" style={{ alignItems: 'center', textAlign: 'center', padding: 20 }}>
              <div className="empty" style={{ padding: 0 }}><div className="ico">{err ? <CameraOff size={24} /> : <Camera size={24} />}</div></div>
              <h3 className="h2">{err ? 'Camera unavailable' : 'Record with your camera'}</h3>
              <p className="muted" style={{ margin: 0, maxWidth: 420 }}>{err ?? 'Set the phone on a tripod side-on to your throwing direction, with your whole body in frame.'}</p>
              <div className="row wrap" style={{ justifyContent: 'center', marginTop: 8 }}>
                <button className="btn primary" onClick={() => start()}><Camera size={16} />{err ? 'Try again' : 'Start camera'}</button>
                <button className="btn" data-testid="camera-app" onClick={() => camApp.current?.click()} title="Opens the phone's own camera (60 fps / slo-mo); the clip comes straight back here"><Video size={16} />Camera app</button>
              </div>
              <span className="faint" style={{ fontSize: 12 }}>“Camera app” uses your phone’s own camera, which can record 60 fps or slo-mo.</span>
              <input ref={camApp} type="file" accept="video/*" capture="environment" hidden data-testid="camera-input" aria-label="Record with the phone camera app"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.currentTarget.value = ''; }} />
            </div>
          </div>
        )}
        {stream && <FramingGuide />}
        {count != null && <div className="countdown" key={count}>{count}</div>}
        {recording && <div className="stage-hud"><span className="hud-chip"><span className="rec-dot" />REC {elapsed.toFixed(1)}s / {MAX_REC_S}s</span></div>}
        {stream && info && <div className="stage-hud right"><span className="hud-chip mono">{info.width}×{info.height} · {Math.round(info.frameRate ?? 0)} fps</span></div>}
      </div>
      {stream && (
        <div className="row wrap">
          {!recording ? (
            <button className="btn primary lg" onClick={record} disabled={count != null}><Circle size={16} fill="currentColor" color="var(--danger)" />Record</button>
          ) : (
            <button className="btn lg" onClick={stop}><Square size={16} fill="currentColor" />Stop</button>
          )}
          <button className="btn" onClick={() => { const f = facing === 'environment' ? 'user' : 'environment'; setFacing(f); start(f); }} disabled={recording}><SwitchCamera size={16} />Flip</button>
          <div className="sp" />
          <span className="faint" style={{ fontSize: 12 }}>Countdown</span>
          <Segmented value={String(delay)} onChange={(v) => setDelay(Number(v))} options={[{ value: '0', label: 'Off' }, { value: '3', label: '3s' }, { value: '5', label: '5s' }]} />
        </div>
      )}
      {stream && info && (info.frameRate ?? 60) < 50 && <div className="note"><span>Your camera is delivering ~{Math.round(info.frameRate ?? 0)} fps. For sharper release timing, record in your phone's camera app at 60 fps or slo-mo and upload the clip.</span></div>}
    </div>
  );
}

function FramingGuide() {
  return (
    <svg className="guide" viewBox="0 0 160 90" preserveAspectRatio="none">
      <rect x="45" y="8" width="70" height="76" rx="3" fill="none" stroke="rgba(200,255,61,0.55)" strokeWidth="0.4" strokeDasharray="2 1.5" />
      <line x1="10" x2="150" y1="84" y2="84" stroke="rgba(255,255,255,0.3)" strokeWidth="0.3" />
      <text x="80" y="6" textAnchor="middle" fill="rgba(233,238,245,0.75)" fontSize="3.2" fontFamily="Inter Variable, sans-serif">Side-on · head to feet inside the box · leave room toward the target</text>
    </svg>
  );
}
