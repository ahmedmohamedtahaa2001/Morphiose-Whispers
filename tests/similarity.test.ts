import { describe, expect, it } from 'vitest';
import { articleSimilarity, orderSimilarArticles, recommendRelatedArticles } from '../src/features/ranking/similarity';
import type { Article } from '../src/infra/storage/types';

function article(id: string, title: string, tags: string[], topics: string[], score = 1): Article {
  return { id, canonicalUrl: `https://example.com/${id}`, title, tags, fetchedAt: score, sourceIds: ['source'], matchedTopicIds: topics, matchedReasons: [], score };
}

describe('local article similarity', () => {
  it('scores shared topics and publisher tags', () => {
    const anchor = article('anchor', 'Shopify checkout extensions', ['Shopify', 'Commerce'], ['shopify']);
    const related = article('related', 'Checkout extensions for commerce', ['Commerce'], ['shopify']);
    expect(articleSimilarity(related, anchor)).toBeGreaterThan(0.3);
  });

  it('puts the anchor first and related stories next for More like this', () => {
    const anchor = article('anchor', 'Shopify checkout extensions', ['Commerce'], ['shopify'], 100);
    const related = article('related', 'New checkout extensions launch', ['Commerce'], ['shopify'], 10);
    const unrelated = article('unrelated', 'A distant sports update', ['Sports'], [], 90);
    expect(orderSimilarArticles([unrelated, related, anchor], anchor, 'more').map((item) => item.id)).toEqual(['anchor', 'related', 'unrelated']);
  });

  it('recommends distinct stories through related concepts and explains the connection', () => {
    const anchor = article('anchor', 'Meta Ads creative testing', ['Meta Ads'], ['paid-media']);
    const related = article('related', 'How media buyers plan paid campaigns', ['Paid media'], ['paid-media']);
    const duplicate = { ...article('duplicate', 'Meta Ads creative testing', ['Meta Ads'], ['paid-media']), clusterId: 'same-story' };
    const groupedAnchor = { ...anchor, clusterId: 'same-story' };
    const recommendations = recommendRelatedArticles([related, duplicate], groupedAnchor);
    expect(recommendations.map((item) => item.article.id)).toEqual(['related']);
    expect(recommendations[0]?.reasons).toContain('Related: Meta Ads ↔ Paid media');
  });
});
