import { beforeEach, describe, expect, it } from 'vitest';
import Dexie from 'dexie';
import { db, SignalDatabase } from '../src/infra/storage/db';
import { indexArticle, indexArticles, matchFacets, rebuildSearchIndex, searchArticleIds, searchArticles } from '../src/features/search';
import { cleanupExpiredArticles } from '../src/infra/storage/retention';

describe('persistent local search index', () => {
  beforeEach(async () => { await db.delete(); await db.open(); });

  it('supports prefix/fuzzy search and source/topic scopes', async () => {
    await db.topics.put({ id: 'topic-shopify', label: 'Shopify', includePhrases: ['shopify'], excludePhrases: [], enabled: true });
    await db.articles.bulkPut([
      { id: 'a', canonicalUrl: 'https://a.example/a', title: 'Shopify checkout extensions', excerpt: 'Composable commerce', fetchedAt: 1, sourceIds: ['source-a'], matchedTopicIds: ['topic-shopify'], matchedReasons: ['topic match'], score: 1 },
      { id: 'b', canonicalUrl: 'https://b.example/b', title: 'Marketing analytics report', excerpt: 'A different signal', fetchedAt: 1, sourceIds: ['source-b'], matchedTopicIds: [], matchedReasons: [], score: 1, tags: ['Analytics'] },
    ]);
    await indexArticle((await db.articles.get('a'))!);
    await indexArticle((await db.articles.get('b'))!);
    expect(await searchArticleIds('checkot')).toEqual(new Set(['a']));
    expect(await searchArticleIds('shop', { sourceId: 'source-a', topicId: 'topic-shopify' })).toEqual(new Set(['a']));
    expect(await searchArticleIds('shop', { sourceId: 'source-b' })).toEqual(new Set());
    expect(await searchArticleIds('analytic', { tag: 'Analytics' })).toEqual(new Set(['b']));
    expect((await db.searchIndex.get('articles'))?.version).toBe(3);
  });

  it('ranks title matches above excerpt-only matches', async () => {
    const base = { fetchedAt: 1, sourceIds: ['s'], matchedTopicIds: [], matchedReasons: [], score: 1 };
    await db.articles.bulkPut([
      { ...base, id: 'excerpt', canonicalUrl: 'https://e.example/1', title: 'Weekly roundup', excerpt: 'Includes a note on klaviyo flows' },
      { ...base, id: 'title', canonicalUrl: 'https://e.example/2', title: 'Klaviyo flows that convert', excerpt: 'Email automation' },
    ]);
    await indexArticles(await db.articles.toArray());
    expect((await searchArticles('klaviyo flows')).map((hit) => hit.id)).toEqual(['title', 'excerpt']);
  });
  it('expands a query that names one of your topics to the topic’s other words', async () => {
    await db.topics.put({ id: 'ads', label: 'Paid ads', includePhrases: ['ppc', 'media buying'], excludePhrases: [], synonyms: ['advertising'], enabled: true });
    const base = { fetchedAt: 1, sourceIds: ['s'], matchedTopicIds: [], matchedReasons: [], score: 1 };
    await db.articles.bulkPut([
      { ...base, id: 'direct', canonicalUrl: 'https://x.example/1', title: 'Paid ads benchmarks for 2027' },
      { ...base, id: 'synonym', canonicalUrl: 'https://x.example/2', title: 'Media buying playbook for small stores' },
      { ...base, id: 'other', canonicalUrl: 'https://x.example/3', title: 'Liquid sections deep dive' },
    ]);
    await indexArticles(await db.articles.toArray());
    expect((await searchArticles('paid ads')).map((hit) => hit.id)).toEqual(['direct', 'synonym']);
  });
  it('drops expired articles from the search index', async () => {
    await db.articles.put({ id: 'old', canonicalUrl: 'https://o.example/1', title: 'Forgotten shopify story', fetchedAt: 1, sourceIds: ['s'], matchedTopicIds: [], matchedReasons: [], score: 1 });
    await db.articleStates.put({ articleId: 'old', state: 'read', saved: false, lastUpdatedAt: 1 });
    await indexArticle((await db.articles.get('old'))!);
    expect(await searchArticleIds('forgotten')).toEqual(new Set(['old']));
    expect(await cleanupExpiredArticles(1, 10 * 86_400_000)).toBe(1);
    expect(await searchArticleIds('forgotten')).toEqual(new Set());
  });
  it('suggests matching topics, sources and tags, best match first', () => {
    const facets = matchFacets('shop', {
      topics: [{ id: 't1', label: 'Shopify', synonyms: ['liquid'] }, { id: 't2', label: 'Workshop notes' }],
      sources: [{ id: 's1', displayName: 'Shopify Engineering' }, { id: 's2', displayName: 'Ahrefs' }],
      tags: [{ tag: 'Shopify Plus', count: 9 }, { tag: 'SEO', count: 30 }],
      topicCounts: { t1: 12 },
    });
    expect(facets.map((facet) => `${facet.kind}:${facet.label}`)).toEqual(['topic:Shopify', 'tag:Shopify Plus', 'source:Shopify Engineering', 'topic:Workshop notes']);
    expect(matchFacets('s', { topics: [], sources: [], tags: [] })).toEqual([]);
  });
  it('rebuilds after a serialized index becomes corrupt', async () => {
    await db.articles.put({ id: 'rebuild', canonicalUrl: 'https://example.com/rebuild', title: 'Rebuildable story', fetchedAt: 1, sourceIds: [], matchedTopicIds: [], matchedReasons: [], score: 1 });
    await db.searchIndex.put({ id: 'articles', version: 1, updatedAt: 1, serialized: '{bad json' });
    expect(await searchArticleIds('rebuild')).toEqual(new Set(['rebuild']));
  });

  it('indexes extracted article body text after reader mode stores it', async () => {
    await db.articles.put({ id: 'body', canonicalUrl: 'https://example.com/body', title: 'Short title', fetchedAt: 1, sourceIds: [], matchedTopicIds: [], matchedReasons: [], score: 1 });
    await db.articleContent.put({ articleId: 'body', url: 'https://example.com/body', title: 'Short title', text: 'A distinctive full text phrase', readingMinutes: 1, extractedAt: 1 });
    await indexArticle((await db.articles.get('body'))!);
    expect(await searchArticleIds('distinctive phrase')).toEqual(new Set(['body']));
  });

  it('keeps a query over 10,000 indexed articles within the local performance budget', async () => {
    await db.articles.bulkPut(Array.from({ length: 10_000 }, (_, index) => ({ id: `perf-${index}`, canonicalUrl: `https://example.com/${index}`, title: `Story about commerce ${index}`, excerpt: 'Local benchmark article', fetchedAt: index, sourceIds: ['source'], matchedTopicIds: [], matchedReasons: ['benchmark'], score: 1 })));
    await rebuildSearchIndex();
    const started = performance.now();
    expect((await searchArticleIds('commerce 9999')).has('perf-9999')).toBe(true);
    expect(performance.now() - started).toBeLessThan(100);
  });

  it('migrates real v2 data while adding the search-index store', async () => {
    const name = `signal-v2-${crypto.randomUUID()}`;
    const legacy = new Dexie(name);
    legacy.version(2).stores({ articles: 'id, canonicalUrl, fetchedAt, score, *sourceIds, *matchedTopicIds', articleStates: 'articleId', sources: 'id', topics: 'id', settings: 'id', fetchRuns: 'id', syncOutbox: 'id', digests: 'id' });
    await legacy.open();
    await legacy.table('articles').put({ id: 'legacy', canonicalUrl: 'https://example.com/legacy', title: 'Legacy article', fetchedAt: 1, sourceIds: [], matchedTopicIds: [], matchedReasons: [], score: 1 });
    legacy.close();
    const migrated = new SignalDatabase(name);
    await migrated.open();
    expect(await migrated.articles.get('legacy')).toMatchObject({ title: 'Legacy article' });
    expect(await migrated.searchIndex.count()).toBe(0);
    await migrated.delete();
  });
});
