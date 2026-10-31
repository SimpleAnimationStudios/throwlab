import { ANALYSIS_VERSION } from '../src/analysis/types';
import { describe, expect, it } from 'vitest';
import { buildAnalysis, rebuildBall } from '../src/analysis/analyze';
import { DEMO_ATHLETE, DEMO_REFERENCE, generateDemoThrow } from '../src/analysis/demo';
import { compareAnalyses } from '../src/analysis/compare';
import { Analysis, SessionRecord } from '../src/analysis/types';
import { buildLibraryFile, findDuplicates, ImportError, jsonFilename, MAX_FILE_BYTES, parseThrowLabJSON, planImport, SCHEMA_VERSION } from '../src/lib/jsonio';

function rec(id: string, kind: 'session' | 'reference' = 'session', p = DEMO_ATHLETE): SessionRecord {
  const c = generateDemoThrow(p);
  const analysis = buildAnalysis(c.frames, c.meta, { syntheticBall: c.ball, handedness: 'right' });
  analysis.ballManual = [{ t: 1700, x: 0.7, y: 0.3, conf: 1, source: 'manual' }];
  rebuildBall(analysis); // edits always go through rebuildBall in the app
  return { id, name: `Throw ${id}`, kind, createdAt: Date.parse('2026-10-30T12:00:00Z'), athlete: 'QB', analysis, opts: { fps: 'auto', model: 'full', hand: 'auto' } };
}
const text = (o: unknown) => JSON.stringify(o);
/** JSON can't represent -0 or undefined; compare against the JSON-normalized original. */
const norm = <T,>(o: T): T => JSON.parse(JSON.stringify(o));
let n = 0; const nid = () => `new${++n}`;

describe('JSON save/load round-trip', () => {
  it('save -> load gives an identical analysis and metadata', () => {
    const a = rec('a'), b = rec('b', 'reference', DEMO_REFERENCE);
    const out = parseThrowLabJSON(text(buildLibraryFile([a, b])));
    expect(out.sessions).toHaveLength(2);
    const [a2, b2] = out.sessions;
    expect(a2.analysis).toEqual(norm(a.analysis));
    expect(b2.analysis).toEqual(norm(b.analysis));
    expect({ ...a2, analysis: undefined }).toEqual({ ...a, analysis: undefined });
    expect(b2.kind).toBe('reference');
    // comparison metrics identical after reload
    expect(compareAnalyses(a2.analysis!, b2.analysis!)).toEqual(compareAnalyses(a.analysis!, b.analysis!));
  });
  it('never includes a video', () => {
    const a = { ...rec('a'), video: new Blob(['xx'], { type: 'video/mp4' }), videoType: 'video/mp4' };
    const f = buildLibraryFile([a]);
    expect(f.videoIncluded).toBe(false);
    expect(f.schemaVersion).toBe(SCHEMA_VERSION);
    expect(JSON.stringify(f)).not.toContain('"video":');
    expect(parseThrowLabJSON(text(f)).sessions[0].video).toBeUndefined();
  });
  it('builds a dated filename', () => {
    expect(jsonFilename('My Throw #1', new Date(2026, 9, 31))).toBe('throwlab-my-throw-1-2026-10-31.json');
  });
});

describe('validation', () => {
  const good = () => buildLibraryFile([rec('a')]) as any;
  const bad = (o: unknown, re: RegExp) => expect(() => parseThrowLabJSON(typeof o === 'string' ? o : text(o))).toThrow(re);
  it('rejects malformed input', () => {
    bad('{not json', /not valid JSON/);
    bad([1, 2], /expected a JSON object/);
    bad({ format: 'other' }, /unknown format/);
    bad({ ...good(), schemaVersion: 99 }, /newer ThrowLab/);
    bad({ ...good(), schemaVersion: undefined }, /schema version/);
    bad({ ...good(), sessions: [] }, /no sessions/);
    bad({ format: 'throwlab.comparison', version: 2 }, /comparison report/);
    const g = good(); g.sessions[0].analysis.frames[3].lm[5] = ['x', 1, 2, 3]; bad(g, /must be numbers/);
    const h = good(); h.sessions[0].analysis.events.release = 'soon'; bad(h, /release/);
    const i = good(); i.sessions[0].analysis.frames = []; bad(i, /no pose frames/);
    const j = good(); j.sessions[0].name = ''; bad(j, /missing name/);
    const k = good(); k.sessions[0].analysis.fps = -5; bad(k, /fps/);
    expect(() => parseThrowLabJSON('{}', MAX_FILE_BYTES + 1)).toThrow(/too large/);
  });
  it('throws ImportError and ignores dangerous keys / bad thumbs', () => {
    try { parseThrowLabJSON('nope'); } catch (e) { expect(e).toBeInstanceOf(ImportError); }
    const g = good();
    g.sessions[0].thumb = 'javascript:alert(1)';
    g.sessions[0].id = '../../evil';
    const raw = text(g).replace('"analysis":{', '"analysis":{"__proto__":{"polluted":true},');
    const s = parseThrowLabJSON(raw).sessions[0];
    expect(s.thumb).toBeUndefined();
    expect(s.id).not.toContain('/');
    expect(({} as any).polluted).toBeUndefined();
    expect((s.analysis as any).polluted).toBeUndefined();
  });
});

describe('older exports', () => {
  it('imports the v2 throwlab.session results export', () => {
    const r = rec('old');
    const a = r.analysis!;
    const v2 = { format: 'throwlab.session', version: 2, id: r.id, name: r.name, kind: r.kind, athlete: r.athlete, isDemo: false, createdAt: new Date(r.createdAt).toISOString(),
      analysis: { ...a, frames: a.frames.map((f) => ({ t: f.t, lm: f.lm ? f.lm.map((l) => [l.x, l.y, l.z, l.v]) : null })) } };
    const out = parseThrowLabJSON(text(v2));
    expect(out.source).toMatch(/v2/);
    expect(out.sessions[0].analysis).toEqual(norm(a));
  });
  it('upgrades a v1-analysis export via the migration code', () => {
    const r = rec('v1');
    const a = r.analysis! as any;
    const v1 = { format: 'throwlab.session', version: 1, id: 'v1', name: 'Old', kind: 'session', createdAt: '2026-01-01T00:00:00Z',
      analysis: { ...a, version: 1, phases: [{ key: 'set', label: 'set', start: 0, end: 100, duration: 100, confidence: 1 }], moments: undefined,
        frames: a.frames.map((f: any) => ({ t: f.t, lm: f.lm ? f.lm.map((l: any) => [l.x, l.y, l.z, l.v]) : null })) } };
    const out = parseThrowLabJSON(text(v1));
    const m = out.sessions[0].analysis as Analysis;
    expect(m.version).toBe(ANALYSIS_VERSION);
    expect(m.phases.some((p) => p.key === 'frontStride')).toBe(true);
    expect(m.ballManual).toEqual(a.ballManual);
    expect(out.warnings[0]).toMatch(/upgraded/);
  });
});

describe('duplicate handling', () => {
  const existing = [{ ...rec('a'), video: new Blob(['v']), videoType: 'video/mp4' }, rec('z')];
  const incoming = parseThrowLabJSON(text(buildLibraryFile([rec('a'), rec('b')]))).sessions;
  it('detects duplicates by id', () => { expect(findDuplicates(incoming, existing).map((s) => s.id)).toEqual(['a']); });
  it('rename keeps both with a new id and name', () => {
    const p = planImport(incoming, existing, 'rename', nid);
    expect(p.added).toBe(1); expect(p.renamed).toBe(1);
    const r = p.toWrite.find((s) => s.name.includes('imported'))!;
    expect(r.id).not.toBe('a'); expect(r.name).toBe('Throw a (imported)');
    expect(planImport(incoming, [...existing, { ...rec('q'), name: 'Throw a (imported)' }], 'rename', nid).toWrite[0].name).toBe('Throw a (imported 2)');
  });
  it('replace overwrites but keeps the existing video', () => {
    const p = planImport(incoming, existing, 'replace', nid);
    expect(p.replaced).toBe(1);
    const r = p.toWrite.find((s) => s.id === 'a')!;
    expect(r.video).toBe(existing[0].video);
  });
  it('skip leaves existing untouched', () => {
    const p = planImport(incoming, existing, 'skip', nid);
    expect(p.skipped).toBe(1); expect(p.toWrite.map((s) => s.id)).toEqual(['b']);
  });
});
