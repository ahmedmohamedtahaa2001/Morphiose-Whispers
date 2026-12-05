/**
 * Keeps open extension pages live without a reload:
 *  - background syncs (scheduled or started from another tab) become the same window events the
 *    manual Resync button fires, so the feed, counts and Opportunities board re-read the library;
 *  - a page that opens or comes back into view asks the service worker to sync whatever is due.
 */
export type SyncCompleteDetail = { auto: boolean; added?: number };
type SyncMessage = { type?: string; scope?: 'news' | 'jobs'; auto?: boolean; added?: number };

export function startSyncBridge(): () => void {
  const runtime = globalThis.chrome?.runtime;
  if (!runtime?.onMessage || !runtime.sendMessage) return () => undefined;
  const onMessage = (message: SyncMessage) => {
    if (message?.type !== 'morphiose-sync-complete') return;
    const detail: SyncCompleteDetail = { auto: Boolean(message.auto), ...(typeof message.added === 'number' ? { added: message.added } : {}) };
    window.dispatchEvent(new CustomEvent(message.scope === 'jobs' ? 'morphiose-jobs-refreshed' : 'signal-refresh-complete', { detail }));
  };
  runtime.onMessage.addListener(onMessage);
  let last = 0;
  const poke = () => {
    if (document.visibilityState !== 'visible' || Date.now() - last < 60_000) return;
    last = Date.now();
    Promise.resolve(runtime.sendMessage({ type: 'sync-if-due' })).catch(() => undefined);
  };
  poke();
  document.addEventListener('visibilitychange', poke);
  window.addEventListener('online', poke);
  return () => { runtime.onMessage.removeListener(onMessage); document.removeEventListener('visibilitychange', poke); window.removeEventListener('online', poke); };
}

/** Whether a refresh event came from an automatic background sync (vs. the user's own resync). */
export function isAutoSync(event: Event): SyncCompleteDetail | undefined {
  const detail = (event as CustomEvent<SyncCompleteDetail | undefined>).detail;
  return detail?.auto ? detail : undefined;
}
