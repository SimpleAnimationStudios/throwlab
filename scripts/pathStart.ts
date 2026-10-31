// Usage: npx vite-node scripts/pathStart.ts /tmp/x-frames.json [hand]
// Hand-only (no ball colour) path for a dumped clip, v3 start (hands break) vs v4 start (ball in hands).
import { readFileSync } from 'node:fs';
import { buildAnalysis, rebuildBall } from '../src/analysis/analyze';
const { frames, meta } = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const hand = process.argv[3] as any;
const base = buildAnalysis(frames, meta, hand ? { handedness: hand } : {});
for (const mode of ['handsBreak', 'ballInHands'] as const) {
  const a = rebuildBall({ ...base, pathStartMode: mode });
  const i = a.ballPathStartInfo!;
  console.log(JSON.stringify({ mode, start: Math.round(i.t), source: i.source, handsBreak: Math.round(i.handsBreakT), holdT: i.holdT == null ? null : Math.round(i.holdT),
    motionStart: Math.round(a.events.motionStart), release: Math.round(a.events.release), points: a.ball.length,
    postRelease: a.ball.filter((p) => p.t > a.events.release + 0.5).length, endsAtRelease: Math.abs(a.ball[a.ball.length - 1].t - a.events.release) < 0.5 }));
}
