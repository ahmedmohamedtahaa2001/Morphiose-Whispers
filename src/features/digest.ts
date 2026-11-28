import { db } from '../infra/storage/db';
import type { DigestSnapshot } from '../infra/storage/types';

export async function createDigestSnapshot(localDate: string, limit = 10, now = Date.now()): Promise<DigestSnapshot> {
  const existing = await db.digests.get(`digest:${localDate}`);
  if (existing) return existing;
  const articles = await db.articles.orderBy('score').reverse().toArray();
  const sourceCounts = new Map<string, number>();
  const clusters = new Set<string>();
  const selected = articles.filter((article) => {
    const cluster = article.clusterId ?? article.id;
    if (clusters.has(cluster)) return false;
    const sources = article.sourceIds.length > 0 ? article.sourceIds : ['unknown'];
    if (sources.every((source) => (sourceCounts.get(source) ?? 0) >= 2)) return false;
    clusters.add(cluster);
    for (const source of sources) sourceCounts.set(source, (sourceCounts.get(source) ?? 0) + 1);
    return true;
  }).slice(0, limit);
  const snapshot: DigestSnapshot = { id: `digest:${localDate}`, localDate, createdAt: now, articleIds: selected.map((article) => article.id) };
  await db.digests.put(snapshot);
  return snapshot;
}
