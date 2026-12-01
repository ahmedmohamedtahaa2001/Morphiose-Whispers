import { beforeEach, describe, expect, it } from 'vitest';
import { addSource, removeSource, updateSource, upsertArticle, updateArticleState } from '../src/infra/storage/repositories';
import Dexie from 'dexie';
import { db, SignalDatabase } from '../src/infra/storage/db';

describe('local storage repositories', () => {
  beforeEach(async () => { await db.delete(); await db.open(); });

  it('persists only validated public sources', async () => {
    const source = await addSource({ feedUrl: 'https://example.com/feed.xml', siteUrl: 'https://example.com', displayName: 'Example', type: 'rss' });
    expect(source.enabled).toBe(true);
    expect(await db.sources.count()).toBe(1);
  });

  it('supports disabling and removing an approved source', async () => {
    const source = await addSource({ feedUrl: 'https://example.com/feed.xml', siteUrl: 'https://example.com', displayName: 'Example', type: 'rss' });
    await updateSource(source.id, { enabled: false });
    expect((await db.sources.get(source.id))?.enabled).toBe(false);
    await removeSource(source.id);
    expect(await db.sources.get(source.id)).toBeUndefined();
  });

  it('creates default article state and preserves it during article upserts', async () => {
    const article = { id: 'article-1', canonicalUrl: 'https://example.com/story', title: 'A story', fetchedAt: 1, sourceIds: ['source-1'], matchedTopicIds: [], matchedReasons: [], score: 1 };
    await upsertArticle(article);
    await updateArticleState(article.id, { saved: true });
    expect((await db.articleStates.get(article.id))?.saved).toBe(true);
  });

  it('updates article state without deleting the article', async () => {
    await upsertArticle({ id: 'article-2', canonicalUrl: 'https://example.com/2', title: 'Two', fetchedAt: 1, sourceIds: [], matchedTopicIds: [], matchedReasons: [], score: 0 });
    await updateArticleState('article-2', { state: 'read' });
    expect(await db.articles.get('article-2')).toBeTruthy();
  });

  it('supports reversible hidden state without deleting the article', async () => {
    await upsertArticle({ id: 'article-hidden', canonicalUrl: 'https://example.com/hidden', title: 'Hidden', fetchedAt: 1, sourceIds: [], matchedTopicIds: [], matchedReasons: [], score: 0 });
    await updateArticleState('article-hidden', { state: 'hidden' });
    expect((await db.articleStates.get('article-hidden'))?.state).toBe('hidden');
    await updateArticleState('article-hidden', { state: 'unread' });
    expect((await db.articleStates.get('article-hidden'))?.state).toBe('unread');
    expect(await db.articles.get('article-hidden')).toBeTruthy();
  });

  it('deduplicates by canonical URL while retaining source provenance', async () => {
    const base = { canonicalUrl: 'https://example.com/shared', title: 'Shared', fetchedAt: 1, matchedTopicIds: [], matchedReasons: [], score: 1 };
    await upsertArticle({ ...base, id: 'a', sourceIds: ['source-a'] });
    await upsertArticle({ ...base, id: 'b', sourceIds: ['source-b'] });
    expect(await db.articles.count()).toBe(1);
    expect((await db.articles.toArray())[0]?.sourceIds).toEqual(['source-a', 'source-b']);
  });

  it('migrates publisher tags from a real v8 database without touching article state', async () => {
    const name = `signal-tags-${crypto.randomUUID()}`;
    const legacy = new Dexie(name);
    legacy.version(8).stores({ articles: 'id, canonicalUrl, fetchedAt, score, clusterId, *sourceIds, *matchedTopicIds', articleStates: 'articleId', sources: 'id', topics: 'id', settings: 'id', fetchRuns: 'id', syncOutbox: 'id', digests: 'id', searchIndex: 'id', signals: 'id', articleContent: 'articleId' });
    await legacy.open();
    await legacy.table('articles').put({ id: 'tagged', canonicalUrl: 'https://example.com/tagged', title: 'Tagged', fetchedAt: 1, sourceIds: [], matchedTopicIds: [], matchedReasons: [], score: 1, tags: [' Commerce ', '', 'Commerce', 42] });
    await legacy.table('articleStates').put({ articleId: 'tagged', state: 'read', saved: true, lastUpdatedAt: 2 });
    legacy.close();
    const migrated = new SignalDatabase(name);
    await migrated.open();
    expect((await migrated.articles.get('tagged'))?.tags).toEqual(['Commerce']);
    expect(await migrated.articleStates.get('tagged')).toMatchObject({ state: 'read', saved: true });
    await migrated.delete();
  });

  it('indexes existing offline downloads when upgrading to v14, leaving plain reader copies out', async () => {
    const name = `signal-offline-${crypto.randomUUID()}`;
    const legacy = new Dexie(name);
    legacy.version(13).stores({ articles: 'id', articleStates: 'articleId', articleContent: 'articleId, extractedAt' });
    await legacy.open();
    await legacy.table('articleContent').bulkPut([
      { articleId: 'downloaded', url: 'https://example.com/a', title: 'A', text: 'hello world', html: '<p>hello world</p>', readingMinutes: 3, extractedAt: 1, offline: true, offlineAt: 50, offlineBytes: 1234, offlineImages: { kept: 2, total: 3 } },
      { articleId: 'cached-only', url: 'https://example.com/b', title: 'B', text: 'text', readingMinutes: 1, extractedAt: 1 },
    ]);
    legacy.close();
    const migrated = new SignalDatabase(name);
    await migrated.open();
    expect(await migrated.offlineMeta.toArray()).toEqual([{ articleId: 'downloaded', offlineAt: 50, bytes: 1234, readingMinutes: 3, images: { kept: 2, total: 3 } }]);
    expect(await migrated.articleContent.count()).toBe(2);
    await migrated.delete();
  });
});

describe('curated library feed audit', () => {
  it('seeds verified feed URLs and flags website-only entries', async () => {
    const { ensureDefaultSources, auditedFeed } = await import('../src/features/sources/defaults');
    const { FEED_AUDIT } = await import('../src/features/sources/feed-audit');
    const { db } = await import('../src/infra/storage/db');
    await db.delete(); await db.open();
    await ensureDefaultSources();
    const sources = await db.sources.toArray();
    const websiteOnly = sources.filter((source) => source.noFeed);
    const { DEFAULT_SOURCES, normalizeSourcePage } = await import('../src/features/sources/defaults');
    // Several library URLs can normalize to the same page: count distinct pages, and 'page' sources are never website-only.
    const firstPerPage = new Map<string, (typeof DEFAULT_SOURCES)[number]>();
    for (const item of DEFAULT_SOURCES) if (!firstPerPage.has(normalizeSourcePage(item.url))) firstPerPage.set(normalizeSourcePage(item.url), item);
    const nullPages = [...firstPerPage.values()].filter((item) => item.type !== 'page' && auditedFeed(item.url) === null);
    expect(websiteOnly.length).toBe(nullPages.length);
    const pageSource = sources.find((source) => source.displayName === 'Josh Pocock');
    expect(pageSource).toMatchObject({ type: 'page', feedUrl: 'https://joshpocock.com/blog' });
    expect(pageSource?.noFeed).toBeFalsy();
    const withFeed = Object.entries(FEED_AUDIT).find(([, feed]) => feed && feed !== Object.keys(FEED_AUDIT)[0]);
    expect(auditedFeed(withFeed![0])).toBe(withFeed![1]);
    expect(sources.some((source) => source.feedUrl === withFeed![1])).toBe(true);
    expect(sources.every((source) => source.noFeed ? true : !Object.prototype.hasOwnProperty.call(source, 'noFeed') || source.noFeed === false)).toBe(true);
  });
});
