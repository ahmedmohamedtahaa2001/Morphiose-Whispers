import { Readability } from '@mozilla/readability';
import { fetchFeed } from '../../infra/http/client';
import { db } from '../../infra/storage/db';
import type { ArticleContent } from '../../infra/storage/types';
import { indexArticle } from '../search';

export const ARTICLE_CONTENT_MAX_BYTES = 200_000;

export function extractReadableContent(html: string, url: string, now = Date.now()): ArticleContent | undefined {
  if (typeof DOMParser === 'undefined') throw new Error('Reader mode needs a document-capable surface.');
  const document = new DOMParser().parseFromString(html, 'text/html');
  const parsed = new Readability(document).parse();
  if (!parsed?.textContent?.trim()) return undefined;
  const text = parsed.textContent.replace(/\s+/g, ' ').trim().slice(0, ARTICLE_CONTENT_MAX_BYTES);
  return { articleId: '', url, title: (parsed.title || document.title || url).slice(0, 500), text, readingMinutes: Math.max(1, Math.ceil(text.split(/\s+/).length / 220)), extractedAt: now };
}

export async function extractAndStoreArticleContent(articleId: string, url: string, options: { fetchImpl?: typeof fetch } = {}): Promise<ArticleContent> {
  const result = await fetchFeed(url, {}, options);
  if (result.kind !== 'ok') throw new Error(result.kind === 'error' ? result.message : 'Article content was not available.');
  const content = extractReadableContent(result.text, url);
  if (!content) throw new Error('Reader mode could not find readable article text.');
  const stored = { ...content, articleId };
  await db.articleContent.put(stored);
  const article = await db.articles.get(articleId);
  if (article) await indexArticle(article);
  return stored;
}
