import { db } from '../../infra/storage/db';
import { updateArticleState, upsertArticle } from '../../infra/storage/repositories';
import type { Article } from '../../infra/storage/types';

const TRACKING_PARAMS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid'];
const MAX_HIGHLIGHT_CHARS = 2000;

export type CaptureInput = {
  url: string;
  title?: string;
  note?: string;
  /** Selected text from the page; stored as a quoted highlight in the note. */
  highlight?: string;
  via?: 'popup' | 'context-page' | 'context-link' | 'context-selection' | 'shortcut';
};
export type CaptureResult = { ok: true; articleId: string; existed: boolean } | { ok: false; message: string };

/** Same canonical form as the feed parser so captures dedupe against feed items. */
export function canonicalCaptureUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
    TRACKING_PARAMS.forEach((key) => url.searchParams.delete(key));
    url.hash = '';
    return url.href;
  } catch { return undefined; }
}

const REASONS: Record<NonNullable<CaptureInput['via']>, string> = {
  popup: 'Saved from the current tab',
  'context-page': 'Saved from the page context menu',
  'context-link': 'Saved link from the context menu',
  'context-selection': 'Highlight captured from the page',
  shortcut: 'Saved with the keyboard shortcut',
};

function mergeNote(existing: string | undefined, note: string | undefined, highlight: string | undefined): string | undefined {
  const parts = [existing?.trim(), note?.trim()].filter(Boolean) as string[];
  const quote = highlight?.replace(/\s+/g, ' ').trim().slice(0, MAX_HIGHLIGHT_CHARS);
  if (quote) parts.push(`> ${quote}`);
  const unique = [...new Set(parts)];
  return unique.length ? unique.join('\n\n') : undefined;
}

/**
 * Saves a web page into the local reading queue. It is indexed for search,
 * clustered with feed copies, and merged into any existing article with the
 * same canonical URL instead of creating a duplicate.
 */
export async function capturePage(input: CaptureInput): Promise<CaptureResult> {
  const canonicalUrl = canonicalCaptureUrl(input.url);
  if (!canonicalUrl) return { ok: false, message: 'Only http(s) pages can be saved.' };
  const existing = await db.articles.where('canonicalUrl').equals(canonicalUrl).first();
  const via = input.via ?? 'popup';
  const title = input.title?.trim() || existing?.title || new URL(canonicalUrl).hostname.replace(/^www\./, '');
  const article: Article = existing
    ? { ...existing, matchedReasons: [...new Set([...existing.matchedReasons, REASONS[via]])] }
    : { id: `manual:${canonicalUrl}`, canonicalUrl, title, fetchedAt: Date.now(), sourceIds: ['manual'], matchedTopicIds: [], matchedReasons: [REASONS[via]], score: 0 };
  await upsertArticle(article);
  const stored = await db.articles.where('canonicalUrl').equals(canonicalUrl).first();
  const articleId = stored?.id ?? article.id;
  const state = await db.articleStates.get(articleId);
  await updateArticleState(articleId, { saved: true, note: mergeNote(state?.note, input.note, input.highlight) });
  return { ok: true, articleId, existed: Boolean(existing) };
}
