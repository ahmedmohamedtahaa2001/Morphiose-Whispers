/**
 * Live-data evaluation of the opportunity pipeline. Skipped by default.
 * Run: LIVE_DIR=/path/with/downloaded/feeds pnpm vitest run tests/live
 * (files: himalayas.json, wn.json, wwr.xml, remotive.json, remoteok.json)
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { normalizeJob, filterAndSortJobs, dedupeJobs, type JobDraft } from '../../src/core/jobs';
import { formatPay, rankJobs } from '../../src/core/opportunity-intel';
import { parseHimalayas } from '../../src/features/opportunities/adapters/himalayas';
import { parseWorkingNomads } from '../../src/features/opportunities/adapters/workingnomads';
import { parseWwrFeed } from '../../src/features/opportunities/adapters/weworkremotely';
import { defaultOpportunitySettings } from '../../src/features/opportunities/defaults';
import { rssJobs, stripMarkup } from '../../src/features/opportunities/adapters/rss-utils';
import { marketplaceJobs } from '../../src/features/opportunities/adapters/marketplace';
import { readdirSync } from 'node:fs';

const dir = process.env.LIVE_DIR ?? '';
describe.skipIf(!dir || !existsSync(dir))('live opportunity evaluation', () => {
  it('parses, scores and ranks real feeds', () => {
    const read = (file: string) => readFileSync(path.join(dir, file), 'utf8');
    const now = Date.now();
    const drafts: JobDraft[] = [
      ...parseHimalayas(JSON.parse(read('himalayas.json')), 'himalayas', 'Himalayas', now),
      ...parseWorkingNomads(JSON.parse(read('wn.json')), 'workingnomads', 'Working Nomads', now),
      ...parseWwrFeed(read('wwr.xml'), 'wwr-all', 'WWR', now),
      ...(JSON.parse(read('remotive.json')).jobs as Array<Record<string, string>>).map((job) => ({ title: job.title!, company: job.company_name ?? '', location: job.candidate_required_location ?? 'Remote · Worldwide', workMode: 'remote' as const, sourceId: 'remotive', sourceName: 'Remotive', url: job.url!, fetchedAt: now, postedAt: Date.parse(job.publication_date ?? ''), snippet: stripMarkup(job.description), tags: [job.category ?? ''] })),
      ...(JSON.parse(read('remoteok.json')) as Array<Record<string, unknown>>).filter((job) => job.position).map((job) => ({ title: String(job.position), company: String(job.company ?? ''), location: String(job.location || 'Remote · Worldwide'), workMode: 'remote' as const, sourceId: 'remoteok', sourceName: 'RemoteOK', url: String(job.apply_url ?? job.url), fetchedAt: now, postedAt: Date.parse(String(job.date ?? '')), snippet: stripMarkup(String(job.description ?? '')), tags: (job.tags as string[]) ?? [], ...(job.salary_min ? { salaryMin: Number(job.salary_min) } : {}), ...(job.salary_max ? { salaryMax: Number(job.salary_max) } : {}) })),
    ];
    const marketplace = (file: string, endpoint: string) => marketplaceJobs(rssJobs(read(file), { id: file, adapter: 'marketplace', displayName: file, endpoint, enabled: true }, now), endpoint);
    if (existsSync(path.join(dir, 'mostaql.xml'))) drafts.push(...marketplace('mostaql.xml', 'https://mostaql.com/rss'));
    for (const file of readdirSync(dir).filter((name) => name.startsWith('fl-'))) drafts.push(...marketplace(file, 'https://www.freelancer.com/rss/x.xml'));
    const jobs = dedupeJobs(drafts.map((draft) => normalizeJob(draft)));
    const count = (pred: (job: (typeof jobs)[number]) => boolean) => jobs.filter(pred).length;
    const stats = {
      total: jobs.length,
      eligibility: { worldwide: count((j) => j.eligibility === 'worldwide'), region_ok: count((j) => j.eligibility === 'region_ok'), restricted: count((j) => j.eligibility === 'restricted'), unknown: count((j) => j.eligibility === 'unknown') },
      types: { freelance: count((j) => j.jobType === 'freelance'), contract: count((j) => j.jobType === 'contract'), full_time: count((j) => j.jobType === 'full_time'), part_time: count((j) => j.jobType === 'part_time'), unknown: count((j) => j.jobType === 'unknown') },
      withPay: count((j) => Boolean(j.payAnnualUsd || j.salaryMin)), flagged: count((j) => Boolean(j.flags?.length)),
      tracked: count((j) => j.track.length > 0),
    };
    const ranked = rankJobs(jobs, new Map(), now);
    const radar = filterAndSortJobs(ranked, { ...defaultOpportunitySettings(), postedWithin: '30d' }, 'radar', now);
    console.log('LIVE STATS', JSON.stringify(stats));
    console.log('RADAR (min score 35, open to Egypt):', radar.length);
    for (const job of radar.slice(0, 15)) console.log(`  ${job.rankScore} | ${job.title.slice(0, 48)} | ${job.company.slice(0, 18)} | ${job.eligibilityNote} | ${job.jobType} | ${job.payPeriod && (job.salaryMin || job.salaryMax) ? formatPay({ min: job.salaryMin, max: job.salaryMax, currency: job.salaryCurrency ?? 'USD', period: job.payPeriod }) : '-'} | ${job.matchReasons.slice(0, 3).join('; ')}`);
    const freelance = filterAndSortJobs(ranked, { ...defaultOpportunitySettings(), postedWithin: '30d', jobType: 'freelance' }, 'radar', now);
    console.log('FREELANCE RADAR:', freelance.length);
    for (const job of freelance.slice(0, 14)) console.log(`  ${job.rankScore} | ${job.title.slice(0, 50)} | ${job.sourceId.slice(0, 14)} | ${job.payPeriod && (job.salaryMin || job.salaryMax) ? formatPay({ min: job.salaryMin, max: job.salaryMax, currency: job.salaryCurrency ?? 'USD', period: job.payPeriod }) : '-'} | ${job.matchReasons.slice(0, 3).join('; ')}`);
    console.log('MOSTAQL:'); for (const job of ranked.filter((j) => j.sourceId === 'mostaql.xml').sort((a, b) => b.rankScore - a.rankScore)) console.log(`  ${job.rankScore} | ${job.title.slice(0, 60)} | ${job.eligibilityNote} | ${job.track.join(',') || '-'}`);
    console.log('RESTRICTED SAMPLE:'); for (const job of jobs.filter((j) => j.eligibility === 'restricted').slice(0, 8)) console.log(`  ${job.title.slice(0, 40)} | ${job.location.slice(0, 40)} | ${job.eligibilityNote}`);
    console.log('UNKNOWN SAMPLE:'); for (const job of jobs.filter((j) => j.eligibility === 'unknown').slice(0, 8)) console.log(`  ${job.title.slice(0, 40)} | ${job.location.slice(0, 50)}`);
    console.log('FLAGGED:'); for (const job of jobs.filter((j) => j.flags?.length).slice(0, 8)) console.log(`  ${job.title.slice(0, 50)} | ${job.flags!.join(', ')}`);
    expect(jobs.length).toBeGreaterThan(100);
  });
});
