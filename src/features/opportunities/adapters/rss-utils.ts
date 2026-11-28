import { parseFeed } from '../../../adapters/feed';
import { classifyJobTrack, type JobDraft } from '../../../core/jobs';
import type { JobSource } from '../../../infra/storage/types';

export function stripMarkup(value?: string): string | undefined {
  if (!value) return undefined;
  return value.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&#39;|&apos;/gi, "'").replace(/&quot;/gi, '"').replace(/\s+/g, ' ').trim().slice(0, 700) || undefined;
}
export function rssJobs(xml: string, source: JobSource, now = Date.now()): JobDraft[] {
  return parseFeed(xml, source.id, now, source.endpoint).map((article) => {
    const title = article.title.replace(/\s+/g, ' ').trim();
    const companyTitle = title.match(/^(.{2,60}):\s*(.{4,})$/);
    const titleLooksLikeCompanyThenRole = Boolean(companyTitle && classifyJobTrack(companyTitle[2] ?? '').length && !classifyJobTrack(companyTitle[1] ?? '').length);
    const excerpt = stripMarkup(article.excerpt);
    return {
      // RSS titles do not have a dependable company/title delimiter; splitting
      // on every dash or colon was turning role names into company names.
      id: article.id, title: titleLooksLikeCompanyThenRole ? companyTitle?.[2]?.trim() ?? title : title, company: titleLooksLikeCompanyThenRole ? companyTitle?.[1]?.trim() ?? 'Company not listed' : 'Company not listed', location: excerpt?.match(/(?:location|based in)\s*:?\s*([^.;|]{2,60})/i)?.[1]?.trim() ?? '',
      sourceId: source.id, sourceName: source.displayName, url: article.canonicalUrl, fetchedAt: now,
      ...(article.publishedAt ? { postedAt: article.publishedAt } : {}), ...(excerpt ? { snippet: excerpt } : {}), tags: article.tags ?? [],
    };
  });
}
