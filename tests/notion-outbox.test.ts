import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../src/infra/storage/db';
import { enqueueNotionSave, processNotionOutbox } from '../src/integrations/notion/outbox';

describe('Notion outbox', () => {
  beforeEach(async () => { await db.delete(); await db.open(); await db.articles.put({ id: 'a', canonicalUrl: 'https://example.com/a', title: 'A', fetchedAt: 1, sourceIds: [], matchedTopicIds: [], matchedReasons: [], score: 1 }); await db.articleStates.put({ articleId: 'a', state: 'read', saved: true, lastUpdatedAt: 1 }); });
  it('is idempotent and retries failed saves', async () => { await enqueueNotionSave('a'); await enqueueNotionSave('a'); expect(await db.syncOutbox.count()).toBe(1); const due = await db.syncOutbox.toArray(); await db.syncOutbox.update(due[0]!.id, { nextAttemptAt: 1 }); const client = { saveArticle: vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined) }; await processNotionOutbox(client, 2); expect((await db.syncOutbox.toArray())[0]?.status).toBe('failed'); await db.syncOutbox.update(due[0]!.id, { nextAttemptAt: 2 }); await processNotionOutbox(client, 2); expect((await db.syncOutbox.toArray())[0]?.status).toBe('done'); expect((await db.articleStates.get('a'))?.notionSyncState).toBe('synced'); });
});
