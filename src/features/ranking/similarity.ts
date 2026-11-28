import { normalizeText } from '../../core/topics';
import type { Article } from '../../infra/storage/types';
import { tagRelationship } from '../tagging/keywords';

const commonWords = new Set('a an and are as at be by for from in into is it of on or the their this to with how what when where who will can your you we they using use after before over under about more most less than not all any each per via if but has have was were'.split(' '));

function contentTerms(article: Article, field: 'title' | 'excerpt'): Set<string> {
  const value = field === 'title' ? article.title : article.excerpt ?? '';
  return new Set(normalizeText(value).split(' ').filter((token) => token.length > 2 && !commonWords.has(token)));
}

function setSimilarity(left: Set<string>, right: Set<string>): number {
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const item of left) if (right.has(item)) shared += 1;
  return shared / (left.size + right.size - shared);
}

function topicSimilarity(left: Article, right: Article): number {
  return setSimilarity(new Set(left.matchedTopicIds), new Set(right.matchedTopicIds));
}

function tagSimilarity(left: Article, right: Article): { score: number; shared: string[]; related: [string, string][] } {
  const leftTags = [...new Set(left.tags ?? [])];
  const rightTags = [...new Set(right.tags ?? [])];
  if (!leftTags.length || !rightTags.length) return { score: 0, shared: [], related: [] };
  let points = 0;
  const shared: string[] = [];
  const related: [string, string][] = [];
  const used = new Set<number>();
  for (const leftTag of leftTags) {
    let bestIndex = -1;
    let bestWeight = 0;
    let bestType: 'same' | 'related' | undefined;
    rightTags.forEach((rightTag, index) => {
      if (used.has(index)) return;
      const relationship = tagRelationship(leftTag, rightTag);
      const weight = relationship === 'same' ? 1 : relationship === 'related' ? 0.6 : 0;
      if (weight > bestWeight) { bestIndex = index; bestWeight = weight; bestType = relationship; }
    });
    if (bestIndex < 0 || bestWeight === 0) continue;
    used.add(bestIndex);
    points += bestWeight;
    if (bestType === 'same') shared.push(leftTag);
    else related.push([leftTag, rightTags[bestIndex] ?? '']);
  }
  return { score: points / Math.max(leftTags.length, rightTags.length), shared, related };
}

type SimilarityParts = { score: number; topic: number; tags: ReturnType<typeof tagSimilarity>; title: number; excerpt: number; sameSource: boolean };

function similarityParts(candidate: Article, anchor: Article): SimilarityParts {
  const topic = topicSimilarity(candidate, anchor);
  const tags = tagSimilarity(candidate, anchor);
  const title = setSimilarity(contentTerms(candidate, 'title'), contentTerms(anchor, 'title'));
  const excerpt = setSimilarity(contentTerms(candidate, 'excerpt'), contentTerms(anchor, 'excerpt'));
  const sameSource = candidate.sourceIds.some((sourceId) => anchor.sourceIds.includes(sourceId));
  const score = topic * 0.34 + tags.score * 0.42 + (title * 0.72 + excerpt * 0.28) * 0.20 + (sameSource ? 0.04 : 0);
  return { score, topic, tags, title, excerpt, sameSource };
}

/** Explainable similarity score based on shared topics, canonical/related tags, text, and source. */
export function articleSimilarity(candidate: Article, anchor: Article): number {
  return similarityParts(candidate, anchor).score;
}

export type RelatedRecommendation = { article: Article; score: number; reasons: string[] };

export function recommendRelatedArticles(articles: Article[], anchor: Article, options: { limit?: number; topicNames?: Record<string, string> } = {}): RelatedRecommendation[] {
  const clusterIds = new Set(anchor.clusterId ? [anchor.clusterId] : []);
  const recommendations = articles.flatMap((article) => {
    if (article.id === anchor.id || (article.clusterId && clusterIds.has(article.clusterId))) return [];
    const parts = similarityParts(article, anchor);
    // Avoid suggesting an item based only on publication source or generic word overlap.
    if (parts.score < 0.075 || (parts.topic === 0 && parts.tags.score === 0 && parts.title < 0.12)) return [];
    const reasons: string[] = [];
    const sharedTopics = anchor.matchedTopicIds.filter((id) => article.matchedTopicIds.includes(id));
    for (const id of sharedTopics.slice(0, 2)) reasons.push(options.topicNames?.[id] ? `Topic: ${options.topicNames[id]}` : 'Shared topic');
    for (const tag of parts.tags.shared.slice(0, 2)) reasons.push(`Tag: ${tag}`);
    for (const [left, right] of parts.tags.related.slice(0, 2)) reasons.push(`Related: ${right} ↔ ${left}`);
    if (!reasons.length && parts.title >= 0.12) reasons.push('Similar headline themes');
    return [{ article, score: parts.score, reasons }];
  });
  return recommendations.sort((left, right) => right.score - left.score || (right.article.publishedAt ?? right.article.fetchedAt) - (left.article.publishedAt ?? left.article.fetchedAt) || left.article.id.localeCompare(right.article.id)).slice(0, Math.max(1, options.limit ?? 4));
}

export function orderSimilarArticles(articles: Article[], anchor: Article, mode: 'more' | 'less' = 'more'): Article[] {
  const ordered = [...articles].sort((left, right) => {
    if (left.id === anchor.id) return -1;
    if (right.id === anchor.id) return 1;
    const direction = mode === 'more' ? 1 : -1;
    return (articleSimilarity(right, anchor) - articleSimilarity(left, anchor)) * direction || right.score - left.score || right.fetchedAt - left.fetchedAt || left.id.localeCompare(right.id);
  });
  const selectedIndex = ordered.findIndex((article) => article.id === anchor.id);
  if (selectedIndex > 0) {
    const [selected] = ordered.splice(selectedIndex, 1);
    if (selected) ordered.unshift(selected);
  }
  return ordered;
}
