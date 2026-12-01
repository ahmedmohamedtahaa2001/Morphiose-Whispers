import { beforeEach, describe, expect, it } from 'vitest';
import { liveArticleScore, rankArticle, recencyPoints } from '../src/core/rank';
import { db } from '../src/infra/storage/db';
import { upsertArticle } from '../src/infra/storage/repositories';
import { coveragePoints, displayReason, fatiguePenalty, rankForYou, READ_PENALTY, storyCoverage } from '../src/features/ranking/foryou';
import { diversifyArticles, TAG_REPEAT_PENALTY } from '../src/features/ranking/diversify';
import { trendingTags } from '../src/features/ranking/trending';
import { boostAgeFactor, buildProfile, personalizeFeed, signalWeight, type Feature } from '../src/features/ranking/taste';
import { dwellBucket, recordDwell } from '../src/features/ranking/adaptive';
import type { Article } from '../src/infra/storage/types';

const H = 3_600_000;
const D = 24 * H;
const NOW = Date.UTC(2026, 10, 30, 12);

const article = (id: string, patch: Partial<Article> = {}): Article => ({
  id, canonicalUrl: `https://example.com/${id}`, title: `Story ${id}`, fetchedAt: NOW, publishedAt: NOW, sourceIds: [`src-${id}`], matchedTopicIds: [], matchedReasons: [], score: 50, ...patch,
});

describe('live recency', () => {
  it('recomputes the recency part of a score for the current time', () => {
    const scoredAt = NOW - 7 * D;
    const { score } = rankArticle({ title: 'A practical guide to Shopify theme sections', publishedAt: scoredAt - H, matchedTopicIds: [] }, { now: scoredAt });
    const stale = article('old', { score, publishedAt: scoredAt - H, fetchedAt: scoredAt, scoredAt });
    expect(liveArticleScore(stale, scoredAt)).toBe(score);
    // A week later the fresh-at-ingestion recency (~40 points) is gone.
    expect(score - liveArticleScore(stale, NOW)).toBe(recencyPoints(scoredAt - H, scoredAt));
    expect(recencyPoints(scoredAt - H, NOW)).toBe(0);
  });

  it('treats records without scoredAt as scored when fetched (how older versions stored them)', () => {
    const legacy = article('legacy', { score: 70, publishedAt: NOW - 2 * D, fetchedAt: NOW - 2 * D });
    expect(liveArticleScore(legacy, NOW)).toBe(70 - recencyPoints(NOW - 2 * D, NOW - 2 * D) + recencyPoints(NOW - 2 * D, NOW));
  });

  it('leaves undated, unscored captures alone', () => {
    expect(liveArticleScore(article('capture', { score: 0, publishedAt: undefined }), NOW + 30 * D)).toBe(0);
  });
});

describe('re-syncing an article', () => {
  beforeEach(async () => { await db.delete(); await db.open(); });

  it('keeps the first-seen fetchedAt while refreshing score and content', async () => {
    await upsertArticle(article('a', { fetchedAt: 1_000, score: 40 }), { index: false });
    await upsertArticle(article('a', { fetchedAt: 9_000, score: 33, title: 'Updated headline', scoredAt: 9_000 }), { index: false });
    expect(await db.articles.get('a')).toMatchObject({ fetchedAt: 1_000, score: 33, title: 'Updated headline', scoredAt: 9_000 });
  });
});

describe('For you ranking', () => {
  it('ranks today’s story above an equally good one from last week', () => {
    const fresh = article('fresh', { score: 60, scoredAt: NOW });
    const old = article('old', { score: 60, publishedAt: NOW - 8 * D, fetchedAt: NOW - 8 * D, scoredAt: NOW - 8 * D });
    expect(rankForYou([old, fresh], { now: NOW }).map((item) => item.id)).toEqual(['fresh', 'old']);
  });

  it('sinks what you already read, using the snapshot of states it is given', () => {
    const ordered = rankForYou([article('read', { score: 70 }), article('unread', { score: 60 })], { now: NOW, states: { read: { state: 'read', saved: false } } });
    expect(ordered.map((item) => item.id)).toEqual(['unread', 'read']);
    expect(ordered[1]!.score).toBe(liveArticleScore(article('read', { score: 70 }), NOW) - READ_PENALTY);
    expect(ordered[1]!.matchedReasons).toContain('Already read');
  });

  it('fades cards shown in several sessions but never opened — unless saved or opened', () => {
    expect(fatiguePenalty({ n: 2, last: NOW })).toBe(0);
    expect(fatiguePenalty({ n: 4, last: NOW })).toBe(12);
    expect(fatiguePenalty({ n: 40, last: NOW })).toBe(24);
    const seen = { n: 6, last: NOW };
    const ignored = rankForYou([article('ignored', { score: 70 }), article('other', { score: 60 })], { now: NOW, impressions: { ignored: seen } });
    expect(ignored[0]!.id).toBe('other');
    const saved = rankForYou([article('saved', { score: 70 }), article('other', { score: 60 })], { now: NOW, impressions: { saved: seen }, states: { saved: { state: 'unread', saved: true } } });
    expect(saved[0]!.id).toBe('saved');
  });

  it('boosts stories several of your sources covered, and says so', () => {
    const cluster = [article('a', { clusterId: 'c1', sourceIds: ['s1'] }), article('b', { clusterId: 'c1', sourceIds: ['s2'] }), article('c', { clusterId: 'c1', sourceIds: ['s3', 'manual'] })];
    expect(storyCoverage(cluster).get('a')).toBe(3);
    expect(coveragePoints(3)).toBe(12);
    const ranked = rankForYou([...cluster, article('solo', { score: 58 })], { now: NOW });
    expect(ranked.find((item) => item.id === 'a')!.matchedReasons[0]).toBe('Covered by 3 of your sources');
    expect(ranked.find((item) => item.id === 'solo')!.matchedReasons).not.toContain('Covered by 1 of your sources');
  });

  it('shows a human reason on cards instead of the score breakdown', () => {
    expect(displayReason(['recency +38', 'source priority +0', 'Shopify: matched “liquid”'])).toBe('Shopify: matched “liquid”');
    expect(displayReason(['recency +38'])).toBeUndefined();
  });
});

describe('topic diversity', () => {
  const run = [article('n1', { score: 90, tags: ['n8n'] }), article('n2', { score: 89, tags: ['n8n'] }), article('n3', { score: 88, tags: ['n8n'] }), article('ai', { score: 85, tags: ['AI'] })];
  it('is off by default (existing ordering unchanged)', () => {
    expect(diversifyArticles(run).map((item) => item.id)).toEqual(['n1', 'n2', 'n3', 'ai']);
  });
  it('breaks up a run of the same lead topic when enabled', () => {
    // After one n8n story the next costs 7 points (89 → 82), so the AI story (85) moves up between them.
    expect(diversifyArticles(run, { tagPenalty: TAG_REPEAT_PENALTY }).map((item) => item.id)).toEqual(['n1', 'ai', 'n2', 'n3']);
  });
});

describe('trending in your sources', () => {
  const at = (hoursAgo: number) => NOW - hoursAgo * H;
  const history = Array.from({ length: 6 }, (_, day) => article(`h${day}`, { publishedAt: at(30 + day * 24), fetchedAt: at(30 + day * 24), tags: ['Marketing'], sourceIds: ['s1', 's2', 's3', 's4'] }));

  it('flags a tag several different sources picked up today, far above their usual rate', () => {
    const burst = ['a', 'b', 'c', 'd'].map((source, index) => article(`n8n-${source}`, { publishedAt: at(index + 1), fetchedAt: at(index + 1), tags: ['n8n 2.0'], sourceIds: [source] }));
    const trends = trendingTags([...history, ...burst], { now: NOW });
    expect(trends.map((trend) => trend.label)).toEqual(['n8n 2.0']);
    expect(trends[0]).toMatchObject({ sources: 4, baseline: 0 });
  });

  it('does not flag an always-busy tag, a single prolific source, or anything without history', () => {
    const busyToday = ['s1', 's2', 's3', 's4'].map((source) => article(`m-${source}`, { publishedAt: at(2), fetchedAt: at(2), tags: ['Marketing'], sourceIds: [source] }));
    const oneBlog = Array.from({ length: 8 }, (_, index) => article(`spam-${index}`, { publishedAt: at(index + 1), fetchedAt: at(index + 1), tags: ['Crypto'], sourceIds: ['loud-blog'] }));
    expect(trendingTags([...history, ...busyToday, ...oneBlog], { now: NOW })).toEqual([]);
    const burst = ['a', 'b', 'c'].map((source) => article(`x-${source}`, { publishedAt: at(1), fetchedAt: at(1), tags: ['Launch'], sourceIds: [source] }));
    expect(trendingTags(burst, { now: NOW })).toEqual([]);
  });

  it('dates backfilled posts by publish time, so a first sync does not look like a burst', () => {
    const backfill = ['a', 'b', 'c', 'd'].map((source, index) => article(`bf-${source}`, { publishedAt: at(48 + index * 24), fetchedAt: NOW, tags: ['Shopify'], sourceIds: [source] }));
    expect(trendingTags([...history, ...backfill], { now: NOW })).toEqual([]);
  });
});

describe('concept vocabulary', () => {
  it('can now learn the digest library’s core subjects — including n8n, which keywords skip (under 4 letters)', async () => {
    const { isConceptTag, conceptTags } = await import('../src/features/tagging/keywords');
    expect(['n8n', 'Zapier & Make', 'Claude', 'ChatGPT', 'Shopify themes', 'DTC brands', 'No-code'].every(isConceptTag)).toBe(true);
    expect(conceptTags({ title: 'Building an n8n workflow with Claude Code' })).toEqual(expect.arrayContaining(['n8n', 'Claude']));
    // Ambiguous words are not concepts on their own.
    expect(conceptTags({ title: 'Apple’s Liquid Glass and the notion of make-believe design' })).not.toEqual(expect.arrayContaining(['Shopify themes']));
  });
});

describe('reading time as a taste signal', () => {
  beforeEach(async () => { await db.delete(); await db.open(); });

  it('weights an opened article by how long it was read', () => {
    const base = { kind: 'opened' as const, count: 1, updatedAt: NOW };
    expect(signalWeight({ ...base, dwellBucket: 3 }, NOW) / signalWeight(base, NOW)).toBe(2.5);
    expect([5, 30, 120, 600].map(dwellBucket)).toEqual([0, 1, 2, 3]);
    const features = new Map<string, Feature[]>([['a', [{ key: 'tag:liquid', kind: 'tag', label: 'Liquid' }]]]);
    const skim = buildProfile({ signals: [{ id: 'a:opened', articleId: 'a', ...base }], featuresByArticle: features, now: NOW });
    const deep = buildProfile({ signals: [{ id: 'a:opened', articleId: 'a', ...base, dwellBucket: 3 }], featuresByArticle: features, now: NOW });
    expect(deep.interests.get('tag:liquid')!.strength).toBeGreaterThan(skim.interests.get('tag:liquid')!.strength);
  });

  it('records dwell on the existing open without counting the open twice, and never lowers it', async () => {
    await db.signals.put({ id: 'x:opened', articleId: 'x', kind: 'opened', count: 1, updatedAt: 1 });
    await recordDwell('x', 200);
    expect(await db.signals.get('x:opened')).toMatchObject({ count: 1, dwellBucket: 3 });
    await recordDwell('x', 5);
    expect((await db.signals.get('x:opened'))!.dwellBucket).toBe(3);
  });

  it('fades interest boosts on old articles when asked to', () => {
    expect(boostAgeFactor({ publishedAt: NOW, fetchedAt: NOW }, NOW)).toBe(1);
    expect(boostAgeFactor({ publishedAt: NOW - 7 * D, fetchedAt: NOW - 7 * D }, NOW)).toBe(0.5);
    expect(boostAgeFactor({ publishedAt: NOW - 60 * D, fetchedAt: NOW - 60 * D }, NOW)).toBe(0.4);
    const profile = buildProfile({ signals: [{ id: 's:saved', articleId: 's', kind: 'saved', count: 3, updatedAt: NOW }], featuresByArticle: new Map([['s', [{ key: 'tag:shopify', kind: 'tag', label: 'Shopify' }]]]), now: NOW });
    const old = article('old', { tags: ['Shopify'], score: 40, publishedAt: NOW - 10 * D, fetchedAt: NOW - 10 * D });
    const plain = personalizeFeed([old], profile, { now: NOW })[0]!.personalBoost!;
    const faded = personalizeFeed([old], profile, { now: NOW, boostAgeDecay: true })[0]!.personalBoost!;
    expect(plain).toBeGreaterThan(0);
    expect(faded).toBe(Math.round(plain * boostAgeFactor(old, NOW)));
  });
});

describe('trending groups synonyms', () => {
  it('counts "Facebook ads" and "Meta Ads" as one subject', () => {
    const H2 = 3_600_000; const NOW2 = Date.UTC(2026, 10, 30, 12);
    const mk = (id: string, hoursAgo: number, tags: string[], sourceIds: string[]) => ({ id, tags, sourceIds, publishedAt: NOW2 - hoursAgo * H2, fetchedAt: NOW2 - hoursAgo * H2 });
    const history = Array.from({ length: 5 }, (_, day) => mk(`h${day}`, 30 + day * 24, ['Marketing'], ['s1']));
    const today = [mk('a', 1, ['Facebook ads'], ['x']), mk('b', 2, ['Meta Ads'], ['y']), mk('c', 3, ['facebook advertising'], ['z'])];
    const trends = trendingTags([...history, ...today], { now: NOW2 });
    expect(trends).toHaveLength(1);
    expect(trends[0]).toMatchObject({ label: 'Meta Ads', sources: 3 });
  });
});
