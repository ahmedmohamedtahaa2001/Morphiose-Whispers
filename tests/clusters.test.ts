import { beforeEach, describe, expect, it } from 'vitest';
import { CLUSTER_SIMILARITY_THRESHOLD, assignArticleCluster, titleSimilarity } from '../src/features/dedup/clusters';
import { db } from '../src/infra/storage/db';

describe('near-duplicate clusters', () => {
  beforeEach(async () => { await db.delete(); await db.open(); });

  it('merges near-identical titles within the rolling window and selects priority primary', async () => {
    await db.sources.bulkPut([
      { id: 'low', type: 'rss', siteUrl: 'https://low.example', feedUrl: 'https://low.example/feed', displayName: 'Low', enabled: true, priority: 1, topicIds: [], createdAt: 1 },
      { id: 'high', type: 'rss', siteUrl: 'https://high.example', feedUrl: 'https://high.example/feed', displayName: 'High', enabled: true, priority: 10, topicIds: [], createdAt: 1 },
    ]);
    await db.articles.bulkPut([
      { id: 'one', canonicalUrl: 'https://low.example/one', title: 'Shopify launches new checkout extensions', fetchedAt: 1000, sourceIds: ['low'], matchedTopicIds: [], matchedReasons: [], score: 1 },
      { id: 'two', canonicalUrl: 'https://high.example/two', title: 'Shopify launches new checkout extensions globally', fetchedAt: 1100, sourceIds: ['high'], matchedTopicIds: [], matchedReasons: [], score: 1 },
      { id: 'other', canonicalUrl: 'https://low.example/other', title: 'Shopify hiring expands design team', fetchedAt: 1100, sourceIds: ['low'], matchedTopicIds: [], matchedReasons: [], score: 1 },
    ]);
    await assignArticleCluster('one');
    await assignArticleCluster('two');
    expect((await db.articles.get('one'))?.clusterId).toBe((await db.articles.get('two'))?.clusterId);
    expect((await db.articles.get('two'))?.isClusterPrimary).toBe(true);
    expect((await db.articles.get('other'))?.clusterId).not.toBe((await db.articles.get('two'))?.clusterId);
  });

  it('does not merge unrelated overlap and exposes the named threshold', () => {
    expect(titleSimilarity('Shopify launches checkout extensions', 'Shopify hiring expands design team')).toBeLessThan(CLUSTER_SIMILARITY_THRESHOLD);
    expect(titleSimilarity('Shopify launches checkout extensions', 'Shopify launches checkout extensions globally')).toBeGreaterThanOrEqual(CLUSTER_SIMILARITY_THRESHOLD);
  });
});
