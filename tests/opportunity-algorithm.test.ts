import { describe, expect, it } from 'vitest';
import { freshnessBoost, implicitJobWeight, postedLabel, learnJobPreferences, learnedBoost, rankJobs, redFlags, titleTerms } from '../src/core/opportunity-intel';
import { normalizeJob } from '../src/core/jobs';
import type { Job, JobState } from '../src/infra/storage/types';

const H = 3_600_000;
const NOW = Date.UTC(2026, 10, 30, 12);
const job = (id: string, patch: Partial<Job> = {}): Job => normalizeJob({ title: 'Shopify Developer', company: `Co ${id}`, location: 'Remote', sourceId: 's', sourceName: 'S', url: `https://jobs.dev/${id}`, fetchedAt: NOW, postedAt: NOW, ...patch } as never);

describe('freshness by engagement type', () => {
  it('rewards being early on freelance gigs and drops gigs that are likely awarded', () => {
    expect(freshnessBoost(NOW - 2 * H, NOW, NOW, 'freelance')).toMatchObject({ points: 14, label: expect.stringMatching(/early/) });
    expect(freshnessBoost(NOW - 12 * H, NOW, NOW, 'freelance').points).toBe(9);
    expect(freshnessBoost(NOW - 4 * 24 * H, NOW, NOW, 'freelance').points).toBe(-8);
    expect(freshnessBoost(NOW - 10 * 24 * H, NOW, NOW, 'freelance').points).toBe(-20);
  });

  it('keeps the gentler curve for full-time roles, which stay open for weeks', () => {
    expect(freshnessBoost(NOW - 4 * 24 * H, NOW, NOW, 'full_time').points).toBe(3);
    expect(freshnessBoost(NOW - 4 * 24 * H, NOW, NOW).points).toBe(3);
  });

  it('ranks a fresh gig above the same gig posted last week', () => {
    const fresh = job('fresh', { snippet: 'Freelance Shopify theme fix, fixed price budget $400', postedAt: NOW - H });
    const stale = job('stale', { snippet: 'Freelance Shopify theme fix, fixed price budget $400', postedAt: NOW - 6 * 24 * H });
    expect(fresh.jobType).toBe('freelance');
    const [first] = rankJobs([stale, fresh], new Map(), NOW).sort((a, b) => b.rankScore - a.rankScore);
    expect(first!.id).toBe(fresh.id);
  });
});

describe('learning from what you open', () => {
  it('weights clicking through to a listing above opening its details, with caps', () => {
    expect(implicitJobWeight({ views: 1 })).toBeCloseTo(0.4);
    expect(implicitJobWeight({ listingOpens: 1 })).toBeCloseTo(1.2);
    expect(implicitJobWeight({ views: 50, listingOpens: 50 })).toBeCloseTo(4.2);
  });

  it('boosts similar jobs after you click through, without any status change', () => {
    const clicked = job('clicked', { company: 'Acme Commerce', tags: ['hydrogen'] });
    const states: JobState[] = [{ jobId: clicked.id, status: 'new', updatedAt: NOW, listingOpens: 3, views: 2, lastViewedAt: NOW }];
    const model = learnJobPreferences([clicked], states, NOW);
    expect(learnedBoost(job('similar', { company: 'Acme Commerce', tags: ['hydrogen'] }), model).points).toBeGreaterThan(0);
  });

  it('does not let earlier clicks count in favour of a job you then ignored', () => {
    const ignored = job('ignored', { company: 'Spam Inc', title: 'Support Agent' });
    const model = learnJobPreferences([ignored], [{ jobId: ignored.id, status: 'ignored', updatedAt: NOW, listingOpens: 5, lastViewedAt: NOW }], NOW);
    expect(learnedBoost(job('again', { company: 'Spam Inc', title: 'Support Agent' }), model).points).toBeLessThan(0);
  });

  it('learns title keywords only once they show up on two jobs you reacted to', () => {
    expect(titleTerms('Senior Shopify Hydrogen Developer (Remote)')).toEqual(['shopify', 'hydrogen']);
    const one = learnJobPreferences([job('h1', { title: 'Hydrogen storefront build' })], [{ jobId: 's:https://jobs.dev/h1', status: 'applied', updatedAt: NOW }], NOW);
    expect(one.has('kw:hydrogen')).toBe(false);
    const two = learnJobPreferences([job('h1', { title: 'Hydrogen storefront build' }), job('h2', { title: 'Hydrogen migration' })], [
      { jobId: 's:https://jobs.dev/h1', status: 'applied', updatedAt: NOW }, { jobId: 's:https://jobs.dev/h2', status: 'saved', updatedAt: NOW },
    ], NOW);
    expect(two.get('kw:hydrogen')?.strength).toBeGreaterThan(0);
  });
});

describe('recruitment-fraud red flags', () => {
  it('flags requests for sensitive info, the cheque/vendor scam, and personal-email recruiters', () => {
    expect(redFlags('Selected candidates must send their bank account details and a passport copy to HR.').flags).toContain('Asks for sensitive personal info');
    expect(redFlags('We will mail you a check to deposit and buy equipment from our approved vendor.').flags).toContain('Cheque / equipment scam pattern');
    expect(redFlags('Please purchase the software from our approved vendor before day one.').flags).toContain('Cheque / equipment scam pattern');
    expect(redFlags('Send your CV to hiring.team2026@gmail.com today').flags).toContain('Personal email contact — verify the company');
  });

  it('does not flag reassurances or ordinary wording', () => {
    expect(redFlags('We will never ask you to send bank details or pay for equipment.').flags).toEqual([]);
    expect(redFlags('Our recruiters do not ask for your passport copy at any stage.').flags).toEqual([]);
    expect(redFlags('Check out our equipment budget: we reimburse any software you buy.').flags).toEqual([]);
    expect(redFlags('Apply at careers@acme.com with your portfolio.').flags).toEqual([]);
    expect(redFlags('Buy the laptop from a vendor of your choice; we cover it.').flags).toEqual([]);
  });

  it('lowers the match score of a listing that asks for bank details', () => {
    const scam = job('scam', { snippet: 'Shopify theme work. Provide your bank account details to get started.' });
    expect(scam.flags).toContain('Asks for sensitive personal info');
    expect(scam.matchScore).toBeLessThan(job('ok').matchScore - 20);
  });
});

describe('posted time labels', () => {
  const M = 60_000;
  it('says how long ago, in minutes and hours, for timestamped listings', () => {
    expect(postedLabel({ postedAt: NOW - 30_000, fetchedAt: NOW }, NOW)).toEqual({ text: 'Posted just now', fresh: true });
    expect(postedLabel({ postedAt: NOW - 25 * M, fetchedAt: NOW }, NOW).text).toBe('Posted 25 min ago');
    expect(postedLabel({ postedAt: NOW - 61 * M, fetchedAt: NOW }, NOW)).toEqual({ text: 'Posted 1 hour ago', fresh: true });
    expect(postedLabel({ postedAt: NOW - 7 * H, fetchedAt: NOW }, NOW)).toEqual({ text: 'Posted 7 hours ago', fresh: false });
    expect(postedLabel({ postedAt: NOW - 30 * H, fetchedAt: NOW }, NOW).text).toBe('Posted yesterday');
    expect(postedLabel({ postedAt: NOW - 4 * 24 * H, fetchedAt: NOW }, NOW).text).toBe('Posted 4 days ago');
    expect(postedLabel({ postedAt: Date.UTC(2026, 10, 2, 9), fetchedAt: NOW }, NOW).text).toBe('Posted on Nov 2');
  });
  it('keeps date-only listings at day precision and labels undated ones by when they were found', () => {
    expect(postedLabel({ postedAt: Date.UTC(2026, 10, 30), fetchedAt: NOW }, NOW)).toEqual({ text: 'Posted today', fresh: false });
    expect(postedLabel({ postedAt: Date.UTC(2026, 10, 29), fetchedAt: NOW }, NOW).text).toBe('Posted yesterday');
    expect(postedLabel({ fetchedAt: NOW - 3 * H }, NOW).text).toBe('Found 3 hours ago');
  });
});
