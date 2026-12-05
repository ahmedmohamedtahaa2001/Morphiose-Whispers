import type { Article, ArticleState } from '../../infra/storage/types';
import { liveArticleScore } from '../../core/rank';
import { personalizeFeed, type PersonalizedArticle, type TasteProfile } from './taste';
import { diversifyArticles, TAG_REPEAT_PENALTY } from './diversify';

/**
 * The "For you" ordering, assembled from small explainable parts:
 *
 *   live base score     ingestion score with recency recomputed for *now* (core/rank)
 * + coverage            the story is covered by several of your sources
 * − consumption         you already read it (or opened it without reading)
 * − fatigue             it has been on screen in several sessions and you never opened it
 * + taste boost         your interest model, fading as the article ages (ranking/taste)
 * then diversified so no source, story or lead topic takes over a screen (ranking/diversify).
 *
 * Every adjustment adds a human-readable reason. Pure and deterministic for a given input.
 */

export type Impression = { /** Sessions in which the card was on screen. */ n: number; last: number };
export type ForYouContext = {
  now?: number;
  profile?: TasteProfile;
  /** Article states as of when the list was loaded — a snapshot, so marking an item read doesn't make it jump. */
  states?: Record<string, Pick<ArticleState, 'state' | 'saved'> | undefined>;
  /** Articles with an "opened" signal. */
  opened?: ReadonlySet<string>;
  impressions?: Record<string, Impression | undefined>;
};

export const READ_PENALTY = 30;
export const OPENED_PENALTY = 8;
export const COVERAGE_POINTS = 6;
export const COVERAGE_MAX = 12;
/** Sessions an article may be shown without being opened before it starts to fade. */
export const FATIGUE_FREE_SESSIONS = 2;
export const FATIGUE_STEP = 6;
export const FATIGUE_MAX = 24;

export function fatiguePenalty(impression: Impression | undefined): number {
  if (!impression) return 0;
  return Math.min(FATIGUE_MAX, FATIGUE_STEP * Math.max(0, impression.n - FATIGUE_FREE_SESSIONS));
}

/** Distinct real sources per story (cluster members and merged duplicates count; manual captures don't). */
export function storyCoverage(articles: Pick<Article, 'id' | 'clusterId' | 'sourceIds'>[]): Map<string, number> {
  const byCluster = new Map<string, Set<string>>();
  for (const article of articles) {
    if (!article.clusterId) continue;
    const sources = byCluster.get(article.clusterId) ?? new Set<string>();
    article.sourceIds.forEach((id) => { if (id !== 'manual') sources.add(id); });
    byCluster.set(article.clusterId, sources);
  }
  const coverage = new Map<string, number>();
  for (const article of articles) {
    const own = article.sourceIds.filter((id) => id !== 'manual').length;
    coverage.set(article.id, Math.max(own, article.clusterId ? byCluster.get(article.clusterId)?.size ?? 0 : 0));
  }
  return coverage;
}

export function coveragePoints(sources: number): number {
  return Math.min(COVERAGE_MAX, COVERAGE_POINTS * Math.max(0, sources - 1));
}

export function rankForYou(articles: Article[], context: ForYouContext = {}): PersonalizedArticle[] {
  const now = context.now ?? Date.now();
  const coverage = storyCoverage(articles);
  const adjusted = articles.map((article) => {
    const state = context.states?.[article.id];
    const sources = coverage.get(article.id) ?? 1;
    const extra = coveragePoints(sources);
    const read = state?.state === 'read';
    const consumed = read ? READ_PENALTY : context.opened?.has(article.id) && !state?.saved ? OPENED_PENALTY : 0;
    // Saved or already-opened items aren't "ignored" — fatigue is only for cards passed over unopened.
    const fatigue = state?.saved || read || context.opened?.has(article.id) ? 0 : fatiguePenalty(context.impressions?.[article.id]);
    const score = liveArticleScore(article, now) + extra - consumed - fatigue;
    const positive = extra ? [`Covered by ${sources} of your sources`] : [];
    const negative = [...(read ? ['Already read'] : []), ...(fatigue ? ['Shown before — making room for new signals'] : [])];
    return { ...article, score, matchedReasons: [...positive, ...article.matchedReasons, ...negative] };
  });
  const ordered: PersonalizedArticle[] = context.profile
    ? personalizeFeed(adjusted, context.profile, { now, boostAgeDecay: true })
    : adjusted.sort((a, b) => b.score - a.score || b.fetchedAt - a.fetchedAt);
  // Exploration slots (every 7th, from personalizeFeed) are placed on purpose with a lower score; feeding
  // them through diversification re-sorted them out of their slots. Diversify the rest, keep their slots.
  if (!ordered.some((article) => article.explore)) return diversifyArticles(ordered, { tagPenalty: TAG_REPEAT_PENALTY }) as PersonalizedArticle[];
  const diversified = diversifyArticles(ordered.filter((article) => !article.explore), { tagPenalty: TAG_REPEAT_PENALTY }) as PersonalizedArticle[];
  let next = 0;
  return ordered.map((article) => article.explore ? article : diversified[next++]!);
}

/** First reason worth showing on a card — skips the internal score breakdown ("recency +38"). */
export function displayReason(reasons: string[]): string | undefined {
  return reasons.find((reason) => !/\s\+\d+$/.test(reason) && reason !== 'Already read' && !reason.startsWith('Shown before'));
}
