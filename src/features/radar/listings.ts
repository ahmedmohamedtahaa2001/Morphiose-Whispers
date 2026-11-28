import type { HuntListing } from '../../infra/storage/types';
import type { RawListing } from './extract';
import { analyzeTitle } from './lexicon';

const HISTORY_LIMIT = 16;
/** Query parameters that identify a product; every other parameter is tracking noise (spm, utm, …). */
const ID_PARAMS = /^(?:id|goods_?id|item_?id|offer_?id|product_?id|pid|gid|productid)$/i;

export function canonicalListingUrl(value: string): string {
  try {
    const url = new URL(value);
    url.hash = '';
    url.protocol = 'https:';
    url.hostname = url.hostname.replace(/^m\./, 'www.');
    for (const key of [...url.searchParams.keys()]) if (!ID_PARAMS.test(key)) url.searchParams.delete(key);
    return url.href.replace(/\/$/, '');
  } catch { return value; }
}

/** FNV-1a, 32-bit, base36: short, deterministic ids without crypto. */
export function hashKey(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) { hash ^= value.charCodeAt(index); hash = Math.imul(hash, 0x01000193); }
  return (hash >>> 0).toString(36);
}

export function listingId(sourceId: string, url: string): string { return `${sourceId}:${hashKey(canonicalListingUrl(url))}`; }

const round = (value: number) => Math.round(value * 100) / 100;

/** Raw card → stored listing: USD prices, concepts, and an id that is stable across scans. */
export function normalizeListing(raw: RawListing, context: { sourceId: string; query: string; pageSize: number; cnyPerUsd: number; now: number; positionOffset?: number }): HuntListing {
  const toUsd = (amount: number) => round(raw.price?.currency === 'CNY' ? amount / context.cnyPerUsd : amount);
  const analysis = analyzeTitle(raw.title);
  const url = canonicalListingUrl(raw.url);
  const position = raw.position + (context.positionOffset ?? 0);
  const priceMinUsd = raw.price ? toUsd(raw.price.min) : undefined;
  return {
    id: listingId(context.sourceId, raw.url), sourceId: context.sourceId, url, title: raw.title.replace(/^\[ad\]\s*/i, '').slice(0, 300),
    ...(raw.imageUrl ? { imageUrl: raw.imageUrl } : {}),
    ...(raw.price ? { priceMinUsd, priceMaxUsd: toUsd(raw.price.max), currency: raw.price.currency } : {}),
    ...(raw.moq !== undefined ? { moq: raw.moq } : {}), ...(raw.sales !== undefined ? { sales: raw.sales } : {}),
    ...(raw.rating !== undefined ? { rating: raw.rating } : {}), ...(raw.reviews !== undefined ? { reviews: raw.reviews } : {}),
    ...(raw.supplierName ? { supplierName: raw.supplierName.replace(/\s*\d+\s*yrs?\.?$/i, '').trim() } : {}), ...(raw.supplierYears !== undefined ? { supplierYears: raw.supplierYears } : {}),
    verified: raw.verified, sample: raw.sample, dropship: raw.dropship, ...(raw.priceHidden ? { priceHidden: true } : {}),
    position, pageSize: context.pageSize, query: context.query,
    ...(analysis.type ? { type: analysis.type } : {}), attrs: analysis.attrs, tokens: analysis.tokens.slice(0, 40), language: analysis.language,
    firstSeenAt: context.now, lastSeenAt: context.now, seenCount: 1, baseline: true,
    history: [{ at: context.now, position, ...(raw.sales !== undefined ? { sales: raw.sales } : {}), ...(priceMinUsd !== undefined ? { priceMinUsd } : {}) }],
  };
}

/**
 * Merges a fresh observation into what is stored. Keeps first-seen and the
 * baseline flag, appends one history point per scan (bounded), and never lets
 * a card that lost a field on this scan erase what an earlier scan saw.
 */
export function mergeListing(existing: HuntListing | undefined, fresh: HuntListing, options: { baseline: boolean }): HuntListing {
  if (!existing) return { ...fresh, baseline: options.baseline };
  const point = fresh.history[fresh.history.length - 1]!;
  const history = [...existing.history.filter((entry) => entry.at !== point.at), point].slice(-HISTORY_LIMIT);
  return {
    ...existing, ...fresh,
    imageUrl: fresh.imageUrl ?? existing.imageUrl, sales: fresh.sales ?? existing.sales, moq: fresh.moq ?? existing.moq,
    supplierName: fresh.supplierName ?? existing.supplierName, supplierYears: fresh.supplierYears ?? existing.supplierYears,
    rating: fresh.rating ?? existing.rating, reviews: fresh.reviews ?? existing.reviews,
    priceHidden: fresh.priceMinUsd === undefined ? (fresh.priceHidden ?? existing.priceHidden) : undefined,
    priceMinUsd: fresh.priceMinUsd ?? existing.priceMinUsd, priceMaxUsd: fresh.priceMaxUsd ?? existing.priceMaxUsd, currency: fresh.currency ?? existing.currency,
    firstSeenAt: existing.firstSeenAt, baseline: existing.baseline, seenCount: existing.seenCount + 1, history,
  };
}

/**
 * Does this listing actually answer the keyword? Store search engines pad
 * results with ads and "recommended" items (an electric drill for "phone
 * holder"); scoring those would pollute every cluster.
 *  - When the keyword names a product type, the listing must be that type,
 *    or untyped but share a keyword word / Chinese bigram.
 *  - Otherwise the listing must share at least one keyword word or bigram.
 */
export function isRelevant(listing: Pick<HuntListing, 'type' | 'tokens' | 'title'>, query: { en: string; zh?: string }): boolean {
  const english = analyzeTitle(query.en);
  const chinese = query.zh ? analyzeTitle(query.zh) : undefined;
  const queryType = english.type ?? chinese?.type;
  if (queryType && listing.type) return listing.type === queryType;
  const words = new Set([...english.tokens, ...(chinese?.tokens ?? [])]);
  const title = listing.title.toLowerCase();
  if (query.zh && title.includes(query.zh)) return true;
  return listing.tokens.some((token) => words.has(token)) || [...words].some((word) => word.length >= 3 && title.includes(word));
}
