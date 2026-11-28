import { normalizeText } from '../../core/topics';
import { db } from '../../infra/storage/db';
import type { Article } from '../../infra/storage/types';

export const CLUSTER_WINDOW_MS = 72 * 60 * 60 * 1000;
export const CLUSTER_SIMILARITY_THRESHOLD = 0.72;

function titleTokens(title: string): Set<string> { return new Set(normalizeText(title).split(' ').filter((token) => token.length > 2)); }
export function titleSimilarity(left: string, right: string): number {
  const a = titleTokens(left); const b = titleTokens(right); if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0; for (const token of a) if (b.has(token)) intersection += 1;
  return intersection / new Set([...a, ...b]).size;
}

export async function assignArticleCluster(articleId: string): Promise<Article | undefined> {
  const article = await db.articles.get(articleId); if (!article) return undefined;
  const cutoff = article.fetchedAt - CLUSTER_WINDOW_MS;
  const candidates = (await db.articles.where('fetchedAt').aboveOrEqual(cutoff).toArray()).filter((candidate) => candidate.id !== article.id && titleSimilarity(article.title, candidate.title) >= CLUSTER_SIMILARITY_THRESHOLD);
  if (candidates.length === 0) {
    const updated = { ...article, clusterId: article.clusterId ?? `cluster:${article.id}`, isClusterPrimary: true };
    await db.articles.put(updated); return updated;
  }
  const clusterId = candidates.find((candidate) => candidate.clusterId)?.clusterId ?? `cluster:${candidates[0]?.id ?? article.id}`;
  const members = [article, ...candidates.filter((candidate) => candidate.clusterId === clusterId || titleSimilarity(article.title, candidate.title) >= CLUSTER_SIMILARITY_THRESHOLD)];
  const sources = await db.sources.toArray();
  const priority = (item: Article): number => Math.max(...item.sourceIds.map((id) => sources.find((source) => source.id === id)?.priority ?? 0), 0);
  const primary = [...members].sort((left, right) => priority(right) - priority(left) || left.fetchedAt - right.fetchedAt || left.id.localeCompare(right.id))[0];
  if (!primary) return article;
  await db.transaction('rw', db.articles, async () => { for (const member of members) await db.articles.update(member.id, { clusterId, isClusterPrimary: member.id === primary.id }); });
  return { ...(await db.articles.get(article.id) ?? article), clusterId, isClusterPrimary: article.id === primary.id };
}

/**
 * Batch clustering for ingestion: the 72h candidate window and source
 * priorities are loaded once instead of once per article. Results match
 * calling assignArticleCluster for each id in order.
 */
export async function assignArticleClusters(articleIds: string[]): Promise<Article[]> {
  const targets = (await db.articles.bulkGet(articleIds)).filter((article): article is Article => Boolean(article));
  if (!targets.length) return [];
  const cutoff = Math.min(...targets.map((article) => article.fetchedAt)) - CLUSTER_WINDOW_MS;
  const pool = new Map((await db.articles.where('fetchedAt').aboveOrEqual(cutoff).toArray()).map((article) => [article.id, article]));
  const sources = await db.sources.toArray();
  const sourcePriority = new Map(sources.map((source) => [source.id, source.priority]));
  const priority = (item: Article): number => Math.max(...item.sourceIds.map((id) => sourcePriority.get(id) ?? 0), 0);
  const tokens = new Map<string, Set<string>>();
  const tokensOf = (article: Article) => { let set = tokens.get(article.id); if (!set) { set = titleTokens(article.title); tokens.set(article.id, set); } return set; };
  const similarity = (a: Article, b: Article) => { const left = tokensOf(a); const right = tokensOf(b); if (!left.size || !right.size) return 0; let shared = 0; for (const token of left) if (right.has(token)) shared += 1; return shared / (left.size + right.size - shared); };
  const changed = new Map<string, Article>();
  const results: Article[] = [];
  for (const target of targets) {
    const article = pool.get(target.id) ?? target;
    const windowStart = article.fetchedAt - CLUSTER_WINDOW_MS;
    const candidates = [...pool.values()].filter((candidate) => candidate.id !== article.id && candidate.fetchedAt >= windowStart && similarity(article, candidate) >= CLUSTER_SIMILARITY_THRESHOLD);
    if (!candidates.length) {
      const updated = { ...article, clusterId: article.clusterId ?? `cluster:${article.id}`, isClusterPrimary: true };
      pool.set(updated.id, updated); changed.set(updated.id, updated); results.push(updated);
      continue;
    }
    const clusterId = candidates.find((candidate) => candidate.clusterId)?.clusterId ?? `cluster:${candidates[0]?.id ?? article.id}`;
    const members = [article, ...candidates.filter((candidate) => candidate.clusterId === clusterId || similarity(article, candidate) >= CLUSTER_SIMILARITY_THRESHOLD)];
    const primary = [...members].sort((left, right) => priority(right) - priority(left) || left.fetchedAt - right.fetchedAt || left.id.localeCompare(right.id))[0]!;
    for (const member of members) { const updated = { ...member, clusterId, isClusterPrimary: member.id === primary.id }; pool.set(updated.id, updated); changed.set(updated.id, updated); }
    results.push(pool.get(article.id)!);
  }
  await db.transaction('rw', db.articles, async () => { for (const article of changed.values()) await db.articles.update(article.id, { clusterId: article.clusterId, isClusterPrimary: article.isClusterPrimary }); });
  return results;
}
