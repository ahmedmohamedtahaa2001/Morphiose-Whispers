import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/infra/storage/db';
import type { Article, BehaviorSignal } from '../src/infra/storage/types';
import { articleFeatures, buildProfile, EXPLORE_EVERY, HALF_LIFE_DAYS, loadTasteProfile, personalBoost, personalizeFeed, resetTaste, setInterestPreference, signalWeight, titleKeywords, updateTasteSettings, type Feature } from '../src/features/ranking/taste';
import { recordBehaviorSignal } from '../src/features/ranking/adaptive';
import { exportSignalData, importSignalData } from '../src/infra/storage/backup';

const NOW = Date.UTC(2026, 10, 28);
let n = 0;
function article(title: string, tags: string[] = [], source = 'src-a', score = 50): Article {
  n += 1;
  return { id: `a${n}`, canonicalUrl: `https://x.dev/${n}`, title, tags, fetchedAt: NOW - n, sourceIds: [source], matchedTopicIds: [], matchedReasons: [], score };
}
const sig = (articleId: string, kind: BehaviorSignal['kind'], updatedAt = NOW, count = 1): BehaviorSignal => ({ id: `${articleId}:${kind}`, articleId, kind, count, updatedAt });
const featuresOf = (...articles: Article[]) => new Map<string, Feature[]>(articles.map((item) => [item.id, articleFeatures(item)]));

describe('taste model — learning', () => {
  it('extracts topic, tag, source and keyword features without stopwords', () => {
    const keys = articleFeatures({ ...article('How to build Shopify checkout apps', ['Shopify']), matchedTopicIds: ['t1'] }).map((f) => f.key);
    expect(keys).toEqual(expect.arrayContaining(['topic:t1', 'tag:shopify', 'source:src-a', 'keyword:shopify', 'keyword:checkout']));
    expect(titleKeywords('How to build the best guide')).toEqual(['build']);
    expect(articleFeatures(article('x', ['Theme Spe Trick'])).some((f) => f.key.startsWith('tag:'))).toBe(false);
  });

  it('decays old behavior with a half-life', () => {
    expect(signalWeight(sig('x', 'saved', NOW), NOW)).toBeCloseTo(4);
    expect(signalWeight(sig('x', 'saved', NOW - HALF_LIFE_DAYS * 86_400_000), NOW)).toBeCloseTo(2);
  });

  it('generalizes a save to unseen articles that share its interests', () => {
    const liked = article('Shopify theme performance', ['Shopify']);
    const profile = buildProfile({ signals: [sig(liked.id, 'saved')], featuresByArticle: featuresOf(liked), now: NOW });
    const unseenShopify = article('Shopify markets launch', ['Shopify'], 'src-b');
    const unrelated = article('Football transfer news', ['Sports'], 'src-c');
    expect(personalBoost(unseenShopify, profile).boost).toBeGreaterThan(0);
    expect(personalBoost(unseenShopify, profile).reasons[0]).toBe('Because you like Shopify');
    expect(personalBoost(unrelated, profile).boost).toBe(0);
  });

  it('learns dislikes from hide / less-like-this and penalizes them', () => {
    const disliked = article('Crypto pump news', ['Crypto'], 'src-z');
    const profile = buildProfile({ signals: [sig(disliked.id, 'less_like_this'), sig(disliked.id, 'hidden')], featuresByArticle: featuresOf(disliked), now: NOW });
    expect(personalBoost(article('Crypto weekly', ['Crypto']), profile).boost).toBeLessThan(0);
  });

  it('ignores single-occurrence keywords as noise but learns repeated ones', () => {
    const a = article('Hydrogen storefront tips');
    const once = buildProfile({ signals: [sig(a.id, 'opened')], featuresByArticle: featuresOf(a), now: NOW });
    expect(once.interests.has('keyword:hydrogen')).toBe(false);
    const twice = buildProfile({ signals: [sig(a.id, 'opened', NOW, 2)], featuresByArticle: featuresOf(a), now: NOW });
    expect(twice.interests.has('keyword:hydrogen')).toBe(true);
  });

  it('pins override learning and mutes override likes; reset ignores earlier signals', () => {
    const a = article('React server components', ['React']);
    const profile = buildProfile({ signals: [sig(a.id, 'saved')], featuresByArticle: featuresOf(a), settings: { id: 'taste', enabled: true, pinned: ['tag:seo'], muted: ['tag:react'] }, now: NOW });
    expect(profile.interests.get('tag:seo')).toMatchObject({ strength: 1, pinned: true });
    expect(personalBoost(article('React hooks', ['React']), profile).reasons).toContain('Muted: React');
    const reset = buildProfile({ signals: [sig(a.id, 'saved', NOW - 1000)], featuresByArticle: featuresOf(a), settings: { id: 'taste', enabled: true, pinned: [], muted: [], resetAt: NOW - 10 }, now: NOW });
    expect(reset.interests.size).toBe(0);
  });

  it('caps boosts so personalization cannot drown everything else', () => {
    const a = { ...article('Shopify Shopify', ['Shopify', 'E-commerce']), matchedTopicIds: ['t1'] };
    const profile = buildProfile({ signals: [sig(a.id, 'more_like_this', NOW, 50), sig(a.id, 'saved', NOW, 50)], featuresByArticle: featuresOf(a), now: NOW });
    expect(personalBoost(a, profile).boost).toBeLessThanOrEqual(80);
  });
});

describe('taste model — ranking', () => {
  it('brings liked topics to the top and is a no-op when disabled', () => {
    const liked = article('Shopify checkout', ['Shopify']);
    const profile = buildProfile({ signals: [sig(liked.id, 'saved', NOW, 3)], featuresByArticle: featuresOf(liked), now: NOW });
    const feed = [article('General tech news', ['Tech'], 'src-x', 70), article('Shopify apps roundup', ['Shopify'], 'src-y', 40)];
    expect(personalizeFeed(feed, profile)[0]?.title).toBe('Shopify apps roundup');
    expect(personalizeFeed(feed, { ...profile, enabled: false })[0]?.title).toBe('General tech news');
  });

  it('reserves exploration slots for strong articles outside known interests', () => {
    const liked = article('Shopify', ['Shopify']);
    const profile = buildProfile({ signals: [sig(liked.id, 'saved', NOW, 3)], featuresByArticle: featuresOf(liked), now: NOW });
    const feed = [...Array.from({ length: 10 }, (_, i) => article(`Shopify item ${i}`, ['Shopify'], 'src-s', 30)), article('Rust compiler deep dive', ['Rust'], 'src-r', 60)];
    const ordered = personalizeFeed(feed, profile);
    expect(ordered[EXPLORE_EVERY - 1]).toMatchObject({ title: 'Rust compiler deep dive', explore: true });
    expect(ordered[EXPLORE_EVERY - 1]?.matchedReasons[0]).toBe('Exploring beyond your usual interests');
  });
});

describe('taste model — persistence', () => {
  beforeEach(async () => { await db.delete(); await db.open(); });

  it('learns from recorded signals end to end, and settings round-trip through backups', async () => {
    const a = article('Shopify Plus migration', ['Shopify']);
    await db.articles.put(a);
    await recordBehaviorSignal(a.id, 'saved');
    expect((await loadTasteProfile()).interests.get('tag:shopify')?.strength).toBeGreaterThan(0);
    await setInterestPreference('tag:seo', 'pin');
    await updateTasteSettings({ enabled: false });
    const backup = await exportSignalData();
    await db.delete(); await db.open();
    await importSignalData(JSON.parse(JSON.stringify(backup)));
    const restored = await loadTasteProfile();
    expect(restored.enabled).toBe(false);
    expect(restored.interests.get('tag:seo')?.pinned).toBe(true);
    expect(restored.interests.get('tag:shopify')).toBeDefined();
    await resetTaste();
    expect((await loadTasteProfile()).interests.size).toBe(0);
  });
});
