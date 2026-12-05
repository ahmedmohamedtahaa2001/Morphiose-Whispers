import { normalizeText } from '../../core/topics';

export type Facet = { kind: 'topic' | 'source' | 'tag'; id: string; label: string; count: number };
/**
 * "Search your resources": topics, sources and tags whose name matches the query, most-used first —
 * shown as one-tap filters above the results. Pure over the given lists, so it runs per keystroke.
 */
export function matchFacets(query: string, input: { topics: Array<{ id: string; label: string; synonyms?: string[]; enabled?: boolean }>; sources: Array<{ id: string; displayName: string; enabled?: boolean }>; tags: Array<{ tag: string; count: number }>; topicCounts?: Record<string, number>; sourceCounts?: Record<string, number> }, limit = 6): Facet[] {
  const needle = normalizeText(query);
  if (needle.length < 2) return [];
  const rank = (label: string, extra: string[] = []) => { const names = [label, ...extra].map(normalizeText); return names.some((name) => name.startsWith(needle)) ? 2 : names.some((name) => name.split(' ').some((word) => word.startsWith(needle)) || name.includes(needle)) ? 1 : 0; };
  const facets: Array<Facet & { rank: number }> = [];
  for (const topic of input.topics) { if (topic.enabled === false) continue; const r = rank(topic.label, topic.synonyms); if (r) facets.push({ kind: 'topic', id: topic.id, label: topic.label, count: input.topicCounts?.[topic.id] ?? 0, rank: r + 1 }); }
  for (const source of input.sources) { if (source.enabled === false) continue; const r = rank(source.displayName); if (r) facets.push({ kind: 'source', id: source.id, label: source.displayName, count: input.sourceCounts?.[source.id] ?? 0, rank: r }); }
  for (const { tag, count } of input.tags) { const r = rank(tag); if (r) facets.push({ kind: 'tag', id: tag, label: tag, count, rank: r }); }
  return facets.sort((a, b) => b.rank - a.rank || b.count - a.count || a.label.localeCompare(b.label)).slice(0, limit).map((facet) => ({ kind: facet.kind, id: facet.id, label: facet.label, count: facet.count }));
}
