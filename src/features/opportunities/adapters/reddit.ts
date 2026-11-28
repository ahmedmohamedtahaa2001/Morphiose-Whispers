import { fetchFeed } from '../../../infra/http/client';
import type { SourceAdapter } from './types';
import { rssJobs } from './rss-utils';

const HIRING_SIGNAL = /(?:\[\s*(?:hiring|for hire|paid project)\s*\]|\b(?:we are hiring|i am hiring|hiring a|looking to hire|looking for (?:a|an|someone|freelancer|developer|marketer)|need (?:a|an|someone|freelancer|developer|marketer)|seeking (?:a|an|freelancer|developer|marketer)|paid project|project available|open contract|freelance opportunity|job opening|job opportunity)\b)/i;
export const redditAdapter: SourceAdapter = {
  id: 'reddit',
  async fetch(source, context = {}) {
    const response = await fetchFeed(source.endpoint, { etag: source.etag, lastModified: source.lastModified }, { fetchImpl: context.fetchImpl, timeoutMs: 15_000 });
    if (response.kind === 'not_modified') return { kind: 'not_modified' };
    if (response.kind === 'error') throw new Error(response.message);
    const jobs = rssJobs(response.text, source, context.now).filter((job) => HIRING_SIGNAL.test(`${job.title} ${job.snippet ?? ''}`));
    return { kind: 'ok', jobs, ...(response.etag ? { etag: response.etag } : {}), ...(response.lastModified ? { lastModified: response.lastModified } : {}) };
  },
};
