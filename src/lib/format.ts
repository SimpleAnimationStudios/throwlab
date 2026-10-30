export const fmtMs = (ms: number | null | undefined, digits = 0) => (ms == null || !Number.isFinite(ms) ? '—' : `${ms.toFixed(digits)}`);
export const fmtSec = (ms: number) => (ms / 1000).toFixed(3);
export function fmtClock(ms: number): string {
  const s = Math.max(0, ms) / 1000;
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r.toFixed(3).padStart(6, '0')}`;
}
export const fmtSigned = (v: number | null | undefined, digits = 0, unit = '') => {
  if (v == null || !Number.isFinite(v)) return '—';
  const s = v > 0 ? '+' : v < 0 ? '−' : '±';
  return `${s}${Math.abs(v).toFixed(digits)}${unit}`;
};
export const fmtNum = (v: number | null | undefined, digits = 1) => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(digits));
export function fmtDate(ts: number) {
  return new Date(ts).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
export function confLabel(c: number): { label: string; cls: string } {
  if (c >= 0.7) return { label: 'High', cls: 'ok' };
  if (c >= 0.45) return { label: 'Medium', cls: 'mid' };
  return { label: 'Low', cls: 'low' };
}
