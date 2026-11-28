export type StorageUsage = { usedBytes: number; quotaBytes: number; ratio: number };

export async function estimateStorageUsage(): Promise<StorageUsage | undefined> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return undefined;
  const estimate = await navigator.storage.estimate();
  const usedBytes = estimate.usage ?? 0;
  const quotaBytes = estimate.quota ?? 0;
  return { usedBytes, quotaBytes, ratio: quotaBytes > 0 ? usedBytes / quotaBytes : 0 };
}
