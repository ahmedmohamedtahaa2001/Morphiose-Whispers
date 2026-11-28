import type { JobDraft } from '../../../core/jobs';
import { fetchJson } from '../../../infra/http/client';
import type { SourceAdapter } from './types';
import { stripMarkup } from './rss-utils';

type RemoteOkJob = { id?: string | number; position?: string; company?: string; location?: string; description?: string; url?: string; apply_url?: string; date?: string; tags?: string[]; salary_min?: number; salary_max?: number; salary_currency?: string };
export const remoteOkAdapter: SourceAdapter = {
  id: 'remoteok',
  async fetch(source, context = {}) {
    const response = await fetchJson(source.endpoint, { headers: { Accept: 'application/json' } }, { fetchImpl: context.fetchImpl, etag: source.etag, lastModified: source.lastModified, maxBytes: 1_000_000 });
    if (response.kind === 'not_modified') return { kind: 'not_modified' };
    if (response.kind === 'error') throw new Error(response.message);
    if (!Array.isArray(response.data)) throw new Error('RemoteOK response is not a job list.');
    const now = context.now ?? Date.now();
    const jobs: JobDraft[] = (response.data as RemoteOkJob[]).flatMap((job) => {
      const url = job.apply_url ?? job.url;
      if (!url || !job.position) return [];
      const snippet = stripMarkup(job.description);
      return [{ id: `remoteok:${job.id ?? url}`, title: job.position, company: job.company ?? '', location: job.location ?? 'Remote · Worldwide', workMode: 'remote', sourceId: source.id, sourceName: source.displayName, url, fetchedAt: now, ...(job.date && Number.isFinite(Date.parse(job.date)) ? { postedAt: Date.parse(job.date) } : {}), ...(snippet ? { snippet } : {}), tags: job.tags ?? [], ...(job.salary_min ? { salaryMin: job.salary_min } : {}), ...(job.salary_max ? { salaryMax: job.salary_max } : {}), ...(job.salary_currency ? { salaryCurrency: job.salary_currency } : {}) }];
    });
    return { kind: 'ok', jobs, ...(response.etag ? { etag: response.etag } : {}), ...(response.lastModified ? { lastModified: response.lastModified } : {}) };
  },
};
