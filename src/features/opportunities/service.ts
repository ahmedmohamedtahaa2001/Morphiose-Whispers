import { canonicalJobUrl, dedupeJobs, MATCHING_VERSION, normalizeJob, normalizeJobText, scoreJobMatch, type JobDraft } from '../../core/jobs';
import { db } from '../../infra/storage/db';
import { validateSourceUrl } from '../../core/source-url';
import type { Job, JobSource, JobState } from '../../infra/storage/types';
import { createDefaultQuickSearchLinks, DEFAULT_JOB_SOURCES, defaultOpportunitySettings } from './defaults';
import { manualRssAdapter } from './adapters/manual-rss';
import { redditAdapter } from './adapters/reddit';
import { remotiveAdapter } from './adapters/remotive';
import { remoteOkAdapter } from './adapters/remoteok';
import { weWorkRemotelyAdapter } from './adapters/weworkremotely';
import { himalayasAdapter } from './adapters/himalayas';
import { workingNomadsAdapter } from './adapters/workingnomads';
import { marketplaceAdapter } from './adapters/marketplace';
import type { SourceAdapter } from './adapters/types';
import { failureBackoff, hostKey, runPool } from '../../core/pool';

const adapters: Record<JobSource['adapter'], SourceAdapter> = { wwr: weWorkRemotelyAdapter, remotive: remotiveAdapter, remoteok: remoteOkAdapter, reddit: redditAdapter, rss: manualRssAdapter, himalayas: himalayasAdapter, workingnomads: workingNomadsAdapter, marketplace: marketplaceAdapter };

export async function ensureOpportunityDefaults(): Promise<void> {
  await db.transaction('rw', db.jobSources, db.opportunitySettings, db.jobs, async () => {
    for (const source of DEFAULT_JOB_SOURCES) {
      const existing = await db.jobSources.get(source.id);
      if (!existing) await db.jobSources.add(source);
      // Ship-time metadata only; the user's enabled/endpoint choices are left alone.
      else {
        const patch: Partial<JobSource> = {};
        if (Boolean(existing.recommended) !== Boolean(source.recommended)) patch.recommended = source.recommended ?? false;
        // Fix shipped endpoints that were wrong (Remotive "software-dev" silently returned the default list) without touching user-added feeds.
        if (existing.endpoint === 'https://remotive.com/api/remote-jobs?category=software-dev' || (existing.id === 'reddit-hiring-boards' && existing.endpoint !== source.endpoint)) { patch.endpoint = source.endpoint; patch.displayName = source.displayName; patch.etag = undefined; patch.lastModified = undefined; patch.lastError = undefined; }
        if (Object.keys(patch).length) await db.jobSources.update(source.id, patch);
      }
    }
    const settings = await db.opportunitySettings.get('opportunities');
    if (!settings) await db.opportunitySettings.add(defaultOpportunitySettings());
    else {
      // Add newly shipped search destinations without resetting user edits or custom links.
      const defaults = createDefaultQuickSearchLinks();
      const existingIds = new Set((settings.quickSearchLinks ?? []).map((link) => link.id));
      const additions = defaults.filter((link) => !existingIds.has(link.id));
      const legacyTemplates: Record<string, string> = {
        'search-indeed': 'https://www.indeed.com/jobs?q={query}&l={location}',
        'search-bayt': 'https://www.bayt.com/en/egypt/jobs/{query}/',
        'search-forasna': 'https://forasna.com/jobs-search/{query}-jobs',
      };
      const migratedLinks = (settings.quickSearchLinks ?? []).map((link) => {
        const fresh = defaults.find((candidate) => candidate.id === link.id);
        return fresh && legacyTemplates[link.id] === link.template ? { ...link, template: fresh.template, region: fresh.region } : link;
      });
      if (additions.length || migratedLinks.some((link, index) => link !== settings.quickSearchLinks[index])) await db.opportunitySettings.put({ ...settings, quickSearchLinks: [...migratedLinks, ...additions] });
    }
    // Re-score previously saved records once after matcher changes so old
    // classifications do not keep filtering out valid jobs indefinitely.
    const outdatedJobs = await db.jobs.filter((job) => job.matchingVersion !== MATCHING_VERSION).toArray();
    // One bulk write instead of a put per job (thousands of jobs re-score after a matcher change).
    if (outdatedJobs.length) await db.jobs.bulkPut(outdatedJobs.map((oldJob) => {
      const refreshed = normalizeJob({ ...oldJob, track: undefined, region: undefined, jobType: undefined, eligibility: undefined, eligibilityNote: undefined, flags: undefined, payAnnualUsd: undefined, payPeriod: undefined });
      return { ...refreshed, id: oldJob.id, sourceIds: oldJob.sourceIds?.length ? oldJob.sourceIds : [oldJob.sourceId] };
    }));
  });
}

export async function addManualJobFeed(label: string, feedUrl: string): Promise<JobSource> {
  const validation = validateSourceUrl(feedUrl);
  if (!validation.ok) throw new Error(validation.message);
  const id = `rss-${new URL(feedUrl).hostname.toLowerCase()}-${Date.now().toString(36)}`;
  const source: JobSource = { id, adapter: 'rss', displayName: label.trim() || validation.url.hostname, endpoint: validation.url.href, enabled: true };
  await db.jobSources.add(source);
  return source;
}

function sameListing(a: Job, b: Job): boolean {
  if (canonicalJobUrl(a.url) === canonicalJobUrl(b.url)) return true;
  return normalizeJobText(a.company) === normalizeJobText(b.company) && dedupeJobs([a, b]).length === 1;
}

export type OpportunityRefreshResult = { total: number; failures: number; skipped?: number; pruned?: number; sources: Array<{ id: string; name: string; count: number; error?: string }> };

const HOUR = 3_600_000;
/** Reddit and freelance marketplaces turn over within hours; big job boards a few times a day. */
function basePollMs(source: JobSource): number { return source.adapter === 'reddit' || source.adapter === 'marketplace' ? 90 * 60_000 : 3 * HOUR; }
/** Next scheduled check: back to the base rate when a source had something new, slowing (×1.5, ≤ 8 h) while it doesn't. */
export function nextJobPoll(source: JobSource, newJobs: number, now: number): number {
  const base = basePollMs(source);
  if (newJobs > 0 || !source.nextFetchAt || !source.lastFetchedAt) return now + base;
  const previous = Math.max(base, source.nextFetchAt - source.lastFetchedAt);
  return now + Math.min(8 * HOUR, Math.round(previous * 1.5));
}

/** Pipeline states the user acted on are kept forever; untouched listings expire. */
const KEPT_STATUSES = new Set<JobState['status']>(['saved', 'applied', 'interview', 'offer', 'rejected']);
const JOB_MAX_AGE_MS = 45 * 24 * HOUR;
const JOB_UNLISTED_MS = 10 * 24 * HOUR;
/**
 * Listings nobody acted on are removed once they are 45 days old, or when an enabled source has stopped
 * listing them for 10 days (filled or withdrawn). Keeps the board current and the scoring pass small.
 */
export async function pruneStaleJobs(now = Date.now()): Promise<number> {
  const [jobs, states, sources] = await Promise.all([db.jobs.toArray(), db.jobStates.toArray(), db.jobSources.toArray()]);
  const status = new Map(states.map((state) => [state.jobId, state.status]));
  const enabled = new Set(sources.filter((source) => source.enabled).map((source) => source.id));
  const stale = jobs.filter((job) => {
    if (KEPT_STATUSES.has(status.get(job.id) ?? 'new')) return false;
    if (now - (job.postedAt ?? job.fetchedAt) > JOB_MAX_AGE_MS && now - job.fetchedAt > 7 * 24 * HOUR) return true;
    const stillTracked = (job.sourceIds ?? [job.sourceId]).some((id) => enabled.has(id));
    return Boolean(stillTracked && job.lastSeenAt && now - job.lastSeenAt > JOB_UNLISTED_MS);
  }).map((job) => job.id);
  if (stale.length) await db.transaction('rw', db.jobs, db.jobStates, async () => { await db.jobs.bulkDelete(stale); await db.jobStates.bulkDelete(stale); });
  return stale.length;
}

type FetchOutcome = { source: JobSource; result?: Awaited<ReturnType<SourceAdapter['fetch']>>; error?: string };

export async function refreshOpportunitySources(options: { fetchImpl?: typeof fetch; now?: number; /** Automatic run: only sources whose adaptive schedule is due. */ scheduled?: boolean } = {}): Promise<OpportunityRefreshResult> {
  await ensureOpportunityDefaults();
  const [enabledSources, settings] = await Promise.all([db.jobSources.filter((source) => source.enabled).toArray(), db.opportunitySettings.get('opportunities')]);
  const now = options.now ?? Date.now();
  const sources = options.scheduled ? enabledSources.filter((source) => !source.nextFetchAt || source.nextFetchAt <= now) : enabledSources;
  // Network in parallel (one request at a time per host — Reddit rate-limits per client), merge serially below.
  const outcomes = await runPool<JobSource, FetchOutcome>(sources, 4, (source) => hostKey(source.endpoint), async (source) => {
    try {
      const endpointValidation = validateSourceUrl(source.endpoint);
      if (!endpointValidation.ok) throw new Error(`Source URL is not allowed: ${endpointValidation.message}`);
      return { source, result: await adapters[source.adapter].fetch(source, { ...options, now, settings }) };
    } catch (error) { return { source, error: error instanceof Error ? error.message : 'Source refresh failed.' }; }
  });
  // The library is read once per refresh (was once per source) and kept indexed in memory while merging.
  const currentJobs = await db.jobs.toArray();
  const jobsByUrl = new Map(currentJobs.map((job) => [canonicalJobUrl(job.url), job]));
  const jobsByCompany = new Map<string, Job[]>();
  const indexJob = (job: Job) => { jobsByUrl.set(canonicalJobUrl(job.url), job); const key = normalizeJobText(job.company); const list = jobsByCompany.get(key) ?? []; const at = list.findIndex((item) => item.id === job.id); if (at >= 0) list[at] = job; else list.push(job); jobsByCompany.set(key, list); };
  currentJobs.forEach(indexJob);
  const results: OpportunityRefreshResult['sources'] = [];
  let total = 0;
  for (const { source, result, error } of outcomes) {
    if (error || !result) {
      const failureCount = (source.failureCount ?? 0) + 1;
      await db.jobSources.update(source.id, { lastFetchedAt: now, lastError: error, failureCount, nextFetchAt: now + failureBackoff(failureCount) });
      results.push({ id: source.id, name: source.displayName, count: 0, error });
      continue;
    }
    if (result.kind === 'not_modified') {
      await db.jobSources.update(source.id, { lastFetchedAt: now, lastSuccessAt: now, lastError: undefined, failureCount: 0, nextFetchAt: nextJobPoll(source, 0, now) });
      results.push({ id: source.id, name: source.displayName, count: 0 });
      continue;
    }
    const normalized = dedupeJobs(result.jobs.flatMap((draft: JobDraft) => {
      const urlValidation = validateSourceUrl(draft.url);
      return urlValidation.ok ? [normalizeJob({ ...draft, url: urlValidation.url.href, fetchedAt: now })] : [];
    }));
    let storedCount = 0;
    const writes = new Map<string, Job>();
    const newStates: Array<{ jobId: string; status: 'new'; updatedAt: number }> = [];
    for (const job of normalized) {
      const duplicate = jobsByUrl.get(canonicalJobUrl(job.url)) ?? (jobsByCompany.get(normalizeJobText(job.company)) ?? []).find((existing) => sameListing(existing, job));
      if (duplicate) {
        const known = (duplicate.sourceIds ?? [duplicate.sourceId]).includes(source.id);
        const snippet = known ? duplicate.snippet ?? job.snippet : [duplicate.snippet, job.snippet].filter(Boolean).join(' ').slice(0, 1200) || undefined;
        const combined: Job = { ...duplicate, title: duplicate.matchScore >= job.matchScore ? duplicate.title : job.title, snippet, tags: [...new Set([...duplicate.tags, ...job.tags])], track: [...new Set([...duplicate.track, ...job.track])], sourceIds: [...new Set([...(duplicate.sourceIds ?? [duplicate.sourceId]), source.id])], postedAt: Math.max(duplicate.postedAt ?? 0, job.postedAt ?? 0) || undefined, lastSeenAt: now };
        const score = scoreJobMatch(combined);
        const merged: Job = { ...combined, matchScore: score.score, fitRaw: score.raw, matchReasons: score.reasons };
        writes.set(merged.id, merged); indexJob(merged);
      } else {
        const fresh: Job = { ...job, lastSeenAt: now };
        writes.set(fresh.id, fresh); indexJob(fresh);
        newStates.push({ jobId: fresh.id, status: 'new', updatedAt: now });
        storedCount++;
      }
    }
    const sourceJobCount = [...jobsByUrl.values()].filter((job) => job.sourceIds?.includes(source.id) || job.sourceId === source.id).length;
    await db.transaction('rw', db.jobs, db.jobStates, db.jobSources, async () => {
      if (writes.size) await db.jobs.bulkPut([...writes.values()]);
      // Never overwrite a pipeline state that already exists for this id.
      const existingStates = new Set((await db.jobStates.bulkGet(newStates.map((state) => state.jobId))).flatMap((state) => state ? [state.jobId] : []));
      const missing = newStates.filter((state) => !existingStates.has(state.jobId));
      if (missing.length) await db.jobStates.bulkPut(missing);
      await db.jobSources.update(source.id, { lastFetchedAt: now, etag: result.etag, lastModified: result.lastModified, lastSuccessAt: now, lastError: undefined, failureCount: 0, jobsCount: sourceJobCount, nextFetchAt: nextJobPoll(source, storedCount, now) });
    });
    total += storedCount;
    results.push({ id: source.id, name: source.displayName, count: storedCount });
  }
  const pruned = await pruneStaleJobs(now).catch(() => 0);
  return { total, failures: results.filter((result) => Boolean(result.error)).length, skipped: enabledSources.length - sources.length, pruned, sources: results };
}

/** The one-click "Remote & freelance" starter pack. */
export function recommendedSources(sources: JobSource[]): JobSource[] {
  return sources.filter((source) => source.recommended && !source.enabled);
}
