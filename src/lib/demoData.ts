import { buildAnalysis } from '../analysis/analyze';
import { DEMO_ATHLETE, DEMO_REFERENCE, DEMO_STEPUP, generateDemoThrow } from '../analysis/demo';
import { SessionRecord } from '../analysis/types';
import { renderThumb } from './thumbs';

export const DEMO_IDS = { athlete: 'demo-athlete', reference: 'demo-reference', stepUp: 'demo-stepup' };

/** Build the two synthetic demo records (clearly flagged isDemo). Analysis runs through the real pipeline. */
export function createDemoRecords(): SessionRecord[] {
  const out: SessionRecord[] = [];
  const defs = [
    { id: DEMO_IDS.athlete, name: 'Demo · My throw (synthetic)', kind: 'session' as const, params: DEMO_ATHLETE, athlete: 'Demo athlete', color: '#3de0ff' },
    { id: DEMO_IDS.stepUp, name: 'Demo · Step-up throw (synthetic)', kind: 'session' as const, params: DEMO_STEPUP, athlete: 'Demo step-up QB', color: '#3de0ff' },
    { id: DEMO_IDS.reference, name: 'Demo · Quick-release reference (synthetic)', kind: 'reference' as const, params: DEMO_REFERENCE, athlete: 'Demo reference QB', color: '#ff9f43' },
  ];
  defs.forEach((d, k) => {
    const clip = generateDemoThrow(d.params);
    const analysis = buildAnalysis(clip.frames, clip.meta, { syntheticBall: clip.ball, handedness: 'right' });
    analysis.notes.unshift('DEMO DATA — procedurally generated stick figure, not a real athlete.');
    out.push({
      id: d.id,
      name: d.name,
      kind: d.kind,
      athlete: d.athlete,
      createdAt: Date.now() - (k + 1) * 60000,
      isDemo: true,
      analysis,
      thumb: renderThumb(analysis, null, analysis.events.release, d.color),
    });
  });
  return out;
}

/** Fresh copy of a demo record by id (used when migrating stored demo data to a new analysis version). */
export function regenerateDemoRecord(r: SessionRecord): SessionRecord | null {
  return createDemoRecords().find((d) => d.id === r.id) ?? null;
}
