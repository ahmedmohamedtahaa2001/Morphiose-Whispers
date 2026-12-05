import { clearDecorationCache } from './feed-decorate';
import { clearRankingCaches, invalidateTasteProfile } from './ranking/taste';

/**
 * In-memory caches (search index, ranking features, card decorations, taste profile) make the feed fast
 * while it is in use, but there is no reason to hold them while it sits in the background. Each rebuilds
 * itself on demand, so releasing them is always safe.
 */
export async function freeMemoryCaches(): Promise<void> {
  clearDecorationCache();
  clearRankingCaches();
  invalidateTasteProfile();
  // Only touch search if it was ever loaded (importing it here would load it just to empty it).
  const search = searchModule;
  if (search) await search.releaseSearchMemory();
}

type Releasable = { releaseSearchMemory(): Promise<void> };
let searchModule: Releasable | undefined;
/** Called by the search module itself once loaded, so memory release can reach it without importing it. */
export function registerSearchModule(module: Releasable): void { searchModule = module; }

/**
 * Releases caches after the page has been hidden for a while (a tab in the background, the app sent
 * home). Returns a cleanup function.
 */
export function releaseMemoryWhenHidden(delayMs = 5 * 60_000): () => void {
  if (typeof document === 'undefined') return () => undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const onVisibility = () => {
    clearTimeout(timer);
    if (document.visibilityState === 'hidden') timer = setTimeout(() => void freeMemoryCaches().catch(() => undefined), delayMs);
  };
  document.addEventListener('visibilitychange', onVisibility);
  return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', onVisibility); };
}
