import { db } from '../../infra/storage/db';
import type { Article, BehaviorSignal, BehaviorSignalKind, TasteSettings } from '../../infra/storage/types';
import { matchTopics, normalizeText } from '../../core/topics';
import { canonicalizeTag, conceptTags, isConceptTag, normalizeTagKey } from '../tagging/keywords';

/**
 * Local interest model ("taste profile").
 *
 * Every interaction is a vote for the *features* of an article — its topics,
 * tags, source and title keywords — so preferences carry over to articles you
 * have never seen. Votes fade with a half-life, are squashed into a bounded
 * strength in [-1, 1], and every boost is explainable. Nothing leaves the device.
 */

export type FeatureKind = 'topic' | 'tag' | 'source' | 'keyword';
export type Interest = { key: string; kind: FeatureKind; label: string; strength: number; evidence: number; pinned?: boolean; muted?: boolean };
export type TasteProfile = { enabled: boolean; interests: Map<string, Interest>; interactions: number; updatedAt: number };
export type PersonalizedArticle = Article & { personalBoost?: number; explore?: boolean };

export const HALF_LIFE_DAYS = 21;
export const EXPLORE_EVERY = 7;
const MAX_BOOST = 80;
const MAX_PENALTY = -50;
const BOOST_SCALE = 60;
const PIN_STRENGTH = 1;
const MUTE_STRENGTH = -1.5;
export const KIND_WEIGHT: Record<BehaviorSignalKind, number> = { opened: 1, read: 2, saved: 4, more_like_this: 5, hidden: -3, less_like_this: -4 };
export const FEATURE_WEIGHT: Record<FeatureKind, number> = { topic: 1, tag: 0.8, source: 0.5, keyword: 0.35 };
const STOPWORDS = new Set(['this', 'that', 'with', 'from', 'your', 'have', 'will', 'what', 'when', 'about', 'into', 'more', 'than', 'they', 'their', 'just', 'like', 'make', 'over', 'how', 'why', 'new', 'best', 'guide', 'year', 'week', 'today', 'need', 'know', 'using', 'use', 'does', 'here', 'should', 'could', 'would', 'after', 'before', 'which', 'these', 'those', 'other', 'every', 'most', 'some', 'only', 'also', 'into', 'top', 'ways', 'tip', 'update', 'news', 'release', 'launch', 'announc', 'post', 'article', 'detail', 'look', 'team', 'roundup', 'week', 'daily', 'part']);

export const DEFAULT_TASTE_SETTINGS: TasteSettings = { id: 'taste', enabled: true, pinned: [], muted: [] };

export type Feature = { key: string; kind: FeatureKind; label: string };

export function titleKeywords(title: string, limit = 8): string[] {
  return [...new Set(normalizeText(title).split(' ').filter((token) => token.length >= 4 && !/^\d+$/.test(token) && !STOPWORDS.has(token)))].slice(0, limit);
}

/** Features of an article as the dashboard sees it (tags/topics already decorated). */
export function articleFeatures(article: Pick<Article, 'title' | 'tags' | 'matchedTopicIds' | 'sourceIds'>, names: { topics?: Record<string, string>; sources?: Record<string, string> } = {}): Feature[] {
  const features: Feature[] = [];
  article.matchedTopicIds.forEach((id) => features.push({ key: `topic:${id}`, kind: 'topic', label: names.topics?.[id] ?? id }));
  // Only curated concept tags: ad-hoc title phrases are noisy and duplicate keyword features.
  (article.tags ?? []).filter(isConceptTag).forEach((tag) => { const key = normalizeTagKey(tag); if (key) features.push({ key: `tag:${key}`, kind: 'tag', label: tag }); });
  article.sourceIds.filter((id) => id !== 'manual').forEach((id) => features.push({ key: `source:${id}`, kind: 'source', label: names.sources?.[id] ?? id }));
  titleKeywords(article.title).forEach((word) => features.push({ key: `keyword:${word}`, kind: 'keyword', label: word }));
  const seen = new Set<string>();
  return features.filter((feature) => !seen.has(feature.key) && Boolean(seen.add(feature.key)));
}

/**
 * Time spent in the reader turns a tap into real evidence: an "opened" signal with dwell bucket
 * 0 (<15 s) · 1 (<1 min) · 2 (<3 min) · 3 (3 min+) counts 1× · 1.5× · 2× · 2.5×.
 */
export const DWELL_BONUS = 0.5;

export function signalWeight(signal: Pick<BehaviorSignal, 'kind' | 'count' | 'updatedAt' | 'dwellBucket'>, now = Date.now()): number {
  const ageDays = Math.max(0, (now - signal.updatedAt) / 86_400_000);
  const decay = Math.pow(0.5, ageDays / HALF_LIFE_DAYS);
  const dwell = signal.kind === 'opened' ? 1 + DWELL_BONUS * Math.max(0, Math.min(3, signal.dwellBucket ?? 0)) : 1;
  return KIND_WEIGHT[signal.kind] * dwell * (1 + Math.log(Math.max(1, signal.count))) * decay;
}

/** Pure profile builder — the core learning step. */
export function buildProfile(input: { signals: BehaviorSignal[]; featuresByArticle: Map<string, Feature[]>; settings?: TasteSettings; labels?: Record<string, string>; now?: number }): TasteProfile {
  const settings = input.settings ?? DEFAULT_TASTE_SETTINGS;
  const now = input.now ?? Date.now();
  const raw = new Map<string, { feature: Feature; value: number; evidence: number }>();
  let interactions = 0;
  for (const signal of input.signals) {
    if (settings.resetAt && signal.updatedAt < settings.resetAt) continue;
    const features = input.featuresByArticle.get(signal.articleId);
    if (!features?.length) continue;
    interactions += signal.count;
    const weight = signalWeight(signal, now);
    for (const feature of features) {
      const entry = raw.get(feature.key) ?? { feature, value: 0, evidence: 0 };
      entry.value += weight;
      entry.evidence += signal.count;
      raw.set(feature.key, entry);
    }
  }
  const interests = new Map<string, Interest>();
  for (const [key, entry] of raw) {
    // A keyword seen in one article is noise; require repeated evidence before it counts.
    if (entry.feature.kind === 'keyword' && entry.evidence < 2) continue;
    const strength = Math.tanh(entry.value / 6);
    if (Math.abs(strength) < 0.05) continue;
    interests.set(key, { ...entry.feature, label: input.labels?.[key] ?? entry.feature.label, strength, evidence: entry.evidence });
  }
  for (const key of settings.pinned) interests.set(key, { ...(interests.get(key) ?? fallbackInterest(key, input.labels)), strength: PIN_STRENGTH, pinned: true });
  for (const key of settings.muted) interests.set(key, { ...(interests.get(key) ?? fallbackInterest(key, input.labels)), strength: MUTE_STRENGTH, muted: true });
  return { enabled: settings.enabled, interests, interactions, updatedAt: now };
}

function fallbackInterest(key: string, labels?: Record<string, string>): Interest {
  const [kind, ...rest] = key.split(':');
  const raw = rest.join(':');
  // Pinned-by-typing interests have no stored label: show the concept's proper name ("React", not "react").
  return { key, kind: (kind as FeatureKind) ?? 'tag', label: labels?.[key] ?? (kind === 'tag' || kind === 'keyword' ? canonicalizeTag(raw) : raw), strength: 0, evidence: 0 };
}

/**
 * Feature extraction (tokenizing titles, canonicalizing tags) is the hot path of every re-rank, and the
 * same articles are re-ranked on every reload, filter change and taste update. Features depend only on
 * the article's text, tags, topics and sources, so they are memoized on exactly those (bounded LRU).
 */
const FEATURE_CACHE_MAX = 6000;
const featureCache = new Map<string, Feature[]>();
function cachedFeatures(article: Pick<Article, 'title' | 'tags' | 'matchedTopicIds' | 'sourceIds'>): Feature[] {
  const key = `${article.title}\u0001${(article.tags ?? []).join('\u0002')}\u0001${article.matchedTopicIds.join(' ')}\u0001${article.sourceIds.join(' ')}`;
  const hit = featureCache.get(key);
  if (hit) { featureCache.delete(key); featureCache.set(key, hit); return hit; }
  const features = articleFeatures(article);
  if (featureCache.size >= FEATURE_CACHE_MAX) featureCache.delete(featureCache.keys().next().value!);
  featureCache.set(key, features);
  return features;
}
/** Frees ranking memo memory (e.g. when the app has been in the background for a while). */
export function clearRankingCaches(): void { featureCache.clear(); }
export function rankingCacheSize(): number { return featureCache.size; }

/** Points to add to an article's base score, plus human-readable reasons. */
export function personalBoost(article: Pick<Article, 'title' | 'tags' | 'matchedTopicIds' | 'sourceIds'>, profile: TasteProfile): { boost: number; reasons: string[]; overlap: number } {
  if (!profile.enabled || profile.interests.size === 0) return { boost: 0, reasons: [], overlap: 0 };
  const contributions = cachedFeatures(article).flatMap((feature) => {
    const interest = profile.interests.get(feature.key);
    return interest ? [{ interest, value: interest.strength * FEATURE_WEIGHT[feature.kind] }] : [];
  });
  const total = contributions.reduce((sum, item) => sum + item.value, 0);
  const boost = Math.round(Math.max(MAX_PENALTY, Math.min(MAX_BOOST, total * BOOST_SCALE)));
  const reasons = contributions.filter((item) => item.value > 0.08).sort((a, b) => b.value - a.value).slice(0, 2).map(({ interest }) => interest.pinned ? `Pinned interest: ${interest.label}` : interest.kind === 'source' ? `You often read ${interest.label}` : `Because you like ${interest.label}`);
  const muted = contributions.find((item) => item.interest.muted);
  if (muted) reasons.push(`Muted: ${muted.interest.label}`);
  return { boost, reasons, overlap: contributions.filter((item) => item.value > 0).length };
}

/** Interest matches count fully on fresh articles and fade to 40% over two weeks. */
export const BOOST_AGE_FLOOR = 0.4;
export const BOOST_AGE_DAYS = 14;
export function boostAgeFactor(article: Pick<Article, 'publishedAt' | 'fetchedAt'>, now = Date.now()): number {
  const at = Math.min(article.publishedAt ?? article.fetchedAt, article.fetchedAt);
  const ageDays = Math.max(0, (now - at) / 86_400_000);
  return Math.max(BOOST_AGE_FLOOR, 1 - ageDays / BOOST_AGE_DAYS);
}

/**
 * Re-orders the For You feed by base score + personal boost. Every
 * EXPLORE_EVERY-th slot goes to a strong article outside known interests so
 * the model keeps discovering instead of collapsing into a filter bubble.
 * With `boostAgeDecay`, a strong interest match no longer lets a two-week-old
 * article outrank today's news (see boostAgeFactor).
 */
export function personalizeFeed(articles: Article[], profile: TasteProfile, options: { now?: number; boostAgeDecay?: boolean } = {}): PersonalizedArticle[] {
  const now = options.now ?? Date.now();
  const scored = articles.map((article) => {
    const personal = personalBoost(article, profile);
    const boost = options.boostAgeDecay && personal.boost > 0 ? Math.round(personal.boost * boostAgeFactor(article, now)) : personal.boost;
    const { reasons, overlap } = personal;
    return { article: { ...article, score: article.score + boost, personalBoost: boost, matchedReasons: reasons.length ? [...reasons, ...article.matchedReasons] : article.matchedReasons } as PersonalizedArticle, overlap, base: article.score };
  });
  scored.sort((a, b) => b.article.score - a.article.score || b.article.fetchedAt - a.article.fetchedAt);
  if (!profile.enabled || profile.interests.size === 0) return scored.map((item) => item.article);
  const medianBase = [...scored].map((item) => item.base).sort((a, b) => a - b)[Math.floor(scored.length / 2)] ?? 0;
  const explorers = scored.filter((item) => item.overlap === 0 && item.article.personalBoost === 0 && item.base >= medianBase).sort((a, b) => b.base - a.base);
  const explorerIds = new Set(explorers.map((item) => item.article.id));
  const main = scored.filter((item) => !explorerIds.has(item.article.id));
  const result: PersonalizedArticle[] = [];
  while (main.length || explorers.length) {
    const next = (result.length + 1) % EXPLORE_EVERY === 0 && explorers.length ? explorers.shift()! : main.shift() ?? explorers.shift()!;
    const isExplore = explorerIds.has(next.article.id) && (result.length + 1) % EXPLORE_EVERY === 0;
    result.push(isExplore ? { ...next.article, explore: true, matchedReasons: ['Exploring beyond your usual interests', ...next.article.matchedReasons] } : next.article);
  }
  return result;
}

// ── Persistence & loading ──

export async function getTasteSettings(): Promise<TasteSettings> {
  return (await db.tasteSettings.get('taste')) ?? DEFAULT_TASTE_SETTINGS;
}

export async function updateTasteSettings(patch: Partial<Omit<TasteSettings, 'id'>>): Promise<TasteSettings> {
  const next = { ...await getTasteSettings(), ...patch, id: 'taste' as const };
  await db.tasteSettings.put(next);
  invalidateTasteProfile();
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('signal-taste-changed'));
  return next;
}

export async function setInterestPreference(key: string, preference: 'pin' | 'mute' | 'neutral'): Promise<TasteSettings> {
  const settings = await getTasteSettings();
  const pinned = settings.pinned.filter((item) => item !== key);
  const muted = settings.muted.filter((item) => item !== key);
  if (preference === 'pin') pinned.push(key);
  if (preference === 'mute') muted.push(key);
  return updateTasteSettings({ pinned, muted });
}

export async function resetTaste(): Promise<TasteSettings> {
  return updateTasteSettings({ resetAt: Date.now(), pinned: [], muted: [] });
}

// Feed and Taste panel both ask for the profile on every change event; share
// one in-flight build per change instead of rebuilding it per consumer.
let profileCache: { version: number; promise: Promise<TasteProfile> } | undefined;
let profileVersion = 0;
export function invalidateTasteProfile(): void { profileVersion += 1; }

/** Loads signals and their articles from IndexedDB and builds the live profile (memoized until invalidated). */
export function loadTasteProfile(now?: number): Promise<TasteProfile> {
  if (now === undefined && profileCache?.version === profileVersion) return profileCache.promise;
  const version = profileVersion;
  const promise = buildTasteProfileFromDb(now ?? Date.now());
  if (now === undefined) { profileCache = { version, promise }; promise.catch(() => { if (profileCache?.promise === promise) profileCache = undefined; }); }
  return promise;
}

async function buildTasteProfileFromDb(now: number): Promise<TasteProfile> {
  const [settings, signals, topics, sources] = await Promise.all([getTasteSettings(), db.signals.toArray(), db.topics.toArray(), db.sources.toArray()]);
  const articleIds = [...new Set(signals.map((signal) => signal.articleId))];
  const articles = (await db.articles.bulkGet(articleIds)).filter((article): article is Article => Boolean(article));
  const enabledTopics = topics.filter((topic) => topic.enabled);
  const topicNames = Object.fromEntries(topics.map((topic) => [topic.id, topic.label]));
  const sourceNames = Object.fromEntries(sources.map((source) => [source.id, source.displayName]));
  const featuresByArticle = new Map(articles.map((article) => {
    const matched = matchTopics(article.title, article.excerpt, enabledTopics, 'source_only').matchedTopicIds;
    const decorated = { ...article, matchedTopicIds: [...new Set([...article.matchedTopicIds, ...matched])], tags: conceptTags({ title: article.title, excerpt: article.excerpt, categories: article.tags }) };
    return [article.id, articleFeatures(decorated, { topics: topicNames, sources: sourceNames })];
  }));
  const labels: Record<string, string> = {};
  Object.entries(topicNames).forEach(([id, label]) => { labels[`topic:${id}`] = label; });
  Object.entries(sourceNames).forEach(([id, label]) => { labels[`source:${id}`] = label; });
  return buildProfile({ signals, featuresByArticle, settings, labels, now });
}

export function topInterests(profile: TasteProfile, limit = 8): { liked: Interest[]; disliked: Interest[] } {
  const all = [...profile.interests.values()];
  return {
    liked: all.filter((interest) => interest.strength > 0).sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.strength * FEATURE_WEIGHT[b.kind] - a.strength * FEATURE_WEIGHT[a.kind]).slice(0, limit),
    disliked: all.filter((interest) => interest.strength < 0).sort((a, b) => Number(Boolean(b.muted)) - Number(Boolean(a.muted)) || a.strength - b.strength).slice(0, 4),
  };
}
