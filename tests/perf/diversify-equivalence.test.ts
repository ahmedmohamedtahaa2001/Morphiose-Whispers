import { describe, expect, it } from 'vitest';
import { diversifyArticles } from '../../src/features/ranking/diversify';
import { diversifyArticles as original } from './diversify.reference';
import type { Article } from '../../src/infra/storage/types';

// Randomized check that the optimized loop returns exactly the original order.
describe('diversify optimization', () => {
  it('matches the reference implementation on random feeds', () => {
    let seed = 7; const rand = () => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed / 2 ** 31; };
    for (let run = 0; run < 40; run += 1) {
      const articles: Article[] = Array.from({ length: 5 + Math.floor(rand() * 120) }, (_, i) => ({ id: `a${i}`, canonicalUrl: `u${i}`, title: 't', fetchedAt: Math.floor(rand() * 1000), ...(rand() > 0.5 ? { publishedAt: Math.floor(rand() * 1000) } : {}), sourceIds: [`s${Math.floor(rand() * 5)}`], matchedTopicIds: [], matchedReasons: [], score: Math.floor(rand() * 30), ...(rand() > 0.6 ? { clusterId: `c${Math.floor(rand() * 6)}` } : {}) }));
      const options = run % 3 === 0 ? { windowSize: 3, maxPerSource: 1 } : {};
      expect(diversifyArticles(articles, options).map((a) => a.id)).toEqual(original(articles, options).map((a) => a.id));
    }
  });
});
