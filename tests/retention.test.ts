import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/infra/storage/db';
import { cleanupExpiredArticles } from '../src/infra/storage/retention';

describe('retention', () => {
  beforeEach(async () => { await db.delete(); await db.open(); });
  it('removes only old plain read cache and protects saved, noted, and active items', async () => { const old = 1; await db.articles.bulkPut(['plain', 'saved', 'noted', 'reading', 'hidden'].map((id) => ({ id, canonicalUrl: `https://example.com/${id}`, title: id, fetchedAt: old, sourceIds: [], matchedTopicIds: [], matchedReasons: [], score: 0 }))); await db.articleStates.bulkPut([{ articleId: 'plain', state: 'read', saved: false, lastUpdatedAt: old }, { articleId: 'saved', state: 'read', saved: true, lastUpdatedAt: old }, { articleId: 'noted', state: 'read', saved: false, note: 'keep', lastUpdatedAt: old }, { articleId: 'reading', state: 'reading', saved: false, lastUpdatedAt: old }, { articleId: 'hidden', state: 'hidden', saved: false, lastUpdatedAt: old }]); expect(await cleanupExpiredArticles(30, 31 * 24 * 60 * 60 * 1000)).toBe(1); expect(await db.articles.bulkGet(['plain', 'saved', 'noted', 'reading', 'hidden'])).toEqual([undefined, expect.anything(), expect.anything(), expect.anything(), expect.anything()]); });
});
