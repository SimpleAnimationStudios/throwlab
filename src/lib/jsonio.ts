/**
 * ThrowLab JSON save / load.
 *
 * Save format (schemaVersion 3): `throwlab.library` containing one or more session entries. A single-session
 * save uses the same container. Videos are NEVER included — loaded sessions play in Motion-only mode until the
 * user re-links the original clip with "Attach video".
 *
 * Load also accepts the older `throwlab.session` exports (version 2, and v1 analyses which are upgraded via
 * the existing migration code). Input is untrusted: parsed with JSON.parse only, size-limited, and every
 * field is type-checked and copied explicitly (unknown keys are dropped).
 */
import { migrateRecord } from '../analysis/migrate';
import { rebuildBall } from '../analysis/analyze';
import { parseManualTiming, withTiming } from '../analysis/timing';
import { ANALYSIS_VERSION, Analysis, Landmark, SessionKind, SessionRecord } from '../analysis/types';

export const SCHEMA_VERSION = 3;
export const APP_VERSION = '1.0.0';
export const MAX_FILE_BYTES = 100 * 1024 * 1024;
export const MAX_SESSIONS = 500;
const MAX_FRAMES = 20000;
const MAX_THUMB_CHARS = 1_000_000;

// ---------------------------------------------------------------- save

function stripAnalysis(a: Analysis) {
  return { ...a, frames: a.frames.map((f) => ({ t: f.t, lm: f.lm ? f.lm.map((l) => [l.x, l.y, l.z, l.v]) : null })) };
}

export function sessionEntry(s: SessionRecord) {
  const a = withTiming(s.analysis);
  return {
    id: s.id, name: s.name, kind: s.kind, athlete: s.athlete ?? null, notes: s.notes ?? null, isDemo: !!s.isDemo,
    createdAt: new Date(s.createdAt).toISOString(),
    handedness: a?.handedness ?? null, fps: a?.fps ?? null, model: s.opts?.model ?? null, opts: s.opts ?? null,
    hasVideo: false, videoType: s.videoType ?? s.video?.type ?? null,
    thumb: typeof s.thumb === 'string' && s.thumb.startsWith('data:image/') && s.thumb.length <= MAX_THUMB_CHARS ? s.thumb : null,
    summary: a ? {
      phases: a.phases.length, frames: a.frames.length, durationMs: a.durationMs,
      plantToReleaseMs: a.events.footPlant != null ? a.events.release - a.events.footPlant : null,
      ballMetrics: a.ballMetrics, peakWristSpeed: a.peakWristSpeed, maxSeparationDeg: a.maxSeparationDeg, kinematic: a.kinematic,
    } : null,
    // Store the RAW analysis (auto phases + manualTiming), not the effective view.
    analysis: s.analysis ? stripAnalysis(s.analysis) : null,
  };
}

export function buildLibraryFile(list: SessionRecord[], now = new Date()) {
  return {
    format: 'throwlab.library', schemaVersion: SCHEMA_VERSION, appVersion: APP_VERSION, exportedAt: now.toISOString(),
    phaseModel: 'v2: 3 overlapping lanes (footwork/body/arm) + Upper 90 moment',
    landmarkFormat: 'analysis.frames[].lm = 33 × [x, y, z, visibility] (MediaPipe normalized image coords) or null',
    videoIncluded: false,
    videoNote: 'Videos are never stored in ThrowLab JSON files. Use "Attach video" after loading to re-link the original clip.',
    sessions: list.map(sessionEntry),
  };
}

export const toBlob = (o: unknown) => new Blob([JSON.stringify(o, null, 2)], { type: 'application/json' });

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'session';
export function jsonFilename(name: string, d = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `throwlab-${slug(name)}-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.json`;
}

// ---------------------------------------------------------------- load

export class ImportError extends Error {}
export interface ParsedFile { sessions: SessionRecord[]; source: string; warnings: string[] }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const str = (v: unknown, max = 500) => (typeof v === 'string' ? v.slice(0, max) : undefined);

function cleanJSON(v: unknown, depth = 0): unknown {
  // Deep-copy plain JSON data, dropping prototype-polluting keys and bounding depth.
  if (depth > 12) return undefined;
  if (Array.isArray(v)) return v.map((x) => cleanJSON(x, depth + 1));
  if (isObj(v)) {
    const o: Record<string, unknown> = {};
    for (const k of Object.keys(v)) if (k !== '__proto__' && k !== 'constructor' && k !== 'prototype') o[k] = cleanJSON(v[k], depth + 1);
    return o;
  }
  return v;
}

function parseLandmarks(lm: unknown, where: string): Landmark[] | null {
  if (lm === null || lm === undefined) return null;
  if (!Array.isArray(lm) || lm.length !== 33) throw new ImportError(`${where}: each frame needs 33 landmarks or null.`);
  return lm.map((p) => {
    if (Array.isArray(p) && p.length >= 4 && p.slice(0, 4).every(fin)) return { x: p[0], y: p[1], z: p[2], v: p[3] };
    if (isObj(p) && fin(p.x) && fin(p.y) && fin(p.z) && fin(p.v)) return { x: p.x, y: p.y, z: p.z, v: p.v };
    throw new ImportError(`${where}: landmark values must be numbers.`);
  });
}

function parseBall(v: unknown, where: string) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new ImportError(`${where} must be a list.`);
  return v.filter((p) => isObj(p) && fin(p.t) && fin(p.x) && fin(p.y)).map((p: any) => ({
    t: p.t, x: p.x, y: p.y, conf: fin(p.conf) ? p.conf : 0.5,
    source: ['hand', 'auto', 'manual', 'interp', 'predicted', 'synthetic'].includes(p.source) ? p.source : 'interp',
  }));
}

function parseAnalysis(raw: unknown, where: string): Analysis {
  if (!isObj(raw)) throw new ImportError(`${where}: analysis is missing.`);
  if (!Array.isArray(raw.frames) || raw.frames.length === 0) throw new ImportError(`${where}: no pose frames (landmarks) in the file.`);
  if (raw.frames.length > MAX_FRAMES) throw new ImportError(`${where}: too many frames (${raw.frames.length}).`);
  for (const k of ['fps', 'width', 'height', 'durationMs'] as const) if (!fin(raw[k]) || (raw[k] as number) <= 0) throw new ImportError(`${where}: "${k}" must be a positive number.`);
  if ((raw.fps as number) > 1000 || (raw.width as number) > 20000 || (raw.height as number) > 20000) throw new ImportError(`${where}: implausible fps or video size.`);
  if (!isObj(raw.events) || !fin(raw.events.release)) throw new ImportError(`${where}: missing release event.`);
  if (raw.phases !== undefined && !Array.isArray(raw.phases)) throw new ImportError(`${where}: phases must be a list.`);
  const frames = raw.frames.map((f: unknown, i: number) => {
    if (!isObj(f) || !fin(f.t)) throw new ImportError(`${where}: frame ${i + 1} has no valid time.`);
    return { t: f.t, lm: parseLandmarks(f.lm, `${where}, frame ${i + 1}`) };
  });
  const c = cleanJSON(raw) as Record<string, any>;
  return {
    ...c,
    version: fin(raw.version) ? raw.version : 1,
    handedness: raw.handedness === 'left' ? 'left' : 'right',
    throwDir: raw.throwDir === -1 ? -1 : 1,
    frames,
    phases: Array.isArray(c.phases) ? c.phases.filter((p: any) => isObj(p) && fin(p.start) && fin(p.end)) : [],
    moments: Array.isArray(c.moments) ? c.moments.filter((m: any) => isObj(m) && fin(m.t)) : [],
    ball: parseBall(raw.ball, `${where}: ball`),
    ballAuto: parseBall(raw.ballAuto, `${where}: ballAuto`),
    ballManual: parseBall(raw.ballManual, `${where}: ballManual`),
    ballFlight: parseBall(raw.ballFlight, `${where}: ballFlight`),
    ballPathStart: fin(raw.ballPathStart) ? raw.ballPathStart : undefined,
    releaseOverride: fin(raw.releaseOverride) ? raw.releaseOverride : null,
    pathStartMode: raw.pathStartMode === 'handsBreak' ? 'handsBreak' : 'ballInHands',
    pathStartOverride: fin(raw.pathStartOverride) ? raw.pathStartOverride : null,
    // v11 Sequence Map (optional): validated field by field; absent / invalid → auto timings.
    manualTiming: parseManualTiming(raw.manualTiming, raw.durationMs as number),
    ...(['off', 'low', 'medium', 'high'].includes(raw.pathSmoothing as string) ? { pathSmoothing: raw.pathSmoothing } : {}),
    ballSeparation: isObj(raw.ballSeparation) && fin(raw.ballSeparation.t) && fin(raw.ballSeparation.conf)
      ? { t: raw.ballSeparation.t, conf: Math.max(0, Math.min(1, raw.ballSeparation.conf)) } : null,
    releaseInfo: isObj(raw.releaseInfo) && fin(raw.releaseInfo.wristT) && fin(raw.releaseInfo.t)
      ? { t: raw.releaseInfo.t, wristT: raw.releaseInfo.wristT, source: ['wrist-speed', 'ball-separation', 'manual'].includes(raw.releaseInfo.source as string) ? raw.releaseInfo.source : 'wrist-speed',
          confidence: fin(raw.releaseInfo.confidence) ? raw.releaseInfo.confidence : 0.5, separationT: fin(raw.releaseInfo.separationT) ? raw.releaseInfo.separationT : null,
          separationConf: fin(raw.releaseInfo.separationConf) ? raw.releaseInfo.separationConf : 0 } : undefined,
    wristSpeed: Array.isArray(raw.wristSpeed) ? raw.wristSpeed.map((x) => (fin(x) ? x : 0)) : [],
    notes: Array.isArray(raw.notes) ? raw.notes.filter((n) => typeof n === 'string').map((n) => (n as string).slice(0, 500)) : [],
  } as Analysis;
}

function parseEntry(e: unknown, i: number): SessionRecord {
  const where = `Session ${i + 1}`;
  if (!isObj(e)) throw new ImportError(`${where} is not an object.`);
  const name = str(e.name, 200)?.trim();
  if (!name) throw new ImportError(`${where}: missing name.`);
  const kind: SessionKind = e.kind === 'reference' ? 'reference' : 'session';
  const created = typeof e.createdAt === 'string' ? Date.parse(e.createdAt) : fin(e.createdAt) ? e.createdAt : NaN;
  const id = str(e.id, 80);
  const rec: SessionRecord = {
    id: id && /^[\w.-]+$/.test(id) ? id : `imp-${Math.random().toString(36).slice(2, 10)}`,
    name, kind, createdAt: Number.isFinite(created) ? created : Date.now(),
  };
  const athlete = str(e.athlete, 200); if (athlete) rec.athlete = athlete;
  const notes = str(e.notes, 5000); if (notes) rec.notes = notes;
  if (e.isDemo === true) rec.isDemo = true;
  const vt = str(e.videoType, 100); if (vt) rec.videoType = vt;
  if (typeof e.thumb === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(e.thumb) && e.thumb.length <= MAX_THUMB_CHARS) rec.thumb = e.thumb;
  if (isObj(e.opts)) {
    const o = e.opts;
    rec.opts = { fps: fin(o.fps) ? o.fps : 'auto', model: o.model === 'full' ? 'full' : 'lite', hand: o.hand === 'left' || o.hand === 'right' ? o.hand : 'auto' };
  }
  if (e.analysis !== null && e.analysis !== undefined) rec.analysis = parseAnalysis(e.analysis, `${where} (“${name}”)`);
  else throw new ImportError(`${where} (“${name}”) has no analysis to import.`);
  return rec;
}

/** Parse and validate file text. Throws ImportError with a user-facing message. */
export function parseThrowLabJSON(text: string, byteSize = text.length): ParsedFile {
  if (byteSize > MAX_FILE_BYTES) throw new ImportError(`File is too large (${(byteSize / 1048576).toFixed(0)} MB; limit ${MAX_FILE_BYTES / 1048576} MB).`);
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new ImportError('This file is not valid JSON.'); }
  if (!isObj(data)) throw new ImportError('Not a ThrowLab file (expected a JSON object).');
  const warnings: string[] = [];
  let entries: unknown[]; let source: string;
  if (data.format === 'throwlab.library') {
    const v = data.schemaVersion;
    if (!fin(v)) throw new ImportError('Missing schema version.');
    if (v > SCHEMA_VERSION) throw new ImportError(`This file was saved by a newer ThrowLab (schema ${v}); this app reads up to ${SCHEMA_VERSION}.`);
    if (!Array.isArray(data.sessions) || !data.sessions.length) throw new ImportError('The file contains no sessions.');
    entries = data.sessions; source = `ThrowLab library file (schema ${v})`;
  } else if (data.format === 'throwlab.session') {
    const v = fin(data.version) ? data.version : 1;
    if (v > SCHEMA_VERSION) throw new ImportError(`This file was saved by a newer ThrowLab (version ${v}).`);
    entries = [data]; source = `ThrowLab session export (v${v})`;
  } else if (data.format === 'throwlab.comparison') {
    throw new ImportError('This is a comparison report export. It has no pose landmarks, so it can’t be imported — load the individual session files instead.');
  } else throw new ImportError('Not a ThrowLab file (unknown format).');
  if (entries.length > MAX_SESSIONS) throw new ImportError(`Too many sessions in one file (${entries.length}; limit ${MAX_SESSIONS}).`);
  const sessions = entries.map((e, i) => {
    const rec = parseEntry(e, i);
    const ver = rec.analysis!.version ?? 1;
    if (ver < ANALYSIS_VERSION) {
      const m = migrateRecord(rec);
      if (m.dropped || !m.record.analysis) throw new ImportError(`“${rec.name}” uses an old analysis format that can’t be upgraded.`);
      warnings.push(ver < 2
        ? `“${rec.name}” was saved with the old phase model and was upgraded (phases re-detected from landmarks).`
        : `“${rec.name}” was upgraded: its ball path was re-derived (starts with the ball in the hands, ends at release).`);
      return m.record;
    }
    // Current version: recompute the trimmed path from the stored inputs (validated above) so it is always consistent.
    rebuildBall(rec.analysis!);
    return rec;
  });
  return { sessions, source, warnings };
}

// ---------------------------------------------------------------- duplicates

export type DupMode = 'rename' | 'replace' | 'skip';
export interface ImportPlan { toWrite: SessionRecord[]; renamed: number; replaced: number; skipped: number; added: number }

export function findDuplicates(incoming: SessionRecord[], existing: SessionRecord[]) {
  const ids = new Set(existing.map((e) => e.id));
  return incoming.filter((s) => ids.has(s.id));
}

/** Decide what to write. "replace" keeps the existing record's video (JSON files never carry one). */
export function planImport(incoming: SessionRecord[], existing: SessionRecord[], mode: DupMode, newId: () => string): ImportPlan {
  const byId = new Map(existing.map((e) => [e.id, e]));
  const names = new Set(existing.map((e) => e.name));
  const plan: ImportPlan = { toWrite: [], renamed: 0, replaced: 0, skipped: 0, added: 0 };
  const seen = new Set<string>();
  for (const s0 of incoming) {
    let s = s0;
    if (seen.has(s.id)) s = { ...s, id: newId() };
    const old = byId.get(s.id);
    if (!old) { plan.toWrite.push(s); plan.added++; }
    else if (mode === 'skip') { plan.skipped++; continue; }
    else if (mode === 'replace') {
      plan.toWrite.push({ ...s, video: old.video, videoType: old.video ? old.videoType : s.videoType, thumb: s.thumb ?? old.thumb });
      plan.replaced++;
    } else {
      let name = `${s.name} (imported)`; let n = 2;
      while (names.has(name)) name = `${s.name} (imported ${n++})`;
      s = { ...s, id: newId(), name }; plan.toWrite.push(s); plan.renamed++;
    }
    names.add(s.name); seen.add(s.id);
  }
  return plan;
}
