import type { Article } from '../../infra/storage/types';

export const DIVERSITY_WINDOW = 6;
export const MAX_SOURCE_ITEMS_IN_WINDOW = 2;
const SOURCE_REPEAT_PENALTY = 18;
const CLUSTER_REPEAT_PENALTY = 8;
/** Suggested `tagPenalty`: each earlier item in the window sharing the lead tag costs this much. */
export const TAG_REPEAT_PENALTY = 7;

const leadTag = (article: Article) => article.tags?.[0]?.trim().toLocaleLowerCase();

/**
 * Keeps the deterministic score as the primary signal while preventing a
 * single publisher or story cluster from occupying the whole first screen.
 * This is intentionally local and explainable: no opaque engagement model or
 * remote profile is needed.
 */
export function diversifyArticles(articles: Article[], options: { windowSize?: number; maxPerSource?: number; /** Off by default; see TAG_REPEAT_PENALTY. */ tagPenalty?: number } = {}): Article[] {
  const windowSize = Math.max(1, options.windowSize ?? DIVERSITY_WINDOW);
  const maxPerSource = Math.max(1, options.maxPerSource ?? MAX_SOURCE_ITEMS_IN_WINDOW);
  const tagPenalty = Math.max(0, options.tagPenalty ?? 0);
  const remaining = [...articles];
  const ordered: Article[] = [];
  // Penalties only ever lower a score. When the input is already best-first (the For-you path), the scan
  // for each slot can stop at the first article whose raw score is below the best adjusted score found:
  // nothing after it can win. Same result as the full scan, but ~O(n·k) instead of O(n²) on long feeds.
  let sorted = true;
  for (let index = 1; index < remaining.length; index += 1) if (remaining[index]!.score > remaining[index - 1]!.score) { sorted = false; break; }
  while (remaining.length > 0) {
    const recent = ordered.slice(-windowSize);
    const sourceCounts = new Map<string, number>();
    const clusterCounts = new Map<string, number>();
    const tagCounts = new Map<string, number>();
    recent.forEach((article) => {
      sourceCounts.set(article.sourceIds[0] ?? 'unknown', (sourceCounts.get(article.sourceIds[0] ?? 'unknown') ?? 0) + 1);
      if (article.clusterId) clusterCounts.set(article.clusterId, (clusterCounts.get(article.clusterId) ?? 0) + 1);
      const tag = tagPenalty ? leadTag(article) : undefined;
      if (tag) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    });
    // Same selection rule as before, without indexOf/filter inside the loop (was O(n³)).
    const sourceOf = (article: Article) => article.sourceIds[0] ?? 'unknown';
    let hasOpenSourceSlot = false;
    for (const article of remaining) if ((sourceCounts.get(sourceOf(article)) ?? 0) < maxPerSource) { hasOpenSourceSlot = true; break; }
    let bestIndex = -1;
    let bestScore = Number.NEGATIVE_INFINITY;
    for (let index = 0; index < remaining.length; index += 1) {
      const article = remaining[index]!;
      if (sorted && article.score < bestScore) break;
      const sourceCount = sourceCounts.get(sourceOf(article)) ?? 0;
      if (hasOpenSourceSlot && sourceCount >= maxPerSource) continue;
      if (bestIndex === -1) bestIndex = index;
      const clusterCount = article.clusterId ? clusterCounts.get(article.clusterId) ?? 0 : 0;
      const tag = tagPenalty ? leadTag(article) : undefined;
      const penalty = (sourceCount >= maxPerSource ? SOURCE_REPEAT_PENALTY : sourceCount * 2) + clusterCount * CLUSTER_REPEAT_PENALTY + (tag ? (tagCounts.get(tag) ?? 0) * tagPenalty : 0);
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
