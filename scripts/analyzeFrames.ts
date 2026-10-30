// Usage: npx vite-node scripts/analyzeFrames.ts /tmp/x-frames.json
import { readFileSync } from 'node:fs';
import { detectPhases, landmarkSeries, speedOf } from '../src/analysis/phases';
import { LM } from '../src/analysis/types';
const { frames, meta } = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const d = detectPhases(frames, meta);
console.log(JSON.stringify(d.events), d.handedness, d.notes);
const aspect = meta.width / meta.height;
const ts = frames.map((f: any) => f.t);
const rw = landmarkSeries(frames, LM.rWrist, aspect, 1), lw = landmarkSeries(frames, LM.lWrist, aspect, 1);
const rs = landmarkSeries(frames, LM.rShoulder, aspect, 1);
const sp = speedOf(rw, ts, 1), spl = speedOf(lw, ts, 1);
if (process.argv[3]) for (let i = 0; i < frames.length; i += 1) console.log(Math.round(ts[i]), 'R', sp[i].toFixed(2), 'L', spl[i].toFixed(2), 'rw', rw.x[i].toFixed(3), rw.y[i].toFixed(3), 'z', rw.z[i].toFixed(2), 'sh', rs.x[i].toFixed(3), rs.y[i].toFixed(3), 'v', rw.v[i].toFixed(2));
