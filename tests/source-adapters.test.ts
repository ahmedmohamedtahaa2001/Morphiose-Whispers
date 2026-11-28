import { describe, expect, it, vi } from 'vitest';
import { RssAdapter } from '../src/features/sources/adapters';

describe('source adapters', () => {
  it('keeps RSS discovery and fetching behind the bounded HTTP client boundary', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('<rss><channel><item><title>Adapter story</title><link>https://example.com/story</link></item></channel></rss>', { headers: { 'content-type': 'application/rss+xml' } }));
    const source = { id: 'source', type: 'rss' as const, siteUrl: 'https://example.com', feedUrl: 'https://example.com/feed.xml', displayName: 'Example', enabled: true, priority: 0, topicIds: [], createdAt: 1 };
    expect(RssAdapter.matches(source.feedUrl)).toBe(true);
    await expect(RssAdapter.fetch(source, { fetchImpl })).resolves.toHaveLength(1);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
