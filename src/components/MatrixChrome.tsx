import { useEffect, useState } from 'react';
import { Activity, ArrowUpRight, Bookmark, BriefcaseBusiness, Check, Crosshair, Command, Inbox, Plus, Radio, RefreshCw, Rss, Settings2, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import { db } from '../infra/storage/db';
import type { Article, Source, StoredTopic } from '../infra/storage/types';
import { Button, StatusDot } from './ui';

/** Top-level dashboard workspaces. */
export type Workspace = 'feed' | 'opportunities' | 'products';

export function openControlRoom() {
  if (typeof globalThis.chrome?.runtime?.openOptionsPage === 'function') void chrome.runtime.openOptionsPage();
  else window.location.href = '/options.html';
}

export function MatrixHeader() {
  const [workspace, setWorkspace] = useState<Workspace>('feed');
  useEffect(() => { const sync = (event: Event) => setWorkspace((event as CustomEvent<Workspace>).detail); window.addEventListener('signal-workspace', sync); return () => window.removeEventListener('signal-workspace', sync); }, []);
  return <header className="topbar" data-depth="4">
    <a className="brand-lockup" href="./newtab.html" aria-label="MORPHIOSE home">
      <span className="brand-mark" aria-hidden="true"><Activity size={23} strokeWidth={2} /></span>
      <span className="brand-wordmark">MORPHIOSE<small>YOUR PRIVATE INTELLIGENCE NETWORK</small></span>
    </a>
    <span className="header-shortcut"><Command size={13} /> Curated by you. Controlled by you.</span>
    <nav className="workspace-switcher" aria-label="Workspace"><button aria-pressed={workspace === 'feed'} onClick={() => window.dispatchEvent(new CustomEvent('signal-workspace', { detail: 'feed' }))}>Feed</button><button aria-pressed={workspace === 'opportunities'} onClick={() => window.dispatchEvent(new CustomEvent('signal-workspace', { detail: 'opportunities' }))}><BriefcaseBusiness size={14} />Opportunities</button><button aria-pressed={workspace === 'products'} onClick={() => window.dispatchEvent(new CustomEvent('signal-workspace', { detail: 'products' }))}><Crosshair size={14} />Product Hunting</button></nav>
    <div className="topbar-actions"><StatusDot label="Local-first" /><button className="icon-button" aria-label="Settings" onClick={openControlRoom}><Settings2 size={18} /></button></div>
  </header>;
}

type FeedFilter = 'all' | 'latest' | 'unread' | 'saved';
export function MatrixSidebar() {
  const [counts, setCounts] = useState({ all: 0, unread: 0, saved: 0 });
  const [topics, setTopics] = useState<StoredTopic[]>([]);
  const [active, setActive] = useState<FeedFilter>('all');
  const [workspace, setWorkspace] = useState<Workspace>('feed');
  const [topic, setTopic] = useState('all');
  useEffect(() => {
    let mounted = true;
    const load = async () => {
      const [articles, states, configured] = await Promise.all([db.articles.toArray(), db.articleStates.toArray(), db.topics.toArray()]);
      const stateMap = new Map(states.map((state) => [state.articleId, state]));
      const visible = articles.filter((article) => stateMap.get(article.id)?.state !== 'hidden' && (!article.clusterId || article.isClusterPrimary !== false));
      if (mounted) { setCounts({ all: visible.length, unread: visible.filter((article) => stateMap.get(article.id)?.state !== 'read').length, saved: visible.filter((article) => stateMap.get(article.id)?.saved).length }); setTopics(configured.filter((item) => item.enabled)); }
    };
    const syncFilter = (event: Event) => setActive((event as CustomEvent<FeedFilter>).detail);
    const syncWorkspace = (event: Event) => setWorkspace((event as CustomEvent<Workspace>).detail);
    const syncTopic = (event: Event) => setTopic((event as CustomEvent<string>).detail);
    void load();
    window.addEventListener('signal-refresh-complete', load);
    window.addEventListener('signal-state-changed', load);
    window.addEventListener('signal-filter', syncFilter);
    window.addEventListener('signal-workspace', syncWorkspace);
    window.addEventListener('signal-topic-filter', syncTopic);
    return () => { mounted = false; window.removeEventListener('signal-refresh-complete', load); window.removeEventListener('signal-state-changed', load); window.removeEventListener('signal-filter', syncFilter); window.removeEventListener('signal-workspace', syncWorkspace); window.removeEventListener('signal-topic-filter', syncTopic); };
  }, []);
  function select(value: FeedFilter) { setWorkspace('feed'); window.dispatchEvent(new CustomEvent('signal-workspace', { detail: 'feed' })); window.dispatchEvent(new CustomEvent('signal-filter', { detail: value })); }
  return <aside className="sidebar" aria-label="Matrix navigation" data-depth="4">
    <div className="sidebar-heading">WORKSPACE <span className="nav-count">01</span></div>
    <nav aria-label="Reading views">
      <button className={`nav-item ${workspace === 'feed' && active === 'all' ? 'nav-active' : ''}`} aria-pressed={workspace === 'feed' && active === 'all'} onClick={() => { setWorkspace('feed'); window.dispatchEvent(new CustomEvent('signal-workspace', { detail: 'feed' })); select('all'); }}><Inbox size={17} />Your feed<span className="nav-count">{counts.all}</span></button>
      <button className={`nav-item ${workspace === 'opportunities' ? 'nav-active' : ''}`} aria-pressed={workspace === 'opportunities'} onClick={() => { setWorkspace('opportunities'); window.dispatchEvent(new CustomEvent('signal-workspace', { detail: 'opportunities' })); }}><BriefcaseBusiness size={17} />Opportunities</button>
      <button className={`nav-item ${workspace === 'products' ? 'nav-active' : ''}`} aria-pressed={workspace === 'products'} onClick={() => { setWorkspace('products'); window.dispatchEvent(new CustomEvent('signal-workspace', { detail: 'products' })); }}><Crosshair size={17} />Product Hunting</button>
      <button className={`nav-item ${active === 'unread' ? 'nav-active' : ''}`} aria-pressed={active === 'unread'} onClick={() => select('unread')}><Radio size={17} />Unread<span className="nav-count">{counts.unread}</span></button>
      <button className={`nav-item ${active === 'saved' ? 'nav-active' : ''}`} aria-pressed={active === 'saved'} onClick={() => select('saved')}><Bookmark size={17} />Saved<span className="nav-count">{counts.saved}</span></button>
    </nav>
    <div className="sidebar-section-label">YOUR FREQUENCIES<button className="icon-button" aria-label="Manage topics" onClick={openControlRoom}><Plus size={14} /></button></div>
    <nav className="sidebar-topics" aria-label="Topics">
      <button className={`nav-item ${topic === 'all' ? 'topic-active' : ''}`} aria-pressed={topic === 'all'} onClick={() => window.dispatchEvent(new CustomEvent('signal-topic-filter', { detail: 'all' }))}><span className="topic-dot" />All topics</button>
      {topics.map((item) => <button key={item.id} className={`nav-item ${topic === item.id ? 'topic-active' : ''}`} aria-pressed={topic === item.id} onClick={() => window.dispatchEvent(new CustomEvent('signal-topic-filter', { detail: item.id }))}><span className="topic-dot" /><span dir="auto">{item.label}</span></button>)}
      {!topics.length && <p className="sidebar-hint">Tune your feed to the ideas that matter to you.</p>}
    </nav>
    <button className="nav-item" onClick={openControlRoom}><Plus size={16} />Add a source</button>
    <div className="sidebar-bottom"><div className="privacy-card"><ShieldCheck size={19} /><strong>Your mind. Your matrix.</strong><p>No ads. No tracking.<br />Your reading stays yours.</p></div><button className="nav-item" onClick={openControlRoom}><SlidersHorizontal size={16} />Control room<ArrowUpRight size={14} /></button><div className="sidebar-shortcuts"><kbd>J</kbd><kbd>K</kbd> navigate <kbd>/</kbd> search</div></div>
  </aside>;
}

export function MatrixHeading() {
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  async function refresh() {
    if (busy) return;
    if (!globalThis.chrome?.runtime?.sendMessage) { setStatus('Install the extension to refresh your sources.'); return; }
    setBusy(true); setStatus('Checking your sources…');
    try { const response = await chrome.runtime.sendMessage({ type: 'refresh' }); setStatus(response?.ok ? 'News resynced. Your local library is up to date.' : 'Some sources could not refresh. Check source health in settings.'); }
    catch { setStatus('Could not refresh. Your saved reading is still available.'); }
    finally { setBusy(false); window.dispatchEvent(new Event('signal-refresh-complete')); }
  }
  const date = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric' }).format(new Date());
  return <section className="content-heading" aria-label="Your daily intelligence">
    <div className="hero-copy" data-depth="4"><span className="eyebrow hero-kicker"><span className="status-dot status-online" />{date} / PERSONAL INTELLIGENCE</span><h1>There is a signal.<br /><span>Beyond the noise.</span></h1><p className="lede">The sources you trust. The ideas that move you.<br />News syncs on your schedule (Settings → Auto-sync), checking only sources that are due; resync whenever you choose.</p><div className="heading-action"><Button onClick={() => void refresh()} disabled={busy}><RefreshCw size={14} className={busy ? 'refresh-spinning' : ''} />{busy ? 'Resyncing…' : 'Resync news'}</Button><span className="hero-local"><ShieldCheck size={13} />Saved in this browser</span></div>{status && <span className="action-status" role="status">{status}</span>}</div>
    <div className="matrix-art" aria-hidden="true"><div className="matrix-code" data-depth="0">{Array.from({ length: 12 }, (_, index) => <span key={index}>{['0101 ネ ハ 01 ム 10 リ 001 ナ 10', 'ラ 101 ミ 0 ヒ 11 コ 010 ツ 01', '10 ワ 011 シ 01 モ 10 ク 001'][index % 3]}</span>)}</div><div className="matrix-orbit" data-depth="1" /><div className="matrix-core" data-depth="3"><Activity size={62} strokeWidth={1} /></div><span className="matrix-caption">FOLLOW THE SIGNAL_</span></div>
  </section>;
}

export function MatrixRail({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState({ total: 0, read: 0, saved: 0 });
  const [sources, setSources] = useState<Source[]>([]);
  useEffect(() => {
    let mounted = true;
    const load = async () => {
      const [articles, states, nextSources] = await Promise.all([db.articles.toArray(), db.articleStates.toArray(), db.sources.toArray()]);
      const stateMap = new Map(states.map((state) => [state.articleId, state]));
      const visible: Article[] = articles.filter((article) => stateMap.get(article.id)?.state !== 'hidden' && (!article.clusterId || article.isClusterPrimary !== false));
      if (mounted) { setData({ total: visible.length, read: visible.filter((article) => stateMap.get(article.id)?.state === 'read').length, saved: visible.filter((article) => stateMap.get(article.id)?.saved).length }); setSources(nextSources.filter((item) => item.enabled)); }
    };
    // This analytics rail is secondary to the feed. Let the first page of
    // cached articles render before scanning the full local library for totals.
    const idleLoad = window.setTimeout(() => { void load(); }, 350);
    window.addEventListener('signal-refresh-complete', load); window.addEventListener('signal-state-changed', load);
    return () => { mounted = false; window.clearTimeout(idleLoad); window.removeEventListener('signal-refresh-complete', load); window.removeEventListener('signal-state-changed', load); };
  }, []);
  const percentage = data.total ? Math.round(data.read / data.total * 100) : 0;
  return <aside className="insight-rail" aria-label="Reading overview" data-depth="4"><div className="rail-heading"><Activity size={15} />THE PULSE<span className="status-dot status-online" /></div><section className="rail-overview"><span className="eyebrow">YOUR READING SPACE</span><div className="rail-stat"><strong>{data.total - data.read}</strong><span>signals to explore</span></div><div className="reading-meter"><span>Reading progress<strong>{percentage}%</strong></span><progress value={data.read} max={data.total || 1} aria-label="Reading progress" /></div><div className="rail-totals"><span><Check size={13} />{data.read} read</span><span><Bookmark size={13} />{data.saved} saved</span></div></section>{children}<section className="rail-section"><div className="rail-heading"><Rss size={14} />SOURCE NETWORK<span>{sources.length}</span></div>{sources.slice(0, 5).map((source) => <button key={source.id} className="rail-source" onClick={openControlRoom} title={source.lastError || (source.lastSuccessAt ? 'Fetched successfully' : 'Awaiting first fetch')}><span className={`rail-source-dot ${source.lastError ? 'source-error' : source.lastSuccessAt ? 'source-healthy' : ''}`} /><span>{source.displayName}</span><ArrowUpRight size={13} /></button>)}{!sources.length && <p className="rail-note">Your network starts with one trusted source.</p>}<button className="rail-manage" onClick={openControlRoom}>Manage sources<ArrowUpRight size={13} /></button></section><div className="rail-footer"><ShieldCheck size={16} /><span>LOCAL-FIRST. ALWAYS YOURS.<br /><small>Built for a more intentional internet.</small></span></div></aside>;
}
