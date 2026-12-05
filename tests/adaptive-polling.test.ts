import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/infra/storage/db';
import { addSource } from '../src/infra/storage/repositories';
import { ingestEnabledSources, nextFetchDelay } from '../src/features/ingestion/service';

const H = 3_600_000;
const NOW = Date.UTC(2026, 11, 1, 12);

describe('adaptive per-source polling', () => {
  it('checks busy sources every 30 minutes, daily posters every 6 hours, and quiet ones twice a day', () => {
    expect(nextFetchDelay(Array.from({ length: 10 }, (_, i) => NOW - i * 30 * 60_000), NOW)).toBe(30 * 60_000);
    expect(nextFetchDelay(Array.from({ length: 10 }, (_, i) => NOW - i * 2 * H), NOW)).toBe(H);
    expect(nextFetchDelay(Array.from({ length: 10 }, (_, i) => NOW - i * 24 * H), NOW)).toBe(6 * H);
    expect(nextFetchDelay(Array.from({ length: 10 }, (_, i) => NOW - i * 6 * H), NOW)).toBe(3 * H);
    expect(nextFetchDelay([NOW - 20 * 24 * H, NOW - 27 * 24 * H, NOW - 34 * 24 * H], NOW)).toBe(12 * H);
    expect(nextFetchDelay([NOW - H], NOW)).toBe(2 * H);
  });

  describe('scheduling', () => {
    beforeEach(async () => { await db.delete(); await db.open(); });
    it('skips sources that are not due unless the sync is forced', async () => {
      const due = await addSource({ feedUrl: 'https://due.dev/rss', siteUrl: 'https://due.dev', displayName: 'Due', type: 'rss' });
      const later = await addSource({ feedUrl: 'https://later.dev/rss', siteUrl: 'https://later.dev', displayName: 'Later', type: 'rss' });
      await db.sources.update(later.id, { nextFetchAt: Date.now() + 5 * H });
      const fetched: string[] = [];
      const fetchImpl = (async (url: string) => { fetched.push(String(url)); return new Response(`<rss><channel><item><title>Fresh story about Shopify themes</title><link>${url}/1</link><pubDate>${new Date().toUTCString()}</pubDate></item></channel></rss>`, { headers: { 'content-type': 'application/rss+xml' } }); }) as typeof fetch;
      const auto = await ingestEnabledSources([], 'source_only', { fetchImpl });
      expect(fetched).toEqual(['https://due.dev/rss']);
      expect(auto.skipped).toBe(1);
      expect((await db.sources.get(due.id))!.nextFetchAt).toBeGreaterThan(Date.now());
      fetched.length = 0;
      await ingestEnabledSources([], 'source_only', { fetchImpl, force: true });
      expect(fetched.sort()).toEqual(['https://due.dev/rss', 'https://later.dev/rss']);
    });
  });
});
