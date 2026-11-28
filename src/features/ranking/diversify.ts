import type { Article } from '../../infra/storage/types';

export const DIVERSITY_WINDOW = 6;
export const MAX_SOURCE_ITEMS_IN_WINDOW = 2;
const SOURCE_REPEAT_PENALTY = 18;
const CLUSTER_REPEAT_PENALTY = 8;

/**
 * Keeps the deterministic score as the primary signal while preventing a
 * single publisher or story cluster from occupying the whole first screen.
 * This is intentionally local and explainable: no opaque engagement model or
 * remote profile is needed.
 */
export function diversifyArticles(articles: Article[], options: { windowSize?: number; maxPerSource?: number } = {}): Article[] {
  const windowSize = Math.max(1, options.windowSize ?? DIVERSITY_WINDOW);
  const maxPerSource = Math.max(1, options.maxPerSource ?? MAX_SOURCE_ITEMS_IN_WINDOW);
  const remaining = [...articles];
  const ordered: Article[] = [];
  while (remaining.length > 0) {
    const recent = ordered.slice(-windowSize);
    const sourceCounts = new Map<string, number>();
    const clusterCounts = new Map<string, number>();
    recent.forEach((article) => {
      sourceCounts.set(article.sourceIds[0] ?? 'unknown', (sourceCounts.get(article.sourceIds[0] ?? 'unknown') ?? 0) + 1);
      if (article.clusterId) clusterCounts.set(article.clusterId, (clusterCounts.get(article.clusterId) ?? 0) + 1);
    });
    // Same selection rule as before, without indexOf/filter inside the loop (was O(n³)).
    const sourceOf = (article: Article) => article.sourceIds[0] ?? 'unknown';
    let hasOpenSourceSlot = false;
    for (const article of remaining) if ((sourceCounts.get(sourceOf(article)) ?? 0) < maxPerSource) { hasOpenSourceSlot = true; break; }
    let bestIndex = -1;
    let bestScore = Number.NEGATIVE_INFINITY;
    for (let index = 0; index < remaining.length; index += 1) {
      const article = remaining[index]!;
      const sourceCount = sourceCounts.get(sourceOf(article)) ?? 0;
      if (hasOpenSourceSlot && sourceCount >= maxPerSource) continue;
      if (bestIndex === -1) bestIndex = index;
      const clusterCount = article.clusterId ? clusterCounts.get(article.clusterId) ?? 0 : 0;
      const penalty = (sourceCount >= maxPerSource ? SOURCE_REPEAT_PENALTY : sourceCount * 2) + clusterCount * CLUSTER_REPEAT_PENALTY;
      const candidateScore = article.score - penalty;
      const best = remaining[bestIndex];
      if (candidateScore > bestScore || (candidateScore === bestScore && (article.publishedAt ?? article.fetchedAt) > (best?.publishedAt ?? best?.fetchedAt ?? 0))) {
        bestIndex = index;
        bestScore = candidateScore;
      }
    }
    if (bestIndex === -1) break;
    const [next] = remaining.splice(bestIndex, 1);
    if (next) ordered.push(next);
  }
  return ordered;
}
