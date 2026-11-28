import { fetchFeed } from '../../../infra/http/client';
import type { JobDraft } from '../../../core/jobs';
import type { SourceAdapter } from './types';
import { rssJobs } from './rss-utils';

/**
 * Freelance marketplaces (Freelancer.com skill feeds, Mostaql). Every post is a
 * paid project open to anyone on the platform, so they are freelance + online,
 * and the budget / skills lines are pulled into structured fields.
 */
export function marketplaceJobs(drafts: JobDraft[], endpoint: string): JobDraft[] {
  const host = new URL(endpoint).hostname.replace(/^www\./, '');
  const arabMarket = /mostaql|khamsat|ureed/.test(host);
  return drafts.map((draft) => {
    const text = draft.snippet ?? '';
    const skills = text.match(/\bJobs:\s*([^)]+)\)?\s*$/i)?.[1]?.split(',').map((skill) => skill.trim()).filter(Boolean) ?? [];
    const snippet = text.replace(/\(\s*Budget:[^)]*\)\s*$/i, '').trim();
    const budget = text.match(/Budget:\s*([^,)]+(?:,\s*[^J][^,)]*)?)/i)?.[1]?.trim();
    return {
      ...draft, company: draft.company === 'Company not listed' ? `${host} client` : draft.company,
      location: arabMarket ? 'Online · Arab freelance market' : 'Worldwide · online marketplace', workMode: 'remote' as const, jobType: 'freelance' as const,
      // Keep the budget line where the pay parser looks for it.
      ...(snippet || budget ? { snippet: `${budget ? `Budget: ${budget}. ` : ''}${snippet}`.slice(0, 700) } : {}),
      tags: [...new Set([...(draft.tags ?? []), ...skills])].slice(0, 10),
    };
  });
}

export const marketplaceAdapter: SourceAdapter = {
  id: 'marketplace',
  async fetch(source, context = {}) {
    const response = await fetchFeed(source.endpoint, { etag: source.etag, lastModified: source.lastModified }, { fetchImpl: context.fetchImpl });
    if (response.kind === 'not_modified') return { kind: 'not_modified' };
    if (response.kind === 'error') throw new Error(response.message);
    return { kind: 'ok', jobs: marketplaceJobs(rssJobs(response.text, source, context.now), source.endpoint), ...(response.etag ? { etag: response.etag } : {}), ...(response.lastModified ? { lastModified: response.lastModified } : {}) };
  },
};
