import { describe, expect, it } from 'vitest';
import { diversifyArticles } from '../src/features/ranking/diversify';
import type { Article } from '../src/infra/storage/types';

function article(id: string, sourceId: string, score: number): Article { return { id, canonicalUrl: `https://example.com/${id}`, title: id, fetchedAt: score, sourceIds: [sourceId], matchedTopicIds: [], matchedReasons: [], score }; }

describe('source-diversified local ranking', () => {
  it('keeps a dominant source from filling the first window when alternatives exist', () => {
    const ordered = diversifyArticles([
      article('a1', 'alpha', 100), article('a2', 'alpha', 99), article('a3', 'alpha', 98),
      article('b1', 'beta', 80), article('c1', 'gamma', 79), article('d1', 'delta', 78),
    ]);
    expect(ordered.slice(0, 4).map((item) => item.sourceIds[0])).toEqual(['alpha', 'alpha', 'beta', 'gamma']);
  });
  it('remains deterministic for the same input', () => {
    const input = [article('a', 'alpha', 4), article('b', 'beta', 4), article('c', 'alpha', 3)];
    expect(diversifyArticles(input)).toEqual(diversifyArticles(input));
  });
});
