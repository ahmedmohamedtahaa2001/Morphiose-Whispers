import { beforeEach, describe, expect, it } from 'vitest';
import { adaptiveScore, AFFINITY_MAX, AFFINITY_MIN, recordBehaviorSignal } from '../src/features/ranking/adaptive';
import { db } from '../src/infra/storage/db';

describe('adaptive local ranking', () => {
  beforeEach(async () => { await db.delete(); await db.open(); });
  it('raises saved signals, lowers less-like signals, and stays bounded', async () => {
    const article = { id: 'ranked', canonicalUrl: 'https://example.com/ranked', title: 'Ranked', fetchedAt: 1, sourceIds: ['source'], matchedTopicIds: [], matchedReasons: ['base'], score: 10 };
    for (let index = 0; index < 5; index += 1) await recordBehaviorSignal(article.id, 'saved');
    expect((await adaptiveScore(article)).multiplier).toBe(1.5);
    for (let index = 0; index < 20; index += 1) await recordBehaviorSignal(article.id, 'less_like_this');
    expect((await adaptiveScore(article)).multiplier).toBe(AFFINITY_MIN);
    expect(AFFINITY_MAX).toBe(1.5);
    expect((await adaptiveScore(article, false)).score).toBe(article.score);
  });
});
