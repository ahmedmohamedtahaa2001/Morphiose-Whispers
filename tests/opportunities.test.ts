import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addManualJobFeed, ensureOpportunityDefaults, refreshOpportunitySources } from '../src/features/opportunities/service';
import { db } from '../src/infra/storage/db';
import { MATCHING_VERSION } from '../src/core/jobs';

describe('opportunities ingestion', () => {
  beforeEach(async () => { await db.delete(); await db.open(); });
  it('normalizes and stores manual RSS jobs while preserving pipeline state on refresh', async () => {
    const source = await addManualJobFeed('Hiring feed', 'https://jobs.example.com/feed.xml');
    const body = '<rss><channel><item><title>Acme: Shopify Liquid Developer</title><link>https://jobs.example.com/role?utm_source=rss</link><description>Remote worldwide. Full-time opportunity.</description><pubDate>Sat, 17 Oct 2026 10:00:00 GMT</pubDate><category>Shopify</category></item></channel></rss>';
    const fetchImpl = vi.fn().mockImplementation(async () => new Response(body, { headers: { 'content-type': 'application/rss+xml', ETag: 'etag-1' } }));
    const first = await refreshOpportunitySources({ fetchImpl, now: Date.UTC(2026, 9, 18, 12) });
    expect(first.total).toBe(1);
    const savedJob = await db.jobs.toCollection().first();
    expect(savedJob).toMatchObject({ company: 'Acme', title: 'Shopify Liquid Developer', sourceId: source.id, region: 'remote' });
    await db.jobStates.update(savedJob!.id, { status: 'applied', notes: 'Sent portfolio.' });
    const second = await refreshOpportunitySources({ fetchImpl, now: Date.UTC(2026, 9, 18, 12, 5) });
    expect(second.total).toBe(0);
    expect(await db.jobStates.get(savedJob!.id)).toMatchObject({ status: 'applied', notes: 'Sent portfolio.' });
  });
  it('isolates a bad source and records its health error', async () => {
    await addManualJobFeed('Broken feed', 'https://jobs.example.com/feed.xml');
    const result = await refreshOpportunitySources({ fetchImpl: vi.fn().mockResolvedValue(new Response('bad', { status: 503 })) });
    expect(result.failures).toBe(1);
    expect((await db.jobSources.where('adapter').equals('rss').first())?.lastError).toContain('503');
  });
  it('reclassifies legacy records once so old false-remote and false-full-time labels do not persist', async () => {
    await db.jobs.put({ id: 'legacy:1', title: 'Product Designer', company: 'Studio', location: 'Austin, United States', country: 'United States', region: 'remote', workMode: 'unknown', jobType: 'full_time', track: [], tags: [], sourceId: 'legacy', sourceIds: ['legacy'], sourceName: 'Legacy', url: 'https://example.com/jobs/1', fetchedAt: Date.now(), matchScore: 0, matchReasons: [], dedupeKey: 'legacy' });
    await ensureOpportunityDefaults();
    expect(await db.jobs.get('legacy:1')).toMatchObject({ region: 'other', jobType: 'unknown', matchingVersion: MATCHING_VERSION });
  });
  it('adds Glassdoor, JobHunt, and Google search links to existing settings without overwriting edits', async () => {
    await ensureOpportunityDefaults();
    const settings = (await db.opportunitySettings.get('opportunities'))!;
    const linkedin = settings.quickSearchLinks.find((link) => link.label === 'LinkedIn Jobs · Shopify')!;
    const edited = { ...linkedin, label: 'My LinkedIn search', template: 'https://example.com/custom-search?q={query}' };
    const custom = { id: 'search-custom-board', label: 'My custom board', template: 'https://example.com/jobs' };
    await db.opportunitySettings.put({ ...settings, quickSearchLinks: settings.quickSearchLinks.map((link) => link.id === linkedin.id ? edited : link).concat(custom) });
    await ensureOpportunityDefaults();
    const updated = (await db.opportunitySettings.get('opportunities'))!;
    expect(updated.quickSearchLinks.map((link) => link.label)).toEqual(expect.arrayContaining(['Glassdoor · Shopify', 'Glassdoor · Media buying', 'JobHunt.work · Multi-platform', 'Google Jobs · Online search']));
    expect(updated.quickSearchLinks).toContainEqual(edited);
    expect(updated.quickSearchLinks).toContainEqual(custom);
  });
  it('upgrades existing Egypt board links in place without duplicating the sites', async () => {
    await ensureOpportunityDefaults();
    const settings = (await db.opportunitySettings.get('opportunities'))!;
    await db.opportunitySettings.put({ ...settings, quickSearchLinks: settings.quickSearchLinks.map((link) => link.id === 'search-bayt' ? { ...link, template: 'https://www.bayt.com/en/egypt/jobs/{query}/' } : link) });
    await ensureOpportunityDefaults();
    const links = (await db.opportunitySettings.get('opportunities'))!.quickSearchLinks;
    expect(links.filter((link) => link.id === 'search-bayt')).toHaveLength(1);
    expect(links.find((link) => link.id === 'search-bayt')).toMatchObject({ template: 'https://www.bayt.com/en/egypt/jobs/search/?q={query}', region: 'egypt' });
  });
});
