import type { CommunityLink, JobSource, OpportunitySettings, OpportunityTrack, QuickSearchLink } from '../../infra/storage/types';

export const DEFAULT_JOB_SOURCES: JobSource[] = [
  { id: 'wwr-programming', adapter: 'wwr', displayName: 'We Work Remotely · Programming', endpoint: 'https://weworkremotely.com/categories/remote-programming-jobs.rss', enabled: false },
  { id: 'wwr-marketing', adapter: 'wwr', displayName: 'We Work Remotely · Marketing', endpoint: 'https://weworkremotely.com/categories/remote-marketing-jobs.rss', enabled: false },
  { id: 'remotive-software', adapter: 'remotive', displayName: 'Remotive · Software', endpoint: 'https://remotive.com/api/remote-jobs?category=software-development', enabled: false },
  // Remotive's public API currently ignores ?category and returns the same latest list, so only one Remotive feed is in the pack.
  { id: 'remotive-latest', adapter: 'remotive', displayName: 'Remotive · Latest remote jobs', endpoint: 'https://remotive.com/api/remote-jobs?limit=100', enabled: false, recommended: true },
  { id: 'remotive-marketing', adapter: 'remotive', displayName: 'Remotive · Marketing', endpoint: 'https://remotive.com/api/remote-jobs?category=marketing', enabled: false },
  { id: 'remoteok', adapter: 'remoteok', displayName: 'RemoteOK', endpoint: 'https://remoteok.com/api', enabled: false, recommended: true },
  // Verified live 2026-11-28. Himalayas/Working Nomads add structured remote data; WWR all-jobs + front-end widen coverage.
  { id: 'himalayas', adapter: 'himalayas', displayName: 'Himalayas · Remote jobs', endpoint: 'https://himalayas.app/jobs/api?limit=100', enabled: false, recommended: true },
  { id: 'workingnomads', adapter: 'workingnomads', displayName: 'Working Nomads · Remote jobs', endpoint: 'https://www.workingnomads.com/api/exposed_jobs/', enabled: false, recommended: true },
  { id: 'wwr-all', adapter: 'wwr', displayName: 'We Work Remotely · All remote jobs', endpoint: 'https://weworkremotely.com/remote-jobs.rss', enabled: false, recommended: true },
  { id: 'wwr-frontend', adapter: 'wwr', displayName: 'We Work Remotely · Front-end', endpoint: 'https://weworkremotely.com/categories/remote-front-end-programming-jobs.rss', enabled: false, recommended: true },
  // Freelance marketplaces (verified 2026-11-28): per-skill Freelancer.com feeds + Mostaql (largest Arabic freelance market).
  { id: 'mostaql', adapter: 'marketplace', displayName: 'Mostaql · مستقل freelance projects', endpoint: 'https://mostaql.com/rss', enabled: false, recommended: true },
  ...([['Shopify', 'Shopify'], ['Facebook-Marketing', 'Facebook / Meta ads'], ['Google-Adwords', 'Google Ads'], ['React-js', 'React'], ['Artificial-Intelligence', 'AI']] as const).map(([skill, label]) => ({ id: `freelancer-${skill.toLowerCase()}`, adapter: 'marketplace' as const, displayName: `Freelancer.com · ${label} projects`, endpoint: `https://www.freelancer.com/rss/job_${skill}.xml`, enabled: false, recommended: true })),
  // One request for several hiring boards (Reddit rate-limits per request, so combining beats 5 separate feeds).
  { id: 'reddit-hiring-boards', adapter: 'reddit', displayName: 'Reddit · Hiring boards (forhire, hiring, RemoteJobs)', endpoint: 'https://www.reddit.com/r/forhire+hiring+RemoteJobs/new/.rss?limit=100', enabled: false, recommended: true },
  ...['forhire', 'shopify', 'shopifyjobs', 'ecommerce', 'dropship', 'PPC', 'FacebookAds', 'vibecoding'].map((subreddit) => ({ id: `reddit-${subreddit.toLowerCase()}`, adapter: 'reddit' as const, displayName: `Reddit · r/${subreddit}`, endpoint: `https://www.reddit.com/r/${subreddit}/new/.rss?limit=100`, enabled: false })),
];

const QUICK_SEARCHES: Array<[string, string, OpportunityTrack?, ('egypt' | 'mena' | 'remote')?]> = [
  ['Upwork · Shopify', 'https://www.upwork.com/nx/search/jobs/?q={query}', 'shopify', 'remote'],
  ['Upwork · Media buying', 'https://www.upwork.com/nx/search/jobs/?q={query}', 'media_buying', 'remote'],
  ['Upwork · AI builder', 'https://www.upwork.com/nx/search/jobs/?q={query}', 'vibe_coding', 'remote'],
  ['VibeCoding.work', 'https://vibecoding.work/jobs?search={query}', 'vibe_coding', 'remote'],
  ['GoodVibeCode Jobs', 'https://goodvibecode.com/jobs?search={query}', 'vibe_coding', 'remote'],
  ['AIJobs.net', 'https://aijobs.net/?s={query}', 'vibe_coding', 'remote'],
  ['Fiverr · Create a gig', 'https://www.fiverr.com/start_selling', undefined, undefined],
  ['Freelancer', 'https://www.freelancer.com/jobs/?keyword={query}', undefined, 'remote'],
  ['Toptal', 'https://www.toptal.com/talent/apply', undefined, 'remote'],
  ['Codeable', 'https://www.codeable.io/developers/', 'shopify', 'remote'],
  ['Gun.io', 'https://gun.io/talent', 'other_dev', 'remote'],
  ['Lemon.io', 'https://lemon.io/apply/', 'other_dev', 'remote'],
  ['LinkedIn Jobs · Shopify', 'https://www.linkedin.com/jobs/search/?keywords={query}&location={location}', 'shopify', 'egypt'],
  ['LinkedIn Jobs · Media buying', 'https://www.linkedin.com/jobs/search/?keywords={query}&location={location}', 'media_buying', 'egypt'],
  ['LinkedIn Jobs · Shopify Plus', 'https://www.linkedin.com/jobs/search/?keywords={query}&location={location}', 'shopify', 'mena'],
  ['LinkedIn Jobs · Vibe coding', 'https://www.linkedin.com/jobs/search/?keywords={query}&location={location}', 'vibe_coding', 'remote'],
  ['Glassdoor · Shopify', 'https://www.glassdoor.com/Job/jobs.htm?sc.keyword={query}&locT=C&locKeyword={location}', 'shopify', 'remote'],
  ['Glassdoor · Media buying', 'https://www.glassdoor.com/Job/jobs.htm?sc.keyword={query}&locT=C&locKeyword={location}', 'media_buying', 'egypt'],
  ['Glassdoor · Frontend / AI', 'https://www.glassdoor.com/Job/jobs.htm?sc.keyword={query}&locT=C&locKeyword={location}', 'vibe_coding', 'remote'],
  ['JobHunt.work · Multi-platform', 'https://jobhunt.work/'],
  ['Google Jobs · Online search', 'https://www.google.com/search?q={query}+jobs+{location}', 'shopify', 'remote'],
  ['Indeed', 'https://eg.indeed.com/jobs?q={query}&l={location}', undefined, 'egypt'],
  ['SimplyHired', 'https://www.simplyhired.com/search?q={query}&l={location}', undefined, 'egypt'],
  ['Wuzzuf', 'https://wuzzuf.net/search/jobs/?q={query}', undefined, 'egypt'],
  ['Bayt', 'https://www.bayt.com/en/egypt/jobs/search/?q={query}', undefined, 'egypt'],
  ['Forasna', 'https://forasna.com/job/search', undefined, 'egypt'],
  ['GulfTalent', 'https://www.gulftalent.com/search?search={query}', undefined, 'mena'],
  ['Naukrigulf', 'https://www.naukrigulf.com/{query}-jobs', undefined, 'mena'],
  ['Shopify Careers', 'https://www.shopify.com/careers/search', 'shopify', 'remote'],
  ['Marketing Hired', 'https://www.marketinghired.com/jobs/?search={query}', 'media_buying', 'remote'],
  ['Growth Collective', 'https://www.growthcollective.com/marketer', 'media_buying', 'remote'],
  ['Replit Bounties', 'https://replit.com/bounties', 'vibe_coding', 'remote'],
  ['Wellfound', 'https://wellfound.com/jobs?query={query}', 'vibe_coding', 'remote'],
  ['Y Combinator Jobs', 'https://www.ycombinator.com/jobs?query={query}', 'other_dev', 'remote'],
  ['Arc', 'https://arc.dev/remote-jobs?search={query}', 'other_dev', 'remote'],
  ['Jobicy', 'https://jobicy.com/?s={query}', undefined, 'remote'],
  ['Arbeitnow', 'https://arbeitnow.com/?s={query}', undefined, 'remote'],
];
export function createDefaultQuickSearchLinks(): QuickSearchLink[] { return QUICK_SEARCHES.map(([label, template, track, region]) => ({ id: `search-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, label, template, ...(track ? { track } : {}), ...(region ? { region } : {}) })); }

export function createDefaultCommunities(): CommunityLink[] {
  const links: Array<[string, string]> = [
    ['Reddit · r/forhire', 'https://www.reddit.com/r/forhire/'], ['Reddit · r/shopify', 'https://www.reddit.com/r/shopify/'],
    ['Reddit · r/ecommerce', 'https://www.reddit.com/r/ecommerce/'], ['Reddit · r/PPC', 'https://www.reddit.com/r/PPC/'],
    ['Reddit · r/vibecoding', 'https://www.reddit.com/r/vibecoding/'], ['X · Shopify jobs search', 'https://x.com/search?q=Shopify%20developer%20hiring&src=typed_query'],
  ];
  return links.map(([label, url]) => ({ id: `community-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, label, url }));
}

export function defaultOpportunitySettings(): OpportunitySettings {
  return { id: 'opportunities', hideRestricted: true, includeKeywords: [], excludeKeywords: [], ignoredCompanies: [], ignoredKeywords: [], selectedTracks: [], jobType: 'all', minScore: 35, country: 'all', workMode: 'all', postedWithin: '7d', sort: 'match', quickSearchLinks: createDefaultQuickSearchLinks(), communities: createDefaultCommunities(), proposalSnippets: [] };
}
