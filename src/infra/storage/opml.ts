import { validateSourceUrl } from '../../core/source-url';
import type { Source } from './types';

function escape(value: string): string { return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

export function exportOpml(sources: Source[]): string {
  const outlines = sources.map((source) => `    <outline text="${escape(source.displayName)}" title="${escape(source.displayName)}" type="rss" xmlUrl="${escape(source.feedUrl)}" htmlUrl="${escape(source.siteUrl)}" />`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0"><head><title>SIGNAL subscriptions</title></head><body>\n${outlines}\n</body></opml>`;
}

export type OpmlSource = Pick<Source, 'displayName' | 'feedUrl' | 'siteUrl' | 'type'>;

export function importOpml(xml: string): OpmlSource[] {
  const document = new DOMParser().parseFromString(xml, 'text/xml');
  return [...document.querySelectorAll('outline[xmlUrl]')].flatMap((node) => {
    const feedUrl = node.getAttribute('xmlUrl') ?? '';
    const validFeed = validateSourceUrl(feedUrl);
    if (!validFeed.ok) return [];
    const siteValue = node.getAttribute('htmlUrl') || new URL(feedUrl).origin;
    const validSite = validateSourceUrl(siteValue);
    if (!validSite.ok) return [];
    return [{ displayName: node.getAttribute('title') || node.getAttribute('text') || validFeed.url.hostname, feedUrl: validFeed.url.href, siteUrl: validSite.url.href, type: 'rss' as const }];
  });
}
