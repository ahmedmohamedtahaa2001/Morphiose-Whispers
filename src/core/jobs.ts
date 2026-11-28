import type { Job, OpportunityJobType, OpportunityRegion, OpportunitySettings, OpportunityTrack, OpportunityWorkMode } from '../infra/storage/types';

export type JobDraft = Omit<Job, 'id' | 'sourceIds' | 'track' | 'region' | 'workMode' | 'jobType' | 'tags' | 'matchScore' | 'matchReasons' | 'dedupeKey'> & {
  track?: OpportunityTrack[]; region?: OpportunityRegion; workMode?: OpportunityWorkMode; jobType?: OpportunityJobType; tags?: string[];
};

const TRACK_TERMS: Record<OpportunityTrack, string[]> = {
  shopify: ['shopify', 'شوبيفاي', 'liquid', 'shopify plus', 'shopify hydrogen', 'shopify theme', 'theme developer', 'theme development', 'storefront', 'headless commerce', 'ecommerce developer', 'e-commerce developer', 'ecommerce engineer', 'ecommerce web developer', 'ecommerce specialist', 'online store', 'checkout extensibility', 'shopify app developer', 'shopify partner', 'commerce developer', 'مطور شوبيفاي', 'متجر شوبيفاي', 'مطور متجر إلكتروني', 'تجارة إلكترونية', 'cro'],
  media_buying: ['media buyer', 'media buying', 'media planner', 'media planning', 'media strategist', 'paid media', 'paid social', 'paid search', 'performance marketing', 'performance marketer', 'growth marketer', 'growth marketing', 'digital marketer', 'digital marketing', 'digital marketing specialist', 'ads manager', 'paid ads specialist', 'advertising manager', 'advertising specialist', 'ad operations', 'meta ads', 'facebook ads', 'tiktok ads', 'google ads', 'ppc', 'sem', 'ua manager', 'user acquisition', 'customer acquisition', 'demand generation', 'creative strategist', 'creative testing', 'email marketing', 'lifecycle marketing', 'marketing automation', 'marketing operations', 'media buyer مصر', 'ميديا باير', 'ميديا باينج', 'مسوق رقمي', 'مسوق إلكتروني', 'التسويق الرقمي', 'إعلانات ممولة', 'مدير حملات إعلانية', 'أخصائي إعلانات', 'شراء إعلانات', 'التسويق الإلكتروني'],
  vibe_coding: ['vibe coding', 'ai builder', 'ai app builder', 'ai developer', 'ai automation', 'ai workflow', 'no code', 'no-code', 'low code', 'low-code', 'prompt engineer', 'prompt engineering', 'ai product builder', 'ai prototyping', 'rapid prototyping', 'cursor', 'lovable', 'bolt', 'v0', 'replit', 'mvp builder', 'automation engineer', 'automation specialist', 'ai assisted', 'generative ai', 'llm application', 'مهندس أوامر', 'هندسة الأوامر', 'مطور ذكاء اصطناعي', 'أتمتة الذكاء الاصطناعي', 'برمجة بدون كود'],
  other_dev: ['react', 'react js', 'react.js', 'javascript', 'typescript', 'frontend', 'front end', 'front-end', 'frontend engineer', 'frontend developer', 'ui engineer', 'ui developer', 'web engineer', 'web developer', 'software engineer', 'software developer', 'full stack', 'full-stack', 'next js', 'tailwind', 'bootstrap', 'html', 'css', 'git', 'مطور واجهات أمامية', 'مطور واجهة أمامية', 'مطور فرونت اند', 'مطور ويب', 'مهندس برمجيات', 'مطور برمجيات'],
};

const TRACK_QUERIES: Record<OpportunityTrack, string[]> = {
  shopify: ['Shopify developer', 'Shopify theme developer', 'Liquid developer', 'Shopify Plus', 'ecommerce developer'],
  media_buying: ['media buyer', 'performance marketing', 'paid social', 'paid media', 'PPC', 'Meta Ads', 'digital marketing specialist', 'marketing automation'],
  vibe_coding: ['AI builder', 'vibe coding', 'AI automation', 'no-code developer', 'prompt engineer', 'AI app builder'],
  other_dev: ['frontend developer', 'front-end engineer', 'React developer', 'TypeScript developer', 'web developer', 'full-stack developer'],
};
const EGYPT_TRACK_QUERIES: Record<OpportunityTrack, string[]> = {
  shopify: ['مطور شوبيفاي', 'مطور متجر إلكتروني', 'تجارة إلكترونية'],
  media_buying: ['ميديا باير', 'أخصائي إعلانات ممولة', 'مسوق رقمي', 'التسويق الإلكتروني'],
  vibe_coding: ['مطور ذكاء اصطناعي', 'مهندس أوامر', 'برمجة بدون كود'],
  other_dev: ['مطور واجهات أمامية', 'مطور ويب', 'مهندس برمجيات'],
};
export function buildOpportunitySearchQuery(track?: OpportunityTrack, region?: OpportunityRegion): string {
  const terms = track ? TRACK_QUERIES[track] : [...TRACK_QUERIES.shopify.slice(0, 3), ...TRACK_QUERIES.media_buying.slice(0, 3), ...TRACK_QUERIES.vibe_coding.slice(0, 2), ...TRACK_QUERIES.other_dev.slice(0, 4)];
  const localTerms = region === 'egypt' ? (track ? EGYPT_TRACK_QUERIES[track] : Object.values(EGYPT_TRACK_QUERIES).flat()) : [];
  return [...terms, ...localTerms].map((term) => `"${term}"`).join(' OR ');
}
export function normalizeJobText(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f\u064B-\u065F\u0670\u0640]/g, '').toLocaleLowerCase().replace(/&/g, ' and ').replace(/[^\p{L}\p{N}+#]+/gu, ' ').trim().replace(/\s+/g, ' ');
}
function hasPhrase(haystack: string, phrase: string): boolean { return ` ${normalizeJobText(haystack)} `.includes(` ${normalizeJobText(phrase)} `); }

export function classifyJobTrack(title: string, snippet = '', tags: string[] = []): OpportunityTrack[] {
  const text = `${title} ${snippet} ${tags.join(' ')}`;
  return (Object.keys(TRACK_TERMS) as OpportunityTrack[]).filter((track) => TRACK_TERMS[track].some((term) => hasPhrase(text, term)));
}

export function inferJobType(title: string, snippet = ''): OpportunityJobType {
  const text = normalizeJobText(`${title} ${snippet}`);
  if (/\b(part time|part-time)\b/.test(text)) return 'part_time';
  if (/\b(contract|contractor|temporary)\b/.test(text)) return 'contract';
  if (/\b(freelance|freelancer|project based|gig)\b/.test(text)) return 'freelance';
  if (/\b(full time|fulltime|permanent|employee)\b/.test(text)) return 'full_time';
  return 'unknown';
}

const EGYPT_LOCATION_ALIASES = ['egypt', 'egyptian', 'مصر', 'cairo', 'cairo governorate', 'القاهرة', 'القاهره', 'giza', 'الجيزة', 'الجيزه', 'alexandria', 'الإسكندرية', 'الاسكندرية', 'new cairo', 'القاهرة الجديدة', 'maadi', 'المعادي', 'nasr city', 'مدينة نصر', 'heliopolis', 'مصر الجديدة', '6th of october', '6 october', 'sixth of october', 'مدينة 6 أكتوبر', 'السادس من أكتوبر', '10th of ramadan', 'tenth of ramadan', 'العاشر من رمضان', 'smart village', 'القرية الذكية', 'hurghada', 'الغردقة', 'mansoura', 'المنصورة', 'tanta', 'طنطا', 'ismailia', 'الإسماعيلية', 'الاسماعيلية', 'assiut', 'أسيوط', 'suez', 'السويس', 'port said', 'بورسعيد', 'zagazig', 'الزقازيق', 'sharm el sheikh', 'sharm el-sheikh', 'شرم الشيخ', 'new alamein', 'العلمين الجديدة', 'damietta', 'دمياط', 'kafr el sheikh', 'كفر الشيخ', 'beni suef', 'بني سويف', 'fayoum', 'الفيوم', 'minya', 'المنيا', 'sohag', 'سوهاج', 'qena', 'قنا', 'aswan', 'أسوان', 'luxor', 'الأقصر', 'dakahlia', 'الدقهلية', 'beheira', 'البحيرة', 'gharbia', 'الغربية', 'monufia', 'المنوفية', 'qalyubia', 'القليوبية', 'north sinai', 'شمال سيناء', 'south sinai', 'جنوب سيناء', 'red sea', 'البحر الأحمر', 'new valley', 'الوادي الجديد', 'matrouh', 'مطروح', 'egypt remote', 'remote in egypt'];

function inferCountry(location: string): string | undefined {
  const text = normalizeJobText(location);
  if (EGYPT_LOCATION_ALIASES.some((alias) => hasPhrase(text, alias))) return 'Egypt';
  const countries: Array<[string, string]> = [['egypt', 'Egypt'], ['uae', 'United Arab Emirates'], ['united arab emirates', 'United Arab Emirates'], ['emirates', 'United Arab Emirates'], ['saudi arabia', 'Saudi Arabia'], ['ksa', 'Saudi Arabia'], ['qatar', 'Qatar'], ['kuwait', 'Kuwait'], ['bahrain', 'Bahrain'], ['oman', 'Oman'], ['jordan', 'Jordan'], ['morocco', 'Morocco'], ['tunisia', 'Tunisia'], ['lebanon', 'Lebanon'], ['united states', 'United States'], ['usa', 'United States'], ['us', 'United States'], ['canada', 'Canada'], ['united kingdom', 'United Kingdom'], ['uk', 'United Kingdom'], ['germany', 'Germany'], ['australia', 'Australia'], ['india', 'India'], ['spain', 'Spain'], ['france', 'France'], ['netherlands', 'Netherlands'], ['ireland', 'Ireland'], ['singapore', 'Singapore'], ['worldwide', 'Worldwide'], ['anywhere', 'Worldwide']];
  return countries.find(([needle]) => hasPhrase(text, needle))?.[1];
}

export function inferWorkMode(location: string, snippet = ''): OpportunityWorkMode {
  const text = normalizeJobText(`${location} ${snippet}`);
  if (/\b(remote|anywhere|work from home|distributed|work from anywhere)\b/.test(text) || ['عن بعد', 'من المنزل', 'من البيت'].some((term) => hasPhrase(text, term))) return 'remote';
  if (/\b(hybrid)\b/.test(text) || ['هجين', 'عمل هجين'].some((term) => hasPhrase(text, term))) return 'hybrid';
  if (/\b(on site|onsite|in office)\b/.test(text) || ['مقر الشركة', 'من مقر العمل', 'حضوري'].some((term) => hasPhrase(text, term))) return 'onsite';
  return 'unknown';
}

export function inferOpportunityRegion(location: string, country = '', workMode: OpportunityWorkMode = 'unknown'): OpportunityRegion {
  const text = normalizeJobText(`${location} ${country}`);
  if (EGYPT_LOCATION_ALIASES.some((place) => hasPhrase(text, place))) return 'egypt';
  if (['mena', 'middle east', 'north africa', 'gulf', 'ksa', 'uae', 'emirates', 'dubai', 'abu dhabi', 'saudi', 'riyadh', 'jeddah', 'qatar', 'doha', 'kuwait', 'bahrain', 'oman', 'jordan', 'amman', 'morocco', 'casablanca', 'tunisia', 'lebanon'].some((place) => hasPhrase(text, place))) return 'mena';
  if (workMode === 'remote' || ['worldwide', 'anywhere', 'global', 'remote'].some((place) => hasPhrase(text, place))) return 'remote';
  return 'other';
}

export function canonicalJobUrl(value: string): string {
  try { const url = new URL(value); url.hash = ''; for (const key of [...url.searchParams.keys()]) if (/^(utm_|ref$|source$|gh_src$)/i.test(key)) url.searchParams.delete(key); url.searchParams.sort(); return `${url.origin}${url.pathname}${url.search}`.replace(/\/$/, '').toLocaleLowerCase(); }
  catch { return value.trim().toLocaleLowerCase(); }
}
export function jobDedupeKey(company: string, title: string, url: string): string { return `${normalizeJobText(company)}|${normalizeJobText(title)}|${canonicalJobUrl(url)}`; }

const SKILL_GROUPS: Array<{ name: string; terms: string[]; weight: number }> = [
  { name: 'Shopify & Liquid', terms: ['shopify', 'liquid', 'shopify plus', 'theme development', 'theme developer', 'storefront', 'section development', 'hydrogen', 'headless commerce', 'ecommerce developer', 'ecommerce engineer', 'checkout extensibility'], weight: 10 },
  { name: 'Frontend & product engineering', terms: ['react', 'javascript', 'typescript', 'frontend', 'front end', 'front-end', 'web developer', 'software engineer', 'ui engineer', 'next js', 'full stack', 'html', 'css'], weight: 9 },
  { name: 'Paid media & growth', terms: ['media buyer', 'media buying', 'paid media', 'paid social', 'paid search', 'performance marketing', 'growth marketing', 'meta ads', 'facebook ads', 'tiktok ads', 'google ads', 'ppc', 'sem', 'user acquisition', 'demand generation', 'creative testing'], weight: 9 },
  { name: 'AI & automation building', terms: ['vibe coding', 'ai builder', 'ai developer', 'ai automation', 'ai workflow', 'no code', 'low code', 'prompt engineer', 'cursor', 'lovable', 'bolt', 'replit', 'mvp builder', 'rapid prototyping'], weight: 8 },
  { name: 'Lifecycle & marketing systems', terms: ['email marketing', 'lifecycle marketing', 'marketing automation', 'marketing operations', 'crm marketing'], weight: 7 },
  { name: 'Conversion optimization', terms: ['cro', 'conversion rate optimization', 'a b testing', 'experimentation'], weight: 5 },
  { name: 'Marketing analytics', terms: ['google analytics', 'tag manager', 'analytics', 'measurement', 'attribution'], weight: 4 },
];

/** Deterministic, explainable fit score; no model/API calls or hidden ranking. */
export function scoreJobMatch(job: Pick<Job, 'title' | 'snippet' | 'tags' | 'track'> & Partial<Pick<Job, 'region' | 'workMode'>>): { score: number; reasons: string[] } {
  const title = normalizeJobText(job.title);
  const detail = normalizeJobText(`${job.snippet ?? ''} ${job.tags.join(' ')}`);
  const reasons: string[] = [];
  let skillPoints = 0;
  let availableSkillWeight = 0;
  for (const group of SKILL_GROUPS) {
    const titleHit = group.terms.some((term) => hasPhrase(title, term));
    const detailHit = group.terms.some((term) => hasPhrase(detail, term));
    if (!titleHit && !detailHit) continue;
    availableSkillWeight += group.weight;
    skillPoints += group.weight * (titleHit ? 1 : 0.62);
    reasons.push(`${group.name}${titleHit ? ' in title' : ' in details'}`);
  }
  // Skill breadth is capped: repeating synonyms for one skill never inflates the score.
  const skillScore = availableSkillWeight ? Math.min(55, (skillPoints / (skillPoints + 8)) * 75) : 0;
  const titleTracks = classifyJobTrack(job.title);
  const detailTracks = classifyJobTrack('', `${job.snippet ?? ''} ${job.tags.join(' ')}`);
  const matchedTracks = job.track.filter((track) => titleTracks.includes(track) || detailTracks.includes(track));
  const trackScore = matchedTracks.length ? (titleTracks.some((track) => matchedTracks.includes(track)) ? 25 : 18) : 0;
  if (matchedTracks.length) reasons.push(`Track fit: ${matchedTracks.join(', ').replaceAll('_', ' ')}`);
  const locationScore = job.region === 'egypt' || job.region === 'mena' || job.region === 'remote' || job.workMode === 'remote' ? 20 : 0;
  if (locationScore) reasons.push(job.region === 'egypt' ? 'Egypt location fit' : job.region === 'mena' ? 'MENA location fit' : 'Remote location fit');
  else if (job.region === 'other' || job.workMode === 'onsite') reasons.push('Outside preferred region / work mode');
  // Unknown location is not treated as a deal-breaker, but also earns no location points.
  const score = Math.min(100, Math.round(skillScore + trackScore + locationScore));
  return { score, reasons: reasons.slice(0, 5) };
}

export function normalizeJob(draft: JobDraft): Job {
  const title = draft.title.trim();
  const company = draft.company.trim() || 'Company not listed';
  const location = draft.location.trim() || 'Location not specified';
  const tags = [...new Set((draft.tags ?? []).map((tag) => tag.trim()).filter(Boolean))];
  const workMode = draft.workMode ?? inferWorkMode(location, draft.snippet);
  const track = [...new Set([...(draft.track ?? []), ...classifyJobTrack(title, draft.snippet, tags)])];
  const jobType = draft.jobType ?? inferJobType(title, draft.snippet);
  const region = draft.region ?? inferOpportunityRegion(location, draft.country, workMode);
  const scored = scoreJobMatch({ title, snippet: draft.snippet, tags, track, region, workMode });
  return { ...draft, id: `${draft.sourceId}:${canonicalJobUrl(draft.url)}`, sourceIds: [draft.sourceId], title, company, location, country: draft.country ? inferCountry(draft.country) ?? draft.country : inferCountry(location), tags, track, jobType, workMode, region, matchScore: scored.score, matchReasons: scored.reasons, dedupeKey: jobDedupeKey(company, title, draft.url), matchingVersion: 3 };
}

function tokenSimilarity(left: string, right: string): number {
  const a = new Set(normalizeJobText(left).split(' ').filter((word) => word.length > 2));
  const b = new Set(normalizeJobText(right).split(' ').filter((word) => word.length > 2));
  if (!a.size || !b.size) return 0;
  const overlap = [...a].filter((word) => b.has(word)).length;
  return overlap / new Set([...a, ...b]).size;
}
function urlSimilarity(left: string, right: string): number {
  if (canonicalJobUrl(left) === canonicalJobUrl(right)) return 1;
  try {
    const a = new URL(left); const b = new URL(right);
    if (a.hostname !== b.hostname || (a.pathname === b.pathname && a.search !== b.search)) return 0;
    return tokenSimilarity(a.pathname, b.pathname);
  } catch { return 0; }
}
export function dedupeJobs<T extends Pick<Job, 'company' | 'title' | 'url'>>(jobs: T[]): T[] {
  const unique: T[] = [];
  const byCompany = new Map<string, T[]>();
  const byUrl = new Set<string>();
  for (const job of jobs) {
    const url = canonicalJobUrl(job.url);
    if (byUrl.has(url)) continue;
    const company = normalizeJobText(job.company);
    const duplicate = company !== 'company not listed' && (byCompany.get(company) ?? []).some((candidate) => tokenSimilarity(candidate.title, job.title) >= 0.72 && urlSimilarity(candidate.url, job.url) >= 0.65);
    if (!duplicate) { unique.push(job); byUrl.add(url); const companyJobs = byCompany.get(company) ?? []; companyJobs.push(job); byCompany.set(company, companyJobs); }
  }
  return unique;
}

function matchesCountry(job: Job, requestedCountry: string): boolean {
  const requested = inferCountry(requestedCountry) ?? requestedCountry.trim();
  const actual = job.country ?? inferCountry(job.location);
  if (actual && normalizeJobText(actual) === normalizeJobText(requested)) return true;
  return hasPhrase(job.location, requestedCountry) || hasPhrase(job.country ?? '', requestedCountry);
}

export function filterAndSortJobs(jobs: Job[], settings: OpportunitySettings, region: OpportunityRegion, now = Date.now()): Job[] {
  const dayWindow = settings.postedWithin === '24h' ? 1 : settings.postedWithin === '7d' ? 7 : 30;
  const cutoff = settings.postedWithin === 'all' ? undefined : now - dayWindow * 24 * 60 * 60 * 1000;
  const searchFields = (job: Job) => `${job.title} ${job.company} ${job.location} ${job.country ?? ''} ${job.snippet ?? ''} ${job.tags.join(' ')}`;
  const filtered = jobs.filter((job) => job.region === region && (settings.selectedTracks.length === 0 || job.track.some((track) => settings.selectedTracks.includes(track))) &&
    (settings.jobType === 'all' || job.jobType === settings.jobType) && job.matchScore >= settings.minScore &&
    (!settings.minSalary || (job.salaryMin ?? job.salaryMax ?? 0) >= settings.minSalary) && (settings.country === 'all' || matchesCountry(job, settings.country)) &&
    (settings.workMode === 'all' || job.workMode === settings.workMode) && (cutoff === undefined || (job.postedAt ?? job.fetchedAt) >= cutoff) &&
    !settings.ignoredCompanies.some((company) => normalizeJobText(company) === normalizeJobText(job.company)) &&
    !settings.ignoredKeywords.some((keyword) => hasPhrase(searchFields(job), keyword)) &&
    !settings.excludeKeywords.some((keyword) => hasPhrase(searchFields(job), keyword)) &&
    (settings.includeKeywords.length === 0 || settings.includeKeywords.some((keyword) => hasPhrase(searchFields(job), keyword))));
  return filtered.sort((a, b) => settings.sort === 'newest' ? (b.postedAt ?? 0) - (a.postedAt ?? 0) : settings.sort === 'salary' ? (b.salaryMax ?? b.salaryMin ?? 0) - (a.salaryMax ?? a.salaryMin ?? 0) : b.matchScore - a.matchScore || (b.postedAt ?? 0) - (a.postedAt ?? 0));
}
