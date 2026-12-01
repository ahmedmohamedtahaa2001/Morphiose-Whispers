/**
 * How often news syncs automatically (hours; 0 = manual only). Shared by the extension and the
 * Android app, stored in chrome.storage.local (the app's shim maps it to device storage).
 * Each automatic sync only checks sources that are due (ingestion/service nextFetchDelay).
 */
export const SYNC_KEY = 'newsSyncHours';
export const SYNC_CHOICES = [1, 3, 6, 0] as const;
export const DEFAULT_SYNC_HOURS = 1;

export function parseSyncHours(value: unknown): number {
  return typeof value === 'number' && (SYNC_CHOICES as readonly number[]).includes(value) ? value : DEFAULT_SYNC_HOURS;
}
export async function getSyncHours(): Promise<number> { return parseSyncHours((await chrome.storage.local.get(SYNC_KEY))[SYNC_KEY]); }
export async function setSyncHours(hours: number): Promise<void> { await chrome.storage.local.set({ [SYNC_KEY]: parseSyncHours(hours) }); }
export function syncChoiceLabel(hours: number): string { return hours === 0 ? 'Off — manual only (lightest)' : hours === 1 ? 'Every hour' : `Every ${hours} hours (lighter)`; }
