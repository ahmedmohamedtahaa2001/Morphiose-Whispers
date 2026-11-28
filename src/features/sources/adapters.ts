import { parseFeed } from '../../adapters/feed';
import { discoverFeedLinks } from '../../core/feed-discovery';
import { fetchFeed } from '../../infra/http/client';
import type { Article, Source } from '../../infra/storage/types';

export type Candidate = { url: string; title?: string; type: 'rss' | 'atom' };
export type AdapterContext = { fetchImpl?: typeof fetch };
export interface SourceAdapter {
  id: string;
  matches(url: string): boolean;
  discover(url: string, ctx?: AdapterContext): Promise<Candidate[]>;
  fetch(source: Source, ctx?: AdapterContext): Promise<Article[]>;
}

export const RssAdapter: SourceAdapter = {
  id: 'rss-atom',
  matches: (url) => /^https?:\/\//i.test(url),
  async discover(url, ctx = {}) {
    const response = await fetchFeed(url, {}, ctx);
    if (response.kind !== 'ok') return [];
    return discoverFeedLinks(response.text, url);
  },
  async fetch(source, ctx = {}) {
    const response = await fetchFeed(source.feedUrl, { etag: source.etag, lastModified: source.lastModified }, ctx);
    if (response.kind !== 'ok') return [];
    return parseFeed(response.text, source.id, Date.now(), source.feedUrl);
  },
};

export const sourceAdapters: SourceAdapter[] = [RssAdapter];
