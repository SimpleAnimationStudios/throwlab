import { Camera, Gauge, Maximize, MoveHorizontal, ShieldCheck, Sun, Smartphone, Zap } from 'lucide-react';
import { useState } from 'react';
import { LANES, MOMENT_META, PHASE_META, PHASE_ORDER } from '../analysis/types';
import { VOCAB_NOTE } from '../lib/glossary';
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
            <div className="note info" style={{ marginTop: 0 }}><Gauge size={16} /><span>{VOCAB_NOTE}</span></div>
            {LANES.map((ln) => (
              <div key={ln.key} className="col" style={{ gap: 8 }}>
                <b style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '.07em', color: 'var(--text-3)' }}>{ln.label} lane</b>
                {PHASE_ORDER.filter((k) => PHASE_META[k].lane === ln.key).map((k) => (
                  <div key={k} className="row" style={{ alignItems: 'flex-start' }}>
                    <i className="dot" style={{ background: PHASE_META[k].color, marginTop: 6 }} />
                    <div className="grow"><b>{PHASE_META[k].label}</b><div className="muted" style={{ fontSize: 13 }}>{PHASE_META[k].desc}</div></div>
                  </div>
                ))}
                {ln.key === 'arm' && (
                  <div className="row" style={{ alignItems: 'flex-start' }}>
                    <i className="diamond" style={{ background: MOMENT_META.upper90.color, marginTop: 6 }} />
                    <div className="grow"><b>Upper 90 Position</b> <span className="faint">(moment)</span><div className="muted" style={{ fontSize: 13 }}>{MOMENT_META.upper90.desc}</div></div>
                  </div>
                )}
              </div>
            ))}
            <div className="muted" style={{ fontSize: 13 }}><b style={{ color: 'var(--text)' }}>Marker lines:</b> Release (solid, the compare sync point), Front-Foot Plant (dashed), Max Layback (dotted). Tap any (i) on the timeline or open the <b>Glossary</b> (G) for cues, faults and detection limits.</div>
            <div className="muted" style={{ fontSize: 13, marginTop: 6 }}><b style={{ color: 'var(--text)' }}>Compare ball path views:</b> Release-aligned (paths meet at release), Full motion (each whole path from a shared start), Side by side (same scale), Timing (distance, speed, x(t), y(t) against time, aligned on the sync event, on the start, or true duration, with event markers and start→release durations) and Animated (both balls move in real time with the video playhead, so you see who releases first). The choice is remembered.</div>
            <div className="muted" style={{ fontSize: 13, marginTop: 6 }} data-testid="help-sequence-map"><b style={{ color: 'var(--text)' }}>Sequence Map (build your own map):</b> on a clip, the <b>Sequence Map</b> tab turns the lanes under the video into an editor. Drag blocks from the <b>Inventory</b> onto the map (or tap one to drop it at the playhead), drag a block to move it, drag its edges to resize, and drag the Release, Front-Foot Plant, Max Layback, Ball path start and Upper 90 markers. Every item also has typed start / end in seconds and frames, “Set at playhead”, frame nudges, Reset to auto and Remove; <b>Reset all to auto</b> brings back the detected timings. Everything snaps to video frames, and dragging moves the video to the same frame. Detected values are pre-filled and marked <i>Auto</i>; your edits are marked <i>Manual</i> and are what the video overlay, ball path, Compare and saved files use.</div>
            <div className="muted" style={{ fontSize: 13, marginTop: 6 }} data-testid="help-body-relative"><b style={{ color: 'var(--text)' }}>Body-relative path and background figure:</b> by default every ball path graph measures the ball from the thrower’s <b>head center</b> (between the ears and nose) and sizes it by their <b>torso length</b>, so different QBs, camera distances, step-ups and camera pans all plot at the same scale and line up on the body. The head is steady in the image, sits right where coaches cue “ball at the ear”, and stays visible from behind or side-on; the torso is the steadiest body length. You can pick the throwing-side ear, nose, shoulders or hips instead, or switch to <b>Camera (raw)</b>. A faint stick figure of each thrower (at release, hands break, path start, max layback, or following the playhead) is drawn with the exact same transform, so you see where the ball was relative to the body. Left-handers are mirrored to throw left-to-right. The release readout says, for example, “0.45 torso below and 0.10 ahead of head center”.</div>
          </div>
        )}
        {tab === 'keys' && (
          <div className="shortcuts">
            {[
              ['Play / pause', 'Space'], ['Next / previous frame', '→ / ←'], ['Jump 10 frames', 'Shift + → / ←'], ['Slower / faster', '[ / ]'],
              ['Jump to release', 'R'], ['Jump to phase start', '1 … 7'], ['Toggle skeleton (not in Compare)', 'S'], ['Toggle ball trail', 'B'], ['Toggle joint angles', 'A'], ['Video / motion only', 'V'],
              ['Ball edit mode', 'E'], ['Sequence Map tab', 'M'], ['Map: move selected block / marker 1 frame (Shift = 10)', '← / →'], ['Map: resize end · start', 'Alt + ← / → · Ctrl + Alt + ← / →'], ['Map: remove selected', 'Delete'], ['Start / end', 'Home / End'], ['Overlay mode (compare)', 'O'], ['Compare: set sync point (sync the two frames shown)', 'S'], ['Compare: nudge reference −1 / +1 frame', '[ / ]'], ['Compare: play / pause both · step both', 'Space · ← / →'], ['Glossary', 'G'], ['Help', '?'],
            ].map(([a, b]) => <div key={a}><span>{a}</span><span className="kbd">{b}</span></div>)}
          </div>
        )}
        {tab === 'about' && (
          <div className="col muted" style={{ fontSize: 13.5 }}>
            <p style={{ margin: 0 }}><b style={{ color: 'var(--text)' }}>Pose:</b> Google MediaPipe Pose Landmarker runs in your browser (WebAssembly/WebGL) and finds 33 body landmarks on every frame.</p>
            <p style={{ margin: 0 }}><b style={{ color: 'var(--text)' }}>Phases:</b> timing heuristics on hand, elbow, foot, hip and shoulder motion, drawn in three overlapping lanes (Footwork, Body, Arm). Each phase has its own start and end and a confidence; low-confidence phases are faded and marked approx., and anything that can't be found is shown as "not detected" rather than guessed.</p>
            <p style={{ margin: 0 }}><b style={{ color: 'var(--text)' }}>Ball:</b> while held, the ball is estimated from the hand. After release a motion tracker follows it; tap the ball to correct or re-seed. Dashed path = interpolated or uncertain.</p>
            <p style={{ margin: 0 }}><b style={{ color: 'var(--text)' }}>Comparison:</b> clips are aligned on the release frame; ball paths are scaled by each thrower's torso length so camera distance doesn't matter.</p>
            <p style={{ margin: 0 }}><b style={{ color: 'var(--text)' }}>Save & load JSON:</b> use <b>Save JSON</b> on a clip, or <b>Save library</b> to pick several, to download a versioned file with the landmarks, phases, ball path and metrics. <b>Load JSON</b> (or drop a .json file on the library) previews the file before importing it. Videos are never included in the file. A loaded session plays in Motion only mode until you use <b>Attach video</b> to link the original clip again.</p>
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
