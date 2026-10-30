/** Small numeric helpers for 1-D time series. Pure, dependency-free and unit tested. */

/** Linearly fill NaN gaps; leading/trailing gaps are held at the nearest valid value. */
export function fillGaps(values: number[]): number[] {
  const out = values.slice();
  const n = out.length;
  let firstValid = -1;
  for (let i = 0; i < n; i++) if (Number.isFinite(out[i])) { firstValid = i; break; }
  if (firstValid === -1) return out.map(() => NaN);
  for (let i = 0; i < firstValid; i++) out[i] = out[firstValid];
  let last = firstValid;
  for (let i = firstValid + 1; i < n; i++) {
    if (Number.isFinite(out[i])) {
      if (i - last > 1) {
        const a = out[last], b = out[i];
        for (let k = last + 1; k < i; k++) out[k] = a + ((b - a) * (k - last)) / (i - last);
      }
      last = i;
    }
  }
  for (let i = last + 1; i < n; i++) out[i] = out[last];
  return out;
}

/** Gaussian smoothing with edge renormalization. sigma in samples; sigma <= 0 returns a copy. */
export function gaussianSmooth(values: number[], sigma: number): number[] {
  if (sigma <= 0.05) return values.slice();
  const radius = Math.max(1, Math.ceil(sigma * 3));
  const kernel: number[] = [];
  for (let k = -radius; k <= radius; k++) kernel.push(Math.exp(-(k * k) / (2 * sigma * sigma)));
  const n = values.length;
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    let acc = 0, wsum = 0;
    for (let k = -radius; k <= radius; k++) {
      const j = i + k;
      if (j < 0 || j >= n) continue;
      const v = values[j];
      if (!Number.isFinite(v)) continue;
      const w = kernel[k + radius];
      acc += v * w; wsum += w;
    }
    out[i] = wsum > 0 ? acc / wsum : NaN;
  }
  return out;
}

/** Central-difference derivative (units per second) given timestamps in ms. */
export function derivative(values: number[], timesMs: number[]): number[] {
  const n = values.length;
  const out = new Array<number>(n).fill(0);
  if (n < 2) return out;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    const dt = (timesMs[b] - timesMs[a]) / 1000;
    out[i] = dt > 0 ? (values[b] - values[a]) / dt : 0;
  }
  return out;
}

export function argMax(values: number[], from = 0, to = values.length - 1): number {
  let best = -1, bv = -Infinity;
  for (let i = Math.max(0, from); i <= Math.min(values.length - 1, to); i++) {
    if (values[i] > bv) { bv = values[i]; best = i; }
  }
  return best;
}

export function argMin(values: number[], from = 0, to = values.length - 1): number {
  let best = -1, bv = Infinity;
  for (let i = Math.max(0, from); i <= Math.min(values.length - 1, to); i++) {
    if (values[i] < bv) { bv = values[i]; best = i; }
  }
  return best;
}

export function median(values: number[]): number {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return NaN;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

export function percentile(values: number[], p: number): number {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return NaN;
  const idx = Math.min(v.length - 1, Math.max(0, (p / 100) * (v.length - 1)));
  const lo = Math.floor(idx), hi = Math.ceil(idx);
  return v[lo] + (v[hi] - v[lo]) * (idx - lo);
}

export function mean(values: number[]): number {
  const v = values.filter(Number.isFinite);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN;
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** Linear interpolation of a sampled series (sorted by t) at time t. Returns NaN outside range unless clampEnds. */
export function sampleAt(ts: number[], vs: number[], t: number, clampEnds = false): number {
  const n = ts.length;
  if (!n) return NaN;
  if (t <= ts[0]) return clampEnds || t === ts[0] ? vs[0] : NaN;
  if (t >= ts[n - 1]) return clampEnds || t === ts[n - 1] ? vs[n - 1] : NaN;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (ts[mid] <= t) lo = mid; else hi = mid;
  }
  const f = (t - ts[lo]) / (ts[hi] - ts[lo] || 1);
  return vs[lo] + (vs[hi] - vs[lo]) * f;
}

/** Index of the sample whose time is nearest to t (ts sorted ascending). */
export function nearestIndex(ts: number[], t: number): number {
  const n = ts.length;
  if (!n) return -1;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (ts[mid] <= t) lo = mid; else hi = mid;
  }
  return Math.abs(ts[lo] - t) <= Math.abs(ts[hi] - t) ? lo : hi;
}

/** Wrap an angle in degrees to (-180, 180]. */
export function wrapDeg(a: number): number {
  let x = ((a + 180) % 360 + 360) % 360 - 180;
  if (x === -180) x = 180;
  return x;
}

/** Unwrap a sequence of angles in degrees to remove 360° jumps. */
export function unwrapDeg(values: number[]): number[] {
  const out = values.slice();
  for (let i = 1; i < out.length; i++) {
    if (!Number.isFinite(out[i]) || !Number.isFinite(out[i - 1])) continue;
    let d = out[i] - out[i - 1];
    while (d > 180) { out[i] -= 360; d -= 360; }
    while (d < -180) { out[i] += 360; d += 360; }
  }
  return out;
}
