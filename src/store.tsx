import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { SessionKind, SessionRecord } from './analysis/types';
import { db } from './lib/db';
import { createDemoRecords } from './lib/demoData';
import { loadSettings, saveSettings, Settings } from './lib/settings';

export type Route =
  | { name: 'library'; tab?: SessionKind }
  | { name: 'capture'; kind?: SessionKind }
  | { name: 'process'; id: string }
  | { name: 'session'; id: string }
  | { name: 'compare'; a?: string; b?: string };

export function parseHash(h: string): Route {
  const parts = h.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  switch (parts[0]) {
    case 'capture': return { name: 'capture', kind: parts[1] === 'reference' ? 'reference' : 'session' };
    case 'process': return parts[1] ? { name: 'process', id: parts[1] } : { name: 'library' };
    case 'session': return parts[1] ? { name: 'session', id: parts[1] } : { name: 'library' };
    case 'compare': return { name: 'compare', a: parts[1] || undefined, b: parts[2] || undefined };
    case 'references': return { name: 'library', tab: 'reference' };
    default: return { name: 'library' };
  }
}

export function routeHash(r: Route): string {
  switch (r.name) {
    case 'library': return r.tab === 'reference' ? '#/references' : '#/';
    case 'capture': return `#/capture/${r.kind ?? 'session'}`;
    case 'process': return `#/process/${r.id}`;
    case 'session': return `#/session/${r.id}`;
    case 'compare': return `#/compare${r.a ? '/' + r.a : ''}${r.b ? '/' + r.b : ''}`;
  }
}

interface Store {
  route: Route;
  go: (r: Route, replace?: boolean) => void;
  sessions: SessionRecord[];
  loaded: boolean;
  refresh: () => Promise<void>;
  save: (r: SessionRecord) => Promise<void>;
  remove: (id: string) => Promise<void>;
  settings: Settings;
  setSettings: (s: Partial<Settings>) => void;
  loadDemo: () => Promise<void>;
  helpOpen: boolean;
  setHelpOpen: (v: boolean) => void;
}

const Ctx = createContext<Store>(null as unknown as Store);
export const useStore = () => useContext(Ctx);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState<Route>(() => parseHash(location.hash));
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [settings, setS] = useState<Settings>(loadSettings);
  const [helpOpen, setHelpOpen] = useState(false);

  useEffect(() => {
    const on = () => { setRoute(parseHash(location.hash)); window.scrollTo({ top: 0 }); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  const refresh = useCallback(async () => {
    try {
      setSessions(await db.list());
    } finally {
      setLoaded(true);
    }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const setSettings = useCallback((p: Partial<Settings>) => {
    setS((s) => { const n = { ...s, ...p }; saveSettings(n); return n; });
  }, []);

  const save = useCallback(async (r: SessionRecord) => { await db.put(r); await refresh(); }, [refresh]);
  const remove = useCallback(async (id: string) => {
    await db.delete(id);
    setS((s) => { if (s.activeReferenceId === id) { const n = { ...s, activeReferenceId: null }; saveSettings(n); return n; } return s; });
    await refresh();
  }, [refresh]);

  const loadDemo = useCallback(async () => {
    const recs = createDemoRecords();
    for (const r of recs) await db.put(r);
    setS((s) => { const n = { ...s, activeReferenceId: s.activeReferenceId ?? recs.find((r) => r.kind === 'reference')!.id }; saveSettings(n); return n; });
    await refresh();
  }, [refresh]);

  const go = useCallback((r: Route, replace?: boolean) => {
    const h = routeHash(r);
    if (replace) { history.replaceState(null, '', h); setRoute(parseHash(h)); }
    else location.hash = h;
  }, []);

  return (
    <Ctx.Provider value={{ route, go, sessions, loaded, refresh, save, remove, settings, setSettings, loadDemo, helpOpen, setHelpOpen }}>
      {children}
    </Ctx.Provider>
  );
}
