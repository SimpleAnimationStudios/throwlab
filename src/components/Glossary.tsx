import { BookOpen, Info, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { EVENT_META, MOMENT_META, PHASE_META } from '../analysis/types';
import { TERMS, TERM_BY_KEY, TermDef, VOCAB_NOTE } from '../lib/glossary';
import { useStore } from '../store';

const colorOf = (key: string): string =>
  (PHASE_META as Record<string, { color: string }>)[key]?.color ??
  (MOMENT_META as Record<string, { color: string }>)[key]?.color ??
  (EVENT_META as Record<string, { color: string }>)[key]?.color ?? '#9aa7b8';

/** Small (i) control that opens the definition popover for a phase, moment or event. */
export function InfoButton({ term, size = 13, label }: { term: string; size?: number; label?: string }) {
  const { openTerm } = useStore();
  const def = TERM_BY_KEY[term];
  if (!def) return null;
  return (
    <button
      type="button"
      className="info-btn"
      aria-label={`What is ${label ?? def.label}?`}
      title={`What is ${def.label}?`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        openTerm({ key: term, anchor: { x: r.left, y: r.top, w: r.width, h: r.height } });
      }}
    >
      <Info size={size} />
    </button>
  );
}

function TermBody({ d, compact }: { d: TermDef; compact?: boolean }) {
  return (
    <div className="term-body">
      <p className="term-def">{d.definition}</p>
      <div className="term-sec"><h5>Purpose</h5><p>{d.purpose}</p></div>
      {d.cues.length > 0 && <div className="term-sec"><h5>Cues</h5><ul>{d.cues.map((c) => <li key={c}>{c}</li>)}</ul></div>}
      {d.faults.length > 0 && <div className="term-sec"><h5>Common faults</h5><ul>{d.faults.map((c) => <li key={c}>{c}</li>)}</ul></div>}
      <div className="term-sec">
        <h5>Detection · <span className={`conf-${d.confidence.toLowerCase().replace(/[^a-z]/g, '')}`}>{d.confidence} confidence</span></h5>
        <p>{d.detection}</p>
        <p className="faint">{d.limits}</p>
      </div>
      {!compact && <div className="term-span">Timeline: {d.span}</div>}
    </div>
  );
}

/** Global popover (desktop) / bottom sheet (mobile) for the term opened via InfoButton. */
export function TermPopover() {
  const { term, openTerm, setGlossaryOpen } = useStore();
  const ref = useRef<HTMLDivElement>(null);
  // undefined = measuring (hidden, desktop size); null = mobile bottom sheet.
  const [pos, setPos] = useState<{ left: number; top: number } | null | undefined>(undefined);
  const d = term ? TERM_BY_KEY[term.key] : null;

  useEffect(() => {
    if (!term) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') openTerm(null); };
    const down = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) openTerm(null); };
    window.addEventListener('keydown', k);
    const id = setTimeout(() => window.addEventListener('pointerdown', down), 0);
    return () => { window.removeEventListener('keydown', k); clearTimeout(id); window.removeEventListener('pointerdown', down); };
  }, [term, openTerm]);

  useLayoutEffect(() => { setPos(undefined); }, [term]);
  useLayoutEffect(() => {
    if (!term || !ref.current || pos !== undefined) return;
    const el = ref.current, W = window.innerWidth, H = window.innerHeight;
    if (W <= 760 || !term.anchor) { setPos(null); return; }
    const w = el.offsetWidth, h = el.offsetHeight, a = term.anchor;
    const left = Math.min(Math.max(12, a.x + a.w / 2 - w / 2), W - w - 12);
    let top = a.y + a.h + 8;
    if (top + h > H - 12) top = Math.max(12, a.y - h - 8);
    if (top + h > H - 12) top = Math.max(12, H - h - 12);
    setPos({ left, top });
  }, [term, pos]);

  if (!term || !d) return null;
  return (
    <div className="term-pop-wrap">
      <div ref={ref} className={`term-pop ${pos === null ? 'sheet' : ''}`} role="dialog" aria-label={`${d.label} definition`}
        style={pos ? { left: pos.left, top: pos.top } : pos === undefined ? { left: 0, top: 0, visibility: 'hidden' } : undefined}>
        <div className="term-h">
          <i className="dot" style={{ background: colorOf(d.key) }} />
          <div className="grow">
            <div className="term-title">{d.label}</div>
            <div className="term-kind">{d.kind === 'event' ? 'Event marker' : d.kind === 'moment' ? 'Moment (time only)' : 'Phase'}{d.lane ? ` · ${d.lane}` : ''}</div>
          </div>
          <button className="btn ghost icon sm" onClick={() => openTerm(null)} aria-label="Close"><X size={15} /></button>
        </div>
        <div className="term-scroll"><TermBody d={d} compact /></div>
        <div className="term-f">
          <span className="faint">Your vocabulary — coaches differ.</span>
          <button className="btn sm ghost" onClick={() => { openTerm(null); setGlossaryOpen(true); setTimeout(() => document.getElementById(`gl-${d.key}`)?.scrollIntoView({ block: 'start' }), 60); }}>
            <BookOpen size={14} />Glossary
          </button>
        </div>
      </div>
    </div>
  );
}

/** Right-side drawer listing every term, grouped by lane. */
export function GlossaryDrawer() {
  const { glossaryOpen, setGlossaryOpen } = useStore();
  useEffect(() => {
    if (!glossaryOpen) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setGlossaryOpen(false); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [glossaryOpen, setGlossaryOpen]);
  if (!glossaryOpen) return null;
  const groups: { title: string; items: TermDef[] }[] = [
    { title: 'Footwork lane', items: TERMS.filter((t) => t.kind !== 'event' && t.lane === 'Footwork') },
    { title: 'Body lane', items: TERMS.filter((t) => t.kind !== 'event' && t.lane === 'Body') },
    { title: 'Arm lane', items: TERMS.filter((t) => t.kind !== 'event' && t.lane === 'Arm') },
    { title: 'Event markers (lines across all lanes)', items: TERMS.filter((t) => t.kind === 'event') },
  ];
  return (
    <div className="drawer-ov" onMouseDown={(e) => { if (e.target === e.currentTarget) setGlossaryOpen(false); }}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="Glossary">
        <div className="drawer-h">
          <BookOpen size={18} />
          <h2 className="h2 grow">Glossary</h2>
          <button className="btn ghost icon sm" onClick={() => setGlossaryOpen(false)} aria-label="Close glossary"><X size={16} /></button>
        </div>
        <div className="drawer-b">
          <div className="vocab-note">{VOCAB_NOTE}</div>
          {groups.map((g) => (
            <section key={g.title} className="gl-group">
              <h4>{g.title}</h4>
              {g.items.map((d) => (
                <details key={d.key} id={`gl-${d.key}`} className="gl-item" open={d.kind !== 'event'}>
                  <summary>
                    <i className={d.kind === 'moment' ? 'diamond' : 'dot'} style={{ background: colorOf(d.key) }} />
                    <span className="grow">{d.label}</span>
                    <span className="faint gl-span">{d.kind === 'moment' ? 'moment' : d.kind === 'event' ? 'marker' : 'phase'}</span>
                  </summary>
                  <TermBody d={d} />
                </details>
              ))}
            </section>
          ))}
          <p className="faint" style={{ fontSize: 11.5 }}>Sources and the full research write-up: docs/terminology-v2.md in the project.</p>
        </div>
      </aside>
    </div>
  );
}
