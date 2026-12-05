import { matchTopics, type TopicRule } from '../core/topics';
import { suggestArticleTags } from './tagging/keywords';
import type { Article } from '../infra/storage/types';

/**
 * Feed cards show concept tags and topic matches computed from the article text. Both feeds recomputed
 * them for every loaded article on every reload (each sync, filter reset, source change) — hundreds of
 * regex passes for articles that had not changed. Results are memoized per article text and the current
 * topic rules, in a bounded LRU; editing topics invalidates everything.
 */
type Decoration = { tags: string[] | undefined; matchedTopicIds: string[] };
const MAX = 4000;
const cache = new Map<string, Decoration>();
let rulesKey = '';

function topicsSignature(topics: TopicRule[]): string {
  return topics.map((topic) => `${topic.id}:${topic.includePhrases.join(',')}:${topic.excludePhrases.join(',')}:${(topic.synonyms ?? []).join(',')}`).join('|');
}

export function decorateArticles<T extends Article>(articles: T[], enabledTopics: TopicRule[]): T[] {
  const signature = topicsSignature(enabledTopics);
  if (signature !== rulesKey) { cache.clear(); rulesKey = signature; }
  return articles.map((article) => {
    const key = `${article.id}\u0001${article.title}\u0001${article.excerpt ?? ''}\u0001${(article.tags ?? []).join('\u0002')}`;
    let decoration = cache.get(key);
    if (decoration) { cache.delete(key); cache.set(key, decoration); }
    else {
      const tags = suggestArticleTags({ title: article.title, excerpt: article.excerpt, categories: article.tags });
      decoration = { tags, matchedTopicIds: matchTopics(article.title, article.excerpt, enabledTopics, 'source_only').matchedTopicIds };
      if (cache.size >= MAX) cache.delete(cache.keys().next().value!);
      cache.set(key, decoration);
    }
    return { ...article, tags: decoration.tags, matchedTopicIds: decoration.matchedTopicIds };
  });
}

export function clearDecorationCache(): void { cache.clear(); rulesKey = ''; }
export function decorationCacheSize(): number { return cache.size; }
