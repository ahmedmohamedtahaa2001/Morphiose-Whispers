import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/infra/storage/db';
import type { Article } from '../src/infra/storage/types';
import { clearDecorationCache, decorateArticles, decorationCacheSize } from '../src/features/feed-decorate';
import { rankForYou } from '../src/features/ranking/foryou';
import { buildProfile, clearRankingCaches, rankingCacheSize } from '../src/features/ranking/taste';
import { cacheReport, clearReaderCache, runHousekeeping } from '../src/infra/storage/housekeeping';
import { freeMemoryCaches } from '../src/features/memory';
import { diversifyArticles } from '../src/features/ranking/diversify';

const NOW = Date.UTC(2026, 11, 5, 12);
const DAY = 86_400_000;
const article = (id: string, patch: Partial<Article> = {}): Article => ({ id, canonicalUrl: `https://x.dev/${id}`, title: `Story ${id}`, fetchedAt: NOW - DAY, publishedAt: NOW - DAY, sourceIds: [`s-${id}`], matchedTopicIds: [], matchedReasons: [], score: 50, ...patch });

describe('feed decoration memo', () => {
  beforeEach(() => clearDecorationCache());
  it('reuses tags and topic matches until the article or the topic rules change', () => {
    const topics = [{ id: 'shop', label: 'Shopify', includePhrases: ['shopify'], excludePhrases: [], enabled: true }];
    const first = decorateArticles([article('a', { title: 'Shopify checkout news' })], topics);
    expect(first[0]!.matchedTopicIds).toEqual(['shop']);
    expect(decorationCacheSize()).toBe(1);
    decorateArticles([article('a', { title: 'Shopify checkout news' })], topics);
    expect(decorationCacheSize()).toBe(1);
    // Editing topics invalidates: the new rule applies immediately.
    const renamed = decorateArticles([article('a', { title: 'Shopify checkout news' })], [{ ...topics[0]!, includePhrases: ['checkout'], id: 'checkout' }]);
    expect(renamed[0]!.matchedTopicIds).toEqual(['checkout']);
  });
});

describe('recommendation engine', () => {
  it('keeps exploration picks in their slots after diversification', () => {
    const liked = Array.from({ length: 20 }, (_, i) => article(`liked${i}`, { title: `Shopify theme tip ${i}`, matchedTopicIds: ['shop'], score: 60 - i * 0.1 }));
    const others = Array.from({ length: 10 }, (_, i) => article(`other${i}`, { title: `Gardening update ${i}`, score: 62 }));
    const profile = buildProfile({ signals: [{ id: 'x', articleId: 'seed', kind: 'saved', count: 5, updatedAt: NOW }], featuresByArticle: new Map([['seed', [{ key: 'topic:shop', kind: 'topic', label: 'Shopify' }]]]), now: NOW });
    const ranked = rankForYou([...liked, ...others], { profile, now: NOW });
    const exploreSlots = ranked.flatMap((item, index) => item.explore ? [index + 1] : []);
    expect(exploreSlots.length).toBeGreaterThan(0);
    exploreSlots.forEach((slot) => expect(slot % 7).toBe(0));
    expect(rankingCacheSize()).toBeGreaterThan(0);
    clearRankingCaches();
    expect(rankingCacheSize()).toBe(0);
  });
  it('diversifies a sorted feed exactly like the full scan would', () => {
    const items = Array.from({ length: 300 }, (_, i) => article(`d${i}`, { sourceIds: [`s${i % 4}`], clusterId: i % 9 === 0 ? 'c' : undefined, tags: [`t${i % 5}`], score: 300 - i }));
    const shuffledTies = items.map((item) => ({ ...item }));
    // Unsorted input takes the full-scan path; sorted input the early-exit path. Same order either way.
    const unsorted = [...shuffledTies].reverse();
    expect(diversifyArticles(items, { tagPenalty: 7 }).map((item) => item.id)).toEqual(diversifyArticles(unsorted, { tagPenalty: 7 }).map((item) => item.id));
  });
});

describe('cache housekeeping', () => {
  beforeEach(async () => { await db.delete(); await db.open(); });
  it('trims old reader copies of read articles but keeps saved and offline ones', async () => {
    const content = (articleId: string, extractedAt: number) => ({ articleId, url: `https://x.dev/${articleId}`, title: articleId, text: 'x'.repeat(100), readingMinutes: 1, extractedAt });
    await db.articleContent.bulkPut([content('old-read', NOW - 40 * DAY), content('old-saved', NOW - 40 * DAY), content('old-offline', NOW - 40 * DAY), content('fresh', NOW - DAY)]);
    await db.articleStates.bulkPut([
      { articleId: 'old-read', state: 'read', saved: false, lastUpdatedAt: 1 },
      { articleId: 'old-saved', state: 'read', saved: true, lastUpdatedAt: 1 },
      { articleId: 'old-offline', state: 'read', saved: false, lastUpdatedAt: 1 },
      { articleId: 'fresh', state: 'read', saved: false, lastUpdatedAt: 1 },
    ]);
    await db.offlineMeta.put({ articleId: 'old-offline', offlineAt: 1, bytes: 200, readingMinutes: 1 });
    await db.fetchRuns.bulkPut([{ id: 'old', startedAt: NOW - 20 * DAY, sourceResults: {} }, { id: 'new', startedAt: NOW - DAY, sourceResults: {} }]);
    const result = await runHousekeeping(NOW);
    expect(result).toMatchObject({ readerCache: 1, syncHistory: 1 });
    expect((await db.articleContent.toCollection().primaryKeys()).sort()).toEqual(['fresh', 'old-offline', 'old-saved']);
    const report = await cacheReport();
    expect(report.offline.items).toBe(1);
    expect(report.readerCache.items).toBe(2);
    // "Clear reader cache" drops everything re-fetchable, still sparing saved and offline copies.
    expect(await clearReaderCache()).toBe(1);
    expect((await db.articleContent.toCollection().primaryKeys()).sort()).toEqual(['old-offline', 'old-saved']);
  });
  it('releases in-memory caches safely', async () => {
    decorateArticles([article('m')], []);
    await freeMemoryCaches();
    expect(decorationCacheSize()).toBe(0);
  });
});
