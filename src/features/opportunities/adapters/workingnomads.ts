import type { JobDraft } from '../../../core/jobs';
import { fetchJson } from '../../../infra/http/client';
import type { SourceAdapter } from './types';
import { stripMarkup } from './rss-utils';

type NomadJob = { url?: string; title?: string; description?: string; company_name?: string; category_name?: string; tags?: string; location?: string; pub_date?: string };

export function parseWorkingNomads(data: unknown, sourceId: string, sourceName: string, now = Date.now()): JobDraft[] {
  if (!Array.isArray(data)) throw new Error('Working Nomads response is not a job list.');
  return (data as NomadJob[]).flatMap((job) => {
    if (!job.title || !job.url || !/^https?:\/\//.test(job.url)) return [];
    const posted = Date.parse(job.pub_date ?? '');
    const snippet = stripMarkup(job.description);
    return [{ id: `${sourceId}:${job.url}`, title: job.title, company: job.company_name ?? '', location: job.location ? `Remote · ${job.location}` : 'Remote', workMode: 'remote' as const, sourceId, sourceName, url: job.url, fetchedAt: now, ...(Number.isFinite(posted) ? { postedAt: posted } : {}), ...(snippet ? { snippet } : {}), tags: [job.category_name ?? '', ...(job.tags ?? '').split(',')].map((tag) => tag.trim()).filter(Boolean).slice(0, 8) }];
  });
}

export const workingNomadsAdapter: SourceAdapter = {
  id: 'workingnomads',
  async fetch(source, context = {}) {
    const response = await fetchJson(source.endpoint, { headers: { Accept: 'application/json' } }, { fetchImpl: context.fetchImpl, etag: source.etag, lastModified: source.lastModified, maxBytes: 1_500_000 });
    if (response.kind === 'not_modified') return { kind: 'not_modified' };
    if (response.kind === 'error') throw new Error(response.message);
    return { kind: 'ok', jobs: parseWorkingNomads(response.data, source.id, source.displayName, context.now), ...(response.etag ? { etag: response.etag } : {}), ...(response.lastModified ? { lastModified: response.lastModified } : {}) };
  },
};
