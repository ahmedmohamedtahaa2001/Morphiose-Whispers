import { validateSourceUrl } from './source-url';

export type FeedLink = { url: string; type: 'rss' | 'atom'; title?: string };

function attribute(tag: string, name: string): string | undefined {
  const match = tag.match(new RegExp(`${name}\\s*=\\s*["']([^"']+)["']`, 'i'));
  return match?.[1];
}

export function discoverFeedLinks(html: string, pageUrl: string): FeedLink[] {
  const base = validateSourceUrl(pageUrl);
  if (!base.ok) return [];
  const links = typeof DOMParser !== 'undefined'
    ? [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll('link[rel~="alternate"]')].map((node) => ({ rel: node.getAttribute('rel') ?? '', type: node.getAttribute('type') ?? '', href: node.getAttribute('href') ?? undefined, title: node.getAttribute('title') ?? undefined }))
    : [...html.matchAll(/<link\b[^>]*>/gi)].map(([tag]) => ({ rel: attribute(tag, 'rel') ?? '', type: attribute(tag, 'type') ?? '', href: attribute(tag, 'href'), title: attribute(tag, 'title') }));
  return links.flatMap((link) => {
    const type = link.type.toLocaleLowerCase();
    const resolved = link.href ? validateSourceUrl(new URL(link.href, base.url).href) : null;
    if (!link.rel.toLocaleLowerCase().split(/\s+/).includes('alternate') || !resolved?.ok || !['application/rss+xml', 'application/atom+xml', 'application/xml', 'text/xml'].includes(type)) return [];
    return [{ url: resolved.url.href, type: type.includes('atom') ? 'atom' : 'rss', ...(link.title ? { title: link.title } : {}) } satisfies FeedLink];
  }).sort((a, b) => feedLinkScore(b) - feedLinkScore(a));
}

function feedLinkScore(link: FeedLink): number {
  const value = `${link.title ?? ''} ${link.url}`.toLocaleLowerCase();
  return (value.includes('rss') ? 4 : 0) + (value.includes('atom') ? 3 : 0) + (value.includes('feed') ? 2 : 0) + (link.title ? 1 : 0);
}

/**
 * Returns conventional feed locations for sites that do not advertise their
 * feed in HTML. These are candidates only; callers must fetch and validate the
 * response before accepting one.
 */
export function conventionalFeedLinks(pageUrl: string): FeedLink[] {
  const validated = validateSourceUrl(pageUrl);
  if (!validated.ok) return [];
  const origin = validated.url.origin;
  const path = validated.url.pathname.replace(/\/+$/, '');
  const paths = [
    `${path}/feed`,
    `${path}/rss`,
    `${path}/feed.xml`,
    `${path}/atom.xml`,
    '/feed',
    '/rss',
    '/feed.xml',
    '/atom.xml',
  ];
  return [...new Set(paths)].map((candidate): FeedLink => ({ url: new URL(candidate || '/', origin).href, type: candidate.includes('atom') ? 'atom' : 'rss' }));
}

export function rankedFeedCandidates(html: string, pageUrl: string): FeedLink[] {
  const declared = discoverFeedLinks(html, pageUrl);
  const declaredUrls = new Set(declared.map((link) => link.url));
  return [...declared, ...conventionalFeedLinks(pageUrl).filter((link) => !declaredUrls.has(link.url))];
}
