import { matchTopics, type TopicRule, type TopicMode } from '../../core/topics';
import { parseFeed } from '../../adapters/feed';
import { fetchFeed } from '../../infra/http/client';
import { db } from '../../infra/storage/db';
import { upsertArticle } from '../../infra/storage/repositories';
import type { Article, Source } from '../../infra/storage/types';
import { cleanupExpiredArticles } from '../../infra/storage/retention';
import { rankArticle } from '../../core/rank';
import { rankedFeedCandidates } from '../../core/feed-discovery';
import { indexArticles } from '../search';
import { assignArticleClusters } from '../dedup/clusters';
import { keywordRelevance, suggestArticleTags } from '../tagging/keywords';
import { extractPageArticles } from '../sources/page-list';

export type IngestionResult = { sourceId: string; status: 'success' | 'not_modified' | 'error'; count: number; error?: string };
export type SourcePreview = { feedUrl: string; discovered: boolean; articles: Article[] };
export const DEFAULT_ARTICLE_AGE_HOURS = 48;
const ARTICLE_MAX_AGE_MS = DEFAULT_ARTICLE_AGE_HOURS * 60 * 60 * 1000;
/** A source's first successful sync looks back further, so weekly newsletters have something to show on day one. */
export const FIRST_SYNC_AGE_DAYS = 14;
const FIRST_SYNC_MAX_AGE_MS = FIRST_SYNC_AGE_DAYS * 24 * 60 * 60 * 1000;

type ResolvedFeed = { feedUrl: string; text: string; etag?: string; lastModified?: string };

async function resolveFeedFromPage(html: string, pageUrl: string, sourceId: string, options: { fetchImpl?: typeof fetch }): Promise<ResolvedFeed | undefined> {
  const parse = (text: string, baseUrl: string): Article[] => { try { return parseFeed(text, sourceId, Date.now(), baseUrl); } catch { return []; } };
  for (const candidate of rankedFeedCandidates(html, pageUrl).slice(0, 8)) {
    const result = await fetchFeed(candidate.url, {}, options);
    if (result.kind === 'ok' && parse(result.text, candidate.url).length > 0) return { feedUrl: candidate.url, text: result.text, ...(result.etag ? { etag: result.etag } : {}), ...(result.lastModified ? { lastModified: result.lastModified } : {}) };
  }
  return undefined;
}

/** Fetches and parses a candidate feed without writing anything to IndexedDB. */
export async function previewSource(feedUrl: string, siteUrl = feedUrl, options: { fetchImpl?: typeof fetch } = {}): Promise<SourcePreview> {
  const initial = await fetchFeed(feedUrl, {}, options);
  if (initial.kind === 'not_modified' || initial.kind === 'error') throw new Error(initial.kind === 'error' ? initial.message : 'The feed returned no preview content.');
  const parse = (text: string, baseUrl: string) => { try { return parseFeed(text, 'preview', Date.now(), baseUrl); } catch { return []; } };
  let articles = /<!doctype\s+html|<html[\s>]/i.test(initial.text) ? [] : parse(initial.text, feedUrl);
  let resolvedUrl = feedUrl;
  let discovered = false;
  if (articles.length === 0) {
    const resolved = await resolveFeedFromPage(initial.text, siteUrl, 'preview', options);
    if (!resolved) throw new Error('No RSS or Atom feed was found at this URL. Try the publisher’s feed URL.');
    articles = parse(resolved.text, resolved.feedUrl);
    resolvedUrl = resolved.feedUrl;
    discovered = true;
  }
  if (articles.length === 0) throw new Error('The URL responded, but no readable RSS or Atom entries were found.');
  return { feedUrl: resolvedUrl, discovered, articles: articles.slice(0, 5) };
}

export async function ingestSource(source: Source, topics: TopicRule[], mode: TopicMode, options: { fetchImpl?: typeof fetch; now?: number } = {}): Promise<IngestionResult> {
  const now = options.now ?? Date.now();
  const cutoff = now - (source.lastSuccessAt ? ARTICLE_MAX_AGE_MS : FIRST_SYNC_MAX_AGE_MS);
  const result = await fetchFeed(source.feedUrl, { etag: source.etag, lastModified: source.lastModified }, options);
  if (result.kind === 'not_modified') {
    await db.sources.update(source.id, { lastFetchedAt: Date.now(), lastError: undefined });
    return { sourceId: source.id, status: 'not_modified', count: 0 };
  }
  if (result.kind === 'error') {
    await db.sources.update(source.id, { lastFetchedAt: Date.now(), lastError: result.message });
    return { sourceId: source.id, status: 'error', count: 0, error: result.message };
  }
  let feedText = result.text;
  let resolvedFeedUrl = source.feedUrl;
  let resolvedCache = { etag: result.etag, lastModified: result.lastModified };
  const safeParse = (text: string, baseUrl: string) => { try { return parseFeed(text, source.id, Date.now(), baseUrl); } catch { return []; } };
  const looksLikeHtml = /<!doctype\s+html|<html[\s>]/i.test(feedText);
  let parsed = source.type === 'page' ? extractPageArticles(feedText, source.feedUrl, source.id) : looksLikeHtml ? [] : safeParse(feedText, source.feedUrl);
  if (parsed.length === 0 && source.type !== 'manual' && source.type !== 'page') {
    const resolved = await resolveFeedFromPage(feedText, source.siteUrl, source.id, options);
    if (resolved) { feedText = resolved.text; resolvedFeedUrl = resolved.feedUrl; resolvedCache = { etag: resolved.etag, lastModified: resolved.lastModified }; parsed = safeParse(feedText, resolved.feedUrl); }
  }
  // No feed anywhere: fall back to reading the posts listed on the page itself.
  if (parsed.length === 0 && looksLikeHtml && source.type !== 'manual') parsed = extractPageArticles(feedText, source.feedUrl, source.id);
  if (parsed.length === 0) {
    const message = 'The source responded, but no readable RSS or Atom entries were found.';
    await db.sources.update(source.id, { lastFetchedAt: Date.now(), lastError: message });
    return { sourceId: source.id, status: 'error', count: 0, error: message };
  }
  const eligible = parsed.flatMap((article) => {
    if (article.publishedAt === undefined || article.publishedAt < cutoff || article.publishedAt > now) return [];
    const tags = suggestArticleTags({ title: article.title, excerpt: article.excerpt, categories: article.tags });
    const match = matchTopics(article.title, article.excerpt, topics, mode);
    if (match.excluded || (mode === 'strict' && !match.included)) return [];
    const ranking = rankArticle({ title: article.title, excerpt: article.excerpt, imageUrl: article.imageUrl, publishedAt: article.publishedAt, matchedTopicIds: match.matchedTopicIds }, { sourcePriority: source.priority, keywordRelevance: keywordRelevance(article.title, article.excerpt, tags) });
    return [{ ...article, tags, matchedTopicIds: match.matchedTopicIds, matchedReasons: [...match.matchedReasons, ...ranking.reasons], score: ranking.score }];
  });
  await db.transaction('rw', db.sources, db.articles, db.articleStates, async () => {
    for (const article of eligible) await upsertArticle(article, { index: false });
    await db.sources.update(source.id, { feedUrl: resolvedFeedUrl, etag: resolvedCache.etag, lastModified: resolvedCache.lastModified, lastFetchedAt: Date.now(), lastSuccessAt: Date.now(), lastError: undefined });
  });
  // Batch: one cluster pass and one search-index write per source (was per article).
  const stored = await db.articles.where('canonicalUrl').anyOf(eligible.map((article) => article.canonicalUrl)).toArray();
  const order = new Map(eligible.map((article, index) => [article.canonicalUrl, index]));
  const storedIds = [...new Set(stored.sort((a, b) => (order.get(a.canonicalUrl) ?? 0) - (order.get(b.canonicalUrl) ?? 0)).map((article) => article.id))];
  await indexArticles(await assignArticleClusters(storedIds));
  return { sourceId: source.id, status: 'success', count: eligible.length };
}

export async function ingestEnabledSources(topics: TopicRule[], mode: TopicMode, options: { fetchImpl?: typeof fetch } = {}): Promise<{ runId: string; results: IngestionResult[] }> {
  const runId = crypto.randomUUID();
  const startedAt = Date.now();
  const allSources = await db.sources.toArray();
  const sources = allSources.filter((source) => source.enabled && source.type !== 'manual');
  const results: IngestionResult[] = [];
  const refreshOne = async (source: Source): Promise<IngestionResult> => { try { return await ingestSource(source, topics, mode, options); } catch (error) { const message = error instanceof Error ? error.message : 'Source refresh failed.'; await db.sources.update(source.id, { lastFetchedAt: Date.now(), lastError: message }); return { sourceId: source.id, status: 'error', count: 0, error: message }; } };
  for (let index = 0; index < sources.length; index += 4) results.push(...await Promise.all(sources.slice(index, index + 4).map(refreshOne)));
  await db.fetchRuns.put({ id: runId, startedAt, endedAt: Date.now(), sourceResults: Object.fromEntries(results.map((result) => [result.sourceId, { status: result.status, count: result.count, ...(result.error ? { error: result.error } : {}) }])) });
  return { runId, results };
}

export async function ingestConfiguredSources(options: { fetchImpl?: typeof fetch } = {}): Promise<{ runId: string; results: IngestionResult[] }> {
  const settings = await db.settings.get('settings');
  const topics = await db.topics.filter((topic) => topic.enabled).toArray();
  const result = await ingestEnabledSources(topics, settings?.topicMode ?? (topics.length > 0 ? 'strict' : 'source_only'), options);
  await cleanupExpiredArticles(settings?.retentionDays ?? 30);
  return result;
}
