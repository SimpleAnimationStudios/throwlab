// Usage: npx vite-node scripts/anchorJitter.ts /tmp/real-slowmo-frames.json /tmp/real-pitch-frames.json
import { readFileSync } from 'node:fs';
import { ANCHORS, SCALES, anchorJitter, scaleStability, rawScale } from '../src/analysis/bodyFrame';
for (const file of process.argv.slice(2)) {
  const { frames, meta } = JSON.parse(readFileSync(file, 'utf8'));
  const aspect = meta.width / meta.height;
  for (const hand of ['right', 'left'] as const) {
    const tv = frames.map((f: any) => rawScale(f.lm, 'torso', hand, aspect)).filter((x: any) => x).sort((a: number, b: number) => a - b);
    const torso = tv[tv.length >> 1];
    console.log(`\n${file} (${frames.length} frames, hand=${hand}) torso=${torso?.toFixed(3)}`);
    for (const a of ANCHORS) { const r = anchorJitter(frames, a.value, hand, aspect, torso); console.log(`anchor ${a.label.padEnd(18)} jitter ${r.jitter.toFixed(4)} torso/frame²  visible ${(r.visible * 100).toFixed(0)}%`); }
    for (const s of SCALES) { const r = scaleStability(frames, s.value, hand, aspect); console.log(`scale  ${s.label.padEnd(18)} CV ${(r.cv * 100).toFixed(1)}%  visible ${(r.visible * 100).toFixed(0)}%`); }
  }
}
