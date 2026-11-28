import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { db } from '../../../../src/infra/storage/db';
import type { Article, ArticleState, Source, StoredTopic } from '../../../../src/infra/storage/types';
import { updateArticleState } from '../../../../src/infra/storage/repositories';
import { matchTopics } from '../../../../src/core/topics';
import { suggestArticleTags, tagsMatch } from '../../../../src/features/tagging/keywords';
import { recordBehaviorSignal } from '../../../../src/features/ranking/adaptive';
import { diversifyArticles } from '../../../../src/features/ranking/diversify';
import { orderSimilarArticles, recommendRelatedArticles } from '../../../../src/features/ranking/similarity';
import { loadTasteProfile, personalizeFeed, type TasteProfile } from '../../../../src/features/ranking/taste';
import { searchArticleIds } from '../../../../src/features/search';
import { emit, useBus } from '../../ui/hooks';

export type FeedFilter = 'all' | 'latest' | 'unread' | 'saved';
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
  const [searchIds, setSearchIds] = useState<Set<string>>();
  const [focus, setFocus] = useState<Focus>();
  const [display, setDisplay] = useState(STEP);
  const [lastHidden, setLastHidden] = useState<string>();
  const offset = useRef(0);
  const hasMore = useRef(true);
  // Serializes page loads: the scroll sentinel can fire before the first page lands.
  const inFlight = useRef<Promise<void> | null>(null);
  const [totalCount, setTotalCount] = useState(0);

  const load = useCallback(async (reset = true): Promise<void> => {
    if (inFlight.current) { await inFlight.current; if (!reset) return; }
    const run = (async () => { try {
      if (reset) { offset.current = 0; hasMore.current = true; }
      const start = reset ? 0 : offset.current;
      const [page, count, nextSources, nextTopics] = await Promise.all([db.articles.orderBy('fetchedAt').reverse().offset(start).limit(PAGE).toArray(), db.articles.count(), db.sources.toArray(), db.topics.toArray()]);
      const enabledTopics = nextTopics.filter((topic) => topic.enabled);
      const decorated = page.map((article) => ({ ...article, tags: suggestArticleTags({ title: article.title, excerpt: article.excerpt, categories: article.tags }), matchedTopicIds: matchTopics(article.title, article.excerpt, enabledTopics, 'source_only').matchedTopicIds }));
      const pageStates = await db.articleStates.bulkGet(page.map((article) => article.id));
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
  useBus(['signal-refresh-complete', 'signal-sources-changed', 'signal-library-changed'], () => void load());
  useBus<Focus>('signal-similarity-filter', (detail) => { setFocus(detail); setFilter('all'); setDisplay(STEP); });
  useBus<string>('signal-topic-filter', (topic) => { setFilters((current) => ({ ...current, topic })); setDisplay(STEP); });
  useBus<string>('signal-tag-filter', (tag) => { setFilters((current) => ({ ...current, tag })); setDisplay(STEP); });
  useBus<FeedFilter>('signal-filter', (next) => { setFilter(next); setDisplay(STEP); });

  useEffect(() => {
    let active = true;
    if (!query.trim()) { setSearchIds(undefined); return; }
    setSearchIds(undefined);
    void searchArticleIds(query, { sourceId: filters.source === 'all' ? undefined : filters.source, topicId: filters.topic === 'all' ? undefined : filters.topic }).then((ids) => { if (active) setSearchIds(ids); });
    return () => { active = false; };
  }, [articles, query, filters.source, filters.topic]);

  const baseOrdered = useMemo(() => filter === 'all' ? diversifyArticles(taste ? personalizeFeed(articles, taste) : [...articles].sort((a, b) => b.score - a.score || b.fetchedAt - a.fetchedAt)) : [...articles].sort((a, b) => b.fetchedAt - a.fetchedAt), [filter, articles, taste]);
  const anchor = focus ? articles.find((article) => article.id === focus.articleId) : undefined;
  const ordered = useMemo(() => anchor && filter === 'all' ? orderSimilarArticles(baseOrdered, anchor, focus?.mode) : baseOrdered, [anchor, filter, baseOrdered, focus?.mode]);

  const visible = useMemo(() => {
    const now = new Date();
    const cutoff = filters.time === 'today' ? new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() : filters.time === 'week' ? Date.now() - 7 * 86_400_000 : filters.time === 'month' ? new Date(now.getFullYear(), now.getMonth(), 1).getTime() : undefined;
    return ordered.filter((article) => {
      const state = states[article.id];
      if (state?.state === 'hidden') return false;
      if (filter === 'saved' && !state?.saved) return false;
      if (filter === 'unread' && state?.state === 'read') return false;
      if (filters.source !== 'all' && !article.sourceIds.includes(filters.source)) return false;
      if (filters.topic !== 'all' && !article.matchedTopicIds.includes(filters.topic)) return false;
      if (filters.tag !== 'all' && !article.tags?.some((tag) => tagsMatch(tag, filters.tag))) return false;
      if (cutoff !== undefined && (article.publishedAt ?? article.fetchedAt) < cutoff) return false;
      if (query.trim() && !(searchIds?.has(article.id) ?? false)) return false;
      return !article.clusterId || article.isClusterPrimary !== false;
    });
  }, [ordered, states, filter, filters, query, searchIds]);

  const topicNames = useMemo(() => Object.fromEntries(topics.map((topic) => [topic.id, topic.label])), [topics]);
  const sourceNames = useMemo(() => Object.fromEntries(sources.map((source) => [source.id, source.displayName])), [sources]);
  const related = useMemo(() => anchor && focus?.mode === 'more' ? recommendRelatedArticles(visible, anchor, { topicNames, limit: 6 }) : [], [anchor, focus?.mode, visible, topicNames]);
  const counts = useMemo(() => {
    const live = articles.filter((article) => states[article.id]?.state !== 'hidden' && (!article.clusterId || article.isClusterPrimary !== false));
    return { total: live.length, unread: live.filter((article) => states[article.id]?.state !== 'read').length, saved: live.filter((article) => states[article.id]?.saved).length };
  }, [articles, states]);

  async function more() {
    if (loading || inFlight.current) return;
    if (display < visible.length) { setDisplay((current) => Math.min(current + STEP, visible.length)); return; }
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

  async function undoHide() {
    if (!lastHidden) return;
    await changeState(lastHidden, { state: 'unread' });
    setLastHidden(undefined);
  }

  const activeFilters = (filters.source !== 'all' ? 1 : 0) + (filters.topic !== 'all' ? 1 : 0) + (filters.tag !== 'all' ? 1 : 0) + (filters.time !== 'all' ? 1 : 0);
  return {
    articles, states, sources, topics, sourceNames, topicNames, loading, error, filter, setFilter, filters, setFilters, query, setQuery,
    focus, setFocus, anchor, related, visible, rendered: visible.slice(0, display), counts, totalCount, more, changeState, undoHide, lastHidden,
    reload: () => load(), activeFilters, canLoadMore: display < visible.length || hasMore.current,
  };
}

export type FeedModel = ReturnType<typeof useFeed>;
