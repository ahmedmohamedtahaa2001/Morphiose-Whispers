import type { Article } from '../../infra/storage/types';
import { htmlToText } from '../../adapters/feed';

/**
 * Reads a blog/news index page that publishes no RSS/Atom feed (e.g. joshpocock.com/blog,
 * anthropic.com/news) and returns its posts as articles.
 *
 * A post is a same-site link one level below the index path whose slug looks like an article
 * ("ai-agents-for-business", not "features"). Its date comes from a <time datetime>, or a
 * written date ("Nov 22, 2026"), inside the link or right around it. Undated posts are skipped:
 * without a date the feed cannot order them or tell new from old.
 */
const MONTHS = 'jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec';
const WRITTEN_DATE = new RegExp(`\\b(?:${MONTHS})[a-z]*\\.?\\s+\\d{1,2},?\\s+\\d{4}\\b|\\b\\d{1,2}\\s+(?:${MONTHS})[a-z]*\\.?\\s+\\d{4}\\b|\\b\\d{4}-\\d{2}-\\d{2}\\b`, 'i');

function dateFrom(fragment: string): number | undefined {
  const datetime = fragment.match(/<time\b[^>]*datetime=["']([^"']+)["']/i)?.[1];
  const candidates = [datetime, htmlToText(fragment).match(WRITTEN_DATE)?.[0]];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const parsed = Date.parse(candidate.replace(/(\d)(st|nd|rd|th)/, '$1'));
    if (!Number.isNaN(parsed)) return parsed;
  }
  return undefined;
}

/** Title = the card's heading; summary = the first paragraph after it (falls back to the link text). */
function cardText(inner: string): { title: string; excerpt?: string; fromHeading?: boolean } {
  const heading = inner.match(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>([\s\S]*)/i);
  if (heading && htmlToText(heading[1]!).length >= 8) {
    const paragraphs = [...heading[2]!.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map((match) => htmlToText(match[1]!)).filter((text) => text.length > 30 && !WRITTEN_DATE.test(text.slice(0, 20)));
    return { fromHeading: true, title: htmlToText(heading[1]!), ...(paragraphs[0] ? { excerpt: paragraphs[0].slice(0, 420) } : {}) };
  }
  const text = htmlToText(inner).replace(WRITTEN_DATE, ' ').replace(/^(latest|new|featured)\b/i, '').replace(/\s+/g, ' ').trim();
  return { title: text.slice(0, 140) };
}

function cardImage(inner: string, base: URL): string | undefined {
  const src = inner.match(/<img\b[^>]*\ssrc=["']([^"']+)["']/i)?.[1];
  if (!src || src.startsWith('data:')) return undefined;
  try { return new URL(src.replace(/&amp;/g, '&'), base).href; } catch { return undefined; }
}

export function extractPageArticles(html: string, pageUrl: string, sourceId: string, fetchedAt = Date.now()): Article[] {
  let index: URL;
  try { index = new URL(pageUrl); } catch { return []; }
  const indexPath = index.pathname.replace(/\/+$/, '');
  const depth = indexPath.split('/').filter(Boolean).length;
  // Pass 1: every link that points at a post one level below the index path.
  const links: Array<{ url: string; inner: string; start: number; end: number }> = [];
  for (const match of html.matchAll(/<a\b[^>]*\shref=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let url: URL;
    try { url = new URL(match[1]!, index); } catch { continue; }
    if (url.hostname !== index.hostname || !/^https?:$/.test(url.protocol)) continue;
    const segments = url.pathname.split('/').filter(Boolean);
    if (!url.pathname.startsWith(`${indexPath}/`) || segments.length !== depth + 1) continue;
    if (!segments[depth]!.includes('-')) continue; // "features", "announcements": section pages, not posts
    url.search = ''; url.hash = '';
    links.push({ url: url.href, inner: match[2]!, start: match.index ?? 0, end: (match.index ?? 0) + match[0].length });
  }
  // Pass 2: a post's date sits inside its link, just before it, or after it but before the next post.
  const articles = new Map<string, Article & { fromHeading?: boolean }>();
  links.forEach((link, position) => {
    const before = html.slice(Math.max(position > 0 ? links[position - 1]!.end : 0, link.start - 600), link.start);
    const nextOther = links.slice(position + 1).find((other) => other.url !== link.url);
    const after = html.slice(link.end, Math.min(nextOther ? nextOther.start : html.length, link.end + 1500));
    const publishedAt = dateFrom(link.inner) ?? dateFrom(before) ?? dateFrom(after);
    const { title, excerpt, fromHeading } = cardText(link.inner);
    const previous = articles.get(link.url);
    // The same post is often linked twice (image tile + headline): keep the link that has a real heading.
    if (previous) {
      if (!previous.fromHeading && fromHeading) articles.set(link.url, { ...previous, title, fromHeading, ...(excerpt ? { excerpt } : {}) });
      else if (!previous.excerpt && !fromHeading && title.length > 40) articles.set(link.url, { ...previous, excerpt: title.slice(0, 420) });
      return;
    }
    if (!publishedAt || title.length < (fromHeading ? 8 : 15)) return;
    const imageUrl = cardImage(link.inner, index);
    articles.set(link.url, {
      fromHeading, id: `${sourceId}:${link.url}`, canonicalUrl: link.url, title, ...(excerpt ? { excerpt } : {}), ...(imageUrl ? { imageUrl } : {}),
      publishedAt, fetchedAt, sourceIds: [sourceId], matchedTopicIds: [], matchedReasons: ['Read from the blog page (no RSS feed)'], score: Math.max(0, 40 - articles.size),
    });
  });
  return [...articles.values()].map((article) => { const { fromHeading, ...rest } = article; void fromHeading; return rest; });
}
