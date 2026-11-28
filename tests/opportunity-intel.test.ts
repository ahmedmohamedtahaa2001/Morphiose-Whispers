import { describe, expect, it } from 'vitest';
import { engagementType, formatPay, freshnessBoost, learnJobPreferences, learnedBoost, parsePay, rankJobs, redFlags, remoteEligibility } from '../src/core/opportunity-intel';
import { filterAndSortJobs, normalizeJob } from '../src/core/jobs';
import { isHiringPost } from '../src/features/opportunities/adapters/reddit';
import { parseWwrFeed } from '../src/features/opportunities/adapters/weworkremotely';
import { parseHimalayas } from '../src/features/opportunities/adapters/himalayas';
import { defaultOpportunitySettings } from '../src/features/opportunities/defaults';
import type { Job, JobState } from '../src/infra/storage/types';

const elig = (title: string, location: string, snippet = '', extra = {}) => remoteEligibility({ title, location, snippet, workMode: 'remote', ...extra }).level;

describe('remote eligibility (candidate in Egypt)', () => {
  it('accepts worldwide and region-inclusive roles', () => {
    expect(elig('Shopify Developer', 'Anywhere in the World')).toBe('worldwide');
    expect(elig('Media Buyer', 'Remote · EMEA')).toBe('region_ok');
    expect(elig('Frontend Dev', 'Remote (GMT+2 ± 3h)')).toBe('region_ok');
    expect(elig('Designer', 'Remote · Middle East & Africa')).toBe('region_ok');
  });
  it('rejects remote roles limited to other countries, even when the feed says "Anywhere"', () => {
    expect(elig('Customer Lead [EU]', 'Anywhere in the World')).toBe('restricted');
    expect(elig('React Engineer', 'Remote - USA')).toBe('restricted');
    expect(elig('PPC Specialist', 'Remote', 'You must be located in the United States.')).toBe('restricted');
    expect(elig('Engineer', 'Remote', 'Candidates must be authorized to work in the US.')).toBe('restricted');
    expect(elig('Analyst', 'US only, remote')).toBe('restricted');
    expect(elig('Developer', 'Remote · Canada')).toBe('restricted');
  });
  it('uses structured restrictions and timezones when the source provides them', () => {
    expect(elig('X', 'Remote', '', { locationRestrictions: [] })).toBe('worldwide');
    expect(elig('X', 'Remote', '', { locationRestrictions: [], timezoneRestrictions: [-8, -7, -6, -5] })).toBe('restricted');
    expect(elig('X', 'Remote', '', { locationRestrictions: [], timezoneRestrictions: [1, 2, 3] })).toBe('worldwide');
    expect(elig('X', 'Remote', '', { locationRestrictions: ['Egypt', 'Kenya'] })).toBe('region_ok');
    expect(elig('X', 'Remote', '', { locationRestrictions: ['United States'] })).toBe('restricted');
  });
  it('leaves unstated eligibility as unknown instead of guessing', () => {
    expect(elig('Shopify Developer', 'Remote')).toBe('unknown');
  });
});

describe('pay parsing', () => {
  it('understands hourly, project, annual and k-ranges', () => {
    expect(parsePay('Paying $40-60/hr for Shopify work')).toMatchObject({ min: 40, max: 60, period: 'hour', currency: 'USD', hourlyUsd: 50 });
    expect(parsePay('[Hiring] landing page, budget $500')).toMatchObject({ min: 500, period: 'project' });
    expect(parsePay('Salary: $80k - $120k')).toMatchObject({ min: 80_000, max: 120_000, period: 'year', annualUsd: 100_000 });
    expect(parsePay('€70,000 per year')).toMatchObject({ currency: 'EUR', period: 'year', annualUsd: 75_600 });
    expect(parsePay('Competitive salary')).toBeUndefined();
    expect(parsePay('Budget: ₹600 - ₹1500 INR')).toMatchObject({ min: 600, max: 1500, currency: 'INR', period: 'project' });
    expect(parsePay('Raised $22.7 million in funding')).toBeUndefined();
    expect(parsePay('Budget: $15 - $25 USD / hour')).toMatchObject({ min: 15, max: 25, period: 'hour' });
    expect(formatPay({ min: 40, max: 60, currency: 'USD', period: 'hour' })).toBe('$40–60/hr');
    expect(formatPay({ min: 80_000, max: 120_000, currency: 'USD', period: 'year' })).toBe('$80k–120k/yr');
  });
});

describe('quality and engagement signals', () => {
  it('flags scams and low-quality posts', () => {
    expect(redFlags('Registration fee of $30 required to start').flags).toContain('Asks you to pay');
    expect(redFlags('Apply via Telegram: @recruiter').flags).toContain('Off-platform contact only');
    expect(redFlags('Commission-only sales role').flags).toContain('Commission-only pay');
    expect(redFlags('Senior Shopify developer, $90k').flags).toEqual([]);
  });
  it('detects freelance vs contract vs full-time wording', () => {
    expect(engagementType('[Hiring] Need a Shopify dev for a theme fix')).toBe('freelance');
    expect(engagementType('React dev', '$45/hr, ~20h/week')).toBe('freelance');
    expect(engagementType('6-month contract Frontend Engineer')).toBe('contract');
    expect(engagementType('Senior Engineer', 'This is a full-time permanent role')).toBe('full_time');
  });
  it('treats Reddit [For Hire] self-promotion as not a job', () => {
    expect(isHiringPost('[Hiring] Shopify developer for store migration, budget $800')).toBe(true);
    expect(isHiringPost('[For Hire] Experienced Shopify developer available')).toBe(false);
    expect(isHiringPost("I'm a media buyer available for new clients, looking for a project")).toBe(false);
    expect(isHiringPost('Looking for a developer to build our MVP')).toBe(true);
  });
});

const base = (id: string, patch: Partial<Job> = {}): Job => normalizeJob({ title: 'Shopify Developer', company: `Co ${id}`, location: 'Remote', sourceId: 's', sourceName: 'S', url: `https://jobs.dev/${id}`, fetchedAt: Date.now(), postedAt: Date.now(), ...patch } as never);

describe('scoring and ranking', () => {
  it('scores an open-worldwide freelance Shopify gig above the same role restricted to the US', () => {
    const open = base('open', { location: 'Anywhere', snippet: 'Freelance Shopify theme work, $50/hr' } as Partial<Job>);
    const us = base('us', { location: 'Remote - USA', snippet: 'Freelance Shopify theme work, $50/hr' } as Partial<Job>);
    expect(open.eligibility).toBe('worldwide');
    expect(us.eligibility).toBe('restricted');
    expect(open.matchScore).toBeGreaterThan(us.matchScore + 15);
    expect(open).toMatchObject({ jobType: 'freelance', salaryMin: 50, payPeriod: 'hour', payAnnualUsd: 90_000 });
    expect(us.matchReasons.join(' ')).toMatch(/Not open to you/);
  });
  it('judges project budgets in USD across currencies', () => {
    const inr = base('inr', { title: 'Google Ads specialist', snippet: 'Budget: ₹600 - ₹1500 INR' } as Partial<Job>);
    const usd = base('usd', { title: 'Google Ads specialist', snippet: 'Budget: $750 - $1500 USD' } as Partial<Job>);
    expect(inr.matchReasons).toContain('Tiny budget');
    expect(usd.matchReasons).toContain('Solid project budget');
    expect(usd.fitRaw!).toBeGreaterThan(inr.fitRaw! + 8);
  });
  it('penalizes red flags enough to sink a post', () => {
    const scam = base('scam', { snippet: 'Shopify store job. Pay a registration fee to start, contact us on Telegram to apply.' } as Partial<Job>);
    expect(scam.flags).toEqual(expect.arrayContaining(['Asks you to pay', 'Off-platform contact only']));
    expect(scam.matchScore).toBeLessThan(base('ok').matchScore - 40);
  });
  it('freshness decays and learning from your pipeline moves similar jobs', () => {
    const now = Date.now();
    expect(freshnessBoost(now - 3_600_000, now, now).points).toBeGreaterThan(0);
    expect(freshnessBoost(now - 60 * 86_400_000, now, now).points).toBeLessThan(0);
    const applied = base('a', { company: 'Acme', tags: ['liquid'] } as Partial<Job>);
    const ignored = base('i', { title: 'Customer Support Agent', company: 'Spam Inc', tags: ['support'] } as Partial<Job>);
    const states: JobState[] = [{ jobId: applied.id, status: 'applied', updatedAt: now }, { jobId: ignored.id, status: 'ignored', updatedAt: now }];
    const model = learnJobPreferences([applied, ignored], states, now);
    expect(learnedBoost(base('a2', { company: 'Acme', tags: ['liquid'] } as Partial<Job>), model).points).toBeGreaterThan(0);
    expect(learnedBoost(base('i2', { title: 'Support Agent', company: 'Spam Inc', tags: ['support'] } as Partial<Job>), model).points).toBeLessThan(0);
    const marketplaceModel = learnJobPreferences([base('m1', { company: 'freelancer.com client', title: 'Meta Ads manager' } as Partial<Job>)], [{ jobId: 's:https://jobs.dev/m1', status: 'applied', updatedAt: now }], now);
    expect([...marketplaceModel.keys()].some((key) => key.startsWith('company:'))).toBe(false);
    const ranked = rankJobs([base('x', { company: 'Acme', tags: ['liquid'] } as Partial<Job>)], model, now);
    expect(ranked[0]!.rankReasons[0]).toMatch(/Like jobs you saved\/applied/);
  });
  it('the Radar view gathers remote + freelance across regions and hides roles you cannot take', () => {
    const settings = { ...defaultOpportunitySettings(), minScore: 0, postedWithin: 'all' as const };
    const jobs = [base('ww', { location: 'Worldwide' } as Partial<Job>), base('us', { location: 'Remote - USA' } as Partial<Job>), base('cairo', { location: 'Cairo, Egypt', snippet: 'Freelance project' } as Partial<Job>), base('onsite', { location: 'Berlin, Germany', snippet: 'Full-time on site' } as Partial<Job>)];
    const ids = filterAndSortJobs(jobs, settings, 'radar').map((job) => job.company);
    expect(ids).toEqual(expect.arrayContaining(['Co ww', 'Co cairo']));
    expect(ids).not.toContain('Co us');
    expect(ids).not.toContain('Co onsite');
    expect(filterAndSortJobs(jobs, { ...settings, hideRestricted: false }, 'radar').map((job) => job.company)).toContain('Co us');
  });
});

describe('source parsers', () => {
  it('reads WWR region/type fields that the generic RSS parser dropped', () => {
    const xml = `<rss><channel><item><title>Acme: Senior Shopify Developer</title><link>https://weworkremotely.com/remote-jobs/acme-shopify</link><region>Anywhere in the World</region><country></country><type>Contract</type><category>Front-End Programming</category><pubDate>${new Date().toUTCString()}</pubDate><description>&lt;p&gt;Build Liquid sections.&lt;/p&gt;</description></item></channel></rss>`;
    const [draft] = parseWwrFeed(xml, 'wwr', 'WWR');
    expect(draft).toMatchObject({ company: 'Acme', title: 'Senior Shopify Developer', location: 'Anywhere in the World', jobType: 'contract', snippet: 'Build Liquid sections.' });
    expect(normalizeJob(draft!).eligibility).toBe('worldwide');
  });
  it('maps Himalayas restrictions, salary and dates', () => {
    const [draft] = parseHimalayas({ jobs: [{ title: 'Growth Marketer', companyName: 'Orbit', employmentType: 'Contractor', minSalary: 50000, maxSalary: 70000, currency: 'USD', salaryPeriod: 'annual', locationRestrictions: ['United States'], timezoneRestrictions: [-5], categories: ['Performance-Marketing'], pubDate: 1795860648, applicationLink: 'https://himalayas.app/companies/orbit/jobs/growth' }] }, 'himalayas', 'Himalayas');
    expect(draft).toMatchObject({ jobType: 'contract', salaryMin: 50000, payPeriod: 'year', locationRestrictions: ['United States'], postedAt: 1795860648000 });
    expect(normalizeJob(draft!)).toMatchObject({ eligibility: 'restricted', eligibilityNote: 'Only United States', payAnnualUsd: 60000 });
  });
});
