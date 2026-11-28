import { db } from './db';

export async function cleanupExpiredArticles(retentionDays: number, now = Date.now()): Promise<number> {
  const cutoff = now - Math.max(1, retentionDays) * 24 * 60 * 60 * 1000;
  const candidates = await db.articles.where('fetchedAt').below(cutoff).toArray();
  const candidatesWithState: { id: string; fetchedAt: number; priority: number }[] = [];
  for (const article of candidates) {
    const state = await db.articleStates.get(article.id);
    if (state && (state.state === 'read' || state.state === 'unread') && !state.saved && !state.note?.trim()) candidatesWithState.push({ id: article.id, fetchedAt: article.fetchedAt, priority: state.state === 'read' ? 0 : 1 });
  }
  const removable = candidatesWithState.sort((left, right) => left.priority - right.priority || left.fetchedAt - right.fetchedAt).map((item) => item.id);
  await db.transaction('rw', db.articles, db.articleStates, async () => { await db.articles.bulkDelete(removable); await db.articleStates.bulkDelete(removable); });
  return removable.length;
}
