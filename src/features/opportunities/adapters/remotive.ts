import { fetchJson } from '../../../infra/http/client';
import { inferJobType, type JobDraft } from '../../../core/jobs';
import type { SourceAdapter } from './types';
import { stripMarkup } from './rss-utils';

type RemotiveJob = { id?: number; url?: string; title?: string; company_name?: string; candidate_required_location?: string; job_type?: string; publication_date?: string; description?: string; salary?: string; category?: string; tags?: string[] };
function parseSalary(value?: string): { min?: number; max?: number; currency?: string } { const nums = value?.match(/[\d,]+(?:\.\d+)?/g)?.map((part) => Number(part.replace(/,/g, ''))).filter(Number.isFinite) ?? []; const currency = value?.match(/USD|EUR|GBP|EGP|AED|SAR|\$/i)?.[0]?.replace('$', 'USD').toUpperCase(); return { ...(nums[0] ? { min: nums[0] } : {}), ...(nums[1] ? { max: nums[1] } : {}), ...(currency ? { currency } : {}) }; }
export const remotiveAdapter: SourceAdapter = {
  id: 'remotive',
  async fetch(source, context = {}) {
    const response = await fetchJson(source.endpoint, { headers: { Accept: 'application/json' } }, { fetchImpl: context.fetchImpl, etag: source.etag, lastModified: source.lastModified, maxBytes: 1_000_000 });
    if (response.kind === 'not_modified') return { kind: 'not_modified' };
    if (response.kind === 'error') throw new Error(response.message);
    const root = response.data as { jobs?: RemotiveJob[] };
    if (!Array.isArray(root?.jobs)) throw new Error('Remotive response has no jobs list.');
    const now = context.now ?? Date.now();
    const jobs: JobDraft[] = root.jobs.flatMap((job) => {
      if (!job.url || !job.title) return [];
      const salary = parseSalary(job.salary);
      const snippet = stripMarkup(job.description);
      const tags = [...(job.tags ?? []), ...(job.category ? [job.category] : [])];
      return [{ id: `remotive:${job.id ?? job.url}`, title: job.title, company: job.company_name ?? '', location: job.candidate_required_location ?? 'Remote · Worldwide', workMode: 'remote', jobType: inferJobType(job.title, job.job_type ?? ''), sourceId: source.id, sourceName: source.displayName, url: job.url, fetchedAt: now, ...(job.publication_date && Number.isFinite(Date.parse(job.publication_date)) ? { postedAt: Date.parse(job.publication_date) } : {}), ...(snippet ? { snippet } : {}), tags, ...(salary.min ? { salaryMin: salary.min } : {}), ...(salary.max ? { salaryMax: salary.max } : {}), ...(salary.currency ? { salaryCurrency: salary.currency } : {}) }];
    });
    return { kind: 'ok', jobs, ...(response.etag ? { etag: response.etag } : {}), ...(response.lastModified ? { lastModified: response.lastModified } : {}) };
  },
};
