import { db } from '../../infra/storage/db';
import type { Article } from '../../infra/storage/types';
import type { Job } from '../../infra/storage/types';

export type NotionClient = { saveArticle: (article: Article, idempotencyKey: string) => Promise<void>; saveJob?: (job: Job, status: string, idempotencyKey: string) => Promise<void> };

export async function enqueueNotionSave(articleId: string): Promise<void> {
  const idempotencyKey = `article:${articleId}:save:v1`;
  const existing = await db.syncOutbox.where('idempotencyKey').equals(idempotencyKey).first();
  if (existing) return;
  await db.syncOutbox.add({ id: crypto.randomUUID(), articleId, operation: 'save', payloadVersion: 1, status: 'pending', attempts: 0, nextAttemptAt: Date.now(), idempotencyKey });
  await db.articleStates.update(articleId, { notionSyncState: 'pending', lastUpdatedAt: Date.now() });
}

export async function processNotionOutbox(client: NotionClient, now = Date.now()): Promise<void> {
  const entries = await db.syncOutbox.where('nextAttemptAt').belowOrEqual(now).toArray();
  for (const entry of entries.filter((item) => item.status === 'pending' || item.status === 'failed')) {
    const article = await db.articles.get(entry.articleId);
    if (!article) { await db.syncOutbox.update(entry.id, { status: 'failed', lastError: 'Article no longer exists.' }); continue; }
    await db.syncOutbox.update(entry.id, { status: 'inflight' });
    try {
      await client.saveArticle(article, entry.idempotencyKey);
      await db.syncOutbox.update(entry.id, { status: 'done', lastError: undefined });
      await db.articleStates.update(entry.articleId, { notionSyncState: 'synced', lastUpdatedAt: Date.now() });
    } catch (error) {
      const attempts = entry.attempts + 1;
      const delay = Math.min(60 * 60 * 1000, 1000 * (2 ** Math.min(attempts, 8)));
      await db.syncOutbox.update(entry.id, { status: 'failed', attempts, nextAttemptAt: now + delay, lastError: error instanceof Error ? error.message : 'Notion sync failed.' });
      await db.articleStates.update(entry.articleId, { notionSyncState: 'failed', lastUpdatedAt: Date.now() });
    }
  }
}
