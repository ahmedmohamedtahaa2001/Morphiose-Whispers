import { fetchFeed } from '../../../infra/http/client';
import type { SourceAdapter } from './types';
import { rssJobs } from './rss-utils';

// Someone offering work. "[For Hire]" is the opposite: a freelancer advertising
// themselves — those used to slip through and flooded r/forhire results.
const HIRING_SIGNAL = /(?:\[\s*(?:hiring|task|paid project|paid)\s*\]|\b(?:we are hiring|we're hiring|i am hiring|i'm hiring|hiring a|hiring an|looking to hire|want to hire|looking for (?:a|an|someone|freelancer|developer|marketer|designer|expert)|need (?:a|an|someone|freelancer|developer|marketer|help with)|seeking (?:a|an|freelancer|developer|marketer)|paid project|project available|open contract|freelance opportunity|job opening|job opportunity|budget is|my budget)\b)/i;
const SELF_PROMOTION = /\[\s*(?:for hire|fh|offer|offering)\s*\]|\bfor hire\b|\b(?:i am|i'm) (?:a|an) [^.]{0,50}\b(?:available|offering my services|taking (?:new )?clients)\b|\bhire me\b|\bmy portfolio\b.{0,30}\b(?:available|services)\b/i;

export function isHiringPost(text: string): boolean {
  return HIRING_SIGNAL.test(text) && !SELF_PROMOTION.test(text.slice(0, 160));
}

export const redditAdapter: SourceAdapter = {
  id: 'reddit',
  async fetch(source, context = {}) {
    const response = await fetchFeed(source.endpoint, { etag: source.etag, lastModified: source.lastModified }, { fetchImpl: context.fetchImpl, timeoutMs: 15_000 });
    if (response.kind === 'not_modified') return { kind: 'not_modified' };
    if (response.kind === 'error') throw new Error(response.message);
    const jobs = rssJobs(response.text, source, context.now)
      .filter((job) => isHiringPost(`${job.title} ${job.snippet ?? ''}`))
      // Reddit hiring posts are online work unless they say otherwise.
      .map((job) => ({ ...job, location: job.location || (/\b(on[- ]?site|in[- ]office|in person)\b/i.test(`${job.title} ${job.snippet ?? ''}`) ? '' : 'Remote · online'), ...(/\bfull[- ]time\b/i.test(job.title) ? {} : { jobType: 'freelance' as const }) }));
    return { kind: 'ok', jobs, ...(response.etag ? { etag: response.etag } : {}), ...(response.lastModified ? { lastModified: response.lastModified } : {}) };
  },
};
