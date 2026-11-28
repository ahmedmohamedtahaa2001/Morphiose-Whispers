import type { JobDraft } from '../../../core/jobs';
import { fetchJson } from '../../../infra/http/client';
import type { SourceAdapter } from './types';
import { stripMarkup } from './rss-utils';

type HimalayasJob = { title?: string; excerpt?: string; description?: string; companyName?: string; employmentType?: string; minSalary?: number | null; maxSalary?: number | null; currency?: string | null; salaryPeriod?: string; seniority?: string[]; locationRestrictions?: string[]; timezoneRestrictions?: number[]; categories?: string[]; pubDate?: number | string; applicationLink?: string; guid?: string };

/** Himalayas publishes explicit location + timezone restrictions — the best eligibility data available. */
export function parseHimalayas(data: unknown, sourceId: string, sourceName: string, now = Date.now()): JobDraft[] {
  const jobs = (data as { jobs?: HimalayasJob[] })?.jobs;
  if (!Array.isArray(jobs)) throw new Error('Himalayas response has no jobs list.');
  return jobs.flatMap((job) => {
    const url = job.applicationLink ?? job.guid;
    if (!job.title || !url || !/^https?:\/\//.test(url)) return [];
    const restrictions = Array.isArray(job.locationRestrictions) ? job.locationRestrictions.filter((item) => typeof item === 'string') : [];
    const timezones = Array.isArray(job.timezoneRestrictions) ? job.timezoneRestrictions.filter((item) => typeof item === 'number') : [];
    const posted = typeof job.pubDate === 'number' ? job.pubDate * 1000 : Number(job.pubDate) * 1000;
    const snippet = stripMarkup(job.excerpt ?? job.description);
    const type = (job.employmentType ?? '').toLowerCase();
    const period = (job.salaryPeriod ?? '').toLowerCase();
    return [{
      id: `${sourceId}:${url}`, title: job.title, company: job.companyName ?? '', location: restrictions.length ? `Remote · ${restrictions.join(', ')}` : 'Remote · Worldwide',
      workMode: 'remote' as const, locationRestrictions: restrictions, timezoneRestrictions: timezones,
      jobType: type.includes('contract') ? 'contract' as const : type.includes('part') ? 'part_time' as const : type.includes('free') ? 'freelance' as const : type.includes('full') ? 'full_time' as const : 'unknown' as const,
      sourceId, sourceName, url, fetchedAt: now, ...(Number.isFinite(posted) && posted > 0 ? { postedAt: posted } : {}), ...(snippet ? { snippet } : {}),
      tags: [...(job.categories ?? []).map((category) => category.replace(/-/g, ' ')), ...(job.seniority ?? [])].slice(0, 8),
      ...(typeof job.minSalary === 'number' && job.minSalary > 0 ? { salaryMin: job.minSalary } : {}), ...(typeof job.maxSalary === 'number' && job.maxSalary > 0 ? { salaryMax: job.maxSalary } : {}),
      ...(job.currency ? { salaryCurrency: job.currency } : {}), ...(period.startsWith('hour') ? { payPeriod: 'hour' as const } : period.startsWith('month') ? { payPeriod: 'month' as const } : (job.minSalary || job.maxSalary) ? { payPeriod: 'year' as const } : {}),
    }];
  });
}

export const himalayasAdapter: SourceAdapter = {
  id: 'himalayas',
  async fetch(source, context = {}) {
    const response = await fetchJson(source.endpoint, { headers: { Accept: 'application/json' } }, { fetchImpl: context.fetchImpl, etag: source.etag, lastModified: source.lastModified, maxBytes: 2_000_000 });
    if (response.kind === 'not_modified') return { kind: 'not_modified' };
    if (response.kind === 'error') throw new Error(response.message);
    return { kind: 'ok', jobs: parseHimalayas(response.data, source.id, source.displayName, context.now), ...(response.etag ? { etag: response.etag } : {}), ...(response.lastModified ? { lastModified: response.lastModified } : {}) };
  },
};
