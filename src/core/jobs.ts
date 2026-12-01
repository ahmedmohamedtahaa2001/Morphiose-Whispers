import { engagementType, parsePay, redFlags, remoteEligibility, toUsd, type RankedJob } from './opportunity-intel';
import type { Job, OpportunityJobType, OpportunityRegion, OpportunitySettings, OpportunityTrack, OpportunityWorkMode } from '../infra/storage/types';

// 5: recruitment-fraud red flags (sensitive info, cheque scam, personal email) — re-scores stored jobs once.
export const MATCHING_VERSION = 5;
export type OpportunityView = OpportunityRegion | 'radar';
export type JobDraft = Omit<Job, 'id' | 'sourceIds' | 'track' | 'region' | 'workMode' | 'jobType' | 'tags' | 'matchScore' | 'matchReasons' | 'dedupeKey'> & {
  track?: OpportunityTrack[]; region?: OpportunityRegion; workMode?: OpportunityWorkMode; jobType?: OpportunityJobType; tags?: string[];
};

const TRACK_TERMS: Record<OpportunityTrack, string[]> = {
  shopify: ['shopify', 'شوبيفاي', 'liquid', 'shopify plus', 'shopify hydrogen', 'shopify theme', 'theme developer', 'theme development', 'storefront', 'headless commerce', 'ecommerce developer', 'e-commerce developer', 'ecommerce engineer', 'ecommerce web developer', 'ecommerce specialist', 'online store', 'checkout extensibility', 'shopify app developer', 'shopify partner', 'commerce developer', 'مطور شوبيفاي', 'متجر شوبيفاي', 'مطور متجر إلكتروني', 'تجارة إلكترونية', 'متجر الكتروني', 'متجر إلكتروني', 'شوبيفاي', 'سلة', 'منصة زد', 'ووكومرس', 'woocommerce', 'cro'],
  media_buying: ['مسوق الكتروني', 'مسوق إلكتروني', 'مسوق رقمي', 'تسويق الكتروني', 'تسويق إلكتروني', 'تسويق رقمي', 'خطة تسويق', 'ادارة حملات', 'إدارة حملات', 'ميديا باير', 'اعلانات ممولة', 'إعلانات ممولة', 'حملات اعلانية', 'حملات إعلانية', 'اعلانات فيسبوك', 'إعلانات فيسبوك', 'اعلانات جوجل', 'إعلانات جوجل', 'اعلانات تيك توك', 'facebook marketing', 'google adwords', 'media buyer', 'media buying', 'media planner', 'media planning', 'media strategist', 'paid media', 'paid social', 'paid search', 'performance marketing', 'performance marketer', 'growth marketer', 'growth marketing', 'digital marketer', 'digital marketing', 'digital marketing specialist', 'ads manager', 'paid ads specialist', 'advertising manager', 'advertising specialist', 'ad operations', 'meta ads', 'facebook ads', 'tiktok ads', 'google ads', 'ppc', 'sem', 'ua manager', 'user acquisition', 'customer acquisition', 'demand generation', 'creative strategist', 'creative testing', 'email marketing', 'lifecycle marketing', 'marketing automation', 'marketing operations', 'media buyer مصر', 'ميديا باير', 'ميديا باينج', 'مسوق رقمي', 'مسوق إلكتروني', 'التسويق الرقمي', 'إعلانات ممولة', 'مدير حملات إعلانية', 'أخصائي إعلانات', 'شراء إعلانات', 'التسويق الإلكتروني'],
  vibe_coding: ['n8n', 'make com', 'zapier', 'chatbot', 'شات بوت', 'بوت ذكاء اصطناعي', 'أتمتة', 'ai agent', 'وكيل ذكاء اصطناعي', 'vibe coding', 'ai builder', 'ai app builder', 'ai developer', 'ai automation', 'ai workflow', 'no code', 'no-code', 'low code', 'low-code', 'prompt engineer', 'prompt engineering', 'ai product builder', 'ai prototyping', 'rapid prototyping', 'cursor', 'lovable', 'bolt', 'v0', 'replit', 'mvp builder', 'ai automation specialist', 'ai assisted', 'generative ai', 'llm application', 'مهندس أوامر', 'هندسة الأوامر', 'مطور ذكاء اصطناعي', 'أتمتة الذكاء الاصطناعي', 'برمجة بدون كود'],
  other_dev: ['تطوير تطبيق', 'برمجة تطبيق', 'انشاء تطبيق', 'إنشاء تطبيق', 'برمجة موقع', 'انشاء موقع', 'إنشاء موقع', 'رياكت', 'مطور مواقع', 'تطوير موقع', 'تصميم موقع', 'react', 'react js', 'react.js', 'javascript', 'typescript', 'frontend', 'front end', 'front-end', 'frontend engineer', 'frontend developer', 'ui engineer', 'ui developer', 'web engineer', 'web developer', 'full stack', 'full-stack', 'fullstack', 'next js', 'tailwind', 'bootstrap', 'html', 'css', 'git', 'مطور واجهات أمامية', 'مطور واجهة أمامية', 'مطور فرونت اند', 'مطور ويب', 'مهندس برمجيات', 'مطور برمجيات'],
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
  return value.normalize('NFKD').replace(/[\u0300-\u036f\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').toLocaleLowerCase().replace(/&/g, ' and ').replace(/[^\p{L}\p{N}+#]+/gu, ' ').trim().replace(/\s+/g, ' ');
}
// Matching runs hundreds of phrase checks per job (skill groups, tracks, Egyptian place names). Each
// check used to re-normalize the whole text — the slowest part of scoring. Now the text is normalized
// once per job (`phraseIndex`) and each phrase once per app run (`phraseKey`); results are identical.
const phraseKeys = new Map<string, string>();
function phraseKey(phrase: string): string {
  let key = phraseKeys.get(phrase);
  if (key === undefined) { key = ` ${normalizeJobText(phrase)} `; phraseKeys.set(phrase, key); }
  return key;
}
export function phraseIndex(text: string): (phrase: string) => boolean {
  const haystack = ` ${normalizeJobText(text)} `;
  return (phrase) => haystack.includes(phraseKey(phrase));
}
function hasPhrase(haystack: string, phrase: string): boolean { return phraseIndex(haystack)(phrase); }

export function classifyJobTrack(title: string, snippet = '', tags: string[] = []): OpportunityTrack[] {
  const has = phraseIndex(`${title} ${snippet} ${tags.join(' ')}`);
  return (Object.keys(TRACK_TERMS) as OpportunityTrack[]).filter((track) => TRACK_TERMS[track].some((term) => has(term)));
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
  const has = phraseIndex(text);
  if (EGYPT_LOCATION_ALIASES.some((alias) => has(alias))) return 'Egypt';
  const countries: Array<[string, string]> = [['egypt', 'Egypt'], ['uae', 'United Arab Emirates'], ['united arab emirates', 'United Arab Emirates'], ['emirates', 'United Arab Emirates'], ['saudi arabia', 'Saudi Arabia'], ['ksa', 'Saudi Arabia'], ['qatar', 'Qatar'], ['kuwait', 'Kuwait'], ['bahrain', 'Bahrain'], ['oman', 'Oman'], ['jordan', 'Jordan'], ['morocco', 'Morocco'], ['tunisia', 'Tunisia'], ['lebanon', 'Lebanon'], ['united states', 'United States'], ['usa', 'United States'], ['us', 'United States'], ['canada', 'Canada'], ['united kingdom', 'United Kingdom'], ['uk', 'United Kingdom'], ['germany', 'Germany'], ['australia', 'Australia'], ['india', 'India'], ['spain', 'Spain'], ['france', 'France'], ['netherlands', 'Netherlands'], ['ireland', 'Ireland'], ['singapore', 'Singapore'], ['worldwide', 'Worldwide'], ['anywhere', 'Worldwide']];
  return countries.find(([needle]) => has(needle))?.[1];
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
  const has = phraseIndex(text);
  if (EGYPT_LOCATION_ALIASES.some((place) => has(place))) return 'egypt';
  if (['mena', 'middle east', 'north africa', 'gulf', 'ksa', 'uae', 'emirates', 'dubai', 'abu dhabi', 'saudi', 'riyadh', 'jeddah', 'qatar', 'doha', 'kuwait', 'bahrain', 'oman', 'jordan', 'amman', 'morocco', 'casablanca', 'tunisia', 'lebanon'].some((place) => has(place))) return 'mena';
  if (workMode === 'remote' || ['worldwide', 'anywhere', 'global', 'remote'].some((place) => has(place))) return 'remote';
  return 'other';
}

export function canonicalJobUrl(value: string): string {
  try { const url = new URL(value); url.hash = ''; for (const key of [...url.searchParams.keys()]) if (/^(utm_|ref$|source$|gh_src$)/i.test(key)) url.searchParams.delete(key); url.searchParams.sort(); return `${url.origin}${url.pathname}${url.search}`.replace(/\/$/, '').toLocaleLowerCase(); }
  catch { return value.trim().toLocaleLowerCase(); }
}
export function jobDedupeKey(company: string, title: string, url: string): string { return `${normalizeJobText(company)}|${normalizeJobText(title)}|${canonicalJobUrl(url)}`; }

const SKILL_GROUPS: Array<{ name: string; terms: string[]; weight: number }> = [
  { name: 'Shopify & Liquid', terms: ['شوبيفاي', 'سلة', 'منصة زد', 'متجر الكتروني', 'woocommerce', 'shopify', 'liquid', 'shopify plus', 'theme development', 'theme developer', 'storefront', 'section development', 'hydrogen', 'headless commerce', 'ecommerce developer', 'ecommerce engineer', 'checkout extensibility'], weight: 10 },
  // Generic 'software engineer' is deliberately absent: it matched Java/backend/SRE roles that are off-profile.
  { name: 'Frontend & product engineering', terms: ['react', 'javascript', 'typescript', 'frontend', 'front end', 'front-end', 'web developer', 'ui engineer', 'next js', 'nextjs', 'vue', 'full stack', 'fullstack', 'html', 'css', 'tailwind'], weight: 9 },
  { name: 'Paid media & growth', terms: ['مسوق الكتروني', 'تسويق الكتروني', 'تسويق رقمي', 'خطة تسويق', 'ادارة حملات', 'ميديا باير', 'اعلانات ممولة', 'حملات اعلانية', 'اعلانات فيسبوك', 'اعلانات جوجل', 'facebook marketing', 'google adwords', 'media buyer', 'media buying', 'paid media', 'paid social', 'paid search', 'performance marketing', 'growth marketing', 'meta ads', 'facebook ads', 'tiktok ads', 'google ads', 'ppc', 'sem', 'user acquisition', 'demand generation', 'creative testing'], weight: 9 },
  { name: 'AI & automation building', terms: ['n8n', 'zapier', 'make com', 'chatbot', 'ai agent', 'شات بوت', 'اتمته', 'vibe coding', 'ai builder', 'ai developer', 'ai automation', 'ai workflow', 'no code', 'low code', 'prompt engineer', 'cursor', 'lovable', 'bolt', 'replit', 'mvp builder', 'rapid prototyping'], weight: 8 },
  { name: 'Lifecycle & marketing systems', terms: ['email marketing', 'lifecycle marketing', 'marketing automation', 'marketing operations', 'crm marketing'], weight: 7 },
  { name: 'Conversion optimization', terms: ['cro', 'conversion rate optimization', 'a b testing', 'experimentation'], weight: 5 },
  { name: 'Marketing analytics', terms: ['google analytics', 'tag manager', 'analytics', 'measurement', 'attribution'], weight: 4 },
];

/** Deterministic, explainable fit score; no model/API calls or hidden ranking. */
export function scoreJobMatch(job: Pick<Job, 'title' | 'snippet' | 'tags' | 'track'> & Partial<Pick<Job, 'region' | 'workMode' | 'eligibility' | 'eligibilityNote' | 'jobType' | 'flags' | 'payAnnualUsd' | 'payPeriod' | 'salaryMin' | 'salaryMax' | 'salaryCurrency'>>): { score: number; raw: number; reasons: string[] } {
  const inTitle = phraseIndex(job.title);
  const inDetail = phraseIndex(`${job.snippet ?? ''} ${job.tags.join(' ')}`);
  const reasons: string[] = [];
  let skillPoints = 0;
  let availableSkillWeight = 0;
  for (const group of SKILL_GROUPS) {
    const titleHit = group.terms.some(inTitle);
    const detailHit = group.terms.some(inDetail);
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
  // Location: "remote" only counts when the candidate is actually allowed to take it.
  let locationScore = 0;
  if (job.eligibility === 'restricted') reasons.push(`Not open to you: ${job.eligibilityNote ?? 'location-restricted'}`);
  else if (job.eligibility === 'worldwide') { locationScore = 20; reasons.push('Open worldwide'); }
  else if (job.eligibility === 'region_ok') { locationScore = 20; reasons.push(job.region === 'egypt' ? 'Egypt location fit' : job.eligibilityNote ?? 'Open to your region'); }
  else if (job.region === 'egypt' || job.region === 'mena') { locationScore = 20; reasons.push(job.region === 'egypt' ? 'Egypt location fit' : 'MENA location fit'); }
  else if (job.region === 'remote' || job.workMode === 'remote') { locationScore = 12; reasons.push('Remote (eligibility not stated)'); }
  else if (job.region === 'other' || job.workMode === 'onsite') reasons.push('Outside preferred region / work mode');
  // Engagement: freelance/contract work is a first-class goal, not a fallback.
  const typeScore = job.jobType === 'freelance' || job.jobType === 'contract' || job.jobType === 'part_time' ? 4 : 0;
  if (typeScore) reasons.push(job.jobType === 'freelance' ? 'Freelance project' : job.jobType === 'contract' ? 'Contract role' : 'Part-time');
  // Pay transparency and level.
  const annual = job.payAnnualUsd;
  let payScore = 0;
  if (annual !== undefined && annual > 0 && annual < 6000) { payScore = -8; reasons.push('Very low pay'); }
  else if (annual !== undefined && annual >= 60_000) { payScore = 6; reasons.push('Strong pay'); }
  else if (job.payPeriod === 'project' && (job.salaryMax ?? job.salaryMin)) {
    // Compare in USD: "₹600–1,500" is a tiny budget even though the number looks large.
    const budget = toUsd((job.salaryMax ?? job.salaryMin)!, job.salaryCurrency ?? 'USD');
    if (budget < 50) { payScore = -6; reasons.push('Tiny budget'); }
    else if (budget >= 750) { payScore = 5; reasons.push('Solid project budget'); }
    else { payScore = 2; reasons.push('Budget disclosed'); }
  }
  else if (annual !== undefined || job.salaryMin || job.salaryMax) { payScore = 2; reasons.push('Pay disclosed'); }
  const flagPenalty = redFlags(`${job.title} ${job.snippet ?? ''}`).penalty;
  // Relevance gate: the *role* must be on-profile. A skill buried in the description of
  // an analyst/compliance/sales/backend role is context, not a fit.
  const titleRelevant = SKILL_GROUPS.some((group) => group.terms.some(inTitle)) || titleTracks.length > 0;
  const offStack = /\b(java|golang|go developer|rust|c\+\+|c#|\.net|dotnet|php|ruby|scala|kotlin|ios|android|swift|sre|site reliability|devops|data engineer|ml engineer|machine learning engineer|embedded|firmware|mainframe|cobol|sap|salesforce developer)\b/i.test(job.title) && !/\b(react|frontend|front end|front-end|shopify|javascript|typescript|full ?stack)\b/i.test(job.title);
  const genericEngineering = /\b(software|engineer|developer|programmer|swe|web)\b/i.test(job.title) && !/\b(qa|quality assurance|test automation|tester)\b/i.test(job.title);
  let gate = 0;
  let cap = 100;
  if (offStack || /\b(qa|quality assurance|test automation|tester)\b/i.test(job.title) && !titleRelevant) { gate = 25; reasons.push('Different tech stack'); }
  else if (!titleRelevant && genericEngineering) { gate = 12; reasons.push('Generic engineering title — check the stack'); }
  else if (!titleRelevant) { cap = 30; reasons.push('Role title off-profile'); }
  if (job.flags?.length) reasons.unshift(`⚠ ${job.flags.join(', ')}`);
  const raw = Math.round(Math.min(cap === 100 ? Infinity : cap, skillScore + trackScore + locationScore + typeScore + payScore - flagPenalty - gate));
  const score = Math.max(0, Math.min(100, raw));
  return { score, raw, reasons: reasons.slice(0, 6) };
}

export function normalizeJob(draft: JobDraft): Job {
  const title = draft.title.trim();
  const company = draft.company.trim() || 'Company not listed';
  const location = draft.location.trim() || 'Location not specified';
  const tags = [...new Set((draft.tags ?? []).map((tag) => tag.trim()).filter(Boolean))];
  const workMode = draft.workMode ?? inferWorkMode(location, draft.snippet);
  const track = [...new Set([...(draft.track ?? []), ...classifyJobTrack(title, draft.snippet, tags)])];
  const jobType = draft.jobType && draft.jobType !== 'unknown' ? draft.jobType : engagementType(title, draft.snippet, tags.join(' '));
  const region = draft.region ?? inferOpportunityRegion(location, draft.country, workMode);
  const eligibility = remoteEligibility({ title, location, snippet: draft.snippet, workMode, region, ...(draft.locationRestrictions ? { locationRestrictions: draft.locationRestrictions } : {}), ...(draft.timezoneRestrictions ? { timezoneRestrictions: draft.timezoneRestrictions } : {}) });
  // Pay: structured salary when the source has it, otherwise parsed from the post ("$40/hr", "$500 budget").
  const parsed = draft.salaryMin || draft.salaryMax ? undefined : parsePay(`${title} ${draft.snippet ?? ''}`);
  const salaryMin = draft.salaryMin ?? parsed?.min;
  const salaryMax = draft.salaryMax ?? parsed?.max;
  const salaryCurrency = draft.salaryCurrency ?? parsed?.currency;
  const payPeriod = draft.payPeriod ?? parsed?.period ?? (salaryMin || salaryMax ? ((salaryMax ?? salaryMin)! >= 10_000 ? 'year' : undefined) : undefined);
  const payAnnualUsd = draft.payAnnualUsd ?? parsed?.annualUsd ?? (payPeriod === 'year' && (salaryCurrency ?? 'USD') === 'USD' ? Math.round(((salaryMin ?? salaryMax)! + (salaryMax ?? salaryMin)!) / 2) : undefined);
  const { flags } = redFlags(`${title} ${draft.snippet ?? ''}`);
  const scored = scoreJobMatch({ title, snippet: draft.snippet, tags, track, region, workMode, jobType, eligibility: eligibility.level, eligibilityNote: eligibility.note, flags, ...(payAnnualUsd ? { payAnnualUsd } : {}), ...(payPeriod ? { payPeriod } : {}), ...(salaryMin ? { salaryMin } : {}), ...(salaryMax ? { salaryMax } : {}), ...(salaryCurrency ? { salaryCurrency } : {}) });
  return { ...draft, id: `${draft.sourceId}:${canonicalJobUrl(draft.url)}`, sourceIds: [draft.sourceId], title, company, location, country: draft.country ? inferCountry(draft.country) ?? draft.country : inferCountry(location), tags, track, jobType, workMode, region, eligibility: eligibility.level, eligibilityNote: eligibility.note, ...(salaryMin ? { salaryMin } : {}), ...(salaryMax ? { salaryMax } : {}), ...(salaryCurrency ? { salaryCurrency } : {}), ...(payPeriod ? { payPeriod } : {}), ...(payAnnualUsd ? { payAnnualUsd } : {}), ...(flags.length ? { flags } : {}), matchScore: scored.score, fitRaw: scored.raw, matchReasons: scored.reasons, dedupeKey: jobDedupeKey(company, title, draft.url), matchingVersion: MATCHING_VERSION };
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

/** Radar: everything you can do remotely or as a freelancer, across all regions. */
export function isRadarJob(job: Job): boolean {
  return job.workMode === 'remote' || job.region === 'remote' || job.jobType === 'freelance' || job.jobType === 'contract' || job.jobType === 'part_time';
}

export function filterAndSortJobs<T extends Job>(jobs: T[], settings: OpportunitySettings, region: OpportunityView, now = Date.now()): T[] {
  const dayWindow = settings.postedWithin === '24h' ? 1 : settings.postedWithin === '7d' ? 7 : 30;
  const cutoff = settings.postedWithin === 'all' ? undefined : now - dayWindow * 24 * 60 * 60 * 1000;
  const searchFields = (job: Job) => `${job.title} ${job.company} ${job.location} ${job.country ?? ''} ${job.snippet ?? ''} ${job.tags.join(' ')}`;
  const hideRestricted = settings.hideRestricted !== false;
  const keywordsInUse = settings.ignoredKeywords.length + settings.excludeKeywords.length + settings.includeKeywords.length > 0;
  const keywordsAllow = (job: Job) => {
    if (!keywordsInUse) return true;
    const has = phraseIndex(searchFields(job));
    return !settings.ignoredKeywords.some(has) && !settings.excludeKeywords.some(has) && (settings.includeKeywords.length === 0 || settings.includeKeywords.some(has));
  };
  const filtered = jobs.filter((job) => (region === 'radar' ? isRadarJob(job) : job.region === region) && !(hideRestricted && job.eligibility === 'restricted') && (settings.selectedTracks.length === 0 || job.track.some((track) => settings.selectedTracks.includes(track))) &&
    (settings.jobType === 'all' || job.jobType === settings.jobType) && job.matchScore >= settings.minScore &&
    (!settings.minSalary || (job.salaryMin ?? job.salaryMax ?? 0) >= settings.minSalary) && (settings.country === 'all' || matchesCountry(job, settings.country)) &&
    (settings.workMode === 'all' || job.workMode === settings.workMode) && (cutoff === undefined || (job.postedAt ?? job.fetchedAt) >= cutoff) &&
    !settings.ignoredCompanies.some((company) => normalizeJobText(company) === normalizeJobText(job.company)) &&
    keywordsAllow(job));
  const rank = (job: T) => (job as unknown as Partial<RankedJob>).rankScore ?? job.matchScore;
  // Salary sort compares rough annual USD so "$40/hr" and "€70k" are comparable; unknown pay sorts last.
  const pay = (job: T) => job.payAnnualUsd ?? ((job.salaryCurrency ?? 'USD') === 'USD' && job.payPeriod !== 'project' ? (job.salaryMax ?? job.salaryMin ?? 0) : 0);
  return filtered.sort((a, b) => settings.sort === 'newest' ? (b.postedAt ?? b.fetchedAt) - (a.postedAt ?? a.fetchedAt) : settings.sort === 'salary' ? pay(b) - pay(a) || rank(b) - rank(a) : rank(b) - rank(a) || (b.postedAt ?? 0) - (a.postedAt ?? 0));
}
