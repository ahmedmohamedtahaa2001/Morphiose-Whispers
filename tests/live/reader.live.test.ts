// @vitest-environment jsdom
/**
 * Live reader check against the real web. Skipped unless LIVE_NET=1.
 *   LIVE_NET=1 pnpm vitest run tests/live/reader.live.test.ts
 * Reads the newest Medium #n8n story through Freedium and a non-Medium article directly.
 */
import { describe, expect, it } from 'vitest';
import { readArticle, DEFAULT_READER_SETTINGS } from '../../src/features/reader/extract';
import { htmlToBlocks } from '../../src/integrations/notion/blocks';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Safari/537.36';
// jsdom's AbortSignal is not the one Node's fetch accepts, so the (timeout) signal is dropped here.
const fetchImpl: typeof fetch = (input, init) => { const { signal: _signal, ...rest } = init ?? {}; void _signal; return fetch(input, { ...rest, headers: { ...(rest.headers as Record<string, string> ?? {}), 'User-Agent': UA } }); };

describe.skipIf(!process.env.LIVE_NET)('live reader', () => {
  it('reads a Medium story in full through Freedium and converts it to Notion blocks', async () => {
    const feed = await (await fetchImpl('https://medium.com/feed/tag/n8n')).text();
    const link = feed.match(/<item>[\s\S]*?<link>(.*?)<\/link>/)?.[1];
    expect(link).toBeTruthy();
    const article = await readArticle(link!, { fetchImpl, settings: DEFAULT_READER_SETTINGS });
    const blocks = htmlToBlocks(article.html);
    console.log(`MEDIUM via=${article.via} · ${article.readingMinutes} min · ${article.text.length} chars · ${blocks.length} Notion blocks · "${article.title}"`);
    expect(article.via).toBe('freedium');
    expect(article.text.length).toBeGreaterThan(1500);
    expect(blocks.length).toBeGreaterThan(10);
  }, 90_000);

  it('reads a regular blog article directly', async () => {
    const feed = await (await fetchImpl('https://blog.n8n.io/rss/')).text();
    const link = feed.match(/<item>[\s\S]*?<link>(.*?)<\/link>/)?.[1]?.replace(/<!\[CDATA\[|\]\]>/g, '');
    const article = await readArticle(link!, { fetchImpl, settings: DEFAULT_READER_SETTINGS });
    console.log(`BLOG via=${article.via} · ${article.readingMinutes} min · ${htmlToBlocks(article.html).length} blocks · "${article.title}"`);
    expect(article.via).toBe('original');
    expect(article.text.length).toBeGreaterThan(800);
  }, 60_000);
});
