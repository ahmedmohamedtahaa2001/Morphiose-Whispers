import type { HuntListing } from '../../infra/storage/types';

/** A group of listings that sell the same product, across stores and languages. */
export type ProductCluster = { id: string; type?: string; leader: HuntListing; listings: HuntListing[] };

const SAME_LANGUAGE_THRESHOLD = 0.4;
const CROSS_LANGUAGE_THRESHOLD = 0.6;
const UNTYPED_THRESHOLD = 0.45;

/** Dice coefficient with +1 smoothing: two empty attribute sets are "compatible" (0.5), not identical (1). */
function smoothedDice(a: string[], b: string[]): number {
  const right = new Set(b);
  const shared = a.filter((value) => right.has(value)).length;
  return (2 * shared + 1) / (a.length + b.length + 1 + (a.length || b.length ? 0 : 1));
}

/** Jaccard weighted by inverse document frequency: rare words decide, filler words barely count. */
function weightedJaccard(a: string[], b: string[], idf: Map<string, number>): number {
  const left = new Set(a); const right = new Set(b);
  let shared = 0; let union = 0;
  for (const token of new Set([...left, ...right])) {
    const weight = idf.get(token) ?? 1;
    union += weight;
    if (left.has(token) && right.has(token)) shared += weight;
  }
  return union ? shared / union : 0;
}

export function similarity(a: HuntListing, b: HuntListing, idf: Map<string, number>): number {
  if (a.type !== b.type) return 0;
  // Price sanity: the same product does not cost 6× more at one supplier than another.
  if (a.priceMinUsd && b.priceMinUsd && Math.max(a.priceMinUsd, b.priceMinUsd) / Math.min(a.priceMinUsd, b.priceMinUsd) > 6) return 0;
  if (!a.type) return weightedJaccard(a.tokens, b.tokens, idf);
  const attrs = smoothedDice(a.attrs, b.attrs);
  // Chinese bigrams and English words never overlap, so across languages only concepts can testify.
  if (a.language !== b.language) return attrs;
  return 0.5 * attrs + 0.5 * weightedJaccard(a.tokens, b.tokens, idf);
}

function threshold(a: HuntListing, b: HuntListing): number {
  if (!a.type) return UNTYPED_THRESHOLD;
  return a.language === b.language ? SAME_LANGUAGE_THRESHOLD : CROSS_LANGUAGE_THRESHOLD;
}

/**
 * Leader clustering, partitioned by product type. Listings are visited
 * oldest-first and join the most similar existing leader above threshold,
 * otherwise they found a new cluster. Oldest-first keeps cluster ids (the
 * leader's id) stable from one scan to the next, so Watch/Dismiss marks stick.
 * Unlike single-link clustering it cannot chain unrelated products together.
 */
export function clusterListings(listings: HuntListing[]): ProductCluster[] {
  const documentFrequency = new Map<string, number>();
  for (const listing of listings) for (const token of new Set(listing.tokens)) documentFrequency.set(token, (documentFrequency.get(token) ?? 0) + 1);
  const idf = new Map([...documentFrequency].map(([token, count]) => [token, Math.log(1 + listings.length / count)]));
  const ordered = [...listings].sort((a, b) => a.firstSeenAt - b.firstSeenAt || a.id.localeCompare(b.id));
  const clusters: ProductCluster[] = [];
  const byType = new Map<string, ProductCluster[]>();
  for (const listing of ordered) {
    const bucketKey = listing.type ?? '';
    const bucket = byType.get(bucketKey) ?? [];
    let best: ProductCluster | undefined; let bestScore = 0;
    for (const cluster of bucket) {
      const score = similarity(listing, cluster.leader, idf);
      if (score >= threshold(listing, cluster.leader) && score > bestScore) { best = cluster; bestScore = score; }
    }
    if (best) best.listings.push(listing);
    else {
      const cluster: ProductCluster = { id: listing.id, ...(listing.type ? { type: listing.type } : {}), leader: listing, listings: [listing] };
      clusters.push(cluster); bucket.push(cluster); byType.set(bucketKey, bucket);
    }
  }
  return clusters;
}
