// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { parseFeed } from '../src/adapters/feed';

describe('feed parser without DOM globals', () => {
  it('parses RSS CDATA, missing dates, relative links, and duplicate GUID-like entries', () => {
    const xml = '<rss><channel><item><guid>same</guid><title><![CDATA[Launch]]></title><link>/stories/launch?utm_source=feed</link><description><![CDATA[Summary]]></description></item><item><guid>same</guid><title>Follow-up</title><link>/stories/follow-up</link><pubDate>not-a-date</pubDate></item></channel></rss>';
    expect(() => parseFeed(xml, 'dom-free', 123, 'https://example.com/feed.xml')).not.toThrow();
    const articles = parseFeed(xml, 'dom-free', 123, 'https://example.com/feed.xml');
    expect(articles).toMatchObject([
      { canonicalUrl: 'https://example.com/stories/launch', title: 'Launch', excerpt: 'Summary' },
      { canonicalUrl: 'https://example.com/stories/follow-up', title: 'Follow-up' },
    ]);
    expect(articles[1]).not.toHaveProperty('publishedAt');
  });

  it('handles Atom links and malformed XML as a bounded parser operation', () => {
    const atom = '<feed><entry><title>Atom story</title><link rel="alternate" href="https://example.com/atom"/><updated>2026-10-16T10:00:00Z</updated></entry></feed>';
    expect(parseFeed(atom, 'atom', 123)).toHaveLength(1);
    expect(() => parseFeed('<rss><channel><item><title>broken', 'broken', 123)).not.toThrow();
  });

  it('does not require DOMParser or other DOM globals', () => {
    expect(globalThis.DOMParser).toBeUndefined();
    expect(parseFeed('<rss><channel><item><title>Worker safe</title><link>https://example.com/worker</link></item></channel></rss>', 'worker', 123)).toHaveLength(1);
  });
});
