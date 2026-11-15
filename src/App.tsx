import { BookOpen, Camera, GitCompareArrows, HelpCircle, LayoutGrid, Plus } from 'lucide-react';
import { GlossaryDrawer, TermPopover } from './components/Glossary';
import { useEffect } from 'react';
import { HelpPanel } from './components/HelpPanel';
import { Logo, ToastProvider } from './components/ui';
import { StoreProvider, useStore } from './store';
import { CaptureView } from './views/CaptureView';
import { CompareView } from './views/CompareView';
import { LibraryView } from './views/LibraryView';
import { ProcessingView } from './views/ProcessingView';
import { SessionView } from './views/SessionView';

export function App() {
  return (
    <ToastProvider>
      <StoreProvider>
        <Shell />
      </StoreProvider>
    </ToastProvider>
  );
}

function Shell() {
  const { route, go, settings, setSettings, helpOpen, setHelpOpen, setGlossaryOpen } = useStore();
  const welcome = !settings.onboarded;

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) return;
      if (e.key === '?') setHelpOpen(true);
      if (e.key === 'g' || e.key === 'G') setGlossaryOpen(true);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [setHelpOpen, setGlossaryOpen]);

  const nav = [
    { key: 'library', label: 'Library', icon: <LayoutGrid size={16} />, on: () => go({ name: 'library' }), active: route.name === 'library' || route.name === 'session' },
    { key: 'capture', label: 'Capture', icon: <Camera size={16} />, on: () => go({ name: 'capture' }), active: route.name === 'capture' || route.name === 'process' },
    { key: 'compare', label: 'Compare', icon: <GitCompareArrows size={16} />, on: () => go({ name: 'compare' }), active: route.name === 'compare' },
  ];

  return (
    <div className="app" data-route={route.name}>
      <header className="header">
        <div className="brand" onClick={() => go({ name: 'library' })} role="link" aria-label="ThrowLab home">
          <div className="brand-mark"><Logo /></div>
          <span>ThrowLab</span><small>QB Mechanics</small>
        </div>
        <nav className="nav">
          {nav.map((n) => <button key={n.key} className={n.active ? 'active' : ''} onClick={n.on}>{n.icon}{n.label}</button>)}
        </nav>
        <div className="header-spacer" />
        <button className="btn ghost sm" onClick={() => setGlossaryOpen(true)} title="Glossary of phases and events (G)" aria-label="Glossary"><BookOpen size={16} /><span className="hide-mobile">Glossary</span></button>
        <button className="btn ghost icon" onClick={() => setHelpOpen(true)} title="Help & filming tips (?)" aria-label="Help"><HelpCircle size={18} /></button>
        <button className="btn primary sm hide-mobile" onClick={() => go({ name: 'capture' })}><Plus size={15} />New throw</button>
      </header>
      <main className="main">
        {route.name === 'library' && <LibraryView initialTab={route.tab} />}
        {route.name === 'capture' && <CaptureView initialKind={route.kind} />}
        {route.name === 'process' && <ProcessingView id={route.id} />}
        {route.name === 'session' && <SessionView id={route.id} />}
        {route.name === 'compare' && <CompareView a={route.a} b={route.b} />}
      </main>
      <nav className="tabbar">
        <button className={nav[0].active ? 'active' : ''} onClick={nav[0].on}><LayoutGrid size={20} />Library</button>
        <button onClick={nav[1].on}><span className="cap"><Camera size={20} /></span></button>
        <button className={nav[2].active ? 'active' : ''} onClick={nav[2].on}><GitCompareArrows size={20} />Compare</button>
        <button onClick={() => setHelpOpen(true)}><HelpCircle size={20} />Help</button>
      </nav>
      <TermPopover />
      <GlossaryDrawer />
      {(helpOpen || welcome) && <HelpPanel welcome={welcome && !helpOpen} onClose={() => { setHelpOpen(false); if (welcome) setSettings({ onboarded: true }); }} />}
    </div>
  );
}
