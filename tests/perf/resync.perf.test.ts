import { describe, expect, it } from 'vitest';
import { db } from '../../src/infra/storage/db';
import { addSource } from '../../src/infra/storage/repositories';
import { ingestSource } from '../../src/features/ingestion/service';

const WORDS = ['shopify', 'checkout', 'react', 'hydrogen', 'seo', 'marketing', 'agents', 'llm', 'theme', 'speed', 'growth', 'liquid'];
const title = (i: number) => `${WORDS[i % 12]} ${WORDS[(i * 7) % 12]} ${WORDS[(i * 5) % 12]} story ${i}`;

describe('re-sync cost', () => {
  it('re-syncing feeds whose items did not change does almost no work', async () => {
    await db.delete(); await db.open();
    const now = Date.now();
    const sources = await Promise.all(Array.from({ length: 8 }, (_, s) => addSource({ feedUrl: `https://feed${s}.dev/rss`, siteUrl: `https://feed${s}.dev`, displayName: `Feed ${s}`, type: 'rss' })));
    const feed = (s: number) => `<rss><channel>${Array.from({ length: 40 }, (_, i) => `<item><title>${title(s * 40 + i)}</title><link>https://feed${s}.dev/${i}</link><pubDate>${new Date(now - i * 600_000).toUTCString()}</pubDate><description>${title(i)} details about the release</description></item>`).join('')}</channel></rss>`;
    const sync = async (at: number) => {
      const start = performance.now();
      for (const [s, source] of sources.entries()) {
        const fresh = (await db.sources.get(source.id))!;
        await ingestSource(fresh, [], 'source_only', { fetchImpl: async () => new Response(feed(s), { headers: { 'content-type': 'application/rss+xml' } }), now: at });
      }
      return performance.now() - start;
    };
    const first = await sync(now);
    const second = await sync(now + 3_600_000);
    console.log('PERF', JSON.stringify({ firstSync320: Math.round(first), unchangedResync320: Math.round(second) }));
    expect(await db.articles.count()).toBe(320);
    expect(second).toBeLessThan(first * 0.35);
  }, 120_000);
});
