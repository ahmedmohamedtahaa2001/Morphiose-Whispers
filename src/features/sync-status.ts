import { db } from '../infra/storage/db';
import { getSyncHours, isSyncDue, jobsIntervalHours, lastSyncAt } from './sync-settings';

export type SourceIssue = { id: string; name: string; error: string; failures: number; retryAt?: number };
export type SyncLane = {
  lastAt?: number;
  nextAt?: number;
  enabled: number;
  /** Sources an automatic sync would check right now. */
  due: number;
  healthy: number;
  issues: SourceIssue[];
  /** Soonest per-source check that isn't due yet. */
  nextSourceAt?: number;
};
export type SyncStatus = { hours: number; jobsHours: number; news: SyncLane & { articles: number; unread: number; last24h: number }; jobs: SyncLane & { listings: number; fresh: number } };

type Scheduled = { id: string; enabled: boolean; displayName: string; lastError?: string; lastSuccessAt?: number; nextFetchAt?: number; failureCount?: number };

function lane(sources: Scheduled[], lastAt: number | undefined, everyHours: number, now: number): SyncLane {
  const enabled = sources.filter((source) => source.enabled);
  const upcoming = enabled.flatMap((source) => source.nextFetchAt && source.nextFetchAt > now ? [source.nextFetchAt] : []);
  const issues = enabled.filter((source) => source.lastError).map((source) => ({ id: source.id, name: source.displayName, error: source.lastError!, failures: source.failureCount ?? 1, ...(source.nextFetchAt ? { retryAt: source.nextFetchAt } : {}) }))
    .sort((a, b) => b.failures - a.failures || a.name.localeCompare(b.name));
  const due = isSyncDue(lastAt, everyHours, now);
  return {
    ...(lastAt ? { lastAt } : {}),
    ...(everyHours > 0 ? { nextAt: due.nextAt ?? now } : {}),
    enabled: enabled.length,
    due: enabled.filter((source) => !source.nextFetchAt || source.nextFetchAt <= now).length,
    healthy: enabled.filter((source) => !source.lastError && source.lastSuccessAt).length,
    issues,
    ...(upcoming.length ? { nextSourceAt: Math.min(...upcoming) } : {}),
  };
}

/** Everything the control panels show about freshness, for both news and jobs. Local reads only. */
export async function getSyncStatus(now = Date.now()): Promise<SyncStatus> {
  const hours = await getSyncHours();
  const jobsHours = jobsIntervalHours(hours);
  const [sources, jobSources, settings, newsAt, jobsAt, articles, unreadStates, last24h, jobs, fresh] = await Promise.all([
    db.sources.filter((source) => source.type !== 'manual' && !source.noFeed).toArray(),
    db.jobSources.toArray(),
    db.settings.get('settings'),
    lastSyncAt('news'),
    lastSyncAt('jobs'),
    db.articles.count(),
    db.articleStates.filter((state) => state.state === 'unread').count(),
    db.articles.where('fetchedAt').above(now - 86_400_000).count(),
    db.jobs.count(),
    db.jobs.filter((job) => job.fetchedAt > now - 86_400_000).count(),
  ]);
  const jobLastAt = jobsAt ?? (jobSources.reduce((max, source) => Math.max(max, source.lastFetchedAt ?? 0), 0) || undefined);
  return {
    hours, jobsHours,
    news: { ...lane(sources, newsAt ?? settings?.newsLastSyncAt, hours, now), articles, unread: unreadStates, last24h },
    jobs: { ...lane(jobSources, jobLastAt, jobsHours, now), listings: jobs, fresh },
  };
}

/** "in 12 min", "3 h ago" — short relative time for status lines. */
export function relativeTime(at: number | undefined, now = Date.now()): string {
  if (!at) return 'never';
  const diff = at - now;
  const abs = Math.abs(diff);
  const text = abs < 60_000 ? 'moments' : abs < 3_600_000 ? `${Math.round(abs / 60_000)} min` : abs < 86_400_000 ? `${Math.round(abs / 3_600_000)} h` : `${Math.round(abs / 86_400_000)} d`;
  if (abs < 60_000) return diff >= 0 ? 'any moment' : 'just now';
  return diff >= 0 ? `in ${text}` : `${text} ago`;
}
