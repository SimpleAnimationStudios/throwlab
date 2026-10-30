import { Camera, Gauge, Maximize, MoveHorizontal, ShieldCheck, Sun, Smartphone, Zap } from 'lucide-react';
import { useState } from 'react';
import { PHASE_META, PHASE_ORDER } from '../analysis/types';
import { Modal, Segmented, Logo } from './ui';

type Tab = 'film' | 'phases' | 'keys' | 'about';

export function HelpPanel({ onClose, welcome }: { onClose: () => void; welcome?: boolean }) {
  const [tab, setTab] = useState<Tab>('film');
  return (
    <Modal wide title={welcome ? 'Welcome to ThrowLab' : 'Help & filming guide'} icon={<div className="brand-mark"><Logo /></div>} onClose={onClose}
      footer={<button className="btn primary" onClick={onClose}>{welcome ? 'Get started' : 'Done'}</button>}>
      {welcome && <p className="muted" style={{ marginTop: 0 }}>Film a throw, and ThrowLab maps every phase of your motion, tracks the ball, and compares you against any quarterback clip you choose. Everything runs on your device — videos never leave it.</p>}
      <Segmented<Tab> value={tab} onChange={setTab} ariaLabel="Help sections" options={[
        { value: 'film', label: 'Filming tips' }, { value: 'phases', label: 'Phases' }, { value: 'keys', label: 'Shortcuts' }, { value: 'about', label: 'How it works' },
      ]} />
      <div style={{ marginTop: 16 }}>
        {tab === 'film' && (
          <div className="tips">
            <Tip icon={<MoveHorizontal size={18} />} title="Film side-on">Camera perpendicular to the throwing direction, at roughly hip height. The target should be to the left or right of the frame.</Tip>
            <Tip icon={<Maximize size={18} />} title="Whole body in frame">Head to feet visible for the entire throw, including the stride and follow-through. Leave room in the throwing direction for the ball.</Tip>
            <Tip icon={<Smartphone size={18} />} title="Steady camera">Use a tripod or lean the phone on something. Don't pan or zoom — tracking assumes a static camera.</Tip>
            <Tip icon={<Zap size={18} />} title="60 fps or more">Use 60 fps (or slo-mo 120/240) if your phone supports it. At 30 fps the release happens between frames.</Tip>
            <Tip icon={<Sun size={18} />} title="Good light, plain background">Bright, even light reduces motion blur. A background that contrasts with the ball helps ball tracking.</Tip>
            <Tip icon={<Camera size={18} />} title="One thrower, short clip">Only the QB in frame. Trim to 2–6 seconds around the throw for fast analysis.</Tip>
          </div>
        )}
        {tab === 'phases' && (
          <div className="col">
            {PHASE_ORDER.map((k) => (
              <div key={k} className="row" style={{ alignItems: 'flex-start' }}>
                <i className="dot" style={{ background: PHASE_META[k].color, marginTop: 6 }} />
                <div><b>{PHASE_META[k].label}</b><div className="muted" style={{ fontSize: 13 }}>{PHASE_META[k].desc}</div></div>
              </div>
            ))}
            <div className="note info" style={{ marginTop: 6 }}><Gauge size={16} /><span>Phases are found from events: <b>release</b> = peak hand speed, <b>foot plant</b> = lead foot comes to rest after the stride, <b>max layback</b> = hand furthest back before acceleration.</span></div>
          </div>
        )}
        {tab === 'keys' && (
          <div className="shortcuts">
            {[
              ['Play / pause', 'Space'], ['Next / previous frame', '→ / ←'], ['Jump 10 frames', 'Shift + → / ←'], ['Slower / faster', '[ / ]'],
              ['Jump to release', 'R'], ['Jump to phase 1–7', '1 … 7'], ['Toggle skeleton', 'S'], ['Toggle ball trail', 'B'],
              ['Ball edit mode', 'E'], ['Start / end', 'Home / End'], ['Overlay mode (compare)', 'O'], ['Help', '?'],
            ].map(([a, b]) => <div key={a}><span>{a}</span><span className="kbd">{b}</span></div>)}
          </div>
        )}
        {tab === 'about' && (
          <div className="col muted" style={{ fontSize: 13.5 }}>
            <p style={{ margin: 0 }}><b style={{ color: 'var(--text)' }}>Pose:</b> Google MediaPipe Pose Landmarker runs in your browser (WebAssembly/WebGL) and finds 33 body landmarks on every frame.</p>
            <p style={{ margin: 0 }}><b style={{ color: 'var(--text)' }}>Phases:</b> timing heuristics on hand, foot and trunk motion. Confidence badges show how clear each event was.</p>
            <p style={{ margin: 0 }}><b style={{ color: 'var(--text)' }}>Ball:</b> while held, the ball is estimated from the hand. After release a motion tracker follows it; tap the ball to correct or re-seed. Dashed path = interpolated or uncertain.</p>
            <p style={{ margin: 0 }}><b style={{ color: 'var(--text)' }}>Comparison:</b> clips are aligned on the release frame; ball paths are scaled by each thrower's torso length so camera distance doesn't matter.</p>
            <div className="note info"><ShieldCheck size={16} /><span>Private by design: videos and results are stored only in this browser (IndexedDB). Nothing is uploaded.</span></div>
          </div>
        )}
      </div>
    </Modal>
  );
}

function Tip({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return <div className="tip"><div className="ti">{icon}</div><div><b>{title}</b><span>{children}</span></div></div>;
}
