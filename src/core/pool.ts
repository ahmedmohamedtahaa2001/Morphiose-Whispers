/**
 * Runs `worker` over `items` with at most `limit` in flight, and never two items with the same key at
 * once (e.g. the same host: many Medium tags or subreddits share one server that rate-limits per client).
 * Results keep the input order. A rejected worker rejects the whole run, so callers catch inside `worker`.
 */
export async function runPool<T, R>(items: readonly T[], limit: number, keyOf: (item: T) => string, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  const pending = items.map((item, index) => ({ item, index, key: keyOf(item) }));
  const busyKeys = new Set<string>();
  let active = 0;
  return new Promise<R[]>((resolve, reject) => {
    let failed = false;
    const pump = () => {
      if (failed) return;
      if (!pending.length && active === 0) { resolve(results); return; }
      while (active < Math.max(1, limit)) {
        const nextIndex = pending.findIndex((entry) => !busyKeys.has(entry.key));
        if (nextIndex === -1) return;
        const [entry] = pending.splice(nextIndex, 1);
        active++; busyKeys.add(entry!.key);
        worker(entry!.item).then((value) => { results[entry!.index] = value; }, (error: unknown) => { failed = true; reject(error); })
          .finally(() => { active--; busyKeys.delete(entry!.key); pump(); });
      }
    };
    pump();
  });
}

export function hostKey(url: string): string { try { return new URL(url).hostname.replace(/^www\./, '').toLowerCase(); } catch { return url; } }

/** Retry delay after `failures` consecutive errors: 30 min, 1 h, 2 h … capped, or the server's Retry-After when longer. */
export function failureBackoff(failures: number, retryAfterMs?: number, capMs = 12 * 3_600_000): number {
  const exponential = Math.min(capMs, 30 * 60_000 * 2 ** Math.max(0, failures - 1));
  return Math.min(capMs * 2, Math.max(exponential, retryAfterMs ?? 0));
}
