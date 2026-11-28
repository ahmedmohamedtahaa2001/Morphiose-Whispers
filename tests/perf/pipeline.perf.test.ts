import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../../src/infra/storage/db';
import { addSource } from '../../src/infra/storage/repositories';
import { ingestSource } from '../../src/features/ingestion/service';
import { rebuildSearchIndex, searchArticleIds } from '../../src/features/search';
import { loadTasteProfile, personalizeFeed } from '../../src/features/ranking/taste';
import { computeWeeklyRecap } from '../../src/features/recap';
import { diversifyArticles } from '../../src/features/ranking/diversify';
import type { Article, BehaviorSignal } from '../../src/infra/storage/types';

const WORDS = ['shopify', 'checkout', 'react', 'hydrogen', 'seo', 'marketing', 'agents', 'llm', 'theme', 'speed', 'growth', 'liquid', 'ads', 'meta', 'google', 'retention', 'email', 'cro', 'design', 'pricing'];
const title = (i: number) => `${WORDS[i % 20]} ${WORDS[(i * 7) % 20]} ${WORDS[(i * 13) % 20]} story ${i}`;
const ms = async (fn: () => Promise<unknown>) => { const t = performance.now(); await fn(); return Math.round(performance.now() - t); };
const now = Date.now();
const results: Record<string, number> = {};

describe('performance budget', () => {
  beforeAll(async () => {
    await db.delete(); await db.open();
    const existing: Article[] = Array.from({ length: 2000 }, (_, i) => ({ id: `old:${i}`, canonicalUrl: `https://old.dev/${i}`, title: title(i), excerpt: `${title(i)} excerpt text for indexing`, fetchedAt: now - (i % 96) * 3_600_000, sourceIds: [`s${i % 10}`], matchedTopicIds: [], matchedReasons: [], score: i % 100 }));
    await db.articles.bulkPut(existing);
    await db.articleStates.bulkPut(existing.map((a) => ({ articleId: a.id, state: 'unread' as const, saved: false, lastUpdatedAt: now })));
    const signals: BehaviorSignal[] = existing.slice(0, 400).map((a, i) => ({ id: `${a.id}:opened`, articleId: a.id, kind: 'opened', count: 1 + (i % 3), updatedAt: now - (i % 30) * 86_400_000 }));
    await db.signals.bulkPut(signals);
    await rebuildSearchIndex();
  }, 120_000);

  it('ingests 10 sources x 50 items', async () => {
    const sources = await Promise.all(Array.from({ length: 10 }, (_, s) => addSource({ feedUrl: `https://feed${s}.dev/rss`, siteUrl: `https://feed${s}.dev`, displayName: `Feed ${s}`, type: 'rss' })));
    results.ingest500 = await ms(async () => {
      for (const [s, source] of sources.entries()) {
        const items = Array.from({ length: 50 }, (_, i) => `<item><title>${title(s * 50 + i + 5000)}</title><link>https://feed${s}.dev/${i}</link><pubDate>${new Date(now - i * 60_000).toUTCString()}</pubDate><description>${title(i)} details</description></item>`).join('');
        await ingestSource(source, [], 'source_only', { fetchImpl: async () => new Response(`<rss><channel>${items}</channel></rss>`, { headers: { 'content-type': 'application/rss+xml' } }), now });
      }
    });
    expect(await db.articles.count()).toBe(2500);
    expect((await searchArticleIds('story 5010')).size).toBeGreaterThan(0);
  }, 300_000);

  it('builds the taste profile, recap, and personalizes the feed', async () => {
    results.taste = await ms(() => loadTasteProfile());
    results.recap = await ms(() => computeWeeklyRecap());
    const profile = await loadTasteProfile();
    const articles = await db.articles.toArray();
    results.personalize2500 = await ms(async () => { diversifyArticles(personalizeFeed(articles, profile)); });
    let p: ReturnType<typeof personalizeFeed> = [];
    results.personalizeOnly = await ms(async () => { p = personalizeFeed(articles, profile); });
    results.diversifyOnly = await ms(async () => { diversifyArticles(p); });
    console.log('PERF', JSON.stringify(results));
    // Budgets ~3x above measured (2026-11-28: ingest 2.4s, taste 20ms, recap 22ms, feed 85ms; before: 15.5s / 1336 / 337 / 677).
    expect(results.ingest500).toBeLessThan(8000);
    expect(results.taste).toBeLessThan(300);
    expect(results.recap).toBeLessThan(300);
    expect(results.personalize2500).toBeLessThan(400);
  }, 60_000);
});
