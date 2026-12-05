import { validateSourceUrl } from '../../core/source-url';
import { db } from './db';
import type { Article, ArticleState, Source, StoredTopic } from './types';
import { assignArticleCluster } from '../../features/dedup/clusters';

export type NewSource = Pick<Source, 'feedUrl' | 'siteUrl' | 'displayName' | 'type'> & Partial<Pick<Source, 'priority' | 'topicIds'>>;
export type NewTopic = Pick<StoredTopic, 'label' | 'includePhrases' | 'excludePhrases'> & Partial<Pick<StoredTopic, 'synonyms'>>;

export async function addTopic(input: NewTopic): Promise<StoredTopic> {
  const label = input.label.trim();
  const includePhrases = input.includePhrases.map((phrase) => phrase.trim()).filter(Boolean);
  const excludePhrases = input.excludePhrases.map((phrase) => phrase.trim()).filter(Boolean);
  if (!label || includePhrases.length === 0) throw new Error('A topic name and at least one include phrase are required.');
  const topic: StoredTopic = { id: crypto.randomUUID(), label, includePhrases, excludePhrases, ...(input.synonyms?.length ? { synonyms: input.synonyms.map((synonym) => synonym.trim()).filter(Boolean) } : {}), enabled: true };
  await db.topics.add(topic);
  return topic;
}

export async function addSource(input: NewSource): Promise<Source> {
  const feed = validateSourceUrl(input.feedUrl);
  const site = validateSourceUrl(input.siteUrl);
  if (!feed.ok) throw new Error(feed.message);
  if (!site.ok) throw new Error(site.message);
  const source: Source = { id: crypto.randomUUID(), feedUrl: feed.url.href, siteUrl: site.url.href, displayName: input.displayName.trim(), type: input.type, enabled: true, priority: input.priority ?? 0, topicIds: input.topicIds ?? [], createdAt: Date.now() };
  if (!source.displayName) throw new Error('A source name is required.');
  await db.sources.add(source);
  return source;
}

export async function updateSource(sourceId: string, patch: Partial<Omit<Source, 'id'>>): Promise<void> {
  await db.sources.update(sourceId, patch);
}

export async function removeSource(sourceId: string): Promise<void> {
  await db.sources.delete(sourceId);
}

export async function upsertArticle(article: Article, options: { index?: boolean } = {}): Promise<void> {
  await db.transaction('rw', db.articles, db.articleStates, async () => {
    const existing = await db.articles.get(article.id) ?? await db.articles.where('canonicalUrl').equals(article.canonicalUrl).first();
    const articleId = existing?.id ?? article.id;
    // Re-syncs refresh content and score, but `fetchedAt` stays the first-seen time: overwriting it
    // made every still-listed article look "new" again after each hourly sync.
    await db.articles.put(existing ? { ...existing, ...article, id: articleId, fetchedAt: Math.min(existing.fetchedAt, article.fetchedAt), sourceIds: [...new Set([...existing.sourceIds, ...article.sourceIds])] } : article);
    const state = await db.articleStates.get(articleId);
    if (!state) await db.articleStates.add({ articleId, state: 'unread', saved: false, lastUpdatedAt: Date.now() });
  });
  if (options.index !== false) {
    const savedArticle = await assignArticleCluster((await db.articles.get(article.id) ?? await db.articles.where('canonicalUrl').equals(article.canonicalUrl).first())?.id ?? article.id);
    // Search loads lazily: pages that only read and mark articles never pay for the search engine.
    const { indexArticle } = await import('../../features/search');
    await indexArticle(savedArticle ?? article);
  }
}

export async function updateArticleState(articleId: string, patch: Partial<Omit<ArticleState, 'articleId'>>): Promise<void> {
  const current = await db.articleStates.get(articleId);
  // Newly saving schedules a read-later reminder; un-saving cancels it.
  if (patch.saved === true && !current?.saved && patch.remindAt === undefined) patch = { ...patch, remindAt: Date.now() + 3 * 86_400_000 };
  if (patch.saved === false) patch = { ...patch, remindAt: undefined };
  if (current) await db.articleStates.update(articleId, { ...patch, lastUpdatedAt: Date.now() });
  else await db.articleStates.put({ articleId, state: 'unread', saved: false, ...patch, lastUpdatedAt: Date.now() });
}
