import { useCallback, useEffect, useRef, useState } from 'react';

export interface Clock {
  time: number;
  playing: boolean;
  rate: number;
  loop: boolean;
  range: [number, number];
  frameMs: number;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  seek: (t: number) => void;
  step: (frames: number) => void;
  setRate: (r: number) => void;
  setLoop: (l: boolean) => void;
}

/** A requestAnimationFrame-driven playback clock (ms), independent of any media element. */
export function useClock(range: [number, number], frameMs: number, initial?: number): Clock {
  const [time, setTime] = useState(initial ?? range[0]);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [loop, setLoop] = useState(true);
  const tRef = useRef(time);
  tRef.current = time;
  const r0 = range[0], r1 = range[1];

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const dt = Math.min(100, now - last);
      last = now;
      let t = tRef.current + dt * rate;
      if (t >= r1) {
        if (loop) t = r0;
        else { t = r1; setPlaying(false); }
      }
      tRef.current = t;
      setTime(t);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, rate, loop, r0, r1]);

  const seek = useCallback((t: number) => {
    const c = Math.max(r0, Math.min(r1, t));
    tRef.current = c;
    setTime(c);
  }, [r0, r1]);

  const step = useCallback((n: number) => {
    setPlaying(false);
    const idx = Math.round((tRef.current - r0) / frameMs) + n;
    seek(r0 + idx * frameMs);
  }, [frameMs, r0, seek]);

  return {
    time, playing, rate, loop, range: [r0, r1], frameMs,
    play: () => { if (tRef.current >= r1 - 1) seek(r0); setPlaying(true); },
    pause: () => setPlaying(false),
    toggle: () => setPlaying((p) => { if (!p && tRef.current >= r1 - 1) seek(r0); return !p; }),
    seek, step, setRate, setLoop,
  };
}

/** Global keyboard shortcuts for a clock. */
export function useTransportKeys(clock: Clock, extra?: Record<string, () => void>) {
  const ref = useRef({ clock, extra });
  ref.current = { clock, extra };
  useEffect(() => {
    const RATES = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2];
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const { clock: c, extra: x } = ref.current;
      const big = e.shiftKey ? 10 : 1;
      const over = x?.[e.key];
      if (over && (e.key === '[' || e.key === ']')) { e.preventDefault(); over(); return; }
      switch (e.key) {
        case ' ': case 'k': case 'K': e.preventDefault(); c.toggle(); return;
        case 'ArrowRight': case '.': e.preventDefault(); c.step(big); return;
        case 'ArrowLeft': case ',': e.preventDefault(); c.step(-big); return;
        case 'Home': e.preventDefault(); c.seek(c.range[0]); return;
        case 'End': e.preventDefault(); c.seek(c.range[1]); return;
        case ']': { const i = RATES.findIndex((r) => r >= c.rate - 1e-6); c.setRate(RATES[Math.min(RATES.length - 1, i + 1)]); return; }
        case '[': { const i = RATES.findIndex((r) => r >= c.rate - 1e-6); c.setRate(RATES[Math.max(0, i - 1)]); return; }
      }
      const fn = x?.[e.key];
      if (fn) { e.preventDefault(); fn(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
