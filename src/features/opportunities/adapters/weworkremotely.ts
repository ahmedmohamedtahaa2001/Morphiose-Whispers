import { XMLParser } from 'fast-xml-parser';
import { fetchFeed } from '../../../infra/http/client';
import { canonicalJobUrl, type JobDraft } from '../../../core/jobs';
import type { SourceAdapter } from './types';
import { stripMarkup } from './rss-utils';

type WwrItem = { title?: string; link?: string; guid?: unknown; region?: string; country?: string; type?: string; category?: string; skills?: string; pubDate?: string; description?: string };
const parser = new XMLParser({ ignoreAttributes: true, processEntities: true, htmlEntities: true });
const text = (value: unknown) => typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';

/** WWR RSS carries <region>, <country> and <type>; the generic feed parser drops them, so parse items directly. */
export function parseWwrFeed(xml: string, sourceId: string, sourceName: string, now = Date.now()): JobDraft[] {
  const document = parser.parse(xml) as { rss?: { channel?: { item?: WwrItem | WwrItem[] } } };
  const raw = document.rss?.channel?.item;
  const items = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return items.flatMap((item) => {
    const fullTitle = text(item.title).replace(/\s+/g, ' ');
    const url = text(item.link);
    if (!fullTitle || !/^https?:\/\//.test(url)) return [];
    const split = fullTitle.match(/^(.{2,80}?):\s+(.{3,})$/);
    const region = text(item.region);
    const country = text(item.country);
    const posted = Date.parse(text(item.pubDate));
    const snippet = stripMarkup(text(item.description));
    return [{
      id: `${sourceId}:${canonicalJobUrl(url)}`, title: split?.[2]?.trim() ?? fullTitle, company: split?.[1]?.trim() ?? 'Company not listed',
      location: [region, country].filter(Boolean).join(' · ') || 'Remote', workMode: 'remote' as const,
      ...(text(item.type) ? { jobType: /contract/i.test(text(item.type)) ? 'contract' as const : /part/i.test(text(item.type)) ? 'part_time' as const : /full/i.test(text(item.type)) ? 'full_time' as const : 'unknown' as const } : {}),
      sourceId, sourceName, url, fetchedAt: now, ...(Number.isFinite(posted) ? { postedAt: posted } : {}), ...(snippet ? { snippet } : {}),
      tags: [text(item.category), ...text(item.skills).split(',').map((skill) => skill.trim())].filter(Boolean).slice(0, 8),
    }];
  });
}

export const weWorkRemotelyAdapter: SourceAdapter = {
  id: 'wwr',
  async fetch(source, context = {}) {
    // Category feeds can exceed the default 1.5 MB feed budget.
    const response = await fetchFeed(source.endpoint, { etag: source.etag, lastModified: source.lastModified }, { fetchImpl: context.fetchImpl, maxBytes: 3_000_000 });
    if (response.kind === 'not_modified') return { kind: 'not_modified' };
    if (response.kind === 'error') throw new Error(response.message);
    return { kind: 'ok', jobs: parseWwrFeed(response.text, source.id, source.displayName, context.now), ...(response.etag ? { etag: response.etag } : {}), ...(response.lastModified ? { lastModified: response.lastModified } : {}) };
  },
};
