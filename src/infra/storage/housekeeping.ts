import { db } from './db';
import { estimateStorageUsage, type StorageUsage } from './usage';

const DAY = 86_400_000;
export const READER_CACHE_DAYS = 30;
export const SYNC_HISTORY_DAYS = 14;
const DIGEST_DAYS = 90;
const HOUSEKEEPING_KEY = 'housekeepingAt';

export type CacheReport = {
  usage?: StorageUsage;
  articles: number;
  /** Reader copies kept for quick re-opening (not offline downloads). */
  readerCache: { items: number; bytes: number };
  offline: { items: number; bytes: number };
  searchIndexBytes: number;
  syncHistory: number;
  signals: number;
  jobs: number;
};

const textBytes = (value?: string) => (value?.length ?? 0) * 2; // UTF-16 in memory; close enough on disk

/** What is stored locally, by kind. Reads every reader copy, so it runs on demand (Storage panel), not on paint. */
export async function cacheReport(): Promise<CacheReport> {
  const offlineIds = new Set(await db.offlineMeta.toCollection().primaryKeys());
  let items = 0; let bytes = 0; let offlineItems = 0; let offlineBytes = 0;
  await db.articleContent.each((content) => {
    const size = textBytes(content.text) + textBytes(content.html);
    if (offlineIds.has(content.articleId)) { offlineItems++; offlineBytes += size; } else { items++; bytes += size; }
  });
  const [usage, articles, index, syncHistory, signals, jobs] = await Promise.all([estimateStorageUsage().catch(() => undefined), db.articles.count(), db.searchIndex.get('articles'), db.fetchRuns.count(), db.signals.count(), db.jobs.count()]);
  return { ...(usage ? { usage } : {}), articles, readerCache: { items, bytes }, offline: { items: offlineItems, bytes: offlineBytes }, searchIndexBytes: textBytes(index?.serialized), syncHistory, signals, jobs };
}

/**
 * Clears reader copies that can be fetched again. Offline downloads and saved articles are always kept;
 * with `olderThanDays`, only copies extracted before then go (and only for articles already read).
 */
export async function clearReaderCache(options: { olderThanDays?: number; now?: number } = {}): Promise<number> {
  const now = options.now ?? Date.now();
  const offlineIds = new Set(await db.offlineMeta.toCollection().primaryKeys());
  const candidates = options.olderThanDays === undefined
    ? await db.articleContent.toCollection().primaryKeys()
    : await db.articleContent.where('extractedAt').below(now - options.olderThanDays * DAY).primaryKeys();
  const states = await db.articleStates.bulkGet(candidates);
  const drop = candidates.filter((id, index) => !offlineIds.has(id) && !states[index]?.saved && (options.olderThanDays === undefined || states[index]?.state !== 'unread'));
  if (drop.length) await db.articleContent.bulkDelete(drop);
  return drop.length;
}

export async function clearSyncHistory(keepDays = 0, now = Date.now()): Promise<number> {
  const ids = keepDays ? await db.fetchRuns.where('startedAt').below(now - keepDays * DAY).primaryKeys() : await db.fetchRuns.toCollection().primaryKeys();
  if (ids.length) await db.fetchRuns.bulkDelete(ids);
  return ids.length;
}

export type HousekeepingResult = { readerCache: number; syncHistory: number; digests: number; orphanSignals: number };
/**
 * Routine trimming of caches that only ever grew: old reader copies of read articles, sync history
 * beyond two weeks, old digests, and learning signals whose article no longer exists.
 */
export async function runHousekeeping(now = Date.now()): Promise<HousekeepingResult> {
  const readerCache = await clearReaderCache({ olderThanDays: READER_CACHE_DAYS, now });
  const syncHistory = await clearSyncHistory(SYNC_HISTORY_DAYS, now);
  const oldDigests = await db.digests.where('createdAt').below(now - DIGEST_DAYS * DAY).primaryKeys();
  if (oldDigests.length) await db.digests.bulkDelete(oldDigests);
  const signals = await db.signals.toArray();
  const exists = await db.articles.bulkGet([...new Set(signals.map((signal) => signal.articleId))]);
  const alive = new Set(exists.flatMap((article) => article ? [article.id] : []));
  const orphans = signals.filter((signal) => !alive.has(signal.articleId) && now - signal.updatedAt > 7 * DAY).map((signal) => signal.id);
  if (orphans.length) await db.signals.bulkDelete(orphans);
  return { readerCache, syncHistory, digests: oldDigests.length, orphanSignals: orphans.length };
}

/** At most once a day, after a sync. */
export async function runHousekeepingIfDue(now = Date.now()): Promise<HousekeepingResult | undefined> {
  const stored = globalThis.chrome?.storage?.local ? (await chrome.storage.local.get(HOUSEKEEPING_KEY))[HOUSEKEEPING_KEY] : undefined;
  if (typeof stored === 'number' && now - stored < DAY) return undefined;
  if (globalThis.chrome?.storage?.local) await chrome.storage.local.set({ [HOUSEKEEPING_KEY]: now });
  return runHousekeeping(now);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}
