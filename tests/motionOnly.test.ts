import { beforeEach, describe, expect, it } from 'vitest';
import { containRect, estimateGroundY } from '../src/lib/draw';
import { loadSettings, saveSettings } from '../src/lib/settings';

class MemStorage {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
  clear() { this.m.clear(); }
}

describe('motion-only setting persistence', () => {
  beforeEach(() => { (globalThis as any).localStorage = new MemStorage(); });
  it('defaults to showing the video', () => {
    expect(loadSettings().showVideo).toBe(true);
  });
  it('persists motion-only (showVideo=false) across reloads', () => {
    saveSettings({ ...loadSettings(), showVideo: false });
    expect(loadSettings().showVideo).toBe(false);
    saveSettings({ ...loadSettings(), showVideo: true });
    expect(loadSettings().showVideo).toBe(true);
  });
  it('treats settings saved before the feature as video shown and keeps overlays independent', () => {
    localStorage.setItem('throwlab.settings.v1', JSON.stringify({ onboarded: true, overlays: { skeleton: false } }));
    const s = loadSettings();
    expect(s.showVideo).toBe(true);
    expect(s.overlays).toEqual({ skeleton: false, ball: true, angles: false, phaseLabel: true });
  });
});

describe('motion-only geometry', () => {
  it('backdrop/overlay rect matches the video contain rect (letterboxed)', () => {
    const r = containRect(800, 600, 1920, 1080);
    expect(r.w).toBeCloseTo(800); expect(r.h).toBeCloseTo(450); expect(r.y).toBeCloseTo(75);
    const p = containRect(800, 600, 1080, 1920);
    expect(p.h).toBeCloseTo(600); expect(p.x).toBeCloseTo((800 - 337.5) / 2);
  });
  it('estimates ground level from visible foot landmarks', () => {
    const mk = (foot: number, v = 0.9) => ({ lm: Array.from({ length: 33 }, (_, i) => ({ x: 0.5, y: i >= 27 ? foot : 0.4, z: 0, v: i >= 27 ? v : 0.9 })) });
    const frames = [mk(0.85), mk(0.86), mk(0.86), mk(0.87), mk(0.6), { lm: null }, mk(0.99, 0.1)];
    const g = estimateGroundY(frames as any)!;
    expect(g).toBeGreaterThanOrEqual(0.86); expect(g).toBeLessThanOrEqual(0.87);
    expect(estimateGroundY([{ lm: null }])).toBeNull();
  });
});
