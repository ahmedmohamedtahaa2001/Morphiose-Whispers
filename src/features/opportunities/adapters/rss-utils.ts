import { parseFeed } from '../../../adapters/feed';
import { classifyJobTrack, type JobDraft } from '../../../core/jobs';
import type { JobSource } from '../../../infra/storage/types';

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', ccedil: 'ç', uuml: 'ü', ouml: 'ö', auml: 'ä', euro: '€', pound: '£' };
/** Feeds often double-encode entities inside CDATA ("Gesti&oacute;n", "Ads &amp; CRO"). */
export function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => entity[0] === '#' ? String.fromCodePoint(entity[1]?.toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1))) : NAMED[entity.toLowerCase()] ?? match);
}

export function stripMarkup(value?: string): string | undefined {
  if (!value) return undefined;
  return value.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&#39;|&apos;/gi, "'").replace(/&quot;/gi, '"').replace(/\s+/g, ' ').trim().replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match) => decodeEntities(match)).slice(0, 700) || undefined;
}
export function rssJobs(xml: string, source: JobSource, now = Date.now()): JobDraft[] {
  return parseFeed(xml, source.id, now, source.endpoint).map((article) => {
    const title = decodeEntities(article.title).replace(/\s+/g, ' ').trim();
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
