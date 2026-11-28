import { fetchFeed } from '../../../infra/http/client';
import type { SourceAdapter } from './types';
import { rssJobs } from './rss-utils';

export const weWorkRemotelyAdapter: SourceAdapter = {
  id: 'wwr',
  async fetch(source, context = {}) {
    const response = await fetchFeed(source.endpoint, { etag: source.etag, lastModified: source.lastModified }, { fetchImpl: context.fetchImpl });
    if (response.kind === 'not_modified') return { kind: 'not_modified' };
    if (response.kind === 'error') throw new Error(response.message);
    return { kind: 'ok', jobs: rssJobs(response.text, source, context.now).map((job) => ({ ...job, workMode: 'remote' })), ...(response.etag ? { etag: response.etag } : {}), ...(response.lastModified ? { lastModified: response.lastModified } : {}) };
  },
};
