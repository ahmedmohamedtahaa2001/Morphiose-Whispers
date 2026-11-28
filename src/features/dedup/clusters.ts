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
