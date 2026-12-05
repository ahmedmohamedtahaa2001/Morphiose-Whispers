import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addSource } from '../src/infra/storage/repositories';
import { db } from '../src/infra/storage/db';
import { ingestSource, previewSource } from '../src/features/ingestion/service';

describe('ingestion service', () => {
  beforeEach(async () => { await db.delete(); await db.open(); });
  it('fetches, filters, stores eligible items, and records source health', async () => {
    const source = await addSource({ feedUrl: 'https://example.com/feed.xml', siteUrl: 'https://example.com', displayName: 'Example', type: 'rss' });
    const fetchImpl = vi.fn().mockResolvedValue(new Response(`<rss><channel><item><title>Shopify launch</title><link>https://example.com/a</link><pubDate>${new Date().toUTCString()}</pubDate></item><item><title>Unrelated</title><link>https://example.com/b</link><pubDate>${new Date().toUTCString()}</pubDate></item></channel></rss>`, { headers: { 'content-type': 'application/rss+xml', ETag: 'v1' } }));
    const result = await ingestSource(source, [{ id: 'shopify', label: 'Shopify', includePhrases: ['shopify'], excludePhrases: [] }], 'strict', { fetchImpl });
    expect(result).toMatchObject({ status: 'success', count: 1 }); expect(await db.articles.count()).toBe(1); expect((await db.sources.get(source.id))?.etag).toBe('v1'); expect(await db.articleStates.count()).toBe(1);
  });
  it('looks back 14 days on a source’s first sync, so weekly newsletters show up immediately', async () => {
    const source = await addSource({ feedUrl: 'https://example.com/feed.xml', siteUrl: 'https://example.com', displayName: 'Example', type: 'rss' });
    const now = Date.UTC(2026, 9, 18, 12);
    const item = (slug: string, hours: number) => `<item><title>Newsletter ${slug}</title><link>https://example.com/${slug}</link><pubDate>${new Date(now - hours * 3_600_000).toUTCString()}</pubDate></item>`;
    const fetchImpl = vi.fn().mockResolvedValue(new Response(`<rss><channel>${item('week', 24 * 6)}${item('stale', 24 * 15)}</channel></rss>`, { headers: { 'content-type': 'application/rss+xml' } }));
    const result = await ingestSource(source, [], 'source_only', { fetchImpl, now });
    expect(result.count).toBe(1);
    expect(await db.articles.toCollection().primaryKeys()).toEqual([`${source.id}:https://example.com/week`]);
  });
  it('stores only articles published within the last 48 hours once a source has synced', async () => {
    const added = await addSource({ feedUrl: 'https://example.com/feed.xml', siteUrl: 'https://example.com', displayName: 'Example', type: 'rss' });
    const now = Date.UTC(2026, 9, 18, 12);
    const source = { ...added, lastSuccessAt: now - 60 * 60 * 1000 };
    const recent = new Date(now - 47 * 60 * 60 * 1000).toUTCString();
    const old = new Date(now - 49 * 60 * 60 * 1000).toUTCString();
    const fetchImpl = vi.fn().mockResolvedValue(new Response(`<rss><channel><item><title>Recent Shopify update</title><link>https://example.com/recent</link><pubDate>${recent}</pubDate></item><item><title>Old Shopify update</title><link>https://example.com/old</link><pubDate>${old}</pubDate></item><item><title>Undated Shopify update</title><link>https://example.com/undated</link></item></channel></rss>`, { headers: { 'content-type': 'application/rss+xml' } }));
    const result = await ingestSource(source, [], 'source_only', { fetchImpl, now });
    expect(result.count).toBe(1);
    expect(await db.articles.toCollection().primaryKeys()).toEqual([`${source.id}:https://example.com/recent`]);
  });
  it('catches up on posts missed while the source was not synced (browser closed, feed down)', async () => {
    const added = await addSource({ feedUrl: 'https://example.com/feed.xml', siteUrl: 'https://example.com', displayName: 'Example', type: 'rss' });
    const now = Date.UTC(2026, 9, 18, 12);
    const source = { ...added, lastSuccessAt: now - 5 * 24 * 60 * 60 * 1000 };
    const item = (slug: string, hours: number) => `<item><title>Shopify ${slug}</title><link>https://example.com/${slug}</link><pubDate>${new Date(now - hours * 3_600_000).toUTCString()}</pubDate></item>`;
    const fetchImpl = vi.fn().mockResolvedValue(new Response(`<rss><channel>${item('four-days', 96)}${item('ten-days', 240)}</channel></rss>`, { headers: { 'content-type': 'application/rss+xml' } }));
    const result = await ingestSource(source, [], 'source_only', { fetchImpl, now });
    expect(result.count).toBe(1);
    expect(await db.articles.toCollection().primaryKeys()).toEqual([`${source.id}:https://example.com/four-days`]);
  });
  it('keeps undated posts from feeds without dates, dated by when they were first seen', async () => {
    const source = await addSource({ feedUrl: 'https://example.com/feed.xml', siteUrl: 'https://example.com', displayName: 'Example', type: 'rss' });
    const now = Date.UTC(2026, 9, 18, 12);
    const fetchImpl = vi.fn().mockImplementation(async () => new Response('<rss><channel><item><title>First undated Shopify post</title><link>https://example.com/a</link></item><item><title>Second undated Shopify post</title><link>https://example.com/b</link></item></channel></rss>', { headers: { 'content-type': 'application/rss+xml' } }));
    expect((await ingestSource(source, [], 'source_only', { fetchImpl, now })).count).toBe(2);
    expect((await db.articles.toArray()).map((article) => article.publishedAt)).toEqual([now, now]);
    // A later sync keeps the first-seen date instead of making the same posts look new again.
    await ingestSource((await db.sources.get(source.id))!, [], 'source_only', { fetchImpl, now: now + 3_600_000 });
    expect((await db.articles.toArray()).map((article) => article.publishedAt)).toEqual([now, now]);
  });
  it('accepts posts stamped slightly in the future by a feed clock error', async () => {
    const source = await addSource({ feedUrl: 'https://example.com/feed.xml', siteUrl: 'https://example.com', displayName: 'Example', type: 'rss' });
    const now = Date.UTC(2026, 9, 18, 12);
    const fetchImpl = vi.fn().mockResolvedValue(new Response(`<rss><channel><item><title>Shopify timezone glitch</title><link>https://example.com/tz</link><pubDate>${new Date(now + 3 * 3_600_000).toUTCString()}</pubDate></item></channel></rss>`, { headers: { 'content-type': 'application/rss+xml' } }));
    expect((await ingestSource(source, [], 'source_only', { fetchImpl, now })).count).toBe(1);
    expect((await db.articles.toCollection().first())?.publishedAt).toBe(now);
  });
  it('backs off a failing source instead of retrying it on every sync', async () => {
    const source = await addSource({ feedUrl: 'https://example.com/feed.xml', siteUrl: 'https://example.com', displayName: 'Example', type: 'rss' });
    const fetchImpl = vi.fn().mockResolvedValue(new Response('bad', { status: 503 }));
    const now = Date.UTC(2026, 9, 18, 12);
    await ingestSource(source, [], 'source_only', { fetchImpl, now });
    const first = (await db.sources.get(source.id))!;
    expect(first.failureCount).toBe(1);
    expect(first.nextFetchAt).toBe(now + 30 * 60_000);
    await ingestSource(first, [], 'source_only', { fetchImpl, now });
    const second = (await db.sources.get(source.id))!;
    expect(second.failureCount).toBe(2);
    expect(second.nextFetchAt).toBe(now + 60 * 60_000);
  });
  it('isolates feed errors and stores diagnostics on the source', async () => {
    const source = await addSource({ feedUrl: 'https://example.com/feed.xml', siteUrl: 'https://example.com', displayName: 'Example', type: 'rss' });
    const result = await ingestSource(source, [], 'source_only', { fetchImpl: vi.fn().mockResolvedValue(new Response('bad', { status: 503 })) });
    expect(result.status).toBe('error'); expect((await db.sources.get(source.id))?.lastError).toContain('503'); expect(await db.articles.count()).toBe(0);
  });
  it('previews a publisher page by discovering its feed without writing storage', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(new Response('<html><head><link rel="alternate" type="application/rss+xml" href="/feed.xml"></head></html>', { headers: { 'content-type': 'text/html' } }))
      .mockResolvedValueOnce(new Response('<rss><channel><item><title>Preview story</title><link>https://example.com/story</link></item></channel></rss>', { headers: { 'content-type': 'application/rss+xml' } }));
    const result = await previewSource('https://example.com/blog', 'https://example.com/blog', { fetchImpl });
    expect(result).toMatchObject({ feedUrl: 'https://example.com/feed.xml', discovered: true });
    expect(result.articles[0]?.title).toBe('Preview story');
    expect(await db.sources.count()).toBe(0);
  });
});
