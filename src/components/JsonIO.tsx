import { CheckSquare, FileJson, FolderOpen, Save, Square, VideoOff } from 'lucide-react';
import { useRef, useState } from 'react';
import { SessionRecord } from '../analysis/types';
import { db, newId } from '../lib/db';
import { exportLibraryJSON } from '../lib/exporters';
import { DupMode, findDuplicates, ImportError, jsonFilename, ParsedFile, parseThrowLabJSON, planImport } from '../lib/jsonio';
import { fmtDate } from '../lib/format';
import { downloadBlob } from '../lib/video';
import { useStore } from '../store';
import { Modal, Segmented, useToast } from './ui';

export const NO_VIDEO_NOTE = 'Videos are never included in JSON files. After loading, the session plays in Motion only mode — use “Attach video” to re-link the original clip.';

/** Read a picked/dropped file and validate it. */
export async function readJsonFile(f: File): Promise<ParsedFile> {
  if (!/\.json$/i.test(f.name) && f.type !== 'application/json') throw new ImportError('Please choose a .json file saved by ThrowLab.');
  return parseThrowLabJSON(await f.text(), f.size);
}

export function useJsonImport() {
  const toast = useToast();
  const [pending, setPending] = useState<{ file: string; parsed: ParsedFile } | null>(null);
  const open = async (f: File) => {
    try { setPending({ file: f.name, parsed: await readJsonFile(f) }); }
    catch (e) { toast(e instanceof ImportError ? `Can’t import ${f.name}: ${e.message}` : `Can’t import ${f.name}: unexpected error`, 'err'); }
  };
  return { pending, open, close: () => setPending(null) };
}

export function LoadJsonButton({ onFile, className = 'btn sm' }: { onFile: (f: File) => void; className?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button className={className} onClick={() => ref.current?.click()} title="Load a ThrowLab .json file (or drop it on the library)"><FolderOpen size={14} />Load JSON</button>
      <input ref={ref} type="file" accept=".json,application/json" hidden data-testid="json-input" aria-label="Load JSON file"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f); }} />
    </>
  );
}

export function ImportDialog({ file, parsed, onClose }: { file: string; parsed: ParsedFile; onClose: () => void }) {
  const { sessions, refresh, go } = useStore();
  const toast = useToast();
  const dups = findDuplicates(parsed.sessions, sessions);
  const [mode, setMode] = useState<DupMode>('rename');
  const [busy, setBusy] = useState(false);
  const doImport = async () => {
    setBusy(true);
    try {
      const plan = planImport(parsed.sessions, sessions, mode, newId);
      for (const r of plan.toWrite) await db.put(r);
      await refresh();
      const parts = [plan.added && `${plan.added} added`, plan.renamed && `${plan.renamed} renamed`, plan.replaced && `${plan.replaced} replaced`, plan.skipped && `${plan.skipped} skipped`].filter(Boolean);
      toast(`Imported from ${file}: ${parts.join(', ') || 'nothing to import'}`);
      onClose();
      if (plan.toWrite.length === 1) go({ name: 'library', tab: plan.toWrite[0].kind });
    } catch (e: any) {
      toast(`Import failed: ${e?.message ?? e}`, 'err');
    } finally { setBusy(false); }
  };
  const n = parsed.sessions.length;
  return (
    <Modal title={`Import ${n} ${n === 1 ? 'session' : 'sessions'}?`} icon={<FileJson size={20} color="var(--accent)" />} onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={busy} onClick={doImport}>{busy ? 'Importing…' : 'Import'}</button>
    </>}>
      <div className="faint" style={{ fontSize: 12, marginBottom: 10 }}>{file} · {parsed.source}</div>
      <ul className="import-list" aria-label="Sessions in file">
        {parsed.sessions.map((s) => <ImportRow key={s.id + s.name} s={s} dup={dups.includes(s)} />)}
      </ul>
      {parsed.warnings.map((w) => <div key={w} className="note" style={{ marginTop: 10 }}>{w}</div>)}
      <div className="note info" style={{ marginTop: 10 }}><VideoOff size={16} /><span>{NO_VIDEO_NOTE}</span></div>
      {dups.length > 0 && (
        <div className="field" style={{ marginTop: 14 }}>
          <label className="label">{dups.length} already in your library — what should happen?</label>
          <Segmented<DupMode> value={mode} onChange={setMode} ariaLabel="Duplicate handling" options={[
            { value: 'rename', label: 'Keep both' }, { value: 'replace', label: 'Replace' }, { value: 'skip', label: 'Skip' },
          ]} />
          <div className="faint" style={{ fontSize: 12, marginTop: 6 }}>
            {mode === 'rename' ? 'Imported copies get “(imported)” added to the name.' : mode === 'replace' ? 'Existing analyses are overwritten; their attached videos are kept.' : 'Sessions already in the library are left unchanged.'}
          </div>
        </div>
      )}
    </Modal>
  );
}

function ImportRow({ s, dup }: { s: SessionRecord; dup: boolean }) {
  const a = s.analysis!;
  return (
    <li className="import-row">
      {s.thumb ? <img src={s.thumb} alt="" /> : <div className="ph"><FileJson size={18} /></div>}
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="scard-title" title={s.name}>{s.name}</div>
        <div className="faint" style={{ fontSize: 12 }}>{s.athlete ? `${s.athlete} · ` : ''}{fmtDate(s.createdAt)} · {a.fps} fps · {a.handedness}-handed · {a.frames.length} frames · {a.phases.length} phases</div>
        <div className="row wrap" style={{ gap: 6, marginTop: 4 }}>
          {s.kind === 'reference' ? <span className="badge ref">Reference</span> : <span className="badge user">My throw</span>}
          <span className="badge">No video</span>
          {s.isDemo && <span className="badge demo">Demo</span>}
          {dup && <span className="badge low">Already in library</span>}
        </div>
      </div>
    </li>
  );
}

export function SaveLibraryDialog({ onClose }: { onClose: () => void }) {
  const { sessions } = useStore();
  const toast = useToast();
  const items = sessions.filter((s) => s.analysis);
  const [sel, setSel] = useState<Set<string>>(() => new Set(items.map((s) => s.id)));
  const flip = (id: string) => setSel((x) => { const n = new Set(x); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const all = sel.size === items.length;
  const save = () => {
    const chosen = items.filter((s) => sel.has(s.id));
    downloadBlob(exportLibraryJSON(chosen), jsonFilename(chosen.length === 1 ? chosen[0].name : 'library'));
    toast(`Saved ${chosen.length} ${chosen.length === 1 ? 'session' : 'sessions'} to JSON`);
    onClose();
  };
  return (
    <Modal title="Save library as JSON" icon={<Save size={20} color="var(--accent)" />} onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!sel.size} onClick={save}><Save size={15} />Save {sel.size} {sel.size === 1 ? 'session' : 'sessions'}</button>
    </>}>
      <div className="row" style={{ marginBottom: 8 }}>
        <button className="btn ghost sm" onClick={() => setSel(all ? new Set() : new Set(items.map((s) => s.id)))}>{all ? <CheckSquare size={14} /> : <Square size={14} />}{all ? 'Deselect all' : 'Select all'}</button>
        <div className="sp" /><span className="faint" style={{ fontSize: 12 }}>{items.length} analyzed clips</span>
      </div>
      <ul className="import-list">
        {items.map((s) => (
          <li key={s.id} className="import-row">
            <label className="row grow" style={{ cursor: 'pointer', minWidth: 0 }}>
              <input type="checkbox" checked={sel.has(s.id)} onChange={() => flip(s.id)} aria-label={`Include ${s.name}`} />
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="scard-title" title={s.name}>{s.name}</div>
                <div className="faint" style={{ fontSize: 12 }}>{s.kind === 'reference' ? 'Reference' : 'My throw'} · {fmtDate(s.createdAt)}</div>
              </div>
            </label>
          </li>
        ))}
      </ul>
      <div className="note info" style={{ marginTop: 10 }}><VideoOff size={16} /><span>Saves landmarks, phases, ball path and metrics. Videos are never included.</span></div>
    </Modal>
  );
}
