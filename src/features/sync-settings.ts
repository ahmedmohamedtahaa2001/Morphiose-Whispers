/**
 * How often news syncs automatically (hours; 0 = manual only). Shared by the extension and the
 * Android app, stored in chrome.storage.local (the app's shim maps it to device storage).
 * Each automatic sync only checks sources that are due (ingestion/service nextFetchDelay).
 */
export const SYNC_KEY = 'newsSyncHours';
export const SYNC_CHOICES = [0.5, 1, 3, 6, 0] as const;
export const DEFAULT_SYNC_HOURS = 1;
export const NEWS_LAST_SYNC_KEY = 'newsLastSyncAt';
export const JOBS_LAST_SYNC_KEY = 'jobsLastSyncAt';
/** Both runtimes wake up this often to ask "is anything due?" — a storage read, no network. */
export const SYNC_TICK_MINUTES = 5;
/** A tick that lands a little early still counts, so a 1-hour schedule never slips to 1 h 05. */
const DUE_TOLERANCE_MS = 2 * 60_000;
const HOUR = 3_600_000;

export function parseSyncHours(value: unknown): number {
  return typeof value === 'number' && (SYNC_CHOICES as readonly number[]).includes(value) ? value : DEFAULT_SYNC_HOURS;
}
export async function getSyncHours(): Promise<number> { return parseSyncHours((await chrome.storage.local.get(SYNC_KEY))[SYNC_KEY]); }
export async function setSyncHours(hours: number): Promise<void> { await chrome.storage.local.set({ [SYNC_KEY]: parseSyncHours(hours) }); }
export function syncChoiceLabel(hours: number): string {
  if (hours === 0) return 'Off — manual only (lightest)';
  if (hours === 0.5) return 'Every 30 minutes (freshest)';
  return hours === 1 ? 'Every hour' : `Every ${hours} hours (lighter)`;
}
export function formatInterval(hours: number): string { return hours === 0 ? 'manual only' : hours < 1 ? `every ${Math.round(hours * 60)} minutes` : hours === 1 ? 'every hour' : `every ${hours} hours`; }

/**
 * Job boards change more slowly than news and rate-limit harder, so jobs follow the news cadence at
 * half the rate (never more often than every 2 hours). Off means off for both.
 */
export function jobsIntervalHours(newsHours: number): number { return newsHours === 0 ? 0 : Math.max(2, newsHours * 2); }

export type SyncKind = 'news' | 'jobs';
export type DueCheck = { due: boolean; lastAt?: number; nextAt?: number; everyMs: number };

/** Pure due check, shared by the extension service worker and the Android app's foreground loop. */
export function isSyncDue(lastAt: number | undefined, everyHours: number, now: number): DueCheck {
  const everyMs = everyHours * HOUR;
  if (everyHours === 0) return { due: false, ...(lastAt ? { lastAt } : {}), everyMs };
  if (!lastAt || lastAt > now) return { due: true, ...(lastAt ? { lastAt } : {}), everyMs };
  const nextAt = lastAt + everyMs;
  return { due: now >= nextAt - DUE_TOLERANCE_MS, lastAt, nextAt, everyMs };
}

export async function lastSyncAt(kind: SyncKind): Promise<number | undefined> {
  const key = kind === 'news' ? NEWS_LAST_SYNC_KEY : JOBS_LAST_SYNC_KEY;
  const value = (await chrome.storage.local.get(key))[key];
  return typeof value === 'number' ? value : undefined;
}
export async function markSyncStarted(kind: SyncKind, now = Date.now()): Promise<void> {
  await chrome.storage.local.set({ [kind === 'news' ? NEWS_LAST_SYNC_KEY : JOBS_LAST_SYNC_KEY]: now });
}
export async function syncDue(kind: SyncKind, now = Date.now(), fallbackLastAt?: number): Promise<DueCheck> {
  const hours = await getSyncHours();
  return isSyncDue((await lastSyncAt(kind)) ?? fallbackLastAt, kind === 'news' ? hours : jobsIntervalHours(hours), now);
}
