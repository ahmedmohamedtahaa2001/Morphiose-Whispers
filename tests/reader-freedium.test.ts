import { describe, expect, it, vi } from 'vitest';
import { freediumUrl, isMediumUrl, readArticle, DEFAULT_READER_SETTINGS } from '../src/features/reader/extract';
import { sanitizeArticleHtml } from '../src/features/reader/sanitize';

const page = (title: string, words: number, extra = '') => `<html><head><title>${title}</title>${extra}</head><body><article><h1>${title}</h1>${Array.from({ length: 12 }, (_, i) => `<p>${`Paragraph ${i} `.repeat(Math.ceil(words / 24))}</p>`).join('')}</article></body></html>`;
const html = (body: string) => new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } });

describe('Medium articles through Freedium', () => {
  it('recognises Medium hosts and builds clean Freedium URLs', () => {
    expect(isMediumUrl('https://medium.com/@a/post-1')).toBe(true);
    expect(isMediumUrl('https://levelup.gitconnected.medium.com/x')).toBe(true);
    expect(isMediumUrl('https://example.com/medium')).toBe(false);
    expect(freediumUrl('https://medium.com/@a/post-1?source=rss----n8n-5#x')).toBe('https://freedium-mirror.cfd/https://medium.com/@a/post-1');
  });

  it('reads a Medium article through Freedium', async () => {
    const fetchImpl = vi.fn(async (url: string) => url.startsWith('https://freedium-mirror.cfd/') ? html(page('Full story - Freedium', 400)) : html(page('Paywalled', 40)));
    const article = await readArticle('https://medium.com/@a/post-1?source=rss', { fetchImpl: fetchImpl as unknown as typeof fetch, settings: DEFAULT_READER_SETTINGS });
    expect(article).toMatchObject({ via: 'freedium', title: 'Full story', url: 'https://medium.com/@a/post-1?source=rss', readUrl: 'https://freedium-mirror.cfd/https://medium.com/@a/post-1' });
  });

  it('falls back to the next Freedium domain, then to the original page', async () => {
    const tried: string[] = [];
    const fetchImpl = vi.fn(async (url: string) => { tried.push(url); return url.includes('freedium') ? html('<html><body>Loading…</body></html>') : html(page('Original', 300)); });
    const article = await readArticle('https://medium.com/@a/post-2', { fetchImpl: fetchImpl as unknown as typeof fetch, settings: DEFAULT_READER_SETTINGS });
    expect(article.via).toBe('original');
    expect(tried).toEqual(['https://freedium-mirror.cfd/https://medium.com/@a/post-2', 'https://freedium.cfd/https://medium.com/@a/post-2', 'https://medium.com/@a/post-2']);
  });

  it('detects custom-domain Medium publications from their markup', async () => {
    const fetchImpl = vi.fn(async (url: string) => url.includes('freedium') ? html(page('Unlocked - Freedium', 400)) : html(page('Teaser', 60, '<meta property="al:android:package" content="com.medium.reader">')));
    const article = await readArticle('https://towardsdatascience.com/some-post', { fetchImpl: fetchImpl as unknown as typeof fetch, settings: DEFAULT_READER_SETTINGS });
    expect(article.via).toBe('freedium');
  });

  it('leaves Medium alone when Freedium is switched off', async () => {
    const fetchImpl = vi.fn(async () => html(page('Original', 300)));
    const article = await readArticle('https://medium.com/@a/post-3', { fetchImpl: fetchImpl as unknown as typeof fetch, settings: { ...DEFAULT_READER_SETTINGS, freediumEnabled: false } });
    expect(article.via).toBe('original');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe('reader HTML sanitizer', () => {
  it('keeps article structure and strips anything executable', () => {
    const clean = sanitizeArticleHtml('<div onclick="x()"><h2 style="color:red">Title</h2><p>Hi <a href="javascript:alert(1)">bad</a> <a href="/docs">docs</a></p><script>alert(1)</script><img src="x.png" onerror="steal()"><iframe src="https://evil"></iframe><form><input></form><svg><script>1</script></svg></div>', 'https://example.com/post/');
    expect(clean).toBe('<h2>Title</h2><p>Hi <a>bad</a> <a href="https://example.com/docs" target="_blank" rel="noopener noreferrer nofollow">docs</a></p><img src="https://example.com/post/x.png" alt="" loading="lazy" referrerpolicy="no-referrer">');
    expect(clean).not.toMatch(/script|onerror|onclick|iframe|javascript:|style=/i);
  });

  it('uses lazy-loading image sources', () => {
    expect(sanitizeArticleHtml('<img data-src="https://cdn.x/real.jpg" src="data:image/gif;base64,R0lGOD">', 'https://x.com')).toContain('src="https://cdn.x/real.jpg"');
  });
});

describe('reader display tidy-up', () => {
  it('drops a repeated title heading and Medium image-viewer captions', async () => {
    const { tidyArticleHtml } = await import('../src/features/reader/sanitize');
    expect(tidyArticleHtml('<h1>The Big Story!</h1><p>Intro</p><figure><img src="https://x/i.png"><figcaption>Press enter or click to view image in full size</figcaption></figure><h2>The Big Story</h2>', 'The big story')).toBe('<p>Intro</p><figure><img src="https://x/i.png"></figure><h2>The Big Story</h2>');
  });
});
