import { describe, expect, it } from 'vitest';
import { buildOpportunitySearchQuery, classifyJobTrack, dedupeJobs, filterAndSortJobs, inferJobType, MATCHING_VERSION, inferOpportunityRegion, inferWorkMode, normalizeJob, scoreJobMatch } from '../src/core/jobs';
import type { Job, OpportunitySettings } from '../src/infra/storage/types';

const baseSettings: OpportunitySettings = { id: 'opportunities', includeKeywords: [], excludeKeywords: [], ignoredCompanies: [], ignoredKeywords: [], selectedTracks: [], jobType: 'all', minScore: 0, country: 'all', workMode: 'all', postedWithin: 'all', sort: 'match', quickSearchLinks: [], communities: [], proposalSnippets: [] };
function job(id: string, title: string): Job { return { ...normalizeJob({ title, company: 'Acme', location: 'Remote worldwide', sourceId: 's', sourceName: 'Source', url: `https://example.com/${id}`, fetchedAt: 1, postedAt: 1, tags: ['Shopify'] }), id }; }

describe('opportunity matching core', () => {
  it('classifies role tracks using phrase-aware keywords', () => {
    expect(classifyJobTrack('Shopify Liquid theme developer')).toContain('shopify');
    expect(classifyJobTrack('Performance marketing media buyer for Meta Ads')).toContain('media_buying');
    expect(classifyJobTrack('Build MVP with Cursor and vibe coding')).toContain('vibe_coding');
    expect(classifyJobTrack('AI builder with Lovable')).toContain('vibe_coding');
    expect(classifyJobTrack('React TypeScript frontend engineer')).toContain('other_dev');
    expect(classifyJobTrack('an AI role in Email')).not.toContain('vibe_coding');
    expect(classifyJobTrack('React.js Engineer')).toContain('other_dev');
    expect(classifyJobTrack('Shopify theme specialist')).toContain('shopify');
    expect(classifyJobTrack('Headless commerce engineer · Hydrogen')).toContain('shopify');
    expect(classifyJobTrack('Lifecycle marketing and email automation manager')).toContain('media_buying');
    expect(classifyJobTrack('Low-code AI workflow builder')).toContain('vibe_coding');
    expect(classifyJobTrack('Full-stack React engineer')).toContain('other_dev');
    expect(classifyJobTrack('مطور واجهات أمامية')).toContain('other_dev');
    expect(classifyJobTrack('أخصائي إعلانات ممولة')).toContain('media_buying');
    expect(classifyJobTrack('مطور شوبيفاي')).toContain('shopify');
  });
  it('builds broad but track-specific quick-search query phrases', () => {
    expect(buildOpportunitySearchQuery('shopify')).toContain('"Shopify theme developer"');
    expect(buildOpportunitySearchQuery('media_buying')).toContain('"marketing automation"');
    expect(buildOpportunitySearchQuery()).toContain('"TypeScript developer"');
    expect(buildOpportunitySearchQuery('media_buying', 'egypt')).toContain('"ميديا باير"');
    expect(buildOpportunitySearchQuery('media_buying', 'remote')).not.toContain('ميديا باير');
  });
  it('keeps unknown locations and job types from being mislabeled as remote or full-time', () => {
    expect(inferOpportunityRegion('London, UK', '', 'onsite')).toBe('other');
    expect(inferOpportunityRegion('United States', '', 'remote')).toBe('remote');
    expect(inferJobType('Growth Marketer')).toBe('unknown');
    expect(inferJobType('Part-time Media Buyer')).toBe('part_time');
  });
  it('recognizes Egyptian cities, governorates, Arabic locations, and remote phrases', () => {
    for (const location of ['Alexandria, Egypt', '6th of October', 'Maadi, Cairo', 'المنصورة', 'القاهرة الجديدة', 'الإسكندرية']) {
      const normalized = normalizeJob({ title: 'Web Developer', company: '', location, sourceId: 's', sourceName: 'S', url: `https://example.com/${encodeURIComponent(location)}`, fetchedAt: 1 });
      expect(normalized.region).toBe('egypt');
      expect(normalized.country).toBe('Egypt');
    }
    expect(inferWorkMode('مصر', 'العمل عن بعد')).toBe('remote');
    expect(inferWorkMode('القاهرة', 'عمل هجين')).toBe('hybrid');
  });
  it('scores explainably by skill clusters, track fit, and preferred location', () => {
    const focused = scoreJobMatch({ title: 'Shopify Liquid Developer', snippet: 'Build Shopify themes', tags: [], track: ['shopify'], region: 'egypt', workMode: 'hybrid' });
    const vague = scoreJobMatch({ title: 'Project Coordinator', snippet: 'Interesting opportunity', tags: [], track: [], region: 'other', workMode: 'onsite' });
    expect(focused.score).toBeGreaterThan(70);
    expect(focused.score).toBeGreaterThan(vague.score);
    expect(focused.reasons).toContain('Shopify & Liquid in title');
    expect(focused.reasons).toContain('Track fit: shopify');
    expect(focused.reasons).toContain('Egypt location fit');
    expect(vague.reasons).toContain('Outside preferred region / work mode');
  });
  it('does not inflate the score by repeating synonyms for one skill family', () => {
    const once = scoreJobMatch({ title: 'Shopify Developer', snippet: '', tags: [], track: ['shopify'], region: 'remote' });
    const repeated = scoreJobMatch({ title: 'Shopify Liquid theme developer', snippet: 'Shopify Plus storefront theme', tags: ['Shopify', 'Liquid', 'Theme'], track: ['shopify'], region: 'remote' });
    expect(Math.abs(repeated.score - once.score)).toBeLessThanOrEqual(2);
  });
  it('deduplicates matching listings by canonical URL or company and similar title', () => {
    const listings = [{ company: 'Acme', title: 'Senior Shopify Developer', url: 'https://x.com/a?utm_source=one' }, { company: 'Acme', title: 'Senior Shopify Developer', url: 'https://x.com/a?utm_source=two' }, { company: 'Acme', title: 'Shopify Developer Senior', url: 'https://y.com/b' }];
    expect(dedupeJobs(listings)).toHaveLength(2);
    expect(dedupeJobs([{ company: 'Acme', title: 'Designer', url: 'https://x.com/jobs?id=1' }, { company: 'Acme', title: 'Designer', url: 'https://x.com/jobs?id=2' }])).toHaveLength(2);
  });
  it('normalizes track, work mode, region and score', () => {
    const normalized = normalizeJob({ title: 'Shopify Developer', company: 'A', location: 'Cairo, Egypt · hybrid', sourceId: 's', sourceName: 'S', url: 'https://example.com/job', fetchedAt: 5 });
    expect(normalized).toMatchObject({ region: 'egypt', workMode: 'hybrid', track: ['shopify'], matchingVersion: MATCHING_VERSION, eligibility: 'region_ok' });
    expect(normalized.matchScore).toBeGreaterThan(0);
  });
  it('filters by region, track, age and score and sorts by match', () => {
    const now = Date.UTC(2026, 9, 18);
    const fresh = { ...job('a', 'Shopify Developer'), region: 'egypt' as const, postedAt: now - 1000, fetchedAt: now };
    const stale = { ...job('b', 'Shopify Developer'), region: 'egypt' as const, postedAt: now - 40 * 86_400_000, fetchedAt: now };
    const settings = { ...baseSettings, selectedTracks: ['shopify' as const], postedWithin: '7d' as const };
    expect(filterAndSortJobs([fresh, stale], settings, 'egypt', now)).toHaveLength(1);
  });
  it('uses first-seen dates when publishers omit dates and matches country aliases and tags', () => {
    const now = Date.UTC(2026, 9, 18);
    const fresh = { ...job('remote', 'Campaign Manager'), region: 'remote' as const, country: 'United Arab Emirates', location: 'Remote · UAE', postedAt: undefined, fetchedAt: now, tags: ['Performance Marketing'] };
    const settings = { ...baseSettings, postedWithin: '7d' as const, country: 'UAE', includeKeywords: ['performance marketing'] };
    expect(filterAndSortJobs([fresh], settings, 'remote', now)).toHaveLength(1);
    expect(filterAndSortJobs([fresh], { ...settings, minSalary: 1000 }, 'remote', now)).toHaveLength(0);
  });
});
