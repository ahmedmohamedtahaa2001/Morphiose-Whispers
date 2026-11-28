import { beforeEach, describe, expect, it } from 'vitest';
import Dexie from 'dexie';
import { db, SignalDatabase } from '../src/infra/storage/db';
import { indexArticle, rebuildSearchIndex, searchArticleIds } from '../src/features/search';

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
    expect((await db.searchIndex.get('articles'))?.version).toBe(2);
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
