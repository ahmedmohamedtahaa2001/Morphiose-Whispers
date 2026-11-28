import { describe, expect, it } from 'vitest';
import { rankArticle } from '../src/core/rank';

describe('deterministic ranking', () => {
  it('is explainable, bounded, and favors recent matched items', () => { const result = rankArticle({ publishedAt: 1_000_000, matchedTopicIds: ['a', 'b'] }, { now: 1_000_000, sourcePriority: 25, novelty: 10 }); expect(result.score).toBe(99); expect(result.reasons).toContain('topic matches +24'); });
  it('handles missing dates without fabricating recency', () => { const result = rankArticle({ matchedTopicIds: [], publishedAt: undefined }, { now: 1_000_000 }); expect(result.score).toBe(0); expect(result.reasons[0]).toBe('recency +0'); });
  it('rewards complete feed items with stable explainable quality points', () => { const result = rankArticle({ title: 'A useful story with enough context', excerpt: 'A concise summary gives the reader enough context to decide whether to open the source.', imageUrl: 'https://example.com/image.jpg', matchedTopicIds: [], publishedAt: 1_000_000 }, { now: 1_000_000 }); expect(result.score).toBe(48); expect(result.reasons).toContain('content quality +8'); });
});
