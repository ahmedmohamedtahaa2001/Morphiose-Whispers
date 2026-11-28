// @vitest-environment node
/**
 * Live feed audit for the curated source library. Skipped unless LIVE_NET=1.
 *   LIVE_NET=1 pnpm vitest run tests/live/feed-audit.live.test.ts
 * Checks every library URL not yet in FEED_AUDIT (AUDIT_ALL=1 re-checks all):
 * platform convention → the page itself → declared <link rel="alternate"> → conventional paths.
 * A source is accepted only when the app's own parser reads at least one entry.
 * Rewrites src/features/sources/feed-audit.ts and prints a report (AUDIT_REPORT=/file.json saves it).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DEFAULT_SOURCES } from '../../src/features/sources/defaults';
import { FEED_AUDIT } from '../../src/features/sources/feed-audit';
import { DIGEST_SOURCES } from '../../src/features/sources/digest-sources';

const DIGEST_URLS = new Set(DIGEST_SOURCES.map((source) => source.url));
const PAGE_URLS = new Set(DIGEST_SOURCES.filter((source) => source.type === 'page').map((source) => source.url));
import { fetchFeed } from '../../src/infra/http/client';
import { parseFeed } from '../../src/adapters/feed';
import { platformFeedUrl, rankedFeedCandidates } from '../../src/core/feed-discovery';

const UA = 'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Mobile Safari/537.36 MORPHIOSE-feed-audit';
const fetchImpl: typeof fetch = (input, init) => fetch(input, { ...init, headers: { ...(init?.headers as Record<string, string> ?? {}), 'User-Agent': UA } });

type Verdict = { url: string; group: string; name: string; feed: string | null; entries: number; newest?: string; note?: string };

async function tryFeed(url: string): Promise<{ entries: number; newest?: number; html?: string }> {
  const result = await fetchFeed(url, {}, { fetchImpl, timeoutMs: 15_000 });
  if (result.kind !== 'ok') return { entries: 0 };
  const looksHtml = /<!doctype\s+html|<html[\s>]/i.test(result.text.slice(0, 2000));
  if (looksHtml) return { entries: 0, html: result.text };
  let items: ReturnType<typeof parseFeed> = [];
  try { items = parseFeed(result.text, 'audit', Date.now(), url); } catch { /* not a feed */ }
  const newest = Math.max(0, ...items.map((item) => item.publishedAt ?? 0));
  return { entries: items.length, ...(newest ? { newest } : {}) };
}

async function audit(url: string): Promise<{ feed: string | null; entries: number; newest?: number }> {
  if (PAGE_URLS.has(url)) return { feed: url, entries: 0 }; // 'page' sources are read from the page itself
  const platform = platformFeedUrl(url);
  if (platform) { const hit = await tryFeed(platform); if (hit.entries) return { feed: platform, ...hit }; }
  const page = await tryFeed(url);
  if (page.entries) return { feed: url, ...page };
  for (const candidate of rankedFeedCandidates(page.html ?? '', url).slice(0, 10)) {
    if (candidate.url === platform || candidate.url === url) continue;
    const hit = await tryFeed(candidate.url);
    if (hit.entries) return { feed: candidate.url, ...hit };
  }
  return { feed: null, entries: 0 };
}

describe.skipIf(!process.env.LIVE_NET)('curated library feed audit', () => {
  it('resolves every library page to a verified feed or "website only"', async () => {
    const seen = new Set<string>();
    const todo = DEFAULT_SOURCES.filter((source) => { if (seen.has(source.url)) return false; seen.add(source.url); return process.env.AUDIT_ALL === '1' || !(source.url in FEED_AUDIT) || (process.env.AUDIT_RETRY_NULL === '1' && FEED_AUDIT[source.url] === null && DIGEST_URLS.has(source.url)); });
    const verdicts: Verdict[] = [];
    for (let index = 0; index < todo.length; index += 6) {
      verdicts.push(...await Promise.all(todo.slice(index, index + 6).map(async (source): Promise<Verdict> => {
        try { const result = await audit(source.url); return { url: source.url, group: source.group, name: source.displayName, feed: result.feed, entries: result.entries, ...(result.newest ? { newest: new Date(result.newest).toISOString().slice(0, 10) } : {}) }; }
        catch (error) { return { url: source.url, group: source.group, name: source.displayName, feed: null, entries: 0, note: error instanceof Error ? error.message : 'error' }; }
      })));
    }
    for (const verdict of verdicts) console.log(`${verdict.feed ? '✓' : '·'} ${verdict.group.padEnd(32)} ${verdict.name.padEnd(48)} ${verdict.feed ? `${String(verdict.entries).padStart(3)} entries · newest ${verdict.newest ?? '?'} · ${verdict.feed}` : 'website only'}`);
    if (process.env.AUDIT_REPORT) writeFileSync(process.env.AUDIT_REPORT, JSON.stringify(verdicts, null, 1));

    const merged: Record<string, string | null> = { ...FEED_AUDIT };
    for (const verdict of verdicts) merged[verdict.url] = verdict.feed;
    const file = path.join(process.cwd(), 'src/features/sources/feed-audit.ts');
    const header = readFileSync(file, 'utf8').split('export const FEED_AUDITED_AT')[0];
    const body = Object.keys(merged).sort().map((key) => `  ${JSON.stringify(key)}: ${JSON.stringify(merged[key])},`).join('\n');
    writeFileSync(file, `${header}export const FEED_AUDITED_AT = '${new Date().toISOString().slice(0, 10)}';\nexport const FEED_AUDIT: Readonly<Record<string, string | null>> = {\n${body}\n};\n`);
    console.log(`AUDIT ${verdicts.length} checked · ${verdicts.filter((verdict) => verdict.feed).length} with feeds · ${verdicts.filter((verdict) => !verdict.feed).length} website only`);
    expect(verdicts.length).toBeGreaterThan(0);
  }, 900_000);
});
