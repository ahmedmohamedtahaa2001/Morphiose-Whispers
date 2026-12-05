import { fetchFeed } from '../../infra/http/client';
import { db } from '../../infra/storage/db';
import type { ArticleContent } from '../../infra/storage/types';
import { sanitizeArticleHtml, tidyArticleHtml } from './sanitize';

export const ARTICLE_CONTENT_MAX_BYTES = 200_000;

/* ── Medium via Freedium ──────────────────────────────────────────────── */

/**
 * Freedium (github.com/Freedium-cfd) serves Medium articles at `<base>/<medium url>`.
 * The main domain answers with a JavaScript bot check, so the mirror is the default;
 * both are tried, and the base is editable in settings because these domains move.
 */
export const FREEDIUM_BASES = ['https://freedium-mirror.cfd', 'https://freedium.cfd'];
export type ReaderSettings = { freediumEnabled: boolean; freediumBase: string };
export const DEFAULT_READER_SETTINGS: ReaderSettings = { freediumEnabled: true, freediumBase: FREEDIUM_BASES[0]! };
const READER_SETTINGS_KEY = 'morphiose.reader.settings';

export async function getReaderSettings(): Promise<ReaderSettings> {
  if (!globalThis.chrome?.storage?.local) return DEFAULT_READER_SETTINGS;
  const stored = (await chrome.storage.local.get(READER_SETTINGS_KEY))[READER_SETTINGS_KEY] as Partial<ReaderSettings> | undefined;
  return { ...DEFAULT_READER_SETTINGS, ...(stored ?? {}) };
}
export async function saveReaderSettings(patch: Partial<ReaderSettings>): Promise<ReaderSettings> {
  const next = { ...(await getReaderSettings()), ...patch };
  if (next.freediumBase) next.freediumBase = next.freediumBase.trim().replace(/\/+$/, '');
  if (globalThis.chrome?.storage?.local) await chrome.storage.local.set({ [READER_SETTINGS_KEY]: next });
  return next;
}

const MEDIUM_HOST = /(^|\.)medium\.com$/i;
/** Custom-domain Medium publications announce themselves in their markup. */
const MEDIUM_MARKUP = /<meta[^>]+(?:content=["']com\.medium\.reader["']|property=["']al:ios:app_name["'][^>]+content=["']Medium["']|name=["']twitter:app:name:iphone["'][^>]+content=["']Medium["'])|cdn-client\.medium\.com|miro\.medium\.com/i;

export function isMediumUrl(url: string): boolean { try { return MEDIUM_HOST.test(new URL(url).hostname); } catch { return false; } }
export function looksLikeMediumPage(html: string): boolean { return MEDIUM_MARKUP.test(html.slice(0, 60_000)); }
/** Medium links from feeds carry tracking (`?source=rss-…`); Freedium wants the clean article URL. */
export function freediumUrl(articleUrl: string, base = DEFAULT_READER_SETTINGS.freediumBase): string {
  const url = new URL(articleUrl);
  url.search = ''; url.hash = '';
  return `${base.replace(/\/+$/, '')}/${url.href}`;
}
export function isFreediumUrl(url: string): boolean { try { return /(^|\.)freedium(-mirror)?\.cfd$/i.test(new URL(url).hostname); } catch { return false; } }

/* ── Extraction ───────────────────────────────────────────────────────── */

export type ReadableArticle = ArticleContent & { html: string; byline?: string; siteName?: string; excerpt?: string; via: 'original' | 'freedium'; readUrl: string };

// Readability (~95 KB) is only needed when an article is actually opened: load it on first use
// instead of at app start.
let readability: Promise<typeof import('@mozilla/readability')> | undefined;
const loadReadability = () => (readability ??= import('@mozilla/readability'));

export async function extractReadableContent(html: string, url: string, now = Date.now()): Promise<ReadableArticle | undefined> {
  const { Readability } = await loadReadability();
  if (typeof DOMParser === 'undefined') throw new Error('Reader mode needs a document-capable surface.');
  const document = new DOMParser().parseFromString(html, 'text/html');
  // Readability resolves relative links against the document URL.
  if (!document.querySelector('base')) { const base = document.createElement('base'); base.href = url; document.head.prepend(base); }
  const parsed = new Readability(document).parse();
  if (!parsed?.textContent?.trim()) return undefined;
  const text = parsed.textContent.replace(/\s+/g, ' ').trim().slice(0, ARTICLE_CONTENT_MAX_BYTES);
  const title = (parsed.title || document.title || url).replace(/\s+-\s+Freedium$/i, '').slice(0, 500);
  return {
    articleId: '', url, title, text, readingMinutes: Math.max(1, Math.ceil(text.split(/\s+/).length / 220)), extractedAt: now,
    html: tidyArticleHtml(sanitizeArticleHtml(parsed.content ?? '', url, globalThis.document ?? document), title, globalThis.document ?? document).slice(0, ARTICLE_CONTENT_MAX_BYTES * 2),
    ...(parsed.byline ? { byline: parsed.byline.slice(0, 200) } : {}), ...(parsed.siteName ? { siteName: parsed.siteName.slice(0, 120) } : {}), ...(parsed.excerpt ? { excerpt: parsed.excerpt.slice(0, 500) } : {}),
    via: 'original', readUrl: url,
  };
}

async function fetchReadable(url: string, readUrl: string, via: ReadableArticle['via'], options: { fetchImpl?: typeof fetch }): Promise<{ article?: ReadableArticle; html?: string; error?: string }> {
  const result = await fetchFeed(readUrl, {}, { ...options, timeoutMs: 20_000, maxBytes: 4_000_000 });
  if (result.kind !== 'ok') return { error: result.kind === 'error' ? result.message : 'Article content was not available.' };
  const article = await extractReadableContent(result.text, readUrl);
  // A Freedium page that is only a loader/challenge has almost no text: treat it as a miss.
  if (!article || (via === 'freedium' && article.text.length < 400)) return { html: result.text, error: 'No readable article text.' };
  return { article: { ...article, url, via, readUrl }, html: result.text };
}

/**
 * Full-article extraction. Medium articles (medium.com, its subdomains, or custom-domain
 * publications detected from their markup) are read through Freedium when enabled; everything
 * else — and any Freedium miss — falls back to the original page.
 */
export async function readArticle(url: string, options: { fetchImpl?: typeof fetch; settings?: ReaderSettings; preferFreedium?: boolean } = {}): Promise<ReadableArticle> {
  const settings = options.settings ?? await getReaderSettings();
  const bases = [...new Set([settings.freediumBase, ...FREEDIUM_BASES].filter(Boolean))];
  const tryFreedium = async () => {
    for (const base of bases) { const hit = await fetchReadable(url, freediumUrl(url, base), 'freedium', options); if (hit.article) return hit.article; }
    return undefined;
  };
  const wantFreedium = options.preferFreedium ?? settings.freediumEnabled;
  if (wantFreedium && isMediumUrl(url)) { const viaFreedium = await tryFreedium(); if (viaFreedium) return viaFreedium; }
  const original = await fetchReadable(url, url, 'original', options);
  if (wantFreedium && !isMediumUrl(url) && original.html && looksLikeMediumPage(original.html)) { const viaFreedium = await tryFreedium(); if (viaFreedium) return viaFreedium; }
  if (original.article) return original.article;
  throw new Error(original.error === 'No readable article text.' ? 'Reader mode could not find readable article text.' : original.error ?? 'Article content was not available.');
}

export async function extractAndStoreArticleContent(articleId: string, url: string, options: { fetchImpl?: typeof fetch; preferFreedium?: boolean } = {}): Promise<ReadableArticle> {
  const content = await readArticle(url, options);
  const stored = { ...content, articleId };
  await db.articleContent.put(stored);
  const article = await db.articles.get(articleId);
  if (article) await import('../search').then(({ indexArticle }) => indexArticle(article));
  return stored;
}
