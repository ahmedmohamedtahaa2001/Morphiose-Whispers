import { describe, expect, it } from 'vitest';
import { conventionalFeedLinks, discoverFeedLinks, rankedFeedCandidates } from '../src/core/feed-discovery';
import { parseFeed } from '../src/adapters/feed';

describe('feed discovery', () => {
  it('finds safe RSS/Atom alternate links and resolves relative URLs', () => { const links = discoverFeedLinks('<link rel="alternate" type="application/rss+xml" href="/feed.xml" title="Updates"><link rel="alternate" type="text/html" href="/">', 'https://example.com/blog'); expect(links).toEqual([{ url: 'https://example.com/feed.xml', type: 'rss', title: 'Updates' }]); });
  it('ignores unsafe source pages and javascript feed links', () => { expect(discoverFeedLinks('<link rel="alternate" type="application/rss+xml" href="javascript:alert(1)">', 'file:///tmp/index.html')).toEqual([]); });
  it('ranks declared feeds before conventional fallback candidates', () => { const candidates = rankedFeedCandidates('<link rel="alternate" type="application/atom+xml" href="/updates.atom" title="Updates">', 'https://example.com/blog'); expect(candidates[0]).toMatchObject({ url: 'https://example.com/updates.atom', type: 'atom' }); expect(conventionalFeedLinks('https://example.com/blog').map((item) => item.url)).toContain('https://example.com/blog/feed'); });
});

describe('RSS and Atom normalization', () => {
  it('normalizes RSS items, strips tracking parameters, and keeps missing dates honest', () => { const articles = parseFeed('<rss><channel><item><title><![CDATA[Launch]]></title><link>https://example.com/story?utm_source=x</link><description>Summary</description></item></channel></rss>', 'source-1', 123); expect(articles[0]).toMatchObject({ title: 'Launch', canonicalUrl: 'https://example.com/story', fetchedAt: 123 }); expect(articles[0]?.publishedAt).toBeUndefined(); });
  it('normalizes Atom entries and handles duplicate-like entries without crashing', () => { const articles = parseFeed('<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Arabic خبر</title><link href="https://example.com/a"/><updated>2026-10-16T10:00:00Z</updated></entry><entry><title></title></entry></feed>', 'source-2', 123); expect(articles).toHaveLength(1); expect(articles[0]?.publishedAt).toBe(Date.parse('2026-10-16T10:00:00Z')); });
  it('extracts only safe HTTP(S) feed images for card media', () => { const articles = parseFeed('<rss xmlns:media="media"><channel><item><title>Visual story</title><link>https://example.com/story</link><media:content url="/image.jpg" /></item><item><title>Unsafe image</title><link>https://example.com/unsafe</link><enclosure url="javascript:alert(1)" type="image/jpeg" /></item></channel></rss>', 'source-image', 123, 'https://example.com/feed.xml'); expect(articles[0]?.imageUrl).toBe('https://example.com/image.jpg'); expect(articles[1]?.imageUrl).toBeUndefined(); });
  it('extracts RSS categories and Atom terms as bounded display tags', () => { const rss = parseFeed('<rss><channel><item><title>Tagged story</title><link>https://example.com/tagged</link><category>Commerce</category><category domain="topic">Shopify</category></item></channel></rss>', 'source-tags', 123); const atom = parseFeed('<feed><entry><title>Atom story</title><link href="https://example.com/atom"/><category term="Retail"/><category term="Retail"/></entry></feed>', 'source-atom-tags', 123); expect(rss[0]?.tags).toEqual(['Commerce', 'Shopify']); expect(atom[0]?.tags).toEqual(['Retail']); });
  it('keeps malicious feed text inert and drops unsafe article URLs', () => { const articles = parseFeed('<rss><channel><item><title><![CDATA[<script>alert(1)</script>]]></title><link>javascript:alert(1)</link><description><![CDATA[<img src=x onerror=alert(1)>]]></description></item><item><title>Safe story</title><link>https://example.com/safe</link></item></channel></rss>', 'source-security', 123); expect(articles).toHaveLength(1); expect(articles[0]).toMatchObject({ title: 'Safe story', canonicalUrl: 'https://example.com/safe' }); });
});

describe('CDATA handling', () => {
  it('reads CDATA titles, typed CDATA, mixed text+CDATA and split CDATA without "[object Object]"', async () => {
    const { parseFeed } = await import('../src/adapters/feed');
    const item = (title: string, link: string) => `<item>${title}<link>${link}</link><description><![CDATA[<p>Body</p>]]></description></item>`;
    const xml = `<rss><channel>${item('<title><![CDATA[Plain CDATA]]></title>', 'https://x.com/1')}${item('<title type="html"><![CDATA[Typed CDATA]]></title>', 'https://x.com/2')}${item('<title>Hello <![CDATA[world]]></title>', 'https://x.com/3')}${item('<title><![CDATA[Part 1]]><![CDATA[Part 2]]></title>', 'https://x.com/4')}</channel></rss>`;
    const titles = parseFeed(xml, 's').map((article) => article.title);
    expect(titles).toEqual(['Plain CDATA', 'Typed CDATA', 'Hello world', 'Part 1 Part 2']);
    expect(titles.join(' ')).not.toContain('[object Object]');
  });
});

describe('feed text and images', () => {
  it('turns HTML descriptions into plain text, decodes entities, and finds an inline image', async () => {
    const { parseFeed } = await import('../src/adapters/feed');
    const xml = `<rss><channel><item><title>Don&#8217;t ship &amp; pray</title><link>https://x.com/a</link><description><![CDATA[<div class="medium-feed-item"><p class="medium-feed-image"><a href="https://x.com/a"><img src="https://cdn.x.com/hero.jpg" width="600"></a></p><p>Real&nbsp;excerpt text here.</p></div>]]></description></item>
      <item><title>Pixel only</title><link>https://x.com/b</link><description>&lt;img src="https://feeds.x.com/pixel.gif" width="1"&gt;Body</description><enclosure url="https://cdn.x.com/b.png" type="image/png"/></item>
      <item><title>Podcast</title><link>https://x.com/c</link><enclosure url="https://cdn.x.com/c.mp3" type="audio/mpeg"/></item></channel></rss>`;
    const [a, b, c] = parseFeed(xml, 's');
    expect(a).toMatchObject({ title: 'Don’t ship & pray', excerpt: 'Real excerpt text here.', imageUrl: 'https://cdn.x.com/hero.jpg' });
    expect(b?.imageUrl).toBe('https://cdn.x.com/b.png');
    expect(c?.imageUrl).toBeUndefined();
  });
});

describe('platform feed conventions', () => {
  it('maps Medium, DEV, Reddit, GitHub and Substack pages to their feeds', async () => {
    const { platformFeedUrl } = await import('../src/core/feed-discovery');
    expect(platformFeedUrl('https://medium.com/n8n-io')).toBe('https://medium.com/feed/n8n-io');
    expect(platformFeedUrl('https://medium.com/tag/n8n')).toBe('https://medium.com/feed/tag/n8n');
    expect(platformFeedUrl('https://dev.to/t/n8n?utm_source=chatgpt.com')).toBe('https://dev.to/feed/tag/n8n');
    expect(platformFeedUrl('https://www.reddit.com/r/PPC/')).toBe('https://www.reddit.com/r/PPC/.rss');
    expect(platformFeedUrl('https://github.com/anthropics/claude-code/releases')).toBe('https://github.com/anthropics/claude-code/releases.atom');
    expect(platformFeedUrl('https://growthengineering.substack.com/')).toBe('https://growthengineering.substack.com/feed');
    expect(platformFeedUrl('https://example.com/blog')).toBeUndefined();
  });
});
