import { describe, expect, it } from 'vitest';
import { normalizeJob } from '../../src/core/jobs';

describe('job matching performance budget', () => {
  it('normalizes and scores 300 detailed listings quickly (re-scoring thousands must not block the Jobs screen)', () => {
    const snippet = 'We are hiring a Shopify developer to build custom Liquid sections, optimize Core Web Vitals, and integrate Klaviyo. You will work with our marketing team on Meta Ads landing pages, A/B tests, and analytics with GA4. Remote, worldwide, contract, $40-60/hr. '.repeat(5).slice(0, 1200);
    const drafts = Array.from({ length: 300 }, (_, i) => ({ title: `Senior Shopify Developer ${i}`, company: `Co ${i}`, location: 'Remote', sourceId: 's', sourceName: 'S', url: `https://jobs.dev/${i}`, fetchedAt: 1, postedAt: 1, snippet, tags: ['shopify', 'liquid', 'react'] }));
    const start = performance.now();
    const jobs = drafts.map((draft) => normalizeJob(draft as never));
    const ms = performance.now() - start;
    console.log('PERF', JSON.stringify({ normalize300Jobs: Math.round(ms) }));
    expect(jobs[0]!.matchScore).toBeGreaterThan(50);
    // ~75 ms here after caching normalized phrases (was ~870 ms); generous budget for slower CI machines.
    expect(ms).toBeLessThan(450);
  });
});
