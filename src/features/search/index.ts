import MiniSearch, { type SearchResult } from 'minisearch';
import { db } from '../../infra/storage/db';
import type { Article, SearchIndexRecord, StoredTopic } from '../../infra/storage/types';
import { normalizeText } from '../../core/topics';
import { registerSearchModule } from '../memory';

/**
 * Local full-text search over the library.
 *
 *  - Relevance-ranked: a title hit outweighs a tag/topic hit, which outweighs the excerpt, then the body.
 *  - Topic-aware: a query that names one of your topics (its label, synonyms or include phrases) also
 *    finds articles that only use the topic's other words ("ads" → "advertising, ppc, meta ads").
 *  - One in-memory index shared by every caller; concurrent writes (parallel source syncs) are merged
 *    and persisted once instead of each caller loading, editing and re-serializing its own copy.
 */
const INDEX_VERSION = 3;
type SearchDocument = { id: string; title: string; excerpt: string; body: string; topics: string; tags: string; reasons: string; sourceIds: string; topicIds: string; tagKeys: string };
type SearchOptions = { sourceId?: string; topicId?: string; tag?: string; limit?: number };
export type RankedHit = { id: string; score: number };

const FIELDS = ['title', 'excerpt', 'body', 'topics', 'tags', 'reasons', 'sourceIds', 'topicIds'];
const STORE_FIELDS = ['id', 'sourceIds', 'topicIds', 'tagKeys'];
const BOOST = { title: 3, tags: 2.2, topics: 2, excerpt: 1.2, reasons: 0.6, body: 0.5 };
/** Bodies are capped: the first few thousand characters carry the topic, the rest only bloats memory. */
const BODY_CHARS = 4000;
const options = { fields: FIELDS, storeFields: STORE_FIELDS, idField: 'id' } as const;

let cachedIndex: MiniSearch<SearchDocument> | undefined;
let cachedUpdatedAt = 0;
let loading: Promise<MiniSearch<SearchDocument>> | undefined;
let persistQueued: Promise<void> | undefined;
let dirty = false;

function createIndex(): MiniSearch<SearchDocument> { return new MiniSearch<SearchDocument>(options); }

async function documentsFor(articles: Article[]): Promise<SearchDocument[]> {
  const topicIds = [...new Set(articles.flatMap((article) => article.matchedTopicIds))];
  // One read for all topics and one for all bodies (was two queries per article).
  const [topics, contents] = await Promise.all([db.topics.bulkGet(topicIds), db.articleContent.bulkGet(articles.map((article) => article.id))]);
  const topicById = new Map(topics.filter((topic): topic is StoredTopic => Boolean(topic)).map((topic) => [topic.id, topic]));
  return articles.map((article, index) => {
    const tags = article.tags ?? [];
    const topicWords = article.matchedTopicIds.flatMap((id) => { const topic = topicById.get(id); return topic ? [topic.label, ...(topic.synonyms ?? [])] : []; });
    return { id: article.id, title: normalizeText(article.title), excerpt: normalizeText(article.excerpt ?? ''), body: normalizeText((contents[index]?.text ?? '').slice(0, BODY_CHARS)), topics: normalizeText(topicWords.join(' ')), tags: normalizeText(tags.join(' ')), reasons: normalizeText(article.matchedReasons.join(' ')), sourceIds: article.sourceIds.join(' '), topicIds: article.matchedTopicIds.join(' '), tagKeys: tags.map((tag) => normalizeText(tag)).join('\u001f') };
  });
}

async function persistNow(index: MiniSearch<SearchDocument>): Promise<void> {
  const record: SearchIndexRecord = { id: 'articles', version: INDEX_VERSION, updatedAt: Date.now(), serialized: JSON.stringify(index.toJSON()) };
  await db.searchIndex.put(record);
  cachedIndex = index;
  cachedUpdatedAt = record.updatedAt;
  dirty = false;
}

/** Writes made in the same tick share one serialization; at most one write runs and one waits. */
function schedulePersist(index: MiniSearch<SearchDocument>): Promise<void> {
  dirty = true;
  persistQueued ??= new Promise<void>((resolve) => setTimeout(resolve, 0)).then(() => { persistQueued = undefined; return persistNow(cachedIndex ?? index); });
  return persistQueued;
}

export async function rebuildSearchIndex(): Promise<void> {
  const index = createIndex();
  const articles = await db.articles.toArray();
  for (let start = 0; start < articles.length; start += 400) index.addAll(await documentsFor(articles.slice(start, start + 400)));
  cachedIndex = index;
  await persistNow(index);
}

async function loadIndexOnce(): Promise<MiniSearch<SearchDocument>> {
  const record = await db.searchIndex.get('articles');
  // Unsaved edits live only in memory: never replace them with an older stored copy.
  if (cachedIndex && (dirty || (record?.version === INDEX_VERSION && cachedUpdatedAt === record.updatedAt))) return cachedIndex;
  if (record?.version === INDEX_VERSION) {
    try { cachedIndex = MiniSearch.loadJSON<SearchDocument>(record.serialized, options); cachedUpdatedAt = record.updatedAt; return cachedIndex; } catch { /* rebuild below */ }
  }
  await rebuildSearchIndex();
  return cachedIndex!;
}
function loadIndex(): Promise<MiniSearch<SearchDocument>> {
  loading ??= loadIndexOnce().finally(() => { loading = undefined; });
  return loading;
}

export async function indexArticle(article: Article): Promise<void> { await indexArticles([article]); }

/** Batch variant: one index load and one serialization for many articles (ingestion path). */
export async function indexArticles(articles: Article[]): Promise<void> {
  if (!articles.length) return;
  const [index, documents] = await Promise.all([loadIndex(), documentsFor(articles)]);
  for (const document of documents) { if (index.has(document.id)) index.replace(document); else index.add(document); }
  await schedulePersist(index);
}

export async function removeArticleFromSearch(articleId: string): Promise<void> { await removeArticlesFromSearch([articleId]); }
export async function removeArticlesFromSearch(articleIds: string[]): Promise<number> {
  if (!articleIds.length) return 0;
  const index = await loadIndex();
  let removed = 0;
  for (const id of articleIds) if (index.has(id)) { index.discard(id); removed++; }
  if (removed) { if (index.dirtCount > 200) index.vacuum().catch(() => undefined); await schedulePersist(index); }
  return removed;
}

/** Writes any pending index changes now (end of a sync run, before the worker may be suspended). */
export async function flushSearchIndex(): Promise<void> { if (persistQueued) await persistQueued; else if (dirty && cachedIndex) await persistNow(cachedIndex); }

/** Drops the in-memory index (it reloads from storage on the next search). Safe: pending edits are written first. */
export async function releaseSearchMemory(): Promise<void> { await flushSearchIndex(); if (!dirty && !loading) { cachedIndex = undefined; cachedUpdatedAt = 0; } }

export function searchIndexInMemory(): boolean { return Boolean(cachedIndex); }

/** A topic named by the query lends its other words: label, synonyms and include phrases. */
async function topicExpansion(query: string): Promise<string[]> {
  const normalized = normalizeText(query);
  if (normalized.length < 2) return [];
  const topics = await db.topics.toArray();
  const words = new Set<string>();
  for (const topic of topics) {
    const names = [topic.label, ...(topic.synonyms ?? []), ...topic.includePhrases].map(normalizeText).filter(Boolean);
    if (names.some((name) => name === normalized || (normalized.length >= 3 && name.startsWith(normalized)))) names.forEach((name) => { if (name !== normalized) words.add(name); });
  }
  return [...words].slice(0, 12);
}

/** Relevance-ranked article ids (best first), filtered by source/topic/tag. */
export async function searchArticles(query: string, filters: SearchOptions = {}): Promise<RankedHit[]> {
  const normalized = normalizeText(query.trim());
  if (!normalized) return [];
  const [index, expansion] = await Promise.all([loadIndex(), topicExpansion(normalized)]);
  const searchOptions = {
    boost: BOOST,
    prefix: (term: string) => term.length >= 2,
    fuzzy: (term: string) => term.length >= 5 ? 0.2 : term.length >= 4 ? 0.1 : false,
  };
  // Every word must match (precise); if that finds nothing, any word may (forgiving).
  let results: SearchResult[] = index.search(normalized, { ...searchOptions, combineWith: 'AND' });
  if (!results.length) results = index.search(normalized, { ...searchOptions, combineWith: 'OR' });
  if (expansion.length) {
    const seen = new Map(results.map((result) => [result.id as string, result]));
    // Topic matches rank below direct matches of the words actually typed.
    for (const result of index.search(expansion.join(' '), { ...searchOptions, combineWith: 'OR', fuzzy: false })) {
      const existing = seen.get(result.id as string);
      if (existing) existing.score += result.score * 0.25;
      else seen.set(result.id as string, { ...result, score: result.score * 0.5 });
    }
    results = [...seen.values()].sort((a, b) => b.score - a.score);
  }
  const tagKey = filters.tag ? normalizeText(filters.tag) : undefined;
  const hits = results.filter((result) => (!filters.sourceId || (result.sourceIds as string | undefined)?.split(' ').includes(filters.sourceId)) && (!filters.topicId || (result.topicIds as string | undefined)?.split(' ').includes(filters.topicId)) && (!tagKey || (result.tagKeys as string | undefined)?.split('\u001f').includes(tagKey)));
  return hits.slice(0, filters.limit ?? 500).map((result) => ({ id: result.id as string, score: result.score }));
}

/** Ids in relevance order (a Set keeps insertion order), for callers that only need membership. */
export async function searchArticleIds(query: string, filters: SearchOptions = {}): Promise<Set<string>> {
  return new Set((await searchArticles(query, filters)).map((hit) => hit.id));
}

export { matchFacets, type Facet } from './facets';
registerSearchModule({ releaseSearchMemory });
