import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { db } from '../../../../src/infra/storage/db';
import type { Article, ArticleState, Source, StoredTopic } from '../../../../src/infra/storage/types';
import { updateArticleState } from '../../../../src/infra/storage/repositories';
import { tagsMatch } from '../../../../src/features/tagging/keywords';
import { decorateArticles } from '../../../../src/features/feed-decorate';
import { recordBehaviorSignal } from '../../../../src/features/ranking/adaptive';
import { orderSimilarArticles, recommendRelatedArticles } from '../../../../src/features/ranking/similarity';
import { loadTasteProfile, type TasteProfile } from '../../../../src/features/ranking/taste';
import { rankForYou, type Impression } from '../../../../src/features/ranking/foryou';
import { trendingTags, type TrendingTag } from '../../../../src/features/ranking/trending';
import { getImpressions } from '../../platform/impressions';
import { matchFacets, searchArticles, type Facet } from '../../../../src/features/search';
import { emit, useBus } from '../../ui/hooks';
import { listOfflineIds } from '../../platform/offline';
import { articleTime } from './feedHooks';

export type FeedFilter = 'all' | 'latest' | 'unread' | 'saved' | 'offline';
export type TimeFilter = 'all' | 'today' | 'week' | 'month';
export type Focus = { articleId: string; mode: 'more' | 'less' };
export type Filters = { source: string; topic: string; tag: string; time: TimeFilter };

const PAGE = 160;
const STEP = 24;

/** Same pipeline as the extension dashboard (SignalShell › Dashboard), packaged as a hook. */
export function useFeed() {
  const [articles, setArticles] = useState<Article[]>([]);
  const [states, setStates] = useState<Record<string, ArticleState>>({});
  const [sources, setSources] = useState<Source[]>([]);
  const [topics, setTopics] = useState<StoredTopic[]>([]);
  const [taste, setTaste] = useState<TasteProfile>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<FeedFilter>('all');
  const [filters, setFilters] = useState<Filters>({ source: 'all', topic: 'all', tag: 'all', time: 'all' });
  const [query, setQuery] = useState('');
  /** Search hits in relevance order, plus matching articles older than the pages loaded so far. */
  const [searchHits, setSearchHits] = useState<string[]>();
  const [searchExtra, setSearchExtra] = useState<Article[]>([]);
  const [focus, setFocus] = useState<Focus>();
  const [display, setDisplay] = useState(STEP);
  const [lastHidden, setLastHidden] = useState<string>();
  const offset = useRef(0);
  const hasMore = useRef(true);
  // Serializes page loads: the scroll sentinel can fire before the first page lands.
  const inFlight = useRef<Promise<void> | null>(null);
  const [totalCount, setTotalCount] = useState(0);
  // What "For you" ranks against, captured when the list loads — not live, so marking a card read
  // or seeing it doesn't reshuffle the list under the reader. Refreshed on every full reload.
  type RankSnapshot = { now: number; states: Record<string, ArticleState>; opened: Set<string>; impressions: Record<string, Impression> };
  const [rankSnapshot, setRankSnapshot] = useState<RankSnapshot>(() => ({ now: Date.now(), states: {}, opened: new Set(), impressions: {} }));
  const [trending, setTrending] = useState<TrendingTag[]>([]);
  // Downloaded-for-offline articles may be older than the loaded pages: keep them loaded separately.
  const [offlineArticles, setOfflineArticles] = useState<Article[]>([]);
  const loadOffline = useCallback(async () => {
    const ids = await listOfflineIds();
    const [rows, rowStates] = await Promise.all([db.articles.bulkGet(ids), db.articleStates.bulkGet(ids)]);
    setOfflineArticles(decorateArticles(rows.filter((row): row is Article => Boolean(row)), (await db.topics.toArray()).filter((topic) => topic.enabled)));
    setStates((current) => ({ ...current, ...Object.fromEntries(rowStates.filter((state): state is ArticleState => Boolean(state)).map((state) => [state.articleId, state])) }));
  }, []);
  useEffect(() => { void loadOffline(); }, [loadOffline]);
  useBus('morphiose-offline-changed', () => void loadOffline());

  const load = useCallback(async (reset = true): Promise<void> => {
    if (inFlight.current) { await inFlight.current; if (!reset) return; }
    const run = (async () => { try {
      if (reset) { offset.current = 0; hasMore.current = true; }
      const start = reset ? 0 : offset.current;
      const [page, count, nextSources, nextTopics] = await Promise.all([db.articles.orderBy('fetchedAt').reverse().offset(start).limit(PAGE).toArray(), db.articles.count(), db.sources.toArray(), db.topics.toArray()]);
      const enabledTopics = nextTopics.filter((topic) => topic.enabled);
      const decorated = decorateArticles(page, enabledTopics);
      const pageStates = await db.articleStates.bulkGet(page.map((article) => article.id));
      const pageStateMap = Object.fromEntries(pageStates.filter((state): state is ArticleState => Boolean(state)).map((state) => [state.articleId, state]));
      if (reset) {
        const [openedSignals, impressions] = await Promise.all([db.signals.where('kind').equals('opened').toArray(), getImpressions()]);
        setRankSnapshot({ now: Date.now(), states: pageStateMap, opened: new Set(openedSignals.map((signal) => signal.articleId)), impressions });
        // Trending needs a week of history beyond the first page; computed off the critical path.
        void db.articles.where('fetchedAt').above(Date.now() - 10 * 86_400_000).toArray().then((recent) => setTrending(trendingTags(recent))).catch(() => undefined);
      } else setRankSnapshot((current) => ({ ...current, states: { ...pageStateMap, ...current.states } }));
      setArticles((current) => { if (reset) return decorated; const seen = new Set(current.map((article) => article.id)); return [...current, ...decorated.filter((article) => !seen.has(article.id))]; });
      setStates((current) => ({ ...(reset ? {} : current), ...Object.fromEntries(pageStates.filter((state): state is ArticleState => Boolean(state)).map((state) => [state.articleId, state])) }));
      setSources(nextSources); setTopics(nextTopics); setTotalCount(count);
      offset.current = start + page.length; hasMore.current = offset.current < count;
      if (reset) setDisplay(STEP);
      setError('');
    } catch { setError('Your local library could not be loaded. Pull to refresh to try again.'); }
    finally { setLoading(false); } })();
    inFlight.current = run;
    try { await run; } finally { if (inFlight.current === run) inFlight.current = null; }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void loadTasteProfile().then(setTaste).catch(() => undefined); }, []);
  const tasteTimer = useRef<ReturnType<typeof setTimeout>>();
  useBus('signal-taste-changed', () => { clearTimeout(tasteTimer.current); tasteTimer.current = setTimeout(() => void loadTasteProfile().then(setTaste).catch(() => undefined), 250); });
  // While the reader is deep in the list, a background sync must not re-sort it under their finger:
  // the reload waits (FeedScreen shows a "new signals" pill) until they tap it or return to the top.
  const deferCheck = useRef<() => boolean>(() => false);
  const [pending, setPending] = useState(false);
  useBus('signal-refresh-complete', () => { if (deferCheck.current()) setPending(true); else void load(); });
  useBus(['signal-sources-changed', 'signal-library-changed'], () => void load());
  const applyPending = useCallback(() => { setPending(false); void load(); }, [load]);
  useBus<Focus>('signal-similarity-filter', (detail) => { setFocus(detail); setFilter('all'); setDisplay(STEP); });
  useBus<string>('signal-topic-filter', (topic) => { setFilters((current) => ({ ...current, topic })); setDisplay(STEP); });
  useBus<string>('signal-tag-filter', (tag) => { setFilters((current) => ({ ...current, tag })); setDisplay(STEP); });
  useBus<FeedFilter>('signal-filter', (next) => { setFilter(next); setDisplay(STEP); });

  useEffect(() => {
    let active = true;
    if (!query.trim()) { setSearchHits(undefined); setSearchExtra([]); return; }
    // Debounced: the index query ran on every keystroke. Previous results stay on screen meanwhile
    // instead of flashing to "no matches".
    const timer = setTimeout(() => {
      void (async () => {
        const hits = await searchArticles(query, { sourceId: filters.source === 'all' ? undefined : filters.source, topicId: filters.topic === 'all' ? undefined : filters.topic, limit: 300 });
        if (!active) return;
        // Search covers the whole library: fetch matches that the scrolled pages haven't loaded yet.
        const loaded = new Set(articles.map((article) => article.id));
        const missing = hits.map((hit) => hit.id).filter((id) => !loaded.has(id)).slice(0, 200);
        const [rows, rowStates, enabledTopics] = await Promise.all([db.articles.bulkGet(missing), db.articleStates.bulkGet(missing), db.topics.filter((topic) => topic.enabled).toArray()]);
        if (!active) return;
        setSearchExtra(decorateArticles(rows.filter((row): row is Article => Boolean(row)), enabledTopics));
        setStates((current) => ({ ...current, ...Object.fromEntries(rowStates.filter((state): state is ArticleState => Boolean(state)).map((state) => [state.articleId, state])) }));
        setSearchHits(hits.map((hit) => hit.id));
      })().catch(() => undefined);
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  }, [articles, query, filters.source, filters.topic]);

  const searching = Boolean(query.trim() && searchHits);
  const baseOrdered = useMemo(() => {
    if (searching && searchHits) {
      // While searching, relevance decides the order (best match first), not For you.
      const byId = new Map([...articles, ...searchExtra, ...offlineArticles].map((article) => [article.id, article]));
      return searchHits.flatMap((id) => { const article = byId.get(id); return article ? [article] : []; });
    }
    return filter === 'offline' ? [...offlineArticles].sort((a, b) => b.fetchedAt - a.fetchedAt) : filter === 'all' ? rankForYou(articles, { profile: taste, ...rankSnapshot }) : [...articles].sort((a, b) => articleTime(b) - articleTime(a));
  }, [searching, searchHits, searchExtra, filter, articles, taste, offlineArticles, rankSnapshot]);
  const anchor = focus ? articles.find((article) => article.id === focus.articleId) : undefined;
  const ordered = useMemo(() => anchor && filter === 'all' ? orderSimilarArticles(baseOrdered, anchor, focus?.mode) : baseOrdered, [anchor, filter, baseOrdered, focus?.mode]);

  const visible = useMemo(() => {
    const now = new Date();
    const cutoff = filters.time === 'today' ? new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() : filters.time === 'week' ? Date.now() - 7 * 86_400_000 : filters.time === 'month' ? new Date(now.getFullYear(), now.getMonth(), 1).getTime() : undefined;
    return ordered.filter((article) => {
      const state = states[article.id];
      if (state?.state === 'hidden' && filter !== 'offline') return false;
      if (filter === 'saved' && !state?.saved) return false;
      if (filter === 'unread' && state?.state === 'read') return false;
      if (filters.source !== 'all' && !article.sourceIds.includes(filters.source)) return false;
      if (filters.topic !== 'all' && !article.matchedTopicIds.includes(filters.topic)) return false;
      if (filters.tag !== 'all' && !article.tags?.some((tag) => tagsMatch(tag, filters.tag))) return false;
      if (cutoff !== undefined && (article.publishedAt ?? article.fetchedAt) < cutoff) return false;
      // Results still on their way (debounce): keep showing the current list instead of flashing "no matches".
      return !article.clusterId || article.isClusterPrimary !== false;
    });
  }, [ordered, states, filter, filters]);

  const topicNames = useMemo(() => Object.fromEntries(topics.map((topic) => [topic.id, topic.label])), [topics]);
  const sourceNames = useMemo(() => Object.fromEntries(sources.map((source) => [source.id, source.displayName])), [sources]);
  // Counts for "search your resources" suggestions, from what is loaded (cheap, recomputed per library load).
  const facetCounts = useMemo(() => {
    const topicCounts: Record<string, number> = {}; const sourceCounts: Record<string, number> = {}; const tagCounts = new Map<string, number>();
    for (const article of articles) {
      article.matchedTopicIds.forEach((id) => { topicCounts[id] = (topicCounts[id] ?? 0) + 1; });
      article.sourceIds.forEach((id) => { sourceCounts[id] = (sourceCounts[id] ?? 0) + 1; });
      article.tags?.forEach((tag) => tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1));
    }
    return { topicCounts, sourceCounts, tags: [...tagCounts].map(([tag, count]) => ({ tag, count })) };
  }, [articles]);
  const facets = useMemo<Facet[]>(() => query.trim() ? matchFacets(query, { topics, sources: sources.filter((source) => source.enabled), ...facetCounts }, 5) : [], [query, topics, sources, facetCounts]);
  /** Turns a suggestion into a filter and clears the text query. */
  const applyFacet = useCallback((facet: Facet) => {
    setFilters((current) => ({ ...current, ...(facet.kind === 'topic' ? { topic: facet.id } : facet.kind === 'source' ? { source: facet.id } : { tag: facet.id }) }));
    setQuery(''); setDisplay(STEP);
  }, []);
  const related = useMemo(() => anchor && focus?.mode === 'more' ? recommendRelatedArticles(visible, anchor, { topicNames, limit: 6 }) : [], [anchor, focus?.mode, visible, topicNames]);
  const counts = useMemo(() => {
    const live = articles.filter((article) => states[article.id]?.state !== 'hidden' && (!article.clusterId || article.isClusterPrimary !== false));
    return { total: live.length, unread: live.filter((article) => states[article.id]?.state !== 'read').length, saved: live.filter((article) => states[article.id]?.saved).length };
  }, [articles, states]);

  async function more() {
    if (loading) return;
    if (display < visible.length) {
      setDisplay((current) => Math.min(current + STEP, visible.length));
      // Read ahead: fetch the next library page while there are still ~3 screens of cards to show,
      // so scrolling never stops at "Loading more…".
      if (!searching && hasMore.current && !inFlight.current && visible.length - display < STEP * 3) void load(false);
      return;
    }
    if (inFlight.current) return;
    if (!hasMore.current) return;
    await load(false);
    setDisplay((current) => current + STEP);
  }

  async function changeState(articleId: string, patch: Partial<Omit<ArticleState, 'articleId'>>) {
    // Optimistic: the card reacts immediately, storage + learning follow.
    setStates((current) => ({ ...current, [articleId]: { ...(current[articleId] ?? { articleId, state: 'unread', saved: false, lastUpdatedAt: Date.now() }), ...patch, lastUpdatedAt: Date.now() } }));
    await updateArticleState(articleId, patch);
    if (patch.saved !== undefined) await recordBehaviorSignal(articleId, patch.saved ? 'saved' : 'less_like_this');
    if (patch.state === 'read') {
      await recordBehaviorSignal(articleId, 'read');
      const article = await db.articles.get(articleId);
      if (article?.clusterId) {
        const members = await db.articles.where('clusterId').equals(article.clusterId).toArray();
        await Promise.all(members.filter((member) => member.id !== articleId).map((member) => updateArticleState(member.id, { state: 'read' })));
      }
    }
    if (patch.state === 'hidden') { await recordBehaviorSignal(articleId, 'hidden'); setLastHidden(articleId); }
    const fresh = await db.articleStates.get(articleId);
    if (fresh) setStates((current) => ({ ...current, [articleId]: fresh }));
    emit('signal-state-changed');
  }

  /**
   * Marks a batch read (e.g. everything currently shown). Deliberately records no per-article
   * "read" learning signal: a bulk clear says nothing about taste. Returns an undo.
   */
  async function markAllRead(ids: string[]): Promise<() => Promise<void>> {
    const before = Object.fromEntries(ids.map((id) => [id, states[id]?.state ?? 'unread'] as const));
    const targets = ids.filter((id) => before[id] !== 'read');
    setStates((current) => ({ ...current, ...Object.fromEntries(targets.map((id) => [id, { ...(current[id] ?? { articleId: id, saved: false, lastUpdatedAt: 0 }), state: 'read' as const, lastUpdatedAt: Date.now() }])) }));
    await Promise.all(targets.map((id) => updateArticleState(id, { state: 'read' })));
    emit('signal-state-changed');
    return async () => {
      setStates((current) => ({ ...current, ...Object.fromEntries(targets.map((id) => [id, { ...current[id]!, state: before[id]!, lastUpdatedAt: Date.now() }])) }));
      await Promise.all(targets.map((id) => updateArticleState(id, { state: before[id]! })));
      emit('signal-state-changed');
    };
  }

  async function undoHide() {
    if (!lastHidden) return;
    await changeState(lastHidden, { state: 'unread' });
    setLastHidden(undefined);
  }

  const activeFilters = (filters.source !== 'all' ? 1 : 0) + (filters.topic !== 'all' ? 1 : 0) + (filters.tag !== 'all' ? 1 : 0) + (filters.time !== 'all' ? 1 : 0);
  return {
    articles, states, offlineArticles, trending, sources, topics, sourceNames, topicNames, loading, error, filter, setFilter, filters, setFilters, query, setQuery,
    focus, setFocus, anchor, related, visible, facets, applyFacet, searching, rendered: visible.slice(0, display), counts, totalCount, more, changeState, undoHide, lastHidden, markAllRead,
    reload: () => load(), pending, applyPending, deferCheck, activeFilters, canLoadMore: display < visible.length || hasMore.current,
  };
}

export type FeedModel = ReturnType<typeof useFeed>;
