import { useCallback, useEffect, useState } from 'react';
import { useBus } from '../../ui/hooks';
import { getReadPositions } from '../../platform/reading';

/**
 * When the user last left the app. Articles fetched after it are "new since your last visit".
 * Written when the app goes to the background, re-read when it comes back, so the marker means
 * "arrived while you were away" rather than "since the app was installed".
 */
export function useLastVisit(): number | undefined {
  const [since, setSince] = useState<number>();
  useEffect(() => {
    const read = () => void chrome.storage.local.get('feedLastVisitAt').then((stored) => setSince(typeof stored.feedLastVisitAt === 'number' ? stored.feedLastVisitAt : Date.now()));
    const onVisibility = () => { if (document.hidden) void chrome.storage.local.set({ feedLastVisitAt: Date.now() }); else read(); };
    read();
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);
  return since;
}

/** Last successful news sync, refreshed after every sync and once a minute for the "x ago" label. */
export function useLastSync(): number | undefined {
  const [at, setAt] = useState<number>();
  const [, tick] = useState(0);
  const read = useCallback(() => void chrome.storage.local.get('newsLastSyncAt').then((stored) => setAt(typeof stored.newsLastSyncAt === 'number' ? stored.newsLastSyncAt : undefined)), []);
  useEffect(() => { read(); const timer = setInterval(() => tick((value) => value + 1), 60_000); return () => clearInterval(timer); }, [read]);
  useBus('signal-refresh-complete', read);
  return at;
}

export type Density = 'comfortable' | 'compact';
const DENSITY_KEY = 'feedDensity';
export function useDensity(): [Density, (next: Density) => void] {
  const [density, setDensity] = useState<Density>('comfortable');
  useEffect(() => { void chrome.storage.local.get(DENSITY_KEY).then((stored) => { if (stored[DENSITY_KEY] === 'compact') setDensity('compact'); }); }, []);
  const update = useCallback((next: Density) => { setDensity(next); void chrome.storage.local.set({ [DENSITY_KEY]: next }); }, []);
  return [density, update];
}

/** Reader scroll positions (0–1) for the "% read" bar on cards. */
export function useReadPositions(): Record<string, number> {
  const [positions, setPositions] = useState<Record<string, number>>({});
  const load = useCallback(() => void getReadPositions().then(setPositions), []);
  useEffect(load, [load]);
  useBus('morphiose-readpos-changed', load);
  return positions;
}

/** When an article is "from": its publish date, but never later than when we fetched it (some feeds post-date). */
export function articleTime(article: { publishedAt?: number; fetchedAt: number }): number {
  return Math.min(article.publishedAt ?? article.fetchedAt, article.fetchedAt);
}

/** "Today" / "Yesterday" / weekday / "Earlier" — headings for the chronological view. */
export function dayLabel(timestamp: number, now = new Date()): string {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (timestamp >= startOfToday) return 'Today';
  if (timestamp >= startOfToday - 86_400_000) return 'Yesterday';
  if (timestamp >= startOfToday - 6 * 86_400_000) return new Date(timestamp).toLocaleDateString('en-US', { weekday: 'long' });
  return 'Earlier';
}
