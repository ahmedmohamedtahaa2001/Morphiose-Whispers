import type { TopicMode, TopicRule } from '../../core/topics';

/** 'page' = a blog/news index without a feed; its posts are read from the page itself. */
export type SourceType = 'rss' | 'atom' | 'manual' | 'page';
export type Source = {
  id: string;
  /** Curated source-pack section; user-created sources may leave this unset. */
  group?: string;
  type: SourceType;
  siteUrl: string;
  feedUrl: string;
  displayName: string;
  enabled: boolean;
  priority: number;
  topicIds: string[];
  createdAt: number;
  lastFetchedAt?: number;
  lastSuccessAt?: number;
  /** Adaptive polling: automatic syncs skip the source until then (manual resync ignores it). */
  nextFetchAt?: number;
  /** Consecutive failed fetches; drives exponential retry backoff (reset on success). */
  failureCount?: number;
  lastError?: string;
  etag?: string;
  lastModified?: string;
  /** Curated library entry whose site exposes no RSS/Atom feed (see feed-audit.ts). */
  noFeed?: boolean;
};

export type Article = {
  id: string;
  canonicalUrl: string;
  title: string;
  excerpt?: string;
  imageUrl?: string;
  /** Publisher-provided categories. These are display/filter tags, not user topics. */
  tags?: string[];
  publishedAt?: number;
  /** When the article was first seen (kept across re-syncs, so "new since your last visit" stays truthful). */
  fetchedAt: number;
  sourceIds: string[];
  matchedTopicIds: string[];
  matchedReasons: string[];
  /** Base rank from ingestion. Its recency part is only valid at `scoredAt`; rank with `liveArticleScore`. */
  score: number;
  /** When `score` was computed (absent on older records, where it equals `fetchedAt`). */
  scoredAt?: number;
  clusterId?: string;
  isClusterPrimary?: boolean;
};

export type ArticleState = {
  articleId: string;
  state: 'unread' | 'reading' | 'read' | 'hidden';
  saved: boolean;
  note?: string;
  lastUpdatedAt: number;
  notionSyncState?: 'pending' | 'synced' | 'failed';
  /** Read-later reminder due time; set when saved, pushed back by snooze. */
  remindAt?: number;
};

export type Settings = {
  id: 'settings';
  topicMode: TopicMode;
  refreshMinutes: number;
  retentionDays: number;
  /** Last completed attempt to fetch the news feed, used for the 24h cadence. */
  newsLastSyncAt?: number;
};

export type StoredTopic = TopicRule & { enabled: boolean };

export type FetchRun = { id: string; startedAt: number; endedAt?: number; sourceResults: Record<string, { status: 'success' | 'not_modified' | 'error'; count?: number; error?: string }>; };
export type SyncOutbox = { id: string; articleId: string; operation: 'save'; payloadVersion: 1; status: 'pending' | 'inflight' | 'failed' | 'done'; attempts: number; nextAttemptAt: number; idempotencyKey: string; lastError?: string };
export type DigestSnapshot = { id: string; localDate: string; createdAt: number; articleIds: string[] };
export type SearchIndexRecord = { id: 'articles'; version: number; updatedAt: number; serialized: string };
export type BehaviorSignalKind = 'opened' | 'read' | 'saved' | 'hidden' | 'more_like_this' | 'less_like_this';
export type BehaviorSignal = { id: string; articleId: string; kind: BehaviorSignalKind; count: number; dwellBucket?: number; updatedAt: number };
/** Interest-model controls. Feature keys look like `topic:<id>`, `tag:<key>`, `source:<id>`, `keyword:<word>`. */
export type TasteSettings = { id: 'taste'; enabled: boolean; pinned: string[]; muted: string[]; /** Signals older than this are ignored after a reset. */ resetAt?: number };
/** One row per local calendar day, incremented by behavior signals. Powers the weekly recap and streak. */
export type DailyActivity = { id: string; opened: number; read: number; saved: number; hidden: number };
export type ArticleContent = { articleId: string; url: string; title: string; text: string; readingMinutes: number; extractedAt: number; /** Sanitized article HTML (reader view, Notion clipping). */ html?: string; byline?: string; siteName?: string; excerpt?: string; /** Where the text came from: the page itself or Freedium (Medium). */ via?: 'original' | 'freedium'; readUrl?: string };

/** Lightweight index row for an article downloaded for offline reading (the heavy copy lives in articleContent). */
export type OfflineMeta = { articleId: string; offlineAt: number; bytes: number; readingMinutes: number; images?: { kept: number; total: number }; /** Small (≈200px) data-URL thumbnail. */ thumb?: string };

export type OpportunityRegion = 'egypt' | 'mena' | 'remote' | 'other';
export type OpportunityTrack = 'shopify' | 'media_buying' | 'vibe_coding' | 'other_dev';
export type OpportunityJobType = 'freelance' | 'contract' | 'full_time' | 'part_time' | 'unknown';
export type OpportunityWorkMode = 'remote' | 'hybrid' | 'onsite' | 'unknown';
export type JobSource = {
  id: string; adapter: 'wwr' | 'remotive' | 'remoteok' | 'reddit' | 'rss' | 'himalayas' | 'workingnomads' | 'marketplace';
  /** Part of the one-click "Remote & freelance" starter pack. */ recommended?: boolean; displayName: string; endpoint: string;
  enabled: boolean; etag?: string; lastModified?: string; lastFetchedAt?: number; lastSuccessAt?: number; lastError?: string; jobsCount?: number;
  /** Adaptive polling for scheduled refreshes (manual refresh ignores it). */ nextFetchAt?: number; failureCount?: number;
};
export type Job = {
  id: string; title: string; company: string; location: string; country?: string; region: OpportunityRegion; workMode: OpportunityWorkMode;
  jobType: OpportunityJobType; track: OpportunityTrack[]; salaryMin?: number; salaryMax?: number; salaryCurrency?: string;
  tags: string[]; sourceId: string; sourceIds: string[]; sourceName: string; url: string; postedAt?: number; fetchedAt: number; /** Last refresh that still listed it; listings that vanish get pruned. */ lastSeenAt?: number; snippet?: string;
  matchScore: number; matchReasons: string[]; dedupeKey: string; matchingVersion?: number;
  /** Can a candidate in the home country take it? See core/opportunity-intel. */
  eligibility?: 'worldwide' | 'region_ok' | 'restricted' | 'unknown'; eligibilityNote?: string;
  /** Structured restrictions from sources that publish them (e.g. Himalayas). */
  locationRestrictions?: string[]; timezoneRestrictions?: number[];
  payPeriod?: 'hour' | 'day' | 'month' | 'year' | 'project'; payAnnualUsd?: number;
  /** Quality / scam warnings. */
  flags?: string[];
  /** Uncapped fit used for ordering (matchScore is the 0–100 display value). */
  fitRaw?: number;
};
export type JobState = {
  jobId: string; status: 'new' | 'saved' | 'applied' | 'interview' | 'offer' | 'rejected' | 'ignored'; notes?: string; followUpAt?: number; notionSyncState?: 'pending' | 'synced' | 'failed'; updatedAt: number;
  /** Implicit interest, learned with a small weight: details opened / listing clicked through. */
  views?: number; listingOpens?: number; lastViewedAt?: number;
};
export type QuickSearchLink = { id: string; label: string; template: string; track?: OpportunityTrack; region?: OpportunityRegion; openedAt?: number };
export type CommunityLink = { id: string; label: string; url: string; notes?: string; lastCheckedAt?: number };
export type ProposalSnippet = { id: string; label: string; track: OpportunityTrack; body: string };
export type OpportunitySettings = {
  id: 'opportunities'; includeKeywords: string[]; excludeKeywords: string[]; ignoredCompanies: string[]; ignoredKeywords: string[];
  selectedTracks: OpportunityTrack[]; jobType: OpportunityJobType | 'all'; minScore: number; minSalary?: number;
  country: string; workMode: OpportunityWorkMode | 'all'; postedWithin: '24h' | '7d' | '30d' | 'all';
  sort: 'match' | 'newest' | 'salary'; /** Hide remote roles you can't take from the home country (default on). */ hideRestricted?: boolean; quickSearchLinks: QuickSearchLink[]; communities: CommunityLink[]; proposalSnippets: ProposalSnippet[];
  lastVisitedAt?: number;
};

/* ---------- Product Hunting ---------- */
export type HuntPoint = { at: number; sales?: number; priceMinUsd?: number; position: number };
/** One supplier listing seen on a Chinese store, merged across scans. */
export type HuntListing = {
  id: string; sourceId: string; url: string; title: string; imageUrl?: string;
  priceMinUsd?: number; priceMaxUsd?: number; currency?: 'USD' | 'CNY';
  moq?: number; sales?: number; rating?: number; reviews?: number;
  supplierName?: string; supplierYears?: number; verified: boolean; sample: boolean; dropship: boolean;
  /** The store shows the price only to logged-in members. */
  priceHidden?: boolean;
  /** Position on the results page and the page's size: rank is a popularity proxy. */
  position: number; pageSize: number; query: string;
  type?: string; attrs: string[]; tokens: string[]; language: 'en' | 'zh';
  firstSeenAt: number; lastSeenAt: number; seenCount: number;
  /** Seen in the very first scan of this query on this store: not evidence of a new trend. */
  baseline: boolean;
  history: HuntPoint[];
};
export type HuntStatus = 'watching' | 'testing' | 'dismissed';
export type HuntState = { candidateId: string; status: HuntStatus; note?: string; updatedAt: number };
export type HuntSourceState = { id: string; enabled: boolean; lastScanAt?: number; lastCount?: number; lastStatus?: 'ok' | 'empty' | 'blocked' | 'error' | 'skipped'; lastError?: string; /** Results dropped as unrelated to the keyword on the last scan. */ lastOffTopic?: number };
export type HuntQuery = { id: string; en: string; zh?: string; lastScannedAt?: number };
export type HuntSettings = {
  id: 'hunt';
  /** CNY per 1 USD. */
  cnyPerUsd: number;
  /** Retail price band you want to sell in (USD). */
  retailMin: number; retailMax: number;
  maxUnitCostUsd: number; maxMoq: number;
  /** Pages per store per query. */
  pages: number;
  queries: HuntQuery[];
};
