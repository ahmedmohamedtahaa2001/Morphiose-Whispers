import { XMLParser } from 'fast-xml-parser';
import type { Article } from '../infra/storage/types';

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', textNodeName: '#text', cdataPropName: '#cdata', trimValues: true, processEntities: false });

function arrayOf<T>(value: T | T[] | undefined): T[] { return value === undefined ? [] : Array.isArray(value) ? value : [value]; }
/**
 * Readable text of a parsed node. CDATA is kept under its own key ('#cdata'), so a node can mix
 * plain text, one or more CDATA sections and attributes (e.g. `<title type="html"><![CDATA[…]]>`);
 * every text part is collected in order instead of stringifying an object into "[object Object]".
 */
function text(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(text).filter(Boolean).join(' ').trim();
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return [record['#text'], record['#cdata']].map(text).filter(Boolean).join(' ').trim();
  }
  return '';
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
const NAMED_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', copy: '©', reg: '®', trade: '™' };
/** Decodes HTML entities (the XML parser keeps them raw so feed markup stays intact). */
export function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === '#') { const point = code[1]?.toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10); return Number.isFinite(point) && point > 0 && point < 0x110000 ? String.fromCodePoint(point) : match; }
    return NAMED_ENTITIES[code.toLowerCase()] ?? match;
  });
}
/** Feed descriptions are often HTML (Medium, WordPress): reduce them to readable plain text. */
export function htmlToText(value: string): string {
  const withoutBlocks = decodeEntities(value).replace(/<(script|style|figure|figcaption)[\s\S]*?<\/\1>/gi, ' ');
  return decodeEntities(withoutBlocks.replace(/<br\s*\/?>|<\/(p|div|li|h[1-6])>/gi, ' ').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}
function firstImageInHtml(value: string, baseUrl?: string): string | undefined {
  for (const match of decodeEntities(value).matchAll(/<img\b[^>]*?\ssrc=["']([^"']+)["'][^>]*>/gi)) {
    const tag = match[0];
    const width = Number(tag.match(/\swidth=["']?(\d+)/i)?.[1] ?? 0);
    // Skip tracking pixels and tiny icons.
    if ((width && width < 80) || /pixel|stat\?|feedburner|gravatar|emoji/i.test(match[1]!)) continue;
    const url = assetUrl(match[1]!, baseUrl);
    if (url) return url;
  }
  return undefined;
}
function imageFromMedia(value: unknown, baseUrl?: string): string | undefined {
  for (const item of arrayOf(value as unknown)) {
    if (!item || typeof item !== 'object') { const url = mediaUrl(item, baseUrl); if (url) return url; continue; }
    const record = item as Record<string, unknown>;
    const type = String(record['@_type'] ?? record['@_medium'] ?? 'image');
    if (!/image/i.test(type) && !/\.(jpe?g|png|webp|gif|avif)(\?|$)/i.test(String(record['@_url'] ?? ''))) continue;
    const url = mediaUrl(record, baseUrl);
    if (url) return url;
  }
  return undefined;
}
function timestamp(value: string): number | undefined { const parsed = Date.parse(value); return Number.isNaN(parsed) ? undefined : parsed; }

export function parseFeed(xml: string, sourceId: string, fetchedAt = Date.now(), baseUrl?: string): Article[] {
  const document = parser.parse(xml) as Record<string, unknown>;
  const rss = document.rss as Record<string, unknown> | undefined;
  const channel = rss?.channel as Record<string, unknown> | undefined;
  const atom = document.feed as Record<string, unknown> | undefined;
  const entries = channel ? arrayOf(channel.item as Record<string, unknown> | Record<string, unknown>[]) : arrayOf(atom?.entry as Record<string, unknown> | Record<string, unknown>[]);
  return entries.flatMap((entry, index) => {
    const title = htmlToText(text(entry.title));
    const rawLink = channel ? text(entry.link) : typeof entry.link === 'object' && entry.link !== null ? text((entry.link as Record<string, unknown>)['@_href']) : text(entry.link);
    const canonicalUrl = canonicalize(rawLink, baseUrl);
    if (!title || !canonicalUrl) return [];
    const bodyHtml = text(entry.description ?? entry.summary ?? entry.content ?? entry['content:encoded']);
    const fullHtml = text(entry['content:encoded'] ?? entry.content);
    const plain = htmlToText(bodyHtml);
    const excerpt = plain ? (plain.length > 420 ? `${plain.slice(0, 417).replace(/\s+\S*$/, '')}…` : plain) : undefined;
    const group = entry['media:group'] as Record<string, unknown> | undefined;
    const imageUrl = imageFromMedia(entry['media:thumbnail'], baseUrl) ?? imageFromMedia(entry['media:content'], baseUrl) ?? imageFromMedia(group?.['media:thumbnail'] ?? group?.['media:content'], baseUrl) ?? imageFromMedia(entry.enclosure, baseUrl) ?? firstImageInHtml(bodyHtml, baseUrl) ?? firstImageInHtml(fullHtml, baseUrl);
    const publishedAt = timestamp(text(entry.pubDate ?? entry.published ?? entry.updated));
    const tags = [...new Set(arrayOf(entry.category).map(categoryText).map((tag) => tag.trim()).filter(Boolean))].slice(0, 12);
    return [{ id: `${sourceId}:${canonicalUrl}`, canonicalUrl, title, ...(excerpt ? { excerpt } : {}), ...(imageUrl ? { imageUrl } : {}), ...(tags.length ? { tags } : {}), ...(publishedAt ? { publishedAt } : {}), fetchedAt, sourceIds: [sourceId], matchedTopicIds: [], matchedReasons: [], score: Math.max(0, 40 - index) }];
  });
}
