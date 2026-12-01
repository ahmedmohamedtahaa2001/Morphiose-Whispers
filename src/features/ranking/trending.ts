import type { Article } from '../../infra/storage/types';
import { canonicalizeTag, isConceptTag, normalizeTagKey } from '../tagging/keywords';

/**
 * "Trending in your sources": tags that several *different* sources picked up in the last day,
 * well above how often they normally do.
 *
 * For each tag: recent = distinct sources that used it in the last `windowHours`; baseline = the
 * average number of distinct sources per day over the `baselineDays` before that. A tag trends when
 * recent ≥ minSources and its burst z = (recent − baseline) / √(baseline + 1) ≥ minZ — a Poisson-style
 * score, so an always-busy tag ("AI") needs a much bigger jump than a quiet one. Counting sources,
 * not articles, means one prolific blog cannot fake a trend. Without a few days of history there is
 * nothing to compare against, so nothing trends.
 */

export type TrendingTag = { key: string; label: string; sources: number; baseline: number; z: number; articleIds: string[] };
export type TrendingOptions = { now?: number; windowHours?: number; baselineDays?: number; minSources?: number; minZ?: number; minHistoryDays?: number; limit?: number };

const DAY = 86_400_000;
const articleTime = (article: Pick<Article, 'publishedAt' | 'fetchedAt'>) => Math.min(article.publishedAt ?? article.fetchedAt, article.fetchedAt);

export function trendingTags(articles: Pick<Article, 'id' | 'tags' | 'sourceIds' | 'publishedAt' | 'fetchedAt'>[], options: TrendingOptions = {}): TrendingTag[] {
  const now = options.now ?? Date.now();
  const windowMs = (options.windowHours ?? 24) * 3_600_000;
  const baselineDays = options.baselineDays ?? 7;
  const minSources = options.minSources ?? 3;
  const minZ = options.minZ ?? 1.5;
  const recentStart = now - windowMs;
  const baselineStart = recentStart - baselineDays * DAY;

  type Entry = { recentSources: Set<string>; recentIds: string[]; daily: Map<number, Set<string>>; labels: Map<string, number> };
  const byTag = new Map<string, Entry>();
  const historyDays = new Set<number>();
  for (const article of articles) {
    const at = articleTime(article);
    if (at < baselineStart || at > now) continue;
    const recent = at >= recentStart;
    const day = Math.floor((recentStart - at) / DAY);
    if (!recent) historyDays.add(day);
    const sources = article.sourceIds.filter((id) => id !== 'manual');
    if (!sources.length) continue;
    // Synonyms count as one subject ("Facebook ads" = "Meta Ads"), matching how the tag filter works.
    // Labels keep the publisher's wording unless the tag is a curated concept ("n8n 2.0", not "N8n 2.0").
    for (const tag of new Set((article.tags ?? []).map((raw) => isConceptTag(raw) ? canonicalizeTag(raw) : raw.trim()))) {
      const key = normalizeTagKey(canonicalizeTag(tag));
      if (!key || key.length < 2) continue;
      const entry: Entry = byTag.get(key) ?? { recentSources: new Set<string>(), recentIds: [], daily: new Map<number, Set<string>>(), labels: new Map<string, number>() };
      if (recent) {
        sources.forEach((id) => entry.recentSources.add(id));
        entry.recentIds.push(article.id);
        entry.labels.set(tag, (entry.labels.get(tag) ?? 0) + 1);
      } else {
        const set = entry.daily.get(day) ?? new Set<string>();
        sources.forEach((id) => set.add(id));
        entry.daily.set(day, set);
      }
      byTag.set(key, entry);
    }
  }
  if (historyDays.size < (options.minHistoryDays ?? 3)) return [];

  const trending: TrendingTag[] = [];
  for (const [key, entry] of byTag) {
    const sources = entry.recentSources.size;
    if (sources < minSources) continue;
    const baseline = [...entry.daily.values()].reduce((sum, set) => sum + set.size, 0) / baselineDays;
    const z = (sources - baseline) / Math.sqrt(baseline + 1);
    if (z < minZ) continue;
    const label = [...entry.labels].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? key;
    trending.push({ key, label, sources, baseline: Math.round(baseline * 10) / 10, z: Math.round(z * 100) / 100, articleIds: entry.recentIds });
  }
  return trending.sort((a, b) => b.z - a.z || b.sources - a.sources || a.key.localeCompare(b.key)).slice(0, options.limit ?? 6);
}
