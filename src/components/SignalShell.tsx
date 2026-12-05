import { Archive, BookOpen, Bookmark, Check, CheckCheck, Flame, ExternalLink, RefreshCw, Rss, Search, EyeOff, RotateCcw, Trash2, Sparkles, Settings2, Globe2 } from 'lucide-react';
import { Button, Card, Chip, EmptyState, ErrorState } from './ui';
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { addSource, addTopic, removeSource, updateArticleState, updateSource } from '../infra/storage/repositories';
import { db } from '../infra/storage/db';
import type { Article, ArticleState, Source } from '../infra/storage/types';
import { validateSourceUrl } from '../core/source-url';
import { requestSourcePermission, requestSourcePermissions, revokeSourcePermission } from '../infra/browser/permissions';
import { sourceHealth } from '../features/sources/diagnostics';
import { DEFAULT_SOURCES, ensureDefaultSources } from '../features/sources/defaults';
import { matchFacets, type Facet } from '../features/search/facets';
import { decorateArticles } from '../features/feed-decorate';
import { releaseMemoryWhenHidden } from '../features/memory';
import { createDigestSnapshot } from '../features/digest';
import { recordBehaviorSignal } from '../features/ranking/adaptive';
import { rankForYou } from '../features/ranking/foryou';
import { trendingTags, type TrendingTag } from '../features/ranking/trending';
import { isAutoSync, startSyncBridge } from '../features/sync-bridge';
import { orderSimilarArticles, recommendRelatedArticles, type RelatedRecommendation } from '../features/ranking/similarity';
import { builtInSummarizerAvailability } from '../features/ai/built-in';
import { clearAiCredential, getAiCredential, saveAiCredential } from '../features/ai/credentials';
import type { SourcePreview } from '../features/ingestion/service';
import { MatrixHeader, MatrixSidebar, MatrixHeading, MatrixRail, type Workspace } from './MatrixChrome';
import { suggestArticleTags, tagsMatch, normalizeTagKey } from '../features/tagging/keywords';
import { PopupCapture } from './PopupCapture';
import { openReaderWindow } from '../infra/browser/reader-window';
// Opportunities is a separate workspace: load its code only when opened.
const Opportunities = lazy(() => import('./Opportunities').then((module) => ({ default: module.Opportunities })));
// Settings-only panels and rarely used actions load on demand, keeping them out of the new-tab bundle
// (the RSS/XML parser alone came in through the source preview).
const SyncCenter = lazy(() => import('./SyncCenter').then((module) => ({ default: module.SyncCenter })));
const NotionConnect = lazy(() => import('./NotionClipper').then((module) => ({ default: module.NotionConnect })));
const ReaderSettingsPanel = lazy(() => import('./ReaderSettings').then((module) => ({ default: module.ReaderSettingsPanel })));
const StorageControls = lazy(() => import('./StorageControls').then((module) => ({ default: module.StorageControls })));
const gemini = () => import('../features/ai/gemini');
const ProductHunting = lazy(() => import('./ProductHunting').then((module) => ({ default: module.ProductHunting })));
import { loadTasteProfile, type TasteProfile } from '../features/ranking/taste';
import { TastePanel } from './TastePanel';
import { ReadLaterPanel, RecapPanel } from './InsightsPanels';
import '../theme/shell.css';
import '../theme/matrix.css';

function openOptionsPage() { if (typeof chrome?.runtime?.openOptionsPage === 'function') void chrome.runtime.openOptionsPage(); else window.location.href = '/options.html'; }

function websiteHost(url: string): string { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return 'website'; } }

export function SignalShell({ surface }: { surface: 'dashboard' | 'popup' | 'sidepanel' | 'options' }) {
  const compact = surface !== 'dashboard';
  const [workspace, setWorkspace] = useState<Workspace>('feed');
  useEffect(() => { const onWorkspace = (event: Event) => setWorkspace((event as CustomEvent<Workspace>).detail); window.addEventListener('signal-workspace', onWorkspace); return () => window.removeEventListener('signal-workspace', onWorkspace); }, []);
  // Live updates: background syncs refresh every open page, and opening/returning to one syncs what is due.
  useEffect(() => surface === 'popup' ? undefined : startSyncBridge(), [surface]);
  // A tab left in the background gives its in-memory caches back after a few minutes.
  useEffect(() => releaseMemoryWhenHidden(), []);
  // Deep link (e.g. a follow-up notification → ?workspace=opportunities). Dispatched after every listener is attached.
  useEffect(() => { const target = new URLSearchParams(window.location.search).get('workspace'); if (target === 'opportunities' || target === 'products') { const timer = setTimeout(() => window.dispatchEvent(new CustomEvent('signal-workspace', { detail: target })), 0); return () => clearTimeout(timer); } return undefined; }, []);
  return <div data-surface={surface} className={`app-shell ${compact ? 'app-compact' : ''}`}>
    <a className="skip-link" href="#main-content">Skip to content</a>
    <MatrixHeader />
    {surface === 'options' ? <div className="settings-page"><header className="settings-hero"><div><span className="eyebrow">MORPHIOSE · CONTROL ROOM</span><h1>Settings</h1><p>Shape your signal stream, tune how it behaves, and keep your data yours.</p></div><span className="settings-hero-mark" aria-hidden="true">M</span></header><SettingsTabs /></div> : surface === 'popup' ? <PopupCapture /> : <>
      {surface === 'dashboard' && <MatrixSidebar />}
      {surface === 'dashboard' && workspace === 'opportunities' ? <Suspense fallback={<main id="main-content" className="main-content" aria-busy="true" />}><Opportunities /></Suspense> : surface === 'dashboard' && workspace === 'products' ? <Suspense fallback={<main id="main-content" className="main-content" aria-busy="true" />}><ProductHunting /></Suspense> : <Dashboard compact={surface === 'sidepanel'} />}
      {!compact && workspace === 'feed' && <MatrixRail><RecapPanel /><ReadLaterPanel /><TastePanel /><DigestPanel /></MatrixRail>}
    </>}
  </div>;
}






function FilterPanel() { const [sources, setSources] = useState<Source[]>([]); const [topics, setTopics] = useState<{ id: string; label: string; enabled: boolean }[]>([]); const [tags, setTags] = useState<string[]>([]); const [source, setSource] = useState('all'); const [topic, setTopic] = useState('all'); const [tag, setTag] = useState('all'); const [webQuery, setWebQuery] = useState(''); const [webStatus, setWebStatus] = useState(''); useEffect(() => { const load = async () => { const [nextSources, nextTopics, articles] = await Promise.all([db.sources.toArray(), db.topics.toArray(), db.articles.orderBy('fetchedAt').reverse().limit(400).toArray()]); setSources(nextSources.filter((item) => item.enabled)); setTopics(nextTopics.filter((item) => item.enabled)); setTags([...new Map(articles.flatMap((article) => suggestArticleTags({ title: article.title, excerpt: article.excerpt, categories: article.tags })).map((tag) => [normalizeTagKey(tag), tag] as const)).values()].sort((left, right) => left.localeCompare(right))); }; const syncTopic = (event: Event) => setTopic((event as CustomEvent<string>).detail); const syncTag = (event: Event) => setTag((event as CustomEvent<string>).detail); window.addEventListener('signal-topic-filter', syncTopic); window.addEventListener('signal-tag-filter', syncTag); void load(); window.addEventListener('signal-sources-changed', load); window.addEventListener('signal-refresh-complete', load); return () => { window.removeEventListener('signal-topic-filter', syncTopic); window.removeEventListener('signal-tag-filter', syncTag); window.removeEventListener('signal-sources-changed', load); window.removeEventListener('signal-refresh-complete', load); }; }, []); function chooseSource(value: string) { setSource(value); window.dispatchEvent(new CustomEvent('signal-source-filter', { detail: value })); } function chooseTopic(value: string) { setTopic(value); window.dispatchEvent(new CustomEvent('signal-topic-filter', { detail: value })); } function chooseTag(value: string) { setTag(value); window.dispatchEvent(new CustomEvent('signal-tag-filter', { detail: value })); } function searchWeb() { const term = webQuery.trim(); const chosen = sources.filter((item) => source === 'all' || item.id === source); const domains = chosen.map((item) => { try { return new URL(item.siteUrl || item.feedUrl).hostname.replace(/^www\./, ''); } catch { return ''; } }).filter(Boolean); if (!term || domains.length === 0) { setWebStatus(term ? 'Choose or add an approved website first.' : 'Enter a search term.'); return; } const scoped = domains.map((domain) => `site:${domain}`).join(' OR '); const url = `https://www.google.com/search?q=${encodeURIComponent(`(${scoped}) ${term}`)}`; setWebStatus(`Searching ${domains.length} approved node${domains.length === 1 ? '' : 's'}…`); if (typeof chrome !== 'undefined') void chrome.tabs.create({ url }); else window.open(url, '_blank', 'noopener,noreferrer'); } return <section className="filter-workspace" aria-label="Matrix search"><details className="web-search-disclosure"><summary><Search size={14} />Search the web<span>Within your approved sources ↗</span></summary><div className="search-chamber"><div className="search-chamber-head"><span className="filter-panel-label">SEARCH CHAMBER</span><span>Public web · approved nodes only</span></div><div className="web-search-row"><input aria-label="Search approved websites" value={webQuery} onChange={(event) => setWebQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') searchWeb(); }} placeholder="Search across your chosen websites…" /><button className="web-search-button" onClick={searchWeb}>Search web ↗</button></div></div></details><div className="filter-panel" aria-label="Feed filters"><label>Website<select aria-label="Filter by website" value={source} onChange={(event) => chooseSource(event.target.value)}><option value="all">All chosen websites</option>{sources.map((item) => <option value={item.id} key={item.id}>{item.displayName} · {websiteHost(item.siteUrl || item.feedUrl)}</option>)}</select></label><label>Topic<select aria-label="Filter by topic" value={topic} onChange={(event) => chooseTopic(event.target.value)}><option value="all">All topics</option>{topics.map((item) => <option value={item.id} key={item.id}>#{item.label}</option>)}</select></label><label>Tag<select aria-label="Filter by tag" value={tag} onChange={(event) => chooseTag(event.target.value)}><option value="all">All tags</option>{tags.map((item) => <option value={item} key={item}>#{item}</option>)}</select></label>{(source !== 'all' || topic !== 'all' || tag !== 'all') && <button className="filter-clear" onClick={() => { chooseSource('all'); chooseTopic('all'); chooseTag('all'); }}>Clear filters</button>}{webStatus && <span className="action-status" role="status">{webStatus}</span>}</div></section>; }

function Dashboard({ compact = false }: { compact?: boolean }) {
  const [taste, setTaste] = useState<TasteProfile | undefined>();
  useEffect(() => { let timer: ReturnType<typeof setTimeout> | undefined; const load = () => { void loadTasteProfile().then(setTaste).catch(() => undefined); }; const onChange = () => { clearTimeout(timer); timer = setTimeout(load, 250); }; load(); window.addEventListener('signal-taste-changed', onChange); return () => { clearTimeout(timer); window.removeEventListener('signal-taste-changed', onChange); }; }, []);
  const [articles, setArticles] = useState<Article[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [states, setStates] = useState<Record<string, ArticleState>>({});
  const [sourceNames, setSourceNames] = useState<Record<string, string>>({});
  const [topicNames, setTopicNames] = useState<Record<string, string>>({});
  const [query, setQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [topicFilter, setTopicFilter] = useState('all');
  const [tagFilter, setTagFilter] = useState('all');
  const [timeFilter, setTimeFilter] = useState<'all' | 'today' | 'week' | 'month'>('all');
  const [similarityFocus, setSimilarityFocus] = useState<{ articleId: string; mode: 'more' | 'less' }>();
  const [filter, setFilter] = useState<'all' | 'latest' | 'unread' | 'saved'>('all');
  const [displayCount, setDisplayCount] = useState(24);
  const [loadingMore, setLoadingMore] = useState(false);
  const pageOffset = useRef(0);
  const hasMorePages = useRef(true);
  const pageSize = 160;
  // Written straight to the bar's style: as React state it re-rendered the whole dashboard on every scroll frame.
  const progressBar = useRef<HTMLDivElement>(null);
  const [lastHidden, setLastHidden] = useState<string>();
  /** New articles from a background sync that arrived while the reader was scrolled down. */
  const [pendingSync, setPendingSync] = useState<number>();
  // Parity with the Android app. The ranking snapshot (states, opened) refreshes on page load and after a
  // sync only: this dashboard reloads its list after every state change, and a card marked read must not jump.
  const [rankSnapshot, setRankSnapshot] = useState<{ states: Record<string, ArticleState>; opened: Set<string> }>({ states: {}, opened: new Set() });
  const [trending, setTrending] = useState<TrendingTag[]>([]);
  const [lastVisit, setLastVisit] = useState<number>();
  const [lastSync, setLastSync] = useState<number>();
  const [undoRead, setUndoRead] = useState<{ ids: string[]; previous: Record<string, ArticleState['state']> }>();
  async function refreshRankSnapshot() {
    const [allStates, opened, recent, stored] = await Promise.all([db.articleStates.toArray(), db.signals.where('kind').equals('opened').toArray(), db.articles.where('fetchedAt').above(Date.now() - 10 * 86_400_000).toArray(), globalThis.chrome?.storage?.local.get('newsLastSyncAt')]);
    setRankSnapshot({ states: Object.fromEntries(allStates.map((state) => [state.articleId, state])), opened: new Set(opened.map((signal) => signal.articleId)) });
    setTrending(trendingTags(recent));
    if (typeof stored?.newsLastSyncAt === 'number') setLastSync(stored.newsLastSyncAt);
  }
  useEffect(() => {
    void refreshRankSnapshot().catch(() => undefined);
    // An automatic sync while the reader is scrolled down must not reshuffle the list under them.
    const onRefresh = (event: Event) => { if (isAutoSync(event) && window.scrollY > 400) return; void refreshRankSnapshot().catch(() => undefined); };
    window.addEventListener('signal-refresh-complete', onRefresh);
    // "New since your last visit": the previous time this page was left.
    void globalThis.chrome?.storage?.local.get('feedLastVisitAt').then((stored) => setLastVisit(typeof stored.feedLastVisitAt === 'number' ? stored.feedLastVisitAt : undefined));
    const leave = () => { if (document.visibilityState === 'hidden') void globalThis.chrome?.storage?.local.set({ feedLastVisitAt: Date.now() }); };
    document.addEventListener('visibilitychange', leave);
    return () => { window.removeEventListener('signal-refresh-complete', onRefresh); document.removeEventListener('visibilitychange', leave); };
  }, []);
  async function markShownRead() {
    const ids = visible.filter((article) => states[article.id]?.state !== 'read').map((article) => article.id);
    if (!ids.length) return;
    const previous = Object.fromEntries(ids.map((id) => [id, states[id]?.state ?? 'unread'] as const));
    // No per-article "read" learning signal: a bulk clear says nothing about taste.
    await Promise.all(ids.map((id) => updateArticleState(id, { state: 'read' })));
    setUndoRead({ ids, previous });
    await loadArticles(); window.dispatchEvent(new Event('signal-state-changed'));
  }
  async function undoMarkRead() {
    if (!undoRead) return;
    await Promise.all(undoRead.ids.map((id) => updateArticleState(id, { state: undoRead.previous[id] ?? 'unread' })));
    setUndoRead(undefined);
    await loadArticles(); window.dispatchEvent(new Event('signal-state-changed'));
  }
  const [searchIds, setSearchIds] = useState<Set<string>>();
  const [columns, setColumns] = useState(() => !compact && window.innerWidth >= 1100 ? 2 : 1);
  const feedRef = useRef<HTMLDivElement>(null);
  const [feedOffset, setFeedOffset] = useState(0);
  useEffect(() => { const update = () => { setColumns(!compact && window.innerWidth >= 1100 ? 2 : 1); if (feedRef.current) setFeedOffset(feedRef.current.getBoundingClientRect().top + window.scrollY); }; update(); const observer = new ResizeObserver(update); observer.observe(document.body); window.addEventListener('resize', update); return () => { observer.disconnect(); window.removeEventListener('resize', update); }; }, [compact]);
  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => { const deepLinkQuery = new URLSearchParams(window.location.search).get('q'); if (deepLinkQuery) setQuery(deepLinkQuery.slice(0, 200)); const deepLinkFilter = new URLSearchParams(window.location.search).get('filter'); if (deepLinkFilter === 'saved' || deepLinkFilter === 'unread' || deepLinkFilter === 'latest') setFilter(deepLinkFilter); void loadArticles(); const reload = (event?: Event) => { const auto = event ? isAutoSync(event) : undefined; if (auto && window.scrollY > 400) { const added = auto.added ?? 0; if (added > 0) setPendingSync((current) => (current ?? 0) + added); return; } setPendingSync(undefined); void loadArticles(); }; const onFilter = (event: Event) => { setFilter((event as CustomEvent<'all' | 'latest' | 'unread' | 'saved'>).detail); setDisplayCount(24); }; const onSearch = (event: Event) => { setQuery((event as CustomEvent<string>).detail); setDisplayCount(24); }; window.addEventListener('signal-refresh-complete', reload); window.addEventListener('signal-filter', onFilter); window.addEventListener('signal-search', onSearch); return () => { window.removeEventListener('signal-refresh-complete', reload); window.removeEventListener('signal-filter', onFilter); window.removeEventListener('signal-search', onSearch); }; }, []);
  useEffect(() => { const onSource = (event: Event) => { setSourceFilter((event as CustomEvent<string>).detail); setDisplayCount(24); }; const onTopic = (event: Event) => { setTopicFilter((event as CustomEvent<string>).detail); setDisplayCount(24); }; const onTag = (event: Event) => { setTagFilter((event as CustomEvent<string>).detail); setDisplayCount(24); }; const onSimilarity = (event: Event) => { setSimilarityFocus((event as CustomEvent<{ articleId: string; mode: 'more' | 'less' }>).detail); setDisplayCount(24); setFilter('all'); }; window.addEventListener('signal-source-filter', onSource); window.addEventListener('signal-topic-filter', onTopic); window.addEventListener('signal-tag-filter', onTag); window.addEventListener('signal-similarity-filter', onSimilarity); return () => { window.removeEventListener('signal-source-filter', onSource); window.removeEventListener('signal-topic-filter', onTopic); window.removeEventListener('signal-tag-filter', onTag); window.removeEventListener('signal-similarity-filter', onSimilarity); }; }, []);
  // Debounced, relevance-ranked, and library-wide: matches older than the loaded pages are fetched too.
  const [searchExtra, setSearchExtra] = useState<Article[]>([]);
  useEffect(() => {
    let active = true;
    if (!query.trim()) { setSearchIds(undefined); setSearchExtra([]); return () => { active = false; }; }
    const timer = window.setTimeout(() => { void (async () => {
      const { searchArticles } = await import('../features/search');
      const hits = await searchArticles(query, { sourceId: sourceFilter === 'all' ? undefined : sourceFilter, topicId: topicFilter === 'all' ? undefined : topicFilter, limit: 300 });
      if (!active) return;
      const loaded = new Set(articles.map((article) => article.id));
      const missing = hits.map((hit) => hit.id).filter((id) => !loaded.has(id)).slice(0, 200);
      const [rows, rowStates, enabledTopics] = await Promise.all([db.articles.bulkGet(missing), db.articleStates.bulkGet(missing), db.topics.filter((topic) => topic.enabled).toArray()]);
      if (!active) return;
      setSearchExtra(decorateArticles(rows.filter((row): row is Article => Boolean(row)), enabledTopics));
      setStates((current) => ({ ...current, ...Object.fromEntries(rowStates.filter((state): state is ArticleState => Boolean(state)).map((state) => [state.articleId, state])) }));
      setSearchIds(new Set(hits.map((hit) => hit.id)));
    })().catch(() => undefined); }, 200);
    return () => { active = false; window.clearTimeout(timer); };
  }, [articles, query, sourceFilter, topicFilter, tagFilter]);
  async function loadArticles(reset = true) { try { if (reset) { setLoading(true); pageOffset.current = 0; hasMorePages.current = true; } const offset = reset ? 0 : pageOffset.current; const [nextArticles, count, sources, topics] = await Promise.all([db.articles.orderBy('fetchedAt').reverse().offset(offset).limit(pageSize).toArray(), db.articles.count(), db.sources.toArray(), db.topics.toArray()]); const enabledTopics = topics.filter((topic) => topic.enabled); const decorated = decorateArticles(nextArticles, enabledTopics); const statesForPage = await db.articleStates.bulkGet(nextArticles.map((article) => article.id)); setArticles((current) => reset ? decorated : [...current, ...decorated]); setStates((current) => ({ ...current, ...Object.fromEntries(statesForPage.filter((state): state is ArticleState => Boolean(state)).map((state) => [state.articleId, state])) })); setSourceNames(Object.fromEntries(sources.map((source) => [source.id, source.displayName]))); setTopicNames(Object.fromEntries(topics.map((topic) => [topic.id, topic.label]))); pageOffset.current = offset + nextArticles.length; hasMorePages.current = pageOffset.current < count; setDisplayCount(reset ? 24 : (current) => current); setLoadError(''); } catch { setLoadError('Your local library could not be loaded. Reload this tab to try again.'); } finally { if (reset) setLoading(false); } }
  async function changeState(articleId: string, patch: Partial<Omit<ArticleState, 'articleId'>>) { await updateArticleState(articleId, patch); if (patch.saved !== undefined) await recordBehaviorSignal(articleId, patch.saved ? 'saved' : 'less_like_this'); if (patch.state === 'read') { await recordBehaviorSignal(articleId, 'read'); const article = await db.articles.get(articleId); if (article?.clusterId) { const members = await db.articles.where('clusterId').equals(article.clusterId).toArray(); await Promise.all(members.filter((member) => member.id !== articleId).map((member) => updateArticleState(member.id, { state: 'read' }))); } } if (patch.state === 'hidden') { await recordBehaviorSignal(articleId, 'hidden'); setLastHidden(articleId); } await loadArticles(); window.dispatchEvent(new Event('signal-state-changed')); }
  async function undoHide() { if (!lastHidden) return; await updateArticleState(lastHidden, { state: 'unread' }); setLastHidden(undefined); await loadArticles(); window.dispatchEvent(new Event('signal-state-changed')); }
  async function requestMore() { if (loadingMore) return; if (displayCount < visible.length) { setLoadingMore(true); setDisplayCount((current) => Math.min(current + 24, visible.length)); setLoadingMore(false); return; } if (!hasMorePages.current) return; setLoadingMore(true); await loadArticles(false); setDisplayCount((current) => Math.max(current, visible.length + 24)); setLoadingMore(false); }
  useEffect(() => { const node = sentinelRef.current; if (!node) return; const observer = new IntersectionObserver((entries) => { if (entries[0]?.isIntersecting) void requestMore(); }, { rootMargin: '560px' }); observer.observe(node); return () => observer.disconnect(); });
  useEffect(() => { let frame = 0; const measure = () => { frame = 0; const height = document.documentElement.scrollHeight - window.innerHeight; const next = height > 0 ? Math.round((window.scrollY / height) * 200) / 200 : 0; progressBar.current?.style.setProperty('transform', `scaleX(${next})`); }; const update = () => { if (!frame) frame = requestAnimationFrame(measure); }; measure(); window.addEventListener('scroll', update, { passive: true }); return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', update); }; }, []);
  useEffect(() => { function onKeyDown(event: KeyboardEvent) { if (event.altKey || event.ctrlKey || event.metaKey || (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.closest('input, textarea, select')))) return; const cards = [...document.querySelectorAll<HTMLElement>('[data-article-card]')]; const current = cards.indexOf(document.activeElement as HTMLElement); if (event.key === 'j' || event.key === 'k') { event.preventDefault(); cards[Math.max(0, Math.min(cards.length - 1, current + (event.key === 'j' ? 1 : -1)))]?.focus(); } if (event.key === '/') { event.preventDefault(); document.querySelector<HTMLInputElement>('[aria-label="Search stored signals"]')?.focus(); } } window.addEventListener('keydown', onKeyDown); return () => window.removeEventListener('keydown', onKeyDown); }, []);
  // Memoized: scroll and other UI state no longer re-run personalization + diversification.
  // Same For-you pipeline as the Android app (live recency, coverage, fading interest boost, topic diversity).
  const baseOrdered = useMemo(() => {
    // While searching, relevance decides the order (searchIds is best-first), not For you.
    if (query.trim() && searchIds) { const byId = new Map([...articles, ...searchExtra].map((article) => [article.id, article])); return [...searchIds].flatMap((id) => { const article = byId.get(id); return article ? [article] : []; }); }
    return filter === 'all' ? rankForYou(articles, { profile: taste, states: rankSnapshot.states, opened: rankSnapshot.opened }) : [...articles].sort((a, b) => b.fetchedAt - a.fetchedAt);
  }, [query, searchIds, searchExtra, filter, articles, taste, rankSnapshot]);
  // "Search your resources": topics, sources and tags matching the query, as one-click filters.
  const facets = useMemo(() => {
    if (!query.trim()) return [];
    const topicCounts: Record<string, number> = {}; const sourceCounts: Record<string, number> = {}; const tagCounts = new Map<string, number>();
    for (const article of articles) { article.matchedTopicIds.forEach((id) => { topicCounts[id] = (topicCounts[id] ?? 0) + 1; }); article.sourceIds.forEach((id) => { sourceCounts[id] = (sourceCounts[id] ?? 0) + 1; }); article.tags?.forEach((tag) => tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1)); }
    return matchFacets(query, { topics: Object.entries(topicNames).map(([id, label]) => ({ id, label })), sources: Object.entries(sourceNames).map(([id, displayName]) => ({ id, displayName })), tags: [...tagCounts].map(([tag, count]) => ({ tag, count })), topicCounts, sourceCounts }, 6);
  }, [query, articles, topicNames, sourceNames]);
  function applyFacet(facet: Facet) {
    if (facet.kind === 'topic') window.dispatchEvent(new CustomEvent('signal-topic-filter', { detail: facet.id }));
    else if (facet.kind === 'source') window.dispatchEvent(new CustomEvent('signal-source-filter', { detail: facet.id }));
    else window.dispatchEvent(new CustomEvent('signal-tag-filter', { detail: facet.id }));
    setQuery('');
  }
  const similarityAnchor = similarityFocus ? articles.find((article) => article.id === similarityFocus.articleId) : undefined;
  const ordered = useMemo(() => similarityAnchor && filter === 'all' ? orderSimilarArticles(baseOrdered, similarityAnchor, similarityFocus?.mode) : baseOrdered, [similarityAnchor, filter, baseOrdered, similarityFocus?.mode]);
  const timeCutoff = timeFilter === 'today' ? new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()).getTime() : timeFilter === 'week' ? Date.now() - 7 * 24 * 60 * 60 * 1000 : timeFilter === 'month' ? new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime() : undefined;
  const visible = ordered.filter((article) => { const state = states[article.id]; const matchesFilter = filter === 'saved' ? state?.saved : filter === 'unread' ? state?.state !== 'read' : true; const matchesSource = sourceFilter === 'all' || article.sourceIds.includes(sourceFilter); const matchesTopic = topicFilter === 'all' || article.matchedTopicIds.includes(topicFilter); const matchesTag = tagFilter === 'all' || article.tags?.some((articleTag) => tagsMatch(articleTag, tagFilter)); const matchesTime = timeCutoff === undefined || (article.publishedAt ?? article.fetchedAt) >= timeCutoff; const matchesQuery = !query.trim() ? true : (searchIds?.has(article.id) ?? false); const isPrimary = !article.clusterId || article.isClusterPrimary !== false; return state?.state !== 'hidden' && matchesFilter && matchesSource && matchesTopic && matchesTag && matchesTime && matchesQuery && isPrimary; });
  const newCount = lastVisit ? visible.filter((article) => article.fetchedAt > lastVisit && states[article.id]?.state !== 'read').length : 0;
  const relatedRecommendations = similarityAnchor && similarityFocus?.mode === 'more' ? recommendRelatedArticles(visible, similarityAnchor, { topicNames, limit: 4 }) : [];
  const rendered = visible.slice(0, displayCount);
  const feedRows = Array.from({ length: Math.ceil(rendered.length / columns) }, (_, rowIndex) => rendered.slice(rowIndex * columns, rowIndex * columns + columns));
  const virtualizer = useWindowVirtualizer({ count: feedRows.length, scrollMargin: feedOffset, estimateSize: () => 430, overscan: 4, getItemKey: (index) => feedRows[index]?.[0]?.id ?? index });
  const virtualItems = virtualizer.getVirtualItems();
  return <main id="main-content" className={`main-content ${compact ? 'sidepanel-content' : ''}`} data-depth="4"><div ref={progressBar} className="scroll-progress" style={{ transform: 'scaleX(0)' }} aria-hidden="true" /><MatrixHeading /><FilterPanel />{facets.length > 0 && <div className="facet-row" role="list" aria-label="Matching topics, sources and tags">{facets.map((facet) => <button type="button" role="listitem" key={`${facet.kind}:${facet.id}`} className={`facet-chip facet-${facet.kind}`} onClick={() => applyFacet(facet)}><span>{facet.kind === 'tag' ? '#' : facet.kind === 'topic' ? 'Topic' : 'Source'}</span>{facet.label}{facet.count ? <small>{facet.count}</small> : null}</button>)}</div>}{pendingSync ? <button type="button" className="feed-sync-pill" onClick={() => { setPendingSync(undefined); void loadArticles(); void refreshRankSnapshot().catch(() => undefined); window.scrollTo({ top: Math.max(0, feedOffset - 120), behavior: 'smooth' }); }}>↑ {pendingSync} new signal{pendingSync === 1 ? '' : 's'} · show</button> : null}<div className="feed-heading"><h2>Your signal feed</h2><span className="feed-heading-count">{visible.length} signal{visible.length === 1 ? '' : 's'} · from your sources{lastSync ? ` · synced ${relativeArticleTime(lastSync)}` : ''}{newCount ? <b className="feed-new-count"> · {newCount} new since your last visit</b> : null}</span></div>{trending.length > 0 && (filter === 'all' || filter === 'latest') && !query.trim() && <div className="trending-row" aria-label="Trending in your sources"><span className="trending-label"><Flame size={12} /> Trending in your sources</span>{trending.map((trend) => { const on = tagFilter !== 'all' && tagsMatch(tagFilter, trend.label); return <button type="button" key={trend.key} className={`trending-chip ${on ? 'is-active' : ''}`} aria-pressed={on} title={`${trend.sources} sources in the last day · usually ${trend.baseline} a day`} onClick={() => window.dispatchEvent(new CustomEvent('signal-tag-filter', { detail: on ? 'all' : trend.label }))}>{trend.label}<small>{trend.sources} sources</small></button>; })}</div>}<div className="feed-tools"><label className="feed-search"><Search size={14} aria-hidden="true" /><input aria-label="Search stored signals" value={query} onChange={(event) => { setQuery(event.target.value); setDisplayCount(24); window.dispatchEvent(new CustomEvent('signal-search', { detail: event.target.value })); }} placeholder="Search stored signals" /></label><div className="filter-row"><button className={`filter-button ${filter === 'all' ? 'filter-selected' : ''}`} aria-pressed={filter === 'all'} onClick={() => window.dispatchEvent(new CustomEvent('signal-filter', { detail: 'all' }))}>For you</button><button className={`filter-button ${filter === 'latest' ? 'filter-selected' : ''}`} aria-pressed={filter === 'latest'} onClick={() => window.dispatchEvent(new CustomEvent('signal-filter', { detail: 'latest' }))}>Latest</button><button className={`filter-button ${filter === 'unread' ? 'filter-selected' : ''}`} aria-pressed={filter === 'unread'} onClick={() => window.dispatchEvent(new CustomEvent('signal-filter', { detail: 'unread' }))}>Unread</button><button className={`filter-button ${filter === 'saved' ? 'filter-selected' : ''}`} aria-pressed={filter === 'saved'} onClick={() => window.dispatchEvent(new CustomEvent('signal-filter', { detail: 'saved' }))}>Saved</button><label className="time-filter">Time<select aria-label="Filter by time" value={timeFilter} onChange={(event) => { setTimeFilter(event.target.value as 'all' | 'today' | 'week' | 'month'); setDisplayCount(24); }}><option value="all">All time</option><option value="today">Today</option><option value="week">This week</option><option value="month">This month</option></select></label>{similarityAnchor && <button className="filter-button filter-selected" onClick={() => setSimilarityFocus(undefined)}>{similarityFocus?.mode === 'more' ? 'More like' : 'Less like'}: {similarityAnchor.title.slice(0, 26)} ×</button>}{lastHidden && <Button variant="quiet" onClick={() => void undoHide()}><RotateCcw size={13} /> Undo hide</Button>}{visible.length > 0 && <Button variant="quiet" onClick={() => void markShownRead()} title="Mark every signal shown here as read"><CheckCheck size={13} /> Mark all read</Button>}{undoRead && <Button variant="quiet" onClick={() => void undoMarkRead()}><RotateCcw size={13} /> Undo mark read ({undoRead.ids.length})</Button>}<span className="feed-mode-note">{filter === 'all' ? 'LOCAL RANK · DIVERSIFIED' : filter === 'latest' ? 'CHRONOLOGICAL' : filter === 'unread' ? 'UNREAD SIGNALS' : 'SAVED SIGNALS'}</span><span className="filter-meta">{rendered.length} of {visible.length} loaded · j/k navigate</span></div></div>{similarityAnchor && similarityFocus?.mode === 'more' && <RelatedSignals anchor={similarityAnchor} recommendations={relatedRecommendations} onClear={() => setSimilarityFocus(undefined)} />}{loadError ? <ErrorState body={loadError} /> : loading ? <div className="feed-loading" role="status"><span className="status-dot status-online" /> Loading your local library…</div> : articles.length === 0 ? <Card><EmptyState title="Your matrix is still quiet" body="Add an approved node to start building a calm, focused reading stream. Your feed stays local and your sources stay yours." /><div className="empty-actions"><Button onClick={openOptionsPage}><Rss size={15} /> Add your first node</Button><Button variant="quiet" onClick={openOptionsPage}>Open control room</Button></div></Card> : visible.length === 0 ? <Card><EmptyState title="No matching signals" body="Try another search or clear the current filter." /></Card> : <><div ref={feedRef} className="article-list" style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>{virtualItems.map((item) => { const row = feedRows[item.index]; if (!row) return null; return <div key={item.key} className="feed-row" data-index={item.index} ref={virtualizer.measureElement} style={{ position: 'absolute', top: 0, left: 0, width: '100%', transform: `translateY(${item.start - feedOffset}px)` }}>{row.map((article) => { const clusterMembers = article.clusterId ? articles.filter((candidate) => candidate.clusterId === article.clusterId && candidate.id !== article.id) : []; return <ArticleCard key={article.id} article={article} state={states[article.id]} sourceNames={sourceNames} topicNames={topicNames} clusterMembers={clusterMembers} onStateChange={changeState} isNew={Boolean(lastVisit && article.fetchedAt > lastVisit && states[article.id]?.state !== 'read')} />; })}</div>; })}</div><div ref={sentinelRef} className="feed-sentinel" aria-live="polite">{loadingMore ? 'Loading more nodes…' : rendered.length < visible.length ? 'Scroll to load more' : 'End of local queue · sync will check for new nodes'}</div></>}</main>;
}

function RelatedSignals({ anchor, recommendations, onClear }: { anchor: Article; recommendations: RelatedRecommendation[]; onClear: () => void }) { return <section className="related-signals" aria-label="Related article recommendations"><div className="related-signals-head"><div><span className="eyebrow">CONNECTED SIGNALS</span><h2>Related to <span>{anchor.title}</span></h2><p>Recommendations connect shared topics, canonical tags, related concepts, and headline themes.</p></div><Button variant="quiet" onClick={onClear}>Close</Button></div>{recommendations.length ? <div className="related-signals-list">{recommendations.map(({ article, reasons, score }) => <a className="related-signal" key={article.id} href={article.canonicalUrl} target="_blank" rel="noreferrer"><span className="related-signal-score">{Math.round(score * 100)}<small>%</small></span><span className="related-signal-copy"><strong>{article.title}</strong><small>{reasons.join(' · ')}</small></span><ExternalLink size={14} aria-hidden="true" /></a>)}</div> : <div className="related-signals-empty">No close matches yet. As your library grows, articles with connected tags and topics will appear here.</div>}</section>; }

function DigestPanel() { const [titles, setTitles] = useState<string[]>([]); const [historyCount, setHistoryCount] = useState(0); useEffect(() => { const localDate = new Date().toISOString().slice(0, 10); void createDigestSnapshot(localDate, 8).then(async (snapshot) => { const articles = await db.articles.bulkGet(snapshot.articleIds); setTitles(articles.filter(Boolean).map((article) => article?.title ?? '')); setHistoryCount(await db.digests.count()); }); }, []); if (titles.length === 0) return null; return <section className="digest-panel" aria-label="Today’s digest"><div><span className="filter-panel-label">TODAY · DIGEST</span><span className="digest-history">{historyCount} local snapshot{historyCount === 1 ? '' : 's'}</span></div><ol>{titles.map((title) => <li key={title}>{title}</li>)}</ol></section>; }

function relativeArticleTime(timestamp?: number): string { if (!timestamp) return 'Date not provided'; const delta = Math.max(0, Date.now() - timestamp); const minutes = Math.floor(delta / 60000); if (minutes < 60) return `${Math.max(1, minutes)}m ago`; const hours = Math.floor(minutes / 60); if (hours < 24) return `${hours}h ago`; const days = Math.floor(hours / 24); return days < 7 ? `${days}d ago` : new Date(timestamp).toLocaleDateString(); }

function ArticleCard({ article, state, sourceNames, topicNames, clusterMembers, onStateChange, isNew = false }: { article: Article; state?: ArticleState; sourceNames: Record<string, string>; topicNames: Record<string, string>; clusterMembers: Article[]; onStateChange: (articleId: string, patch: Partial<Omit<ArticleState, 'articleId'>>) => Promise<void>; isNew?: boolean }) { const saved = state?.saved ?? false; const read = state?.state === 'read'; const [note, setNote] = useState(state?.note ?? ''); const [editingNote, setEditingNote] = useState(false); const [readerStatus, setReaderStatus] = useState(''); const [aiSummary, setAiSummary] = useState(''); const [imageFailed, setImageFailed] = useState(false); const syncState = state?.notionSyncState; async function archive() { if (!(await db.articleContent.get(article.id))?.html) await (await import('../features/reader/extract')).extractAndStoreArticleContent(article.id, article.canonicalUrl).catch(() => undefined); await (await import('../integrations/notion/outbox')).enqueueNotionSave(article.id); await onStateChange(article.id, { notionSyncState: 'pending', saved: true }); } async function retrySync() { if (typeof globalThis.chrome !== 'undefined') await chrome.runtime.sendMessage({ type: 'sync-notion' }); } async function openReader(clip = false) { try { await openReaderWindow({ id: article.id, ...(clip ? { clip: true } : {}) }); } catch (error) { setReaderStatus(error instanceof Error ? error.message : 'Could not open the reader.'); } } async function summarize() { setReaderStatus('Requesting Gemini summary…'); try { if (!(await (await gemini()).requestGeminiPermission())) throw new Error('Gemini permission was not granted.'); const stored = await db.articleContent.get(article.id); const summary = await (await gemini()).summarizeWithGemini(stored?.text || `${article.title}\n${article.excerpt ?? ''}`); setAiSummary(summary); setReaderStatus('AI summary generated on demand.'); } catch (error) { setReaderStatus(error instanceof Error ? error.message : 'AI summary failed.'); } } const topics = article.matchedTopicIds.map((topicId) => ({ id: topicId, label: topicNames[topicId] })).filter((topic): topic is { id: string; label: string } => Boolean(topic.label)); const tags = article.tags ?? []; const coveredBy = clusterMembers.map((member) => sourceNames[member.sourceIds[0] ?? ''] ?? 'Approved node'); const sourceName = sourceNames[article.sourceIds[0] ?? ''] ?? 'Approved node'; let resource = 'approved node'; try { resource = new URL(article.canonicalUrl).hostname.replace(/^www\./, ''); } catch { /* canonical URLs are validated during ingestion */ } const imageUrl = article.imageUrl && validateSourceUrl(article.imageUrl).ok ? article.imageUrl : undefined; return <Card className={`article-card ${read ? 'article-read' : ''}`} data-depth="3"><div className="article-card-main">{imageUrl && !imageFailed && <div className="article-media"><img src={imageUrl} alt="" loading="lazy" onError={() => setImageFailed(true)} /><span className="article-media-label">MEDIA</span></div>}<div className="article-card-content"><div className="article-meta">{isNew && <span className="article-new" title="New since your last visit">NEW</span>}<span className="article-source">{sourceName}</span><a className="article-resource" href={article.canonicalUrl} target="_blank" rel="noreferrer" title={`Publisher website: ${resource}`} aria-label={`Publisher website: ${resource}`}>{resource}</a><time dateTime={article.publishedAt ? new Date(article.publishedAt).toISOString() : undefined}>{relativeArticleTime(article.publishedAt)}</time></div><a data-article-card className="article-title-link" href={article.canonicalUrl} target="_blank" rel="noreferrer" onClick={() => void recordBehaviorSignal(article.id, 'opened')}><h2 dir="auto">{article.title}</h2></a>{article.excerpt && <p className="article-excerpt" dir="auto">{article.excerpt}</p>}{aiSummary && <p className="article-note" dir="auto"><strong>AI-generated summary:</strong> {aiSummary}</p>}{coveredBy.length > 0 && <p className="article-note" dir="auto">Also covered by: {[...new Set(coveredBy)].join(', ')}</p>}<div className="article-reasons" aria-label="Why this is in your feed">{tags.map((tag) => <button type="button" className="chip chip-neutral article-chip-button" key={`tag-${tag}`} onClick={() => window.dispatchEvent(new CustomEvent('signal-tag-filter', { detail: tag }))}>#{tag}</button>)}{topics.map((topic) => <button type="button" className="chip chip-green article-chip-button" key={`topic-${topic.id}`} onClick={() => window.dispatchEvent(new CustomEvent('signal-topic-filter', { detail: topic.id }))}>#{topic.label}</button>)}{article.matchedReasons.map((reason) => <Chip tone="violet" key={reason}>{reason}</Chip>)}</div>{editingNote ? <div className="note-editor"><textarea dir="auto" aria-label={`Note for ${article.title}`} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Capture a takeaway…" /><Button onClick={() => { setEditingNote(false); void onStateChange(article.id, { note }); }}>Save note</Button></div> : state?.note && <p className="article-note" dir="auto">Note: {state.note}</p>}</div></div><div className="article-actions"><Button variant="quiet" aria-label={`${read ? 'Mark unread' : 'Mark read'}: ${article.title}`} onClick={() => void onStateChange(article.id, { state: read ? 'unread' : 'read' })}>{read ? <><Check size={13} /> Read</> : 'Mark read'}</Button><Button variant={saved ? 'primary' : 'quiet'} aria-label={`${saved ? 'Unsave' : 'Save'}: ${article.title}`} onClick={() => void onStateChange(article.id, { saved: !saved })}>{saved ? <><Bookmark size={13} /> Saved</> : <><Bookmark size={13} /> Save</>}</Button><a className="article-open-link" href={article.canonicalUrl} target="_blank" rel="noreferrer" onClick={() => void recordBehaviorSignal(article.id, 'opened')}><ExternalLink size={13} /> Open source</a><details className="article-more"><summary>More actions</summary><div className="article-more-menu" onClick={(event) => { if ((event.target as HTMLElement).closest('button')) (event.currentTarget.closest('details') as HTMLDetailsElement | null)?.removeAttribute('open'); }}><Button variant="quiet" onClick={() => void recordBehaviorSignal(article.id, 'more_like_this')}>More like this</Button><Button variant="quiet" onClick={() => void recordBehaviorSignal(article.id, 'less_like_this')}>Less like this</Button><Button variant="quiet" onClick={() => void openReader()}><BookOpen size={13} /> Reader mode</Button><Button variant="quiet" onClick={() => void openReader(true)}><Archive size={13} /> Clip to Notion</Button><Button variant="quiet" onClick={() => void summarize()}>AI summary</Button><Button variant="quiet" onClick={() => setEditingNote(true)}>{state?.note ? 'Edit note' : 'Add note'}</Button><Button variant="quiet" onClick={() => void onStateChange(article.id, { state: 'hidden' })}><EyeOff size={13} /> Hide</Button><Button variant="quiet" onClick={() => void archive()} disabled={syncState === 'pending' || syncState === 'synced'}><Archive size={13} /> {syncState === 'synced' ? 'Archived' : syncState === 'pending' ? 'Queued' : 'Archive'}</Button>{syncState === 'failed' && <Button variant="quiet" onClick={() => void retrySync()}><RotateCcw size={13} /> Retry</Button>}</div></details></div>{readerStatus && <span className="sync-status" role="status">{readerStatus}</span>}{syncState && <span className="sync-status" role="status">Notion: {syncState}</span>}</Card>; }

function SourcePreviewOnboarding() {
  const [feedUrl, setFeedUrl] = useState('');
  const [siteUrl, setSiteUrl] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [preview, setPreview] = useState<SourcePreview>();
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  async function check() {
    setStatus(''); setPreview(undefined); setBusy(true);
    try {
      const candidate = siteUrl || feedUrl;
      if (!(await requestSourcePermission(candidate))) throw new Error('Chrome permission was not granted for this source.');
      setPreview(await (await import('../features/ingestion/service')).previewSource(feedUrl, candidate));
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Could not preview this source.'); }
    finally { setBusy(false); }
  }
  async function confirm() {
    if (!preview || !displayName.trim()) return;
    const source = await addSource({ feedUrl: preview.feedUrl, siteUrl: siteUrl || feedUrl, displayName, type: 'rss' });
    window.dispatchEvent(new Event('signal-sources-changed'));
    setFeedUrl(''); setSiteUrl(''); setDisplayName(''); setPreview(undefined); setStatus(`Added ${source.displayName}.`);
  }
  return <section className="backup-panel source-preview-panel"><h2>Preview a source before following it</h2><p>Paste a feed URL or a publisher page. MORPHIOSE will find an RSS/Atom feed and show sample entries before saving it.</p><div className="preview-form"><label>Name<input value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="Example News" /></label><label>Feed or page URL<input type="url" value={feedUrl} onChange={(event) => { setFeedUrl(event.target.value); setPreview(undefined); }} placeholder="https://example.com/blog" /></label><label>Publisher page <span>(optional)</span><input type="url" value={siteUrl} onChange={(event) => { setSiteUrl(event.target.value); setPreview(undefined); }} placeholder="https://example.com" /></label></div><div className="backup-actions"><Button variant="quiet" onClick={() => void check()} disabled={busy || !feedUrl}>{busy ? 'Checking…' : 'Preview feed'}</Button><Button onClick={() => void confirm()} disabled={!preview || !displayName.trim()}>Confirm source</Button>{status && <span className="action-status" role="status">{status}</span>}</div>{preview && <div className="source-preview" role="status"><strong>{preview.discovered ? 'Feed discovered' : 'Feed verified'}</strong><small>{preview.feedUrl}</small>{preview.articles.map((article) => <span key={article.id}>{article.title}</span>)}</div>}</section>;
}

type SettingsTab = 'sync' | 'sources' | 'discover' | 'preferences' | 'data';
const SETTINGS_TABS: Array<{ id: SettingsTab; label: string; hint: string; icon: typeof Rss }> = [
  { id: 'sync', label: 'Sync & health', hint: 'Freshness, schedule, failing sources', icon: RefreshCw },
  { id: 'sources', label: 'Sources & topics', hint: 'Your feeds, topics and followed sites', icon: Rss },
  { id: 'discover', label: 'Discover', hint: 'Curated library and Medium tags', icon: Sparkles },
  { id: 'preferences', label: 'Preferences', hint: 'Feed behavior, AI, reader', icon: Settings2 },
  { id: 'data', label: 'Data & privacy', hint: 'Backup, export, Notion', icon: Archive },
];
/** Old anchor links (#settings-library, …) still land on the right tab. */
const LEGACY_SETTINGS_HASH: Record<string, SettingsTab> = { 'settings-sources': 'sources', 'settings-following': 'sources', 'settings-library': 'discover', 'settings-medium': 'discover', 'settings-feed': 'preferences', 'settings-data': 'data' };
function tabFromHash(): SettingsTab { const hash = window.location.hash.replace(/^#/, ''); return SETTINGS_TABS.some((tab) => tab.id === hash) ? hash as SettingsTab : LEGACY_SETTINGS_HASH[hash] ?? 'sync'; }

function SettingsTabs() {
  const [tab, setTab] = useState<SettingsTab>(tabFromHash);
  const [counts, setCounts] = useState<{ sources: number; issues: number }>({ sources: 0, issues: 0 });
  useEffect(() => { const onHash = () => setTab(tabFromHash()); window.addEventListener('hashchange', onHash); return () => window.removeEventListener('hashchange', onHash); }, []);
  useEffect(() => {
    const load = () => void Promise.all([db.sources.toArray(), db.jobSources.toArray()]).then(([sources, jobSources]) => setCounts({ sources: sources.filter((source) => source.enabled).length, issues: [...sources, ...jobSources].filter((source) => source.enabled && source.lastError).length }));
    load();
    const events = ['signal-sources-changed', 'signal-refresh-complete', 'morphiose-jobs-refreshed'];
    events.forEach((name) => window.addEventListener(name, load));
    return () => events.forEach((name) => window.removeEventListener(name, load));
  }, []);
  function select(next: SettingsTab, focus = false) {
    setTab(next);
    window.history.replaceState(null, '', `#${next}`);
    window.scrollTo({ top: 0 });
    if (focus) document.getElementById(`settings-tab-${next}`)?.focus();
  }
  function onKeyDown(event: React.KeyboardEvent) {
    const index = SETTINGS_TABS.findIndex((item) => item.id === tab);
    const next = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? index + 1 : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? index - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? SETTINGS_TABS.length - 1 : undefined;
    if (next === undefined) return;
    event.preventDefault();
    select(SETTINGS_TABS[(next + SETTINGS_TABS.length) % SETTINGS_TABS.length]!.id, true);
  }
  const badge = (id: SettingsTab) => id === 'sync' && counts.issues ? <span className="settings-tab-badge is-warn" aria-label={`${counts.issues} sources with issues`}>{counts.issues}</span> : id === 'sources' ? <span className="settings-tab-badge">{counts.sources}</span> : null;
  const active = SETTINGS_TABS.find((item) => item.id === tab)!;
  return <div className="settings-workspace">
    <nav className="settings-nav settings-tabs" role="tablist" aria-label="Settings sections" aria-orientation="vertical" onKeyDown={onKeyDown}>
      {SETTINGS_TABS.map(({ id, label, hint, icon: Icon }) => <button type="button" role="tab" key={id} id={`settings-tab-${id}`} aria-selected={tab === id} aria-controls={`settings-panel-${id}`} tabIndex={tab === id ? 0 : -1} className={`settings-tab ${tab === id ? 'is-active' : ''}`} onClick={() => select(id)}><Icon size={15} /><span className="settings-tab-copy"><span>{label}</span><small>{hint}</small></span>{badge(id)}</button>)}
    </nav>
    <div className="settings-content" role="tabpanel" id={`settings-panel-${tab}`} aria-labelledby={`settings-tab-${tab}`} key={tab}>
      <header className="settings-panel-heading"><span className="eyebrow">{active.label.toUpperCase()}</span><p>{active.hint}</p></header>
      {tab === 'sync' && <section className="settings-section"><Suspense fallback={<div className="backup-panel" aria-busy="true" />}><SyncCenter /></Suspense></section>}
      {tab === 'sources' && <><section id="settings-sources" className="settings-section"><Options /></section><section id="settings-following" className="settings-section"><FollowingSourcesPanel /></section></>}
      {tab === 'discover' && <><section id="settings-library" className="settings-section"><SourcePreviewOnboarding /><SourcePackControls /></section><section id="settings-medium" className="settings-section"><MediumTopicsPanel /></section></>}
      {tab === 'preferences' && <section id="settings-feed" className="settings-section"><SettingsControls /><AiSettings /><Suspense fallback={null}><ReaderSettingsPanel /></Suspense></section>}
      {tab === 'data' && <section id="settings-data" className="settings-section"><Suspense fallback={null}><StorageControls /></Suspense><BackupControls /><MarkdownExportControls /><Suspense fallback={<div className="backup-panel" aria-busy="true" />}><NotionConnect /></Suspense></section>}
    </div>
  </div>;
}

function FollowingSourcesPanel() {
  const [sources, setSources] = useState<Source[]>([]);
  useEffect(() => {
    const reload = () => void db.sources.toArray().then(setSources);
    void ensureDefaultSources().then(reload);
    window.addEventListener('signal-sources-changed', reload);
    window.addEventListener('signal-refresh-complete', reload);
    return () => { window.removeEventListener('signal-sources-changed', reload); window.removeEventListener('signal-refresh-complete', reload); };
  }, []);
  const enabledSources = sources.filter((source) => source.enabled);
  const byHost = new Map<string, Source[]>();
  for (const source of enabledSources) {
    const host = websiteHost(source.siteUrl || source.feedUrl);
    byHost.set(host, [...(byHost.get(host) ?? []), source]);
  }
  const grouped = new Map<string, { host: string; sources: Source[]; representative: Source[] }[]>();
  for (const [host, hostSources] of byHost) {
    const counts = new Map<string, Source[]>();
    for (const source of hostSources) {
      const group = source.group || 'Other sources';
      counts.set(group, [...(counts.get(group) ?? []), source]);
    }
    const [group, representative] = [...counts.entries()].sort((left, right) => right[1].length - left[1].length || left[0].localeCompare(right[0]))[0] ?? ['Other sources', hostSources];
    const entry = { host, sources: hostSources, representative };
    grouped.set(group, [...(grouped.get(group) ?? []), entry]);
  }
  const orderedGroups = [...grouped.entries()].sort(([left], [right]) => left.localeCompare(right));
  const enabledFeedCount = enabledSources.length;
  return <section className="backup-panel following-sources-panel"><div className="following-heading"><div><span className="eyebrow">YOUR APPROVED NETWORK</span><h2>Following websites <span className="following-total">{byHost.size} websites · {enabledFeedCount} feeds</span></h2><p>Enabled publishers, grouped by the kind of signal they cover. Each website appears once, even if you follow more than one feed from it.</p></div></div>{orderedGroups.length ? <div className="following-groups">{orderedGroups.map(([group, entries]) => <details className="following-group" key={group}><summary className="following-group-heading"><h3>{group}</h3><span>{entries.length} {entries.length === 1 ? 'website' : 'websites'}</span></summary><div className="following-sites">{entries.sort((left, right) => left.host.localeCompare(right.host)).map(({ host, sources: hostSources, representative }) => { const freshest = [...hostSources].sort((left, right) => (right.lastSuccessAt ?? 0) - (left.lastSuccessAt ?? 0))[0]; const issues = hostSources.filter((source) => sourceHealth(source) === 'error').length; const health = issues === hostSources.length ? 'error' : freshest?.lastSuccessAt ? sourceHealth(freshest) : 'never_fetched'; return <a className="following-site" href={representative[0]?.siteUrl ?? hostSources[0]?.siteUrl} target="_blank" rel="noreferrer" key={`${group}:${host}`}><span className={`status-dot ${health === 'healthy' ? 'status-online' : health === 'error' ? 'status-offline' : ''}`} aria-hidden="true"/><span className="following-site-copy"><strong>{host}</strong><small>{hostSources.length} {hostSources.length === 1 ? 'feed' : 'feeds'} · {issues ? `${issues} with issues` : freshest?.lastSuccessAt ? `Updated ${relativeArticleTime(freshest.lastSuccessAt)}` : 'Awaiting first fetch'}</small></span><ExternalLink size={14} aria-hidden="true" /></a>; })}</div></details>)}</div> : <div className="following-empty"><Globe2 size={21} /><strong>No websites followed yet</strong><p>Enable one or more sources in Discover. They will appear here after you subscribe.</p><a href="#discover">Browse source library <ExternalLink size={13} /></a></div>}</section>;
}

function Options() {
  const [sources, setSources] = useState<Source[]>([]);
  const [feedUrl, setFeedUrl] = useState('');
  const [siteUrl, setSiteUrl] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState('');
  const [topics, setTopics] = useState<{ id: string; label: string; includePhrases: string[]; excludePhrases: string[]; enabled: boolean }[]>([]);
  const [topicLabel, setTopicLabel] = useState('');
  const [topicInclude, setTopicInclude] = useState('');
  const [topicExclude, setTopicExclude] = useState('');
  const [topicSynonyms, setTopicSynonyms] = useState('');
  useEffect(() => { const reload = () => void db.sources.toArray().then(setSources); void ensureDefaultSources().then(() => Promise.all([db.sources.toArray().then(setSources), db.topics.toArray().then(setTopics)])); window.addEventListener('signal-sources-changed', reload); return () => window.removeEventListener('signal-sources-changed', reload); }, []);
  async function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setError(''); try { const allowed = await requestSourcePermission(feedUrl); if (!allowed) throw new Error('Chrome permission was not granted for this source.'); const source = await addSource({ feedUrl, siteUrl: siteUrl || feedUrl, displayName, type: 'rss' }); setSources((current) => [...current, source]); setFeedUrl(''); setSiteUrl(''); setDisplayName(''); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not add source.'); } }
  async function submitTopic(event: FormEvent<HTMLFormElement>) { event.preventDefault(); try { const topic = await addTopic({ label: topicLabel, includePhrases: topicInclude.split(','), excludePhrases: topicExclude.split(','), synonyms: topicSynonyms.split(',') }); setTopics((current) => [...current, topic]); setTopicLabel(''); setTopicInclude(''); setTopicExclude(''); setTopicSynonyms(''); setError(''); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not add topic.'); } }
  async function toggleSource(source: Source) { const enabled = !source.enabled; await updateSource(source.id, { enabled }); setSources((current) => current.map((item) => item.id === source.id ? { ...item, enabled } : item)); window.dispatchEvent(new Event('signal-sources-changed')); }
  async function deleteSource(source: Source) { await revokeSourcePermission(source.feedUrl); await removeSource(source.id); setSources((current) => current.filter((item) => item.id !== source.id)); window.dispatchEvent(new Event('signal-sources-changed')); }
  return <main id="main-content" className="options-content"><div className="content-heading"><div><span className="eyebrow">CONTROL ROOM</span><h1>Settings</h1><p className="lede">Keep your sources, topics, and archive under your control.</p></div></div><div className="options-grid"><Card><h2><Rss size={17} /> Sources</h2><p>Add RSS or Atom feeds and review their health before they enter your dashboard.</p><form className="source-form" onSubmit={submit}><label>Source name<input required value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="Example News" /></label><label>Feed URL<input required type="url" value={feedUrl} onChange={(event) => setFeedUrl(event.target.value)} placeholder="https://example.com/feed.xml" /></label><label>Website URL <span>(optional)</span><input type="url" value={siteUrl} onChange={(event) => setSiteUrl(event.target.value)} placeholder="https://example.com" /></label>{error && <ErrorState body={error} />}<Button type="submit"><Rss size={15} /> Add source</Button></form>{sources.length > 0 && <div className="source-list" aria-label="Approved sources">{sources.map((source) => { const health = sourceHealth(source); return <div className={`source-row source-row-expanded ${source.enabled ? '' : 'source-disabled'}`} key={source.id}><span className={`status-dot ${health === 'healthy' ? 'status-online' : health === 'error' ? 'status-offline' : ''}`} aria-label={health} /><span>{source.displayName}</span><small>{source.feedUrl} · {health.replace('_', ' ')}</small><div className="source-row-actions"><Button variant="quiet" onClick={() => void toggleSource(source)}>{source.enabled ? 'Disable' : 'Enable'}</Button><Button variant="quiet" aria-label={`Remove ${source.displayName}`} onClick={() => void deleteSource(source)}><Trash2 size={13} /> Remove</Button></div></div>; })}</div>}</Card><Card><h2><Sparkles size={17} /> Topics</h2><p>Comma-separated phrases; exclusions always win.</p><form className="source-form" onSubmit={submitTopic}><label>Topic name<input required value={topicLabel} onChange={(event) => setTopicLabel(event.target.value)} placeholder="Shopify" /></label><label>Include phrases<input required value={topicInclude} onChange={(event) => setTopicInclude(event.target.value)} placeholder="shopify, ecommerce" /></label><label>Exclude phrases<input value={topicExclude} onChange={(event) => setTopicExclude(event.target.value)} placeholder="jobs, hiring" /></label><label>Synonyms <span>(optional)</span><input value={topicSynonyms} onChange={(event) => setTopicSynonyms(event.target.value)} placeholder="ads, advertising" /></label><Button type="submit"><Sparkles size={15} /> Add topic</Button></form>{topics.length > 0 && <div className="source-list" aria-label="Configured topics">{topics.map((topic) => <div className="source-row" key={topic.id}><span className="status-dot status-online" aria-hidden="true" /><span>{topic.label}</span><small>{topic.includePhrases.join(' · ')}</small></div>)}</div>}</Card><Card><h2><Settings2 size={17} /> Privacy & archive</h2><p>Your reading data stays on this device. Optional Notion archive is opt-in.</p><Button variant="quiet" onClick={() => document.querySelector('.notion-panel')?.scrollIntoView({ block: 'start' })}>Review archive settings</Button></Card></div></main>;
}

function BackupControls() { const [status, setStatus] = useState(''); async function download() { const backup = await (await import('../infra/storage/backup')).exportSignalData(); const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }); const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `signal-backup-${new Date().toISOString().slice(0, 10)}.json`; link.click(); URL.revokeObjectURL(link.href); setStatus('Backup exported.'); } async function upload(event: ChangeEvent<HTMLInputElement>) { const file = event.target.files?.[0]; if (!file) return; try { const imported = await (await import('../infra/storage/backup')).importSignalData(JSON.parse(await file.text()) as unknown); setStatus(`Imported ${imported.sources} sources, ${imported.topics} topics, and ${imported.articles} articles.`); } catch (cause) { setStatus(cause instanceof Error ? cause.message : 'Backup import failed.'); } event.target.value = ''; } return <section className="backup-panel"><h2>Data portability</h2><p>Export a local JSON backup or merge one without overwriting existing records.</p><div className="backup-actions"><Button onClick={() => void download()}>Export backup</Button><label className="button button-quiet">Import backup<input className="visually-hidden" type="file" accept="application/json" onChange={upload} /></label></div>{status && <span className="action-status" role="status">{status}</span>}</section>; }

function MarkdownExportControls() { const [includeCredentials, setIncludeCredentials] = useState(false); const [status, setStatus] = useState(''); function downloadBlob(content: string, filename: string, type: string) { const blob = new Blob([content], { type }); const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = filename; link.click(); URL.revokeObjectURL(link.href); } async function downloadMarkdown() { downloadBlob(await (await import('../infra/storage/markdown')).exportSavedArticlesMarkdown(), `morphiose-saved-${new Date().toISOString().slice(0, 10)}.md`, 'text/markdown'); setStatus('Saved-article Markdown exported.'); } async function downloadCredentialBackup() { downloadBlob(JSON.stringify(await (await import('../infra/storage/backup')).exportSignalData({ includeCredentials: true }), null, 2), `morphiose-credential-backup-${new Date().toISOString().slice(0, 10)}.json`, 'application/json'); setStatus('Credential-inclusive backup exported. Protect this file.'); } return <section className="backup-panel export-panel"><h2>Safe archive exports</h2><p>Markdown is token-free and ideal for saved articles. JSON excludes credentials by default.</p><div className="backup-actions"><Button onClick={() => void downloadMarkdown()}>Export saved Markdown</Button><label className="credential-opt-in"><input type="checkbox" checked={includeCredentials} onChange={(event) => setIncludeCredentials(event.target.checked)} /> I understand credentials are visible to the device owner and privileged software.</label><Button variant="quiet" disabled={!includeCredentials} onClick={() => void downloadCredentialBackup()}>Export credentials backup</Button></div>{status && <span className="action-status" role="status">{status}</span>}</section>; }

function SettingsControls() { const [mode, setMode] = useState<'strict' | 'source_only'>('source_only'); const [retentionDays, setRetentionDays] = useState(30); const [status, setStatus] = useState(''); useEffect(() => { void db.settings.get('settings').then((settings) => { if (settings) { setMode(settings.topicMode); setRetentionDays(settings.retentionDays); } }); }, []); async function save() { const current = await db.settings.get('settings'); await db.settings.put({ id: 'settings', topicMode: mode, refreshMinutes: 1440, retentionDays: Math.max(1, retentionDays), newsLastSyncAt: current?.newsLastSyncAt }); setStatus('Saved. Topic matching applies to the next sync; retention to the next cleanup.'); } return <section className="backup-panel settings-panel"><h2>Feed behavior</h2><p>Your feed is read from this browser’s local library, so it opens instantly and works offline. The sync schedule lives in <a href="#sync">Sync & health</a>.</p><div className="settings-form"><label>Topic matching<select value={mode} onChange={(event) => setMode(event.target.value as 'strict' | 'source_only')}><option value="source_only">Source-only (show all feed items)</option><option value="strict">Strict (only matching topics)</option></select></label><label>Retention days<input type="number" min="1" value={retentionDays} onChange={(event) => setRetentionDays(Number(event.target.value))} /></label></div><div className="backup-actions"><Button onClick={() => void save()}>Save feed settings</Button>{status && <span className="action-status" role="status">{status}</span>}</div></section>; }

function AiSettings() {
  const [availability, setAvailability] = useState('checking');
  const [apiKey, setApiKey] = useState('');
  const [hasKey, setHasKey] = useState(false);
  const [status, setStatus] = useState('');
  useEffect(() => {
    void builtInSummarizerAvailability().then(setAvailability);
    void getAiCredential().then((config) => setHasKey(Boolean(config)));
  }, []);
  async function save() {
    try { await saveAiCredential(apiKey); setApiKey(''); setHasKey(true); setStatus('Gemini key saved only in Chrome local storage.'); }
    catch (cause) { setStatus(cause instanceof Error ? cause.message : 'Could not save the key.'); }
  }
  async function clear() { await clearAiCredential(); setApiKey(''); setHasKey(false); setStatus('AI key removed from this device.'); }
  async function test() { try { setStatus('Requesting Gemini permission…'); if (!(await (await gemini()).requestGeminiPermission())) throw new Error('Gemini permission was not granted.'); await (await gemini()).testGeminiConnection(); setStatus('Gemini connection OK. AI summaries are ready on article cards.'); } catch (cause) { setStatus(cause instanceof Error ? cause.message : 'Gemini connection failed.'); } }
  return <section className="backup-panel ai-panel"><h2>Optional local AI</h2><p>Built-in Chrome AI needs no key. Gemini runs only after you press a button; the request sends the selected article text to Google’s Gemini API. Keys stay on this device and are excluded from backups.</p><span className="action-status" role="status">Chrome Summarizer: {availability}</span><label>Gemini API key<input type="password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder={hasKey ? 'A key is already stored — enter a replacement' : 'Paste a newly generated key here'} autoComplete="off" /></label><div className="backup-actions"><Button onClick={() => void save()} disabled={!apiKey.trim()}>Save key locally</Button><Button variant="quiet" onClick={() => void clear()} disabled={!hasKey}>Remove key</Button><Button variant="quiet" onClick={() => void test()} disabled={!hasKey}>Test Gemini connection</Button></div>{status && <span className="action-status" role="status">{status}</span>}</section>;
}

function SourcePackControls() { const [sources, setSources] = useState<Source[]>([]); const [status, setStatus] = useState(''); useEffect(() => { const reload = () => void db.sources.toArray().then(setSources); void ensureDefaultSources().then(reload); window.addEventListener('signal-sources-changed', reload); return () => window.removeEventListener('signal-sources-changed', reload); }, []); const groups = [...new Set(DEFAULT_SOURCES.map((source) => source.group))]; const groupCount = (group: string) => DEFAULT_SOURCES.filter((source) => source.group === group).length; async function enableSources(group?: string) { try { const pool = sources.filter((source) => source.group && !source.enabled && (!group || source.group === group)); const candidates = pool.filter((source) => !source.noFeed); const websiteOnly = pool.length - candidates.length; if (candidates.length === 0) { setStatus(websiteOnly ? `The remaining ${websiteOnly} sources in this category are websites without an RSS/Atom feed, so there is nothing to subscribe to.` : group ? 'Every source in this category is already enabled.' : 'All curated sources are already enabled.'); return; } const allowed = await requestSourcePermissions([...new Set(candidates.flatMap((source) => [source.siteUrl, source.feedUrl]))]); if (!allowed) { setStatus('Permissions were not granted; these sources remain disabled.'); return; } await Promise.all(candidates.map((source) => updateSource(source.id, { enabled: true }))); setSources((current) => current.map((source) => candidates.some((candidate) => candidate.id === source.id) ? { ...source, enabled: true } : source)); window.dispatchEvent(new Event('signal-sources-changed')); setStatus(`Enabled ${candidates.length} sources with feeds.${websiteOnly ? ` Skipped ${websiteOnly} websites that publish no RSS/Atom feed.` : ''} Resync news to pull them in.`); } catch (error) { setStatus(error instanceof Error ? error.message : 'Could not enable these sources.'); } } return <section className="backup-panel source-pack-panel"><h2>Curated source library <span className="source-pack-total">{DEFAULT_SOURCES.length} sources</span></h2><p>These are the websites you shared, grouped by what they cover. They stay paused until you enable them and grant Chrome access. Each site was checked for an RSS or Atom feed; only sites that publish one are switched on, and website-only entries are counted separately.</p><div className="source-pack-groups">{groups.map((group) => { const count = groupCount(group); const enabled = sources.filter((source) => source.group === group && source.enabled).length; const feeds = sources.filter((source) => source.group === group && !source.noFeed).length; return <div className="source-pack-group" key={group}><span><strong>{group}</strong><small>{enabled} of {feeds} feeds enabled{count > feeds ? ` · ${count - feeds} website-only` : ''}</small></span><Button variant="quiet" onClick={() => void enableSources(group)} disabled={enabled >= feeds}>Enable category</Button></div>; })}</div><div className="backup-actions"><Button onClick={() => void enableSources()}>Enable all {DEFAULT_SOURCES.length} sources</Button>{status && <span className="action-status" role="status">{status}</span>}</div></section>; }

function MediumTopicsPanel() {
  const [sources, setSources] = useState<Source[]>([]);
  const [topic, setTopic] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const load = async () => { await ensureDefaultSources(); setSources((await db.sources.toArray()).filter((source) => source.group === 'Medium Topics').sort((a, b) => a.displayName.localeCompare(b.displayName))); };
  useEffect(() => { void load(); window.addEventListener('signal-sources-changed', load); return () => window.removeEventListener('signal-sources-changed', load); }, []);
  async function addMediumTopic(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const label = topic.trim().replace(/^#/, '');
    if (!label) return;
    const slug = label.toLocaleLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const feedUrl = `https://medium.com/feed/tag/${slug}`;
    if (sources.some((source) => source.feedUrl.replace(/\/$/, '') === feedUrl.replace(/\/$/, ''))) { setStatus('That Medium topic is already in your list.'); return; }
    setBusy(true); setStatus('');
    try {
      if (!(await requestSourcePermission(feedUrl))) throw new Error('Chrome permission was not granted for Medium.');
      const source = await addSource({ feedUrl, siteUrl: `https://medium.com/tag/${slug}`, displayName: `Medium · ${label}`, type: 'rss' });
      await updateSource(source.id, { group: 'Medium Topics' });
      setTopic(''); await load(); window.dispatchEvent(new Event('signal-sources-changed'));
      setStatus(`Added “${label}”. It will be included in the next scheduled fetch or your next manual resync.`);
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Could not add this Medium topic.'); }
    finally { setBusy(false); }
  }
  async function toggle(source: Source) {
    const enabled = !source.enabled;
    try {
      if (enabled && !(await requestSourcePermission(source.feedUrl))) throw new Error('Chrome permission was not granted.');
      await updateSource(source.id, { enabled }); await load(); window.dispatchEvent(new Event('signal-sources-changed'));
      setStatus(`${source.displayName} ${enabled ? 'enabled' : 'paused'}.`);
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Could not update the topic.'); }
  }
  async function removeCustom(source: Source) {
    const isCurated = DEFAULT_SOURCES.some((item) => item.group === 'Medium Topics' && item.displayName === source.displayName);
    if (isCurated) { await updateSource(source.id, { enabled: false }); setStatus('Curated topic paused. It remains available in your source library.'); }
    else { await revokeSourcePermission(source.feedUrl); await removeSource(source.id); setStatus('Custom Medium topic removed.'); }
    await load(); window.dispatchEvent(new Event('signal-sources-changed'));
  }
  return <section className="backup-panel medium-topics-panel"><h2>Medium topic feeds <span className="source-pack-total">{sources.filter((source) => source.enabled).length} active · {sources.length} saved</span></h2><p>Choose Medium tags to include in your news stream. Each topic is a local RSS source; paused topics are never fetched. New topics join the next automatic sync, or resync news to pull them in now.</p><form className="medium-topic-form" onSubmit={(event) => void addMediumTopic(event)}><label htmlFor="medium-topic-input">Add a Medium topic</label><div><input id="medium-topic-input" value={topic} onChange={(event) => setTopic(event.target.value)} placeholder="e.g. lifecycle marketing" maxLength={80} /><Button type="submit" disabled={busy || !topic.trim()}>{busy ? 'Adding…' : 'Add topic'}</Button></div></form><div className="medium-topic-list">{sources.map((source) => <article className="medium-topic-row" key={source.id}><div><strong>{source.displayName.replace(/^Medium · /, '#')}</strong><small>{source.lastError ? `Needs attention · ${source.lastError}` : source.lastSuccessAt ? `Last fetched ${new Date(source.lastSuccessAt).toLocaleString()}` : 'Not fetched yet'}{source.lastFetchedAt && !source.lastError ? ` · ${source.lastError ?? ''}` : ''}</small></div><span className={`medium-topic-state ${source.enabled ? 'is-active' : ''}`}>{source.enabled ? 'Active' : 'Paused'}</span><Button variant="quiet" onClick={() => void toggle(source)}>{source.enabled ? 'Pause' : 'Enable'}</Button><Button variant="quiet" onClick={() => void removeCustom(source)} aria-label={`Remove ${source.displayName}`}>Remove</Button></article>)}{sources.length === 0 && <p>No Medium topics saved yet. Add one above to start a topic feed.</p>}</div>{status && <span className="action-status" role="status">{status}</span>}</section>;
}

