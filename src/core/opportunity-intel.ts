import type { Job, JobState, OpportunityJobType } from '../infra/storage/types';

/**
 * Opportunity intelligence: the signals a remote/freelance hunter actually
 * needs that a keyword match cannot see.
 *
 *  - remoteEligibility: can someone based in the home country take this role?
 *    ("Remote, US only" is remote, but not for you.)
 *  - parsePay: "$40-60/hr", "$500 budget", "€70k" → normalized pay + rough annual USD.
 *  - redFlags: pay-to-apply, Telegram-only contact, commission-only, unpaid…
 *  - engagementType: freelance/contract/full-time from wording ([Hiring] posts, hourly rates).
 *  - freshness + learned preferences are applied at ranking time (they depend on "now" and your actions).
 *
 * Everything is deterministic and local; every point added or removed comes with a reason.
 */

export type EligibilityLevel = 'worldwide' | 'region_ok' | 'restricted' | 'unknown';
export type Eligibility = { level: EligibilityLevel; note: string };
export type PayPeriod = 'hour' | 'day' | 'month' | 'year' | 'project';
export type Pay = { min?: number; max?: number; currency: string; period: PayPeriod; annualUsd?: number; hourlyUsd?: number };

/** The candidate's base. Egypt / UTC+2 by default (the project's primary market). */
export const HOME = {
  country: 'Egypt',
  utcOffset: 2,
  // Places/regions that include the home base.
  inclusive: ['egypt', 'cairo', 'alexandria', 'giza', 'africa', 'north africa', 'mena', 'middle east', 'emea', 'arab', 'gmt 2', 'gmt 3', 'utc 2', 'utc 3', 'eet', 'eest', 'mea'],
};

const lower = (value: string) => value.toLocaleLowerCase();
const words = (value: string) => ` ${lower(value).replace(/[^\p{L}\p{N}+]+/gu, ' ').trim()} `;
const hasWord = (text: string, phrase: string) => words(text).includes(` ${phrase} `);

const WORLDWIDE = ['anywhere', 'worldwide', 'world wide', 'global', 'globally', 'work from anywhere', 'anywhere in the world', 'location independent', 'all countries', 'any country', 'any location', 'fully distributed'];
// Regions/countries that, named alone as a remote scope, exclude an Egypt-based candidate.
const EXCLUDING_SCOPES = ['us', 'usa', 'u s', 'united states', 'america', 'north america', 'americas', 'canada', 'uk', 'united kingdom', 'britain', 'england', 'ireland', 'eu', 'europe', 'european union', 'eea', 'schengen', 'germany', 'france', 'spain', 'portugal', 'netherlands', 'poland', 'italy', 'sweden', 'latam', 'latin america', 'south america', 'brazil', 'mexico', 'argentina', 'colombia', 'apac', 'asia', 'asia pacific', 'india', 'philippines', 'pakistan', 'australia', 'new zealand', 'japan', 'singapore', 'cet', 'pst', 'est', 'cst', 'mst', 'et', 'pt'];
const RESTRICTION_PATTERNS: Array<[RegExp, (m: RegExpMatchArray) => string]> = [
  [/\b(us|usa|u\.s\.?|united states|canada|uk|united kingdom|eu|europe|latam|americas|north america|apac|australia|india|germany)[\s-]*(only|based|residents?|citizens?)\b/i, (m) => `${m[1]!.toUpperCase()} only`],
  [/\b(?:must|need to|required to|should) (?:be )?(?:located|based|residing|reside|live) (?:in|within) (?:the )?([a-z .]{2,30}?)(?:[.,;)]|\s(?:and|or|with|to)\b|$)/i, (m) => `Must be in ${m[1]!.trim()}`],
  [/\b(?:authori[sz]ed|eligible|legally able) to work in (?:the )?(us|u\.s\.|usa|united states|uk|united kingdom|eu|europe|canada|australia)\b/i, (m) => `Work authorization: ${m[1]!.toUpperCase()}`],
  [/\b(us|u\.s\.) citizen(?:ship)?\b|\bsecurity clearance\b|\bw-?2 (?:only|employee|position)\b/i, () => 'US citizenship / clearance'],
  [/\[(us|usa|eu|uk|latam|canada|apac|emea|americas)\]|\((us|usa|eu|uk|latam|canada|apac|americas)\)/i, (m) => `${(m[1] ?? m[2])!.toUpperCase()} only`],
  [/\b(us|usa|uk|eu|canada|latam|apac|americas)\s*[-–]?\s*remote\b|\bremote\s*[-–(,:]?\s*(us|usa|uk|eu|canada|latam|apac|americas)\b(?!\s*(?:or|and|\/|\+|&)\s*(?:emea|europe|africa|mena|middle east|worldwide|anywhere))/i, (m) => `${(m[1] ?? m[2])!.toUpperCase()} remote only`],
];

/** Can a candidate based in HOME take this role? */
export function remoteEligibility(input: { title: string; location: string; snippet?: string; workMode?: Job['workMode']; region?: Job['region']; locationRestrictions?: string[]; timezoneRestrictions?: number[] }): Eligibility {
  if (input.region === 'egypt') return { level: 'region_ok', note: `In ${HOME.country}` };
  const inclusive = (value: string) => HOME.inclusive.some((place) => hasWord(value, place)) || timezoneFits(value);

  // 1) Structured restrictions (e.g. Himalayas) are authoritative.
  if (input.locationRestrictions) {
    const tz = input.timezoneRestrictions ?? [];
    const tzOk = tz.length === 0 || tz.some((offset) => Math.abs(offset - HOME.utcOffset) <= 1);
    if (input.locationRestrictions.length === 0) return tzOk ? { level: 'worldwide', note: 'Worldwide' } : { level: 'restricted', note: `Timezones UTC${tz[0]! >= 0 ? '+' : ''}${tz[0]}…${tz[tz.length - 1]}` };
    if (input.locationRestrictions.some(inclusive)) return { level: 'region_ok', note: `Open to ${input.locationRestrictions.find(inclusive)}` };
    return { level: 'restricted', note: `Only ${input.locationRestrictions.slice(0, 3).join(', ')}${input.locationRestrictions.length > 3 ? '…' : ''}` };
  }

  // 2) Explicit restrictions in the title/location/description win over "Anywhere".
  const head = `${input.title} | ${input.location}`;
  const body = (input.snippet ?? '').slice(0, 1200);
  for (const [pattern, describe] of RESTRICTION_PATTERNS) {
    const match = head.match(pattern) ?? body.match(pattern);
    if (match && !inclusive(match[0])) return { level: 'restricted', note: describe(match) };
  }
  if (inclusive(head)) return { level: 'region_ok', note: `Open to ${HOME.country} / region` };
  const onlyScope = input.location.match(/\b([a-z][a-z .&]{1,30}?)\s+only\b/i);
  if (onlyScope && !inclusive(onlyScope[1]!) && !WORLDWIDE.some((phrase) => hasWord(onlyScope[1]!, phrase))) return { level: 'restricted', note: `${onlyScope[1]!.trim()} only` };
  if (WORLDWIDE.some((phrase) => hasWord(head, phrase))) return { level: 'worldwide', note: 'Worldwide' };

  // 3) A remote role whose location names only an excluding country/region.
  const location = input.location.replace(/remote|·|-|,|\(|\)/gi, ' ');
  const scope = EXCLUDING_SCOPES.find((place) => hasWord(location, place));
  if (scope && (input.workMode === 'remote' || /remote/i.test(input.location))) return { level: 'restricted', note: `Remote within ${scope.toUpperCase().length <= 4 ? scope.toUpperCase() : scope.replace(/\b\w/g, (c) => c.toUpperCase())}` };
  if (WORLDWIDE.some((phrase) => hasWord(body.slice(0, 400), phrase))) return { level: 'worldwide', note: 'Worldwide' };
  return { level: 'unknown', note: 'Location eligibility not stated' };
}

/** "GMT+2 ± 3h", "UTC+1 to UTC+4", "CET/EET overlap" → does the window include the home offset? */
export function timezoneFits(text: string): boolean {
  const offsets = [...text.matchAll(/\b(?:gmt|utc)\s?([+-−])\s?(\d{1,2})(?::\d{2})?/gi)].map((m) => (m[1] === '+' ? 1 : -1) * Number(m[2]));
  if (!offsets.length) return /\b(cet|cest|eet|eest)\b/i.test(text);
  const tolerance = Number(text.match(/±\s?(\d{1,2})\s?h/i)?.[1] ?? 1);
  if (offsets.length >= 2) return HOME.utcOffset >= Math.min(...offsets) - 1 && HOME.utcOffset <= Math.max(...offsets) + 1;
  return Math.abs(offsets[0]! - HOME.utcOffset) <= tolerance;
}

// ── Pay ──

const CURRENCY: Record<string, { code: string; usd: number }> = { '$': { code: 'USD', usd: 1 }, usd: { code: 'USD', usd: 1 }, '€': { code: 'EUR', usd: 1.08 }, eur: { code: 'EUR', usd: 1.08 }, '£': { code: 'GBP', usd: 1.27 }, gbp: { code: 'GBP', usd: 1.27 }, egp: { code: 'EGP', usd: 0.02 }, aed: { code: 'AED', usd: 0.27 }, sar: { code: 'SAR', usd: 0.27 }, '₹': { code: 'INR', usd: 0.012 }, inr: { code: 'INR', usd: 0.012 }, pkr: { code: 'PKR', usd: 0.0036 }, aud: { code: 'AUD', usd: 0.65 }, 'a$': { code: 'AUD', usd: 0.65 }, cad: { code: 'CAD', usd: 0.73 }, 'c$': { code: 'CAD', usd: 0.73 } };
/** Rough USD value of an amount, for comparing budgets across currencies. */
export function toUsd(amount: number, currency = 'USD'): number { const entry = Object.values(CURRENCY).find((item) => item.code === currency.toUpperCase()); return amount * (entry?.usd ?? 1); }
const PAY = /(a\$|c\$|\$|usd|€|eur|£|gbp|egp|aed|sar|₹|inr|pkr|aud|cad)\s?(\d[\d,]*(?:\.\d+)?)\s?(k)?(?:\s?(?:-|–|to)\s?(?:a\$|c\$|\$|€|£|₹|usd|eur|gbp|inr|aud|cad)?\s?(\d[\d,]*(?:\.\d+)?)\s?(k)?)?(?:\s?(?:usd|eur|gbp|egp|sar|aed|inr|pkr|aud|cad))?(?:\s*(?:\/|per|an?|each)\s*(hour|hr|h|day|month|mo|year|yr|annum|project|task|gig|week|wk))?/i;
const HOURS_PER_YEAR = 1800;

const PAY_CONTEXT = /\b(pay|pays|paying|paid|salary|compensation|comp|rate|rates|budget|base|earn|ote|range|wage|fee|hourly|per hour|offering|offer)\b/i;
const NOT_PAY_AFTER = /^\s*(?:million|billion|bn|mm|m\b|b\b|in (?:funding|revenue|arr)|arr\b|series|valuation|users|customers)/i;

/** First amount that is plausibly pay: explicit unit/range/k-suffix, or a pay word nearby. Funding/revenue figures are skipped. */
export function parsePay(text: string): Pay | undefined {
  const global = new RegExp(PAY.source, 'gi');
  let match: RegExpExecArray | null = null;
  for (let candidate = global.exec(text); candidate; candidate = global.exec(text)) {
    const after = text.slice(candidate.index + candidate[0].length, candidate.index + candidate[0].length + 30);
    if (NOT_PAY_AFTER.test(after)) continue;
    const before = text.slice(Math.max(0, candidate.index - 60), candidate.index);
    if (candidate[6] || candidate[4] || candidate[3] || PAY_CONTEXT.test(before) || PAY_CONTEXT.test(after.slice(0, 15))) { match = candidate; break; }
  }
  if (!match) return undefined;
  const currency = CURRENCY[lower(match[1]!)]!;
  const toNumber = (value?: string, k?: string) => value ? Number(value.replace(/,/g, '')) * (k ? 1000 : 1) : undefined;
  const min = toNumber(match[2], match[3]);
  const max = toNumber(match[4], match[5] ?? (match[3] && match[4] && Number(match[4].replace(/,/g, '')) < 1000 ? match[3] : undefined));
  if (!min || !Number.isFinite(min)) return undefined;
  const unit = lower(match[6] ?? '');
  const context = lower(text);
  const period: PayPeriod = /^(hour|hr|h)$/.test(unit) ? 'hour' : unit === 'day' ? 'day' : /^(week|wk)$/.test(unit) ? 'day' : /^(month|mo)$/.test(unit) ? 'month' : /^(year|yr|annum)$/.test(unit) ? 'year' : /^(project|task|gig)$/.test(unit) ? 'project'
    : min >= 10_000 ? 'year' : /\b(hourly|per hour|an hour|\/hr)\b/.test(context) ? 'hour' : /\b(budget|fixed price|fixed-price|one[- ]off|project)\b/.test(context) ? 'project' : min < 200 ? 'hour' : 'project';
  const mid = max ? (min + max) / 2 : min;
  const usd = mid * currency.usd;
  const annualUsd = period === 'year' ? usd : period === 'month' ? usd * 12 : period === 'day' ? usd * 220 * (unit.startsWith('w') ? 0.2 : 1) : period === 'hour' ? usd * HOURS_PER_YEAR : undefined;
  const hourlyUsd = annualUsd ? annualUsd / HOURS_PER_YEAR : undefined;
  return { min, ...(max ? { max } : {}), currency: currency.code, period, ...(annualUsd ? { annualUsd: Math.round(annualUsd) } : {}), ...(hourlyUsd ? { hourlyUsd: Math.round(hourlyUsd) } : {}) };
}

export function formatPay(pay: Pick<Pay, 'min' | 'max' | 'currency' | 'period'>): string {
  const symbol = pay.currency === 'USD' ? '$' : pay.currency === 'EUR' ? '€' : pay.currency === 'GBP' ? '£' : pay.currency === 'INR' ? '₹' : `${pay.currency} `;
  const short = (value: number) => value >= 10_000 ? `${Math.round(value / 1000)}k` : value.toLocaleString();
  const range = `${symbol}${short(pay.min ?? 0)}${pay.max ? `–${short(pay.max)}` : '+'}`;
  return pay.period === 'project' ? `${range} project` : `${range}/${pay.period === 'hour' ? 'hr' : pay.period === 'year' ? 'yr' : pay.period === 'month' ? 'mo' : 'day'}`;
}

// ── Quality / scam signals ──

// [pattern, label, penalty, negatable]: a negatable flag doesn't fire when the sentence denies it
// ("we will never ask for your bank details" is a reassurance, not a red flag).
const RED_FLAGS: Array<[RegExp, string, number, boolean?]> = [
  [/\b(?:pay|payment|fee|deposit)\b.{0,25}\b(?:to apply|for (?:the )?training|registration|starter kit|to start|to join)\b|\b(?:registration|training|application|joining) fee\b/i, 'Asks you to pay', 45],
  [/\b(?:telegram|whatsapp|signal app|wechat)\b.{0,40}\b(?:contact|message|dm|apply|reach|text)\b|\b(?:contact|message|dm|apply|reach|text)\b.{0,30}\b(?:telegram|whatsapp|wechat)\b/i, 'Off-platform contact only', 15],
  [/\b(?:commission[- ]only|commission[- ]based|100% commission|paid on commission)\b/i, 'Commission-only pay', 20],
  // Precise phrases only: "unpaid claims" or a crypto exchange's compliance role are not red flags.
  [/\b(?:this is an unpaid|unpaid (?:position|role|internship|opportunity|project|trial)|position is unpaid|for exposure|equity[- ]only|no pay(?:ment)? (?:until|upfront)|volunteer (?:position|role)|rev(?:enue)?[- ]share only)\b/i, 'Unpaid / equity only', 30],
  [/\b(?:mlm|multi[- ]level marketing|network marketing|binary options|dropshipping course)\b|\b(?:forex|crypto(?:currency)?) (?:trading|signals)\b.{0,60}\b(?:earn|profit|income|returns|no experience)\b/i, 'High-risk scheme', 30],
  [/\bearn \$?\d[\d,]*\+?\s*(?:per day|daily|a day|per week|weekly)\b|\bno experience (?:needed|required)\b.{0,40}\$\d/i, 'Too-good-to-be-true pay', 20],
  [/\b(?:data entry|captcha|copy[- ]paste)\b.{0,40}\b(?:earn|paid|income)\b/i, 'Low-quality gig', 12],
  // Classic recruitment-fraud patterns (FTC / FBI IC3 job-scam guidance).
  [/\b(?:send|provide|share|submit|need|require|asks? for)\b.{0,40}\b(?:bank (?:account|details|info(?:rmation)?)|routing number|ssn|social security(?: number)?|passport (?:copy|scan|number|details)|national id|credit card(?: details| number)?)\b/i, 'Asks for sensitive personal info', 35, true],
  // "We'll send you a check to buy equipment from our approved vendor" — but not "check out our equipment".
  [/\b(?:cheque|(?:a|the|your|by) check)\b.{0,40}\b(?:deposit|equipment|supplies|office setup)\b|\b(?:purchase|buy)\b.{0,40}\bfrom (?:our (?:(?:approved|designated|preferred|trusted) )?|(?:an?|the) (?:approved|designated|preferred|trusted) )(?:vendor|supplier)\b/i, 'Cheque / equipment scam pattern', 40, true],
  [/\b(?:email|send|apply|contact|cv|resume|reach)\b.{0,40}\b[\w.+-]+@(?:gmail|yahoo|hotmail|outlook|aol|proton(?:mail)?)\.(?:com|me)\b/i, 'Personal email contact — verify the company', 8],
];
const NEGATION = /\b(?:never|not|won't|will not|don't|do not|doesn't|does not|no one will)\b[^.!?]{0,40}$/i;

export function redFlags(text: string): { flags: string[]; penalty: number } {
  const found = RED_FLAGS.filter(([pattern, , , negatable]) => {
    const match = pattern.exec(text);
    if (!match) return false;
    return !negatable || !NEGATION.test(text.slice(Math.max(0, match.index - 60), match.index));
  });
  return { flags: found.map(([, label]) => label), penalty: Math.min(60, found.reduce((sum, [, , weight]) => sum + weight, 0)) };
}

// ── Engagement type ──

export function engagementType(title: string, snippet = '', hint = ''): OpportunityJobType {
  const text = lower(`${title} ${hint} ${snippet.slice(0, 1500)}`);
  if (/\bpart[- ]time\b/.test(text)) return 'part_time';
  if (/\[\s*(hiring|task|paid)\s*\]|\bfreelanc(e|er|ing)\b|\bgig\b|\bproject[- ]based\b|\bper project\b|\bfixed[- ]price\b|\bone[- ]off\b|\bbudget\b|\/\s?(hr|hour)\b|\bhourly\b|\bupwork\b|\bside project\b/.test(text)) return 'freelance';
  if (/\bcontract(or)?\b|\btemporary\b|\b\d+[- ]month(s)? (contract|engagement)\b|\b1099\b|\bb2b\b/.test(text)) return 'contract';
  if (/\bfull[- ]time\b|\bfulltime\b|\bpermanent\b|\bemployee\b|\bunbefristet\b/.test(text)) return 'full_time';
  return 'unknown';
}

// ── Display ──

const MINUTE = 60_000;
const DAY_MS = 86_400_000;
function agoText(ms: number, at: number): string {
  const minutes = Math.floor(Math.max(0, ms) / MINUTE);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return `on ${new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
}

/**
 * "Posted 25 min ago" / "Posted 2 hours ago" / "Posted yesterday". Listings that only carry a date
 * (stored as midnight UTC) stay at day precision rather than claiming "13 hours ago"; undated ones say
 * when MORPHIOSE first found them. `fresh` = posted within 6 hours (worth acting on now).
 */
export function postedLabel(job: Pick<Job, 'postedAt' | 'fetchedAt'>, now = Date.now()): { text: string; fresh: boolean } {
  if (job.postedAt) {
    if (job.postedAt % DAY_MS === 0) {
      const days = Math.floor((Math.floor(now / DAY_MS) * DAY_MS - job.postedAt) / DAY_MS);
      return { text: days <= 0 ? 'Posted today' : days === 1 ? 'Posted yesterday' : days < 7 ? `Posted ${days} days ago` : `Posted ${agoText(days * DAY_MS, job.postedAt)}`, fresh: false };
    }
    return { text: `Posted ${agoText(now - job.postedAt, job.postedAt)}`, fresh: now - job.postedAt < 6 * 3_600_000 };
  }
  return { text: `Found ${agoText(now - job.fetchedAt, job.fetchedAt)}`, fresh: false };
}

// ── Ranking-time signals ──

/**
 * Full-time roles stay open for weeks; freelance gigs are usually awarded within days, and early
 * proposals are the ones clients read. So gigs get a steeper curve: a big boost while fresh, a
 * penalty once they are likely taken.
 */
export function freshnessBoost(postedAt: number | undefined, fetchedAt: number, now = Date.now(), jobType?: OpportunityJobType): { points: number; label: string } {
  if (jobType === 'freelance') {
    const ageHours = Math.max(0, (now - (postedAt ?? fetchedAt)) / 3_600_000);
    if (ageHours < 6) return { points: 14, label: 'Just posted — early proposals stand out' };
    if (ageHours < 24) return { points: 9, label: 'Posted today' };
    if (ageHours < 72) return { points: 2, label: '' };
    if (ageHours < 168) return { points: -8, label: 'Gig may already be awarded' };
    return { points: -20, label: 'Likely filled' };
  }
  const ageDays = Math.max(0, (now - (postedAt ?? fetchedAt)) / 86_400_000);
  if (ageDays < 1) return { points: 10, label: 'Posted today' };
  if (ageDays < 3) return { points: 6, label: 'Posted this week' };
  if (ageDays < 7) return { points: 3, label: 'Posted this week' };
  if (ageDays < 21) return { points: 0, label: '' };
  if (ageDays < 45) return { points: -8, label: 'Older listing' };
  return { points: -18, label: 'Likely stale' };
}

const STATUS_WEIGHT: Record<JobState['status'], number> = { new: 0, saved: 3, applied: 4, interview: 6, offer: 7, rejected: 0, ignored: -4 };
type JobFeature = { key: string; label: string };
const TITLE_STOPWORDS = new Set(['senior', 'junior', 'lead', 'principal', 'staff', 'head', 'remote', 'hybrid', 'onsite', 'developer', 'engineer', 'manager', 'specialist', 'expert', 'freelance', 'freelancer', 'contract', 'contractor', 'part', 'full', 'time', 'hiring', 'needed', 'wanted', 'looking', 'urgent', 'with', 'from', 'that', 'this', 'your', 'have', 'role', 'position', 'opportunity', 'project', 'help', 'need', 'team', 'company', 'work', 'based', 'level', 'mid', 'entry', 'intern', 'internship']);
/** Distinctive words of a job title ("shopify", "theme", "hydrogen") — learned only once seen on 2+ jobs. */
export function titleTerms(title: string): string[] {
  return [...new Set(lower(title).normalize('NFKD').replace(/[^\p{L}\p{N}+#]+/gu, ' ').split(' ').filter((word) => word.length >= 4 && !/^\d+$/.test(word) && !TITLE_STOPWORDS.has(word)))].slice(0, 6);
}
export function jobFeatures(job: Pick<Job, 'track' | 'tags' | 'company' | 'sourceId' | 'jobType'> & Partial<Pick<Job, 'title'>>): JobFeature[] {
  return [
    ...(job.title ? titleTerms(job.title).map((word) => ({ key: `kw:${word}`, label: word })) : []),
    ...job.track.map((track) => ({ key: `track:${track}`, label: track.replace('_', ' ') })),
    ...job.tags.slice(0, 8).map((tag) => ({ key: `tag:${lower(tag)}`, label: tag })),
    // Placeholder names ("Company not listed", "freelancer.com client") are not employers; learning from them would boost a whole marketplace.
    ...(job.company && !/^company not listed$| client$/i.test(job.company) ? [{ key: `company:${lower(job.company)}`, label: job.company }] : []),
    { key: `source:${job.sourceId}`, label: 'this source' },
    ...(job.jobType !== 'unknown' ? [{ key: `type:${job.jobType}`, label: job.jobType.replace('_', '-') }] : []),
  ];
}

export type JobPreferenceModel = Map<string, { strength: number; label: string }>;

/** Implicit interest: opening details is a light vote, clicking through to the listing a stronger one. */
export const VIEW_WEIGHT = 0.4;
export const LISTING_OPEN_WEIGHT = 1.2;
export function implicitJobWeight(state: Pick<JobState, 'views' | 'listingOpens'>): number {
  return Math.min(1.2, VIEW_WEIGHT * (state.views ?? 0)) + Math.min(3, LISTING_OPEN_WEIGHT * (state.listingOpens ?? 0));
}

/**
 * Learns from your pipeline: saved/applied/interviewing pull similar jobs up, ignored pushes them
 * down — and, with a smaller weight, from what you open and click through to. Title keywords only
 * count once they appear on two or more of the jobs you reacted to (one title is noise).
 */
export function learnJobPreferences(jobs: Job[], states: JobState[], now = Date.now()): JobPreferenceModel {
  const byId = new Map(jobs.map((job) => [job.id, job]));
  const raw = new Map<string, { value: number; label: string; jobs: number }>();
  const decayFrom = (at: number) => Math.pow(0.5, Math.max(0, now - at) / (45 * 86_400_000));
  for (const state of states) {
    const job = byId.get(state.jobId);
    if (!job) continue;
    const statusWeight = STATUS_WEIGHT[state.status] * decayFrom(state.updatedAt);
    // An ignored job's earlier clicks don't count in its favour.
    const implicit = state.status === 'ignored' ? 0 : implicitJobWeight(state) * decayFrom(state.lastViewedAt ?? state.updatedAt);
    const weight = statusWeight + implicit;
    if (!weight) continue;
    for (const feature of jobFeatures(job)) {
      const entry = raw.get(feature.key) ?? { value: 0, label: feature.label, jobs: 0 };
      entry.value += weight;
      entry.jobs += 1;
      raw.set(feature.key, entry);
    }
  }
  return new Map([...raw].filter(([key, entry]) => !key.startsWith('kw:') || entry.jobs >= 2).map(([key, { value, label }]) => [key, { strength: Math.tanh(value / 6), label }]));
}

export function learnedBoost(job: Job, model: JobPreferenceModel): { points: number; reason?: string } {
  if (!model.size) return { points: 0 };
  const hits = jobFeatures(job).flatMap((feature) => { const pref = model.get(feature.key); return pref ? [{ ...pref, key: feature.key }] : []; });
  const total = hits.reduce((sum, hit) => sum + hit.strength * (hit.key.startsWith('track:') ? 1 : hit.key.startsWith('company:') ? 1.2 : hit.key.startsWith('kw:') ? 0.4 : 0.5), 0);
  const points = Math.round(Math.max(-15, Math.min(15, total * 8)));
  const top = hits.filter((hit) => hit.strength > 0).sort((a, b) => b.strength - a.strength)[0];
  const reason = points >= 3 && top ? `Like jobs you engaged with${top.key.startsWith('source:') ? '' : `: ${top.label}`}` : points <= -3 ? 'Similar to jobs you ignored' : undefined;
  return { points, ...(reason ? { reason } : {}) };
}

export type RankedJob = Job & { rankScore: number; rankReasons: string[] };

/** Final ordering score = stored fit (skills/track/eligibility/pay/quality) + freshness + learned preference. */
export function rankJobs(jobs: Job[], model: JobPreferenceModel, now = Date.now()): RankedJob[] {
  return jobs.map((job) => {
    const fresh = freshnessBoost(job.postedAt, job.fetchedAt, now, job.jobType);
    const learned = learnedBoost(job, model);
    // Uncapped so budget/freshness/learning still separate jobs that all have a 100% skill fit.
    const rankScore = (job.fitRaw ?? job.matchScore) + fresh.points + learned.points;
    const rankReasons = [...(learned.reason ? [learned.reason] : []), ...(fresh.label ? [fresh.label] : [])];
    return { ...job, rankScore, rankReasons };
  });
}
