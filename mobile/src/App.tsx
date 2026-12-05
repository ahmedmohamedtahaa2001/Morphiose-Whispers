import { lazy, Suspense, useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { BriefcaseBusiness, Crosshair, Inbox, Plus, Waves } from 'lucide-react';
import { App as NativeApp } from '@capacitor/app';
import { FeedScreen } from './screens/feed/FeedScreen';
import { CaptureSheet, type CaptureDraft } from './screens/CaptureSheet';
import type { ControlSection } from './screens/ControlRoom';
import { emit, haptic, pendingRoute, popBackHandler, toast, useBus, type Toast } from './ui/hooks';
import { Scramble, prefersReducedMotion } from './ui/motion';
import { badgeText } from './platform/chrome-shim';
import { isNative, listenForShares, parseShare } from './platform/native';
import { releaseMemoryWhenHidden } from '../../src/features/memory';

// Route-level code splitting (senior-frontend vite-spa profile): only Feed ships in the first chunk.
const PulseScreen = lazy(() => import('./screens/PulseScreen').then((module) => ({ default: module.PulseScreen })));
const JobsScreen = lazy(() => import('./screens/JobsScreen').then((module) => ({ default: module.JobsScreen })));
const HuntScreen = lazy(() => import('./screens/HuntScreen').then((module) => ({ default: module.HuntScreen })));
const ControlRoom = lazy(() => import('./screens/ControlRoom').then((module) => ({ default: module.ControlRoom })));

type Tab = 'feed' | 'pulse' | 'jobs' | 'hunt';
const TABS: Array<{ id: Tab; label: string; icon: typeof Inbox }> = [{ id: 'feed', label: 'Feed', icon: Inbox }, { id: 'pulse', label: 'Pulse', icon: Waves }, { id: 'jobs', label: 'Jobs', icon: BriefcaseBusiness }, { id: 'hunt', label: 'Hunt', icon: Crosshair }];

export function App() {
  const [tab, setTab] = useState<Tab>('feed');
  const [visited, setVisited] = useState<Set<Tab>>(() => new Set(['feed']));
  const [control, setControl] = useState<{ section?: ControlSection }>();
  const [capture, setCapture] = useState<{ open: boolean; draft?: CaptureDraft }>({ open: false });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [badge, setBadge] = useState(badgeText());
  const [online, setOnline] = useState(navigator.onLine);
  // Two minutes in the background gives the in-memory caches (search index, ranking, decorations) back.
  useEffect(() => releaseMemoryWhenHidden(2 * 60_000), []);
  useEffect(() => {
    const sync = () => { setOnline(navigator.onLine); if (navigator.onLine) toast('Back online.', { tone: 'ok' }); };
    window.addEventListener('online', sync); window.addEventListener('offline', sync);
    return () => { window.removeEventListener('online', sync); window.removeEventListener('offline', sync); };
  }, []);
  const [intro, setIntro] = useState<'show' | 'lift' | 'done'>(() => prefersReducedMotion() ? 'done' : 'show');

  function go(next: Tab) {
    if (next === tab) { if (next === 'feed') emit('morphiose-feed-top'); return; }
    haptic.tap();
    setVisited((current) => current.has(next) ? current : new Set([...current, next]));
    setTab(next);
  }

  // Intro: curtain lift (epic-design loading screen) — brief, once per cold start.
  useEffect(() => {
    if (intro === 'done') return;
    const lift = setTimeout(() => setIntro('lift'), 950);
    const done = setTimeout(() => setIntro('done'), 1900);
    return () => { clearTimeout(lift); clearTimeout(done); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useBus<string>('morphiose-navigate', (target) => {
    if (!target) return;
    if (target.startsWith('control')) { setControl({ section: (target.split(':')[1] as ControlSection | undefined) }); return; }
    if (target.startsWith('jobs:')) { setControl(undefined); pendingRoute.jobsView = target.split(':')[1]; go('jobs'); emit('morphiose-jobs-view', pendingRoute.jobsView); return; }
    setControl(undefined);
    go(target === 'insights' ? 'pulse' : (TABS.some((item) => item.id === target) ? target as Tab : 'feed'));
  });
  useBus<string>('morphiose-badge', (text) => setBadge(text));
  useBus<Toast>('morphiose-toast', (next) => {
    setToasts((current) => [...current.slice(-2), next]);
    setTimeout(() => setToasts((current) => current.filter((item) => item.id !== next.id)), next.action ? 5200 : 3400);
  });

  // Android share target → capture sheet.
  useEffect(() => {
    void listenForShares((share) => {
      const parsed = parseShare(share);
      if (!parsed.url && !parsed.highlight) { toast('Nothing to save in that share.'); return; }
      setCapture({ open: true, draft: { ...parsed, via: parsed.highlight ? 'context-selection' : 'context-link' } });
    });
  }, []);

  // Android back: close the top sheet/overlay → return to Feed → leave the app.
  useEffect(() => {
    if (!isNative()) return;
    const handle = NativeApp.addListener('backButton', () => {
      if (popBackHandler()) return;
      if (tab !== 'feed') { go('feed'); return; }
      void NativeApp.minimizeApp();
    });
    return () => { void handle.then((listener) => listener.remove()); };
  });

  return <>
    <div className="ambient" aria-hidden="true" data-depth="0"><div className="ambient-grid" /><div className="ambient-glow g1" data-depth="1" /><div className="ambient-glow g2" data-depth="1" /><div className="ambient-noise" /></div>
    <a className="skip-link" href="#main-content" onClick={(event) => { event.preventDefault(); document.querySelector<HTMLElement>('.screen:not(.is-hidden) .feed-controls button, .screen:not(.is-hidden) .subnav button, .screen:not(.is-hidden) .stack button')?.focus(); }}>Skip to content</a>
    <main className="app" id="main-content">
      <FeedScreen active={tab === 'feed'} />
      <Suspense fallback={null}>
        {visited.has('pulse') && <PulseScreen active={tab === 'pulse'} />}
        {visited.has('jobs') && <JobsScreen active={tab === 'jobs'} />}
        {visited.has('hunt') && <HuntScreen active={tab === 'hunt'} />}
      </Suspense>
    </main>

    <nav className="tabbar" aria-label="Workspaces">
      {TABS.slice(0, 2).map((item) => <TabButton key={item.id} item={item} active={tab === item.id} onClick={() => go(item.id)} />)}
      <button type="button" className="fab" aria-label="Save a link" onClick={() => { haptic.press(); setCapture({ open: true }); }}><Plus size={26} strokeWidth={2.4} /></button>
      {TABS.slice(2).map((item) => <TabButton key={item.id} item={item} active={tab === item.id} badge={item.id === 'jobs' ? badge : undefined} onClick={() => go(item.id)} />)}
    </nav>

    <CaptureSheet open={capture.open} draft={capture.draft} onClose={() => setCapture({ open: false })} />
    {control && <Suspense fallback={null}><ControlRoom section={control.section} onClose={() => setControl(undefined)} /></Suspense>}

    {!online && <div className="net-banner" role="status"><WifiOff size={15} /><span>You’re offline — downloaded articles still work</span><button type="button" onClick={() => { go('feed'); emit('signal-filter', 'offline'); }}>Open</button></div>}
    <div className="toasts" aria-live="polite">{toasts.map((item) => <div key={item.id} className={`toast ${item.tone ? `is-${item.tone}` : ''}`} role={item.tone === 'error' ? 'alert' : 'status'}><span>{item.text}</span>{item.action && <button type="button" onClick={() => { item.action?.run(); setToasts((current) => current.filter((other) => other.id !== item.id)); }}>{item.action.label}</button>}</div>)}</div>

    {intro !== 'done' && <div className={`curtain ${intro === 'lift' ? 'is-lifting' : ''}`} aria-hidden="true">
      <div className="curtain-half top" /><div className="curtain-half bottom" />
      <div className="curtain-logo"><span className="curtain-mark">M</span><Scramble className="curtain-word" text="MORPHIOSE" duration={700} /><span className="curtain-tag">FOLLOW THE SIGNAL_</span></div>
    </div>}
  </>;
}

function TabButton({ item, active, badge, onClick }: { item: (typeof TABS)[number]; active: boolean; badge?: string; onClick: () => void }) {
  const Icon = item.icon;
  return <button type="button" className={`tab ${active ? 'is-active' : ''}`} aria-current={active ? 'page' : undefined} onClick={onClick}>
    <Icon size={22} strokeWidth={active ? 2.2 : 1.8} />{item.label}{badge ? <span className="icon-badge" aria-label={`${badge} new`}>{badge}</span> : null}
  </button>;
}
