import type { Article } from '../infra/storage/types';

export type RankingContext = { now?: number; sourcePriority?: number; novelty?: number; quality?: number; keywordRelevance?: number };

type RankableArticle = Pick<Article, 'publishedAt' | 'matchedTopicIds'> & { title?: string; excerpt?: string; imageUrl?: string };

function contentQuality(article: RankableArticle, supplied?: number): number {
  if (supplied !== undefined) return Math.max(0, Math.min(10, supplied));
  if (!article.title) return 0;
  const title = article.title.trim();
  const excerpt = article.excerpt?.trim() ?? '';
  let score = title.length >= 24 && title.length <= 140 ? 3 : title.length > 8 ? 1 : 0;
  if (excerpt.length >= 80) score += 3;
  else if (excerpt.length >= 24) score += 1;
  if (article.imageUrl) score += 1;
  if (article.publishedAt !== undefined) score += 1;
  return Math.min(10, score);
}

export function rankArticle(article: RankableArticle, context: RankingContext = {}): { score: number; reasons: string[] } {
  const now = context.now ?? Date.now();
  const ageHours = article.publishedAt === undefined ? 168 : Math.max(0, (now - article.publishedAt) / 3_600_000);
  const recency = Math.max(0, Math.round(40 - Math.min(40, ageHours / 4.2)));
  const source = Math.max(0, Math.min(25, context.sourcePriority ?? 0));
  const topics = Math.min(25, article.matchedTopicIds.length * 12);
  const novelty = Math.max(0, Math.min(10, context.novelty ?? 0));
  const quality = contentQuality(article, context.quality);
  const keywords = Math.max(0, Math.min(15, context.keywordRelevance ?? 0));
  const reasons = [`recency +${recency}`, `source priority +${source}`, `topic matches +${topics}`];
  if (keywords > 0) reasons.push(`headline keywords +${keywords}`);
  if (novelty > 0) reasons.push(`novelty +${novelty}`);
  if (quality > 0) reasons.push(`content quality +${quality}`);
  return { score: recency + source + topics + keywords + novelty + quality, reasons };
}
