import { ChevronFirst, ChevronLeft, ChevronRight, Pause, Play, Repeat, Target } from 'lucide-react';
import { ReactNode } from 'react';
import { Clock } from '../lib/useClock';

export const RATES = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2];

export function Transport({ clock, timeLabel, onRelease, right }: { clock: Clock; timeLabel: ReactNode; onRelease?: () => void; right?: ReactNode }) {
  return (
    <div className="transport">
      <button className="btn icon sm ghost" onClick={() => clock.seek(clock.range[0])} title="Go to start (Home)" aria-label="Go to start"><ChevronFirst size={16} /></button>
      <button className="btn icon sm" onClick={() => clock.step(-1)} title="Previous frame (←)" aria-label="Previous frame"><ChevronLeft size={16} /></button>
      <button className="btn icon primary" onClick={clock.toggle} title="Play / pause (Space)" aria-label={clock.playing ? 'Pause' : 'Play'} style={{ width: 42, height: 38 }}>
        {clock.playing ? <Pause size={18} /> : <Play size={18} />}
      </button>
      <button className="btn icon sm" onClick={() => clock.step(1)} title="Next frame (→)" aria-label="Next frame"><ChevronRight size={16} /></button>
      {onRelease && <button className="btn sm" onClick={onRelease} title="Jump to release (R)"><Target size={14} />Release</button>}
      <div className="time">{timeLabel}</div>
      <div className="sp" />
      {right}
      <button className={`btn icon sm ${clock.loop ? 'on' : 'ghost'}`} onClick={() => clock.setLoop(!clock.loop)} title="Loop" aria-label="Toggle loop"><Repeat size={14} /></button>
      <select className="rate" value={clock.rate} onChange={(e) => clock.setRate(Number(e.target.value))} title="Playback speed ([ / ])" aria-label="Playback speed">
        {RATES.map((r) => <option key={r} value={r}>{r}×</option>)}
      </select>
    </div>
  );
}
