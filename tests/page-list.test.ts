import { describe, expect, it } from 'vitest';
import { extractPageArticles } from '../src/features/sources/page-list';

const page = `<main>
  <a href="/blog/ai-agents-for-business"><img src="/_next/image?url=%2Fa.jpg&amp;w=640"><span>Latest</span><p>Nov 22, 2026</p><h2>AI Agents for Business: 12 Examples and a Scorecard</h2><p>AI agents for business, explained by an owner who runs them, with a scorecard.</p></a>
  <a href="/blog/category-name">Category</a><a href="/blog/features">Features</a><a href="/about-us">About us</a>
  <time datetime="2026-11-19">Nov 19, 2026</time><a href="/blog/ipo-close-news"><span>Today the company announced the closing of its offering of an aggregate of shares.</span></a>
  <a href="/blog/ipo-close-news"><h3>Company announces closing of public offering</h3></a>
  <a href="/blog/undated-post-here"><h3>An undated post title</h3></a>
</main>`;

describe('page-list extraction (blogs without RSS)', () => {
  it('reads dated posts below the index path with heading titles, summaries and images', () => {
    const articles = extractPageArticles(page, 'https://joshpocock.com/blog', 'src');
    expect(articles.map((article) => article.canonicalUrl)).toEqual(['https://joshpocock.com/blog/ai-agents-for-business', 'https://joshpocock.com/blog/ipo-close-news']);
    expect(articles[0]).toMatchObject({ title: 'AI Agents for Business: 12 Examples and a Scorecard', excerpt: expect.stringContaining('scorecard'), imageUrl: 'https://joshpocock.com/_next/image?url=%2Fa.jpg&w=640' });
    expect(new Date(articles[0]!.publishedAt!).getDate()).toBe(22);
    expect(articles[1]!.title).toBe('Company announces closing of public offering');
  });
});
