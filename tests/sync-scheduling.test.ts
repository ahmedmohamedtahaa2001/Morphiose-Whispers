import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isSyncDue, jobsIntervalHours, parseSyncHours } from '../src/features/sync-settings';
import { failureBackoff, runPool } from '../src/core/pool';
import { db } from '../src/infra/storage/db';
import { addManualJobFeed, nextJobPoll, pruneStaleJobs, refreshOpportunitySources } from '../src/features/opportunities/service';
import type { Job } from '../src/infra/storage/types';

const H = 3_600_000;
const NOW = Date.UTC(2026, 11, 5, 12);

describe('shared sync schedule', () => {
  it('accepts the 30-minute choice and falls back to hourly', () => {
    expect(parseSyncHours(0.5)).toBe(0.5);
    expect(parseSyncHours(2)).toBe(1);
  });
  it('runs jobs at half the news rate, never more often than every 2 hours', () => {
    expect([0.5, 1, 3, 6, 0].map(jobsIntervalHours)).toEqual([2, 2, 6, 12, 0]);
  });
  it('is due on first run, after the interval (with a small tolerance), and never when off', () => {
    expect(isSyncDue(undefined, 1, NOW).due).toBe(true);
    expect(isSyncDue(NOW - 30 * 60_000, 1, NOW)).toMatchObject({ due: false, nextAt: NOW + 30 * 60_000 });
    expect(isSyncDue(NOW - 59 * 60_000, 1, NOW).due).toBe(true);
    expect(isSyncDue(NOW - 10 * H, 0, NOW).due).toBe(false);
    // A clock that jumped backwards must not block syncing forever.
    expect(isSyncDue(NOW + 5 * H, 1, NOW).due).toBe(true);
  });
});

describe('fetch pool', () => {
  it('limits concurrency, serialises one host, and keeps input order', async () => {
    let active = 0; let peak = 0; const perHost = new Map<string, number>(); let hostClash = false;
    const items = ['a.com/1', 'a.com/2', 'b.com/1', 'c.com/1', 'a.com/3', 'd.com/1'];
    const results = await runPool(items, 3, (item) => item.split('/')[0]!, async (item) => {
      const host = item.split('/')[0]!;
      active++; peak = Math.max(peak, active);
      perHost.set(host, (perHost.get(host) ?? 0) + 1); if (perHost.get(host)! > 1) hostClash = true;
      await new Promise((resolve) => setTimeout(resolve, 5));
      perHost.set(host, perHost.get(host)! - 1); active--;
      return item.toUpperCase();
    });
    expect(results).toEqual(items.map((item) => item.toUpperCase()));
    expect(peak).toBeLessThanOrEqual(3);
    expect(hostClash).toBe(false);
  });
  it('backs off exponentially and honours a longer Retry-After', () => {
    expect([1, 2, 3, 10].map((failures) => failureBackoff(failures))).toEqual([0.5 * H, H, 2 * H, 12 * H]);
    expect(failureBackoff(1, 3 * H)).toBe(3 * H);
  });
});

describe('job refresh scheduling and pruning', () => {
  beforeEach(async () => { await db.delete(); await db.open(); });
  const rss = (items: string) => new Response(`<rss><channel>${items}</channel></rss>`, { headers: { 'content-type': 'application/rss+xml' } });
  const item = (slug: string) => `<item><title>Acme: Shopify Developer ${slug}</title><link>https://jobs.example.com/${slug}</link><description>Remote worldwide.</description><pubDate>${new Date(NOW - H).toUTCString()}</pubDate></item>`;

  it('scheduled runs only fetch due sources; manual refresh fetches all', async () => {
    const source = await addManualJobFeed('Feed', 'https://jobs.example.com/feed.xml');
    const fetchImpl = vi.fn().mockImplementation(async () => rss(item('one')));
    await refreshOpportunitySources({ fetchImpl, now: NOW });
    const after = (await db.jobSources.get(source.id))!;
    expect(after.nextFetchAt).toBe(NOW + 3 * H);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const scheduled = await refreshOpportunitySources({ fetchImpl, now: NOW + H, scheduled: true });
    expect(scheduled.skipped).toBe(1);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await refreshOpportunitySources({ fetchImpl, now: NOW + H });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('slows polling for a source with nothing new and resets when it has news', () => {
    const source = { id: 's', adapter: 'rss' as const, displayName: 'S', endpoint: 'https://x.dev', enabled: true, lastFetchedAt: NOW - 3 * H, nextFetchAt: NOW };
    expect(nextJobPoll(source, 0, NOW)).toBe(NOW + 4.5 * H);
    expect(nextJobPoll({ ...source, nextFetchAt: NOW + 7 * H }, 0, NOW)).toBe(NOW + 8 * H);
    expect(nextJobPoll(source, 2, NOW)).toBe(NOW + 3 * H);
    expect(nextJobPoll({ ...source, adapter: 'reddit' }, 1, NOW)).toBe(NOW + 1.5 * H);
  });

  it('prunes old or unlisted untouched jobs but keeps anything in the pipeline', async () => {
    await db.jobSources.put({ id: 'src', adapter: 'rss', displayName: 'Src', endpoint: 'https://jobs.example.com/feed.xml', enabled: true });
    const base = { company: 'Acme', location: 'Remote', region: 'remote', workMode: 'remote', jobType: 'full_time', track: [], tags: [], sourceId: 'src', sourceIds: ['src'], sourceName: 'Src', matchScore: 50, matchReasons: [], dedupeKey: 'k' } as const;
    const job = (id: string, patch: Partial<Job>): Job => ({ ...base, track: [], tags: [], sourceIds: ['src'], matchReasons: [], id, title: id, url: `https://jobs.example.com/${id}`, fetchedAt: NOW - 2 * H, ...patch });
    await db.jobs.bulkPut([
      job('fresh', { lastSeenAt: NOW - H }),
      job('ancient', { postedAt: NOW - 60 * 24 * H, fetchedAt: NOW - 50 * 24 * H }),
      job('unlisted', { lastSeenAt: NOW - 12 * 24 * H, fetchedAt: NOW - 12 * 24 * H }),
      job('applied-ancient', { postedAt: NOW - 60 * 24 * H, fetchedAt: NOW - 50 * 24 * H }),
    ]);
    await db.jobStates.put({ jobId: 'applied-ancient', status: 'applied', updatedAt: NOW });
    expect(await pruneStaleJobs(NOW)).toBe(2);
    expect((await db.jobs.toCollection().primaryKeys()).sort()).toEqual(['applied-ancient', 'fresh']);
  });
});
