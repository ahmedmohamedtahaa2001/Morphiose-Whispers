import { db } from './db';

/**
 * Removes old, finished articles (read or never-acted-on unread; never saved, noted or downloaded for
 * offline) and everything that hangs off them: their reader copy, learning signals and search entry.
 * Previously only the article row went, so the search index and reader cache grew forever.
 */
export async function cleanupExpiredArticles(retentionDays: number, now = Date.now()): Promise<number> {
  const cutoff = now - Math.max(1, retentionDays) * 24 * 60 * 60 * 1000;
  const candidates = await db.articles.where('fetchedAt').below(cutoff).toArray();
  if (!candidates.length) return 0;
  const [states, offline] = await Promise.all([db.articleStates.bulkGet(candidates.map((article) => article.id)), db.offlineMeta.bulkGet(candidates.map((article) => article.id))]);
  const removable = candidates.flatMap((article, index) => {
    const state = states[index];
    if (offline[index] || !state || (state.state !== 'read' && state.state !== 'unread') || state.saved || state.note?.trim()) return [];
    return [{ id: article.id, fetchedAt: article.fetchedAt, priority: state.state === 'read' ? 0 : 1 }];
  }).sort((left, right) => left.priority - right.priority || left.fetchedAt - right.fetchedAt).map((item) => item.id);
  if (!removable.length) return 0;
  await db.transaction('rw', [db.articles, db.articleStates, db.articleContent, db.signals], async () => {
    await db.articles.bulkDelete(removable);
    await db.articleStates.bulkDelete(removable);
    await db.articleContent.bulkDelete(removable);
    await db.signals.where('articleId').anyOf(removable).delete();
  });
  await import('../../features/search').then(({ removeArticlesFromSearch }) => removeArticlesFromSearch(removable)).catch(() => undefined);
  return removable.length;
}
