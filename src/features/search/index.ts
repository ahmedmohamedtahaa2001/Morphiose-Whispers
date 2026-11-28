import MiniSearch from 'minisearch';
import { db } from '../../infra/storage/db';
import type { Article, SearchIndexRecord } from '../../infra/storage/types';
import { normalizeText } from '../../core/topics';

const INDEX_VERSION = 2;
type SearchDocument = { id: string; title: string; excerpt: string; body: string; topics: string; tags: string; reasons: string; sourceIds: string; topicIds: string; tagKeys: string };
type SearchOptions = { sourceId?: string; topicId?: string; tag?: string };
let cachedIndex: MiniSearch<SearchDocument> | undefined;
let cachedUpdatedAt = 0;

function createIndex(): MiniSearch<SearchDocument> {
  return new MiniSearch<SearchDocument>({ fields: ['title', 'excerpt', 'body', 'topics', 'tags', 'reasons', 'sourceIds', 'topicIds'], storeFields: ['id', 'sourceIds', 'topicIds', 'tagKeys'], idField: 'id' });
}

async function documentFor(article: Article): Promise<SearchDocument> {
  const topics = await db.topics.bulkGet(article.matchedTopicIds);
  const content = await db.articleContent.get(article.id);
  const tags = article.tags ?? [];
  return { id: article.id, title: normalizeText(article.title), excerpt: normalizeText(article.excerpt ?? ''), body: normalizeText(content?.text ?? ''), topics: normalizeText(topics.filter(Boolean).flatMap((topic) => [topic?.label ?? '', ...(topic?.synonyms ?? [])]).join(' ')), tags: normalizeText(tags.join(' ')), reasons: normalizeText(article.matchedReasons.join(' ')), sourceIds: article.sourceIds.join(' '), topicIds: article.matchedTopicIds.join(' '), tagKeys: tags.map((tag) => normalizeText(tag)).join('\u001f') };
}

async function persist(index: MiniSearch<SearchDocument>): Promise<void> {
  const record: SearchIndexRecord = { id: 'articles', version: INDEX_VERSION, updatedAt: Date.now(), serialized: JSON.stringify(index.toJSON()) };
  await db.searchIndex.put(record);
  cachedIndex = index;
  cachedUpdatedAt = record.updatedAt;
}

export async function rebuildSearchIndex(): Promise<void> {
  const index = createIndex();
  const articles = await db.articles.toArray();
  for (const article of articles) index.add(await documentFor(article));
  await persist(index);
}

async function loadIndex(): Promise<MiniSearch<SearchDocument>> {
  const record = await db.searchIndex.get('articles');
  if (record?.version === INDEX_VERSION && cachedIndex && cachedUpdatedAt === record.updatedAt) return cachedIndex;
  if (record?.version === INDEX_VERSION) {
    try { const loaded = MiniSearch.loadJSON<SearchDocument>(record.serialized, { fields: ['title', 'excerpt', 'body', 'topics', 'tags', 'reasons', 'sourceIds', 'topicIds'], storeFields: ['id', 'sourceIds', 'topicIds', 'tagKeys'], idField: 'id' }); cachedIndex = loaded; cachedUpdatedAt = record.updatedAt; return loaded; } catch { /* rebuild below */ }
  }
  await rebuildSearchIndex();
  const rebuilt = await db.searchIndex.get('articles');
  if (!rebuilt) throw new Error('Search index could not be initialized.');
  return MiniSearch.loadJSON<SearchDocument>(rebuilt.serialized, { fields: ['title', 'excerpt', 'body', 'topics', 'tags', 'reasons', 'sourceIds', 'topicIds'], storeFields: ['id', 'sourceIds', 'topicIds', 'tagKeys'], idField: 'id' });
}

export async function indexArticle(article: Article): Promise<void> {
  const index = await loadIndex();
  if (index.has(article.id)) index.replace(await documentFor(article));
  else index.add(await documentFor(article));
  await persist(index);
}

/** Batch variant: one index load and one serialization for many articles (ingestion path). */
export async function indexArticles(articles: Article[]): Promise<void> {
  if (!articles.length) return;
  const index = await loadIndex();
  for (const article of articles) {
    const document = await documentFor(article);
    if (index.has(article.id)) index.replace(document); else index.add(document);
  }
  await persist(index);
}

export async function removeArticleFromSearch(articleId: string): Promise<void> {
  const index = await loadIndex();
  if (index.has(articleId)) { index.discard(articleId); await persist(index); }
}

export async function searchArticleIds(query: string, options: SearchOptions = {}): Promise<Set<string>> {
  const normalized = query.trim();
  if (!normalized) return new Set();
  const index = await loadIndex();
  const results = index.search(normalizeText(normalized), { prefix: true, fuzzy: 0.2 });
  const tagKey = options.tag ? normalizeText(options.tag) : undefined;
  return new Set(results.filter((result) => (!options.sourceId || result.sourceIds?.split(' ').includes(options.sourceId)) && (!options.topicId || result.topicIds?.split(' ').includes(options.topicId)) && (!tagKey || result.tagKeys?.split('\u001f').includes(tagKey))).map((result) => result.id));
}
