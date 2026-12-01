import { canonicalJobUrl, dedupeJobs, MATCHING_VERSION, normalizeJob, normalizeJobText, scoreJobMatch, type JobDraft } from '../../core/jobs';
import { db } from '../../infra/storage/db';
import { validateSourceUrl } from '../../core/source-url';
import type { Job, JobSource } from '../../infra/storage/types';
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

export type OpportunityRefreshResult = { total: number; failures: number; sources: Array<{ id: string; name: string; count: number; error?: string }> };
export async function refreshOpportunitySources(options: { fetchImpl?: typeof fetch; now?: number } = {}): Promise<OpportunityRefreshResult> {
  await ensureOpportunityDefaults();
  const [sources, settings] = await Promise.all([db.jobSources.filter((source) => source.enabled).toArray(), db.opportunitySettings.get('opportunities')]);
  const now = options.now ?? Date.now();
  const results: OpportunityRefreshResult['sources'] = [];
  let total = 0;
  for (const source of sources) {
    try {
      const endpointValidation = validateSourceUrl(source.endpoint);
      if (!endpointValidation.ok) throw new Error(`Source URL is not allowed: ${endpointValidation.message}`);
      const result = await adapters[source.adapter].fetch(source, { ...options, now, settings });
      const currentSource = { ...source, lastFetchedAt: now };
      if (result.kind === 'not_modified') {
        await db.jobSources.update(source.id, { lastFetchedAt: now, lastError: undefined });
        results.push({ id: source.id, name: source.displayName, count: source.jobsCount ?? 0 });
        continue;
      }
      const normalized = dedupeJobs(result.jobs.flatMap((draft: JobDraft) => {
        const urlValidation = validateSourceUrl(draft.url);
        return urlValidation.ok ? [normalizeJob({ ...draft, url: urlValidation.url.href, fetchedAt: now })] : [];
      }));
      const currentJobs = await db.jobs.toArray();
      const jobsByUrl = new Map(currentJobs.map((job) => [canonicalJobUrl(job.url), job]));
      const jobsByCompany = new Map<string, Job[]>();
      for (const job of currentJobs) { const key = normalizeJobText(job.company); const companyJobs = jobsByCompany.get(key) ?? []; companyJobs.push(job); jobsByCompany.set(key, companyJobs); }
      let storedCount = 0;
      let sourceJobCount = currentJobs.filter((job) => job.sourceIds?.includes(source.id) || job.sourceId === source.id).length;
      await db.transaction('rw', db.jobs, db.jobStates, db.jobSources, async () => {
        for (const job of normalized) {
          const duplicate = jobsByUrl.get(canonicalJobUrl(job.url)) ?? (jobsByCompany.get(normalizeJobText(job.company)) ?? []).find((existing) => sameListing(existing, job));
          if (duplicate) {
            if (!(duplicate.sourceIds ?? [duplicate.sourceId]).includes(source.id)) sourceJobCount++;
            const combined: Job = { ...duplicate, title: duplicate.matchScore >= job.matchScore ? duplicate.title : job.title, snippet: [duplicate.snippet, job.snippet].filter(Boolean).join(' ').slice(0, 1200) || undefined, tags: [...new Set([...duplicate.tags, ...job.tags])], track: [...new Set([...duplicate.track, ...job.track])], sourceIds: [...new Set([...(duplicate.sourceIds ?? [duplicate.sourceId]), source.id])], postedAt: Math.max(duplicate.postedAt ?? 0, job.postedAt ?? 0) || undefined };
            const score = scoreJobMatch(combined);
            const merged: Job = { ...combined, matchScore: score.score, fitRaw: score.raw, matchReasons: score.reasons };
            await db.jobs.put(merged);
          } else {
            await db.jobs.put(job);
            await db.jobStates.put({ jobId: job.id, status: 'new', updatedAt: now });
            currentJobs.push(job);
            jobsByUrl.set(canonicalJobUrl(job.url), job);
            const key = normalizeJobText(job.company); const companyJobs = jobsByCompany.get(key) ?? []; companyJobs.push(job); jobsByCompany.set(key, companyJobs);
            storedCount++;
            sourceJobCount++;
          }
        }
        await db.jobSources.update(source.id, { ...currentSource, etag: result.etag, lastModified: result.lastModified, lastSuccessAt: now, lastError: undefined, jobsCount: sourceJobCount });
      });
      total += storedCount;
      results.push({ id: source.id, name: source.displayName, count: storedCount });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Source refresh failed.';
      await db.jobSources.update(source.id, { lastFetchedAt: now, lastError: message });
      results.push({ id: source.id, name: source.displayName, count: 0, error: message });
    }
  }
  return { total, failures: results.filter((result) => Boolean(result.error)).length, sources: results };
}

/** The one-click "Remote & freelance" starter pack. */
export function recommendedSources(sources: JobSource[]): JobSource[] {
  return sources.filter((source) => source.recommended && !source.enabled);
}
