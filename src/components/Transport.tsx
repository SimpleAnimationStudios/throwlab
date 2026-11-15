import { ChevronFirst, ChevronLeft, ChevronRight, Pause, Play, Repeat, Target } from 'lucide-react';
import { ReactNode } from 'react';
import { Clock } from '../lib/useClock';

export const RATES = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2];

export function Transport({ clock, timeLabel, onRelease, right, compact }: { clock: Clock; timeLabel: ReactNode; onRelease?: () => void; right?: ReactNode; compact?: boolean }) {
  if (compact) {
    // Phone dock: one thumb-reachable row of 44 px controls, time read-out above it.
    return (
      <div className="transport compact" data-testid="dock-transport">
        <div className="time">{timeLabel}</div>
        <div className="tp-row">
          <button className="btn icon ghost" onClick={() => clock.seek(clock.range[0])} aria-label="Go to start"><ChevronFirst size={18} /></button>
          <button className="btn icon" onClick={() => clock.step(-1)} aria-label="Previous frame"><ChevronLeft size={20} /></button>
          <button className="btn icon primary tp-play" onClick={clock.toggle} aria-label={clock.playing ? 'Pause' : 'Play'}>{clock.playing ? <Pause size={22} /> : <Play size={22} />}</button>
          <button className="btn icon" onClick={() => clock.step(1)} aria-label="Next frame"><ChevronRight size={20} /></button>
          {onRelease && <button className="btn icon" onClick={onRelease} aria-label="Jump to release" title="Jump to release"><Target size={18} /></button>}
          <button className={`btn icon ${clock.loop ? 'on' : 'ghost'}`} onClick={() => clock.setLoop(!clock.loop)} aria-label="Toggle loop"><Repeat size={16} /></button>
          <select className="rate" value={clock.rate} onChange={(e) => clock.setRate(Number(e.target.value))} aria-label="Playback speed">
            {RATES.map((r) => <option key={r} value={r}>{r}×</option>)}
          </select>
        </div>
      </div>
    );
  }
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
