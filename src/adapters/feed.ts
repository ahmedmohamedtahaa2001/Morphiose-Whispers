import { XMLParser } from 'fast-xml-parser';
import type { Article } from '../infra/storage/types';

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', textNodeName: '#text', cdataPropName: '#text', trimValues: true, processEntities: false });

function arrayOf<T>(value: T | T[] | undefined): T[] { return value === undefined ? [] : Array.isArray(value) ? value : [value]; }
function text(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) return text(value[0]);
  return typeof value === 'object' && value !== null && '#text' in value ? String(value['#text']).trim() : '';
}
function categoryText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) return categoryText(value[0]);
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return text(record['@_term'] ?? record['#text'] ?? record.term ?? record.label);
  }
  return '';
}
function canonicalize(value: string, baseUrl?: string): string | undefined {
  try { const url = new URL(value, baseUrl); if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined; ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid'].forEach((key) => url.searchParams.delete(key)); url.hash = ''; return url.href; } catch { return undefined; }
}
function assetUrl(value: string, baseUrl?: string): string | undefined { return canonicalize(value, baseUrl); }
function mediaUrl(value: unknown, baseUrl?: string): string | undefined { if (typeof value === 'string') return assetUrl(value, baseUrl); if (Array.isArray(value)) return mediaUrl(value[0], baseUrl); if (value && typeof value === 'object') { const record = value as Record<string, unknown>; return assetUrl(String(record['@_url'] ?? record.url ?? ''), baseUrl); } return undefined; }
function timestamp(value: string): number | undefined { const parsed = Date.parse(value); return Number.isNaN(parsed) ? undefined : parsed; }

export function parseFeed(xml: string, sourceId: string, fetchedAt = Date.now(), baseUrl?: string): Article[] {
  const document = parser.parse(xml) as Record<string, unknown>;
  const rss = document.rss as Record<string, unknown> | undefined;
  const channel = rss?.channel as Record<string, unknown> | undefined;
  const atom = document.feed as Record<string, unknown> | undefined;
  const entries = channel ? arrayOf(channel.item as Record<string, unknown> | Record<string, unknown>[]) : arrayOf(atom?.entry as Record<string, unknown> | Record<string, unknown>[]);
  return entries.flatMap((entry, index) => {
    const title = text(entry.title);
    const rawLink = channel ? text(entry.link) : typeof entry.link === 'object' && entry.link !== null ? text((entry.link as Record<string, unknown>)['@_href']) : text(entry.link);
    const canonicalUrl = canonicalize(rawLink, baseUrl);
    if (!title || !canonicalUrl) return [];
    const excerpt = text(entry.description ?? entry.summary ?? entry.content) || undefined;
    const media = entry['media:content'] ?? entry['media:thumbnail'] ?? entry.enclosure;
    const imageUrl = mediaUrl(media, baseUrl);
    const publishedAt = timestamp(text(entry.pubDate ?? entry.published ?? entry.updated));
    const tags = [...new Set(arrayOf(entry.category).map(categoryText).map((tag) => tag.trim()).filter(Boolean))].slice(0, 12);
    return [{ id: `${sourceId}:${canonicalUrl}`, canonicalUrl, title, ...(excerpt ? { excerpt } : {}), ...(imageUrl ? { imageUrl } : {}), ...(tags.length ? { tags } : {}), ...(publishedAt ? { publishedAt } : {}), fetchedAt, sourceIds: [sourceId], matchedTopicIds: [], matchedReasons: [], score: Math.max(0, 40 - index) }];
  });
}
