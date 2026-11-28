import type { TopicMode, TopicRule } from '../../core/topics';

export type SourceType = 'rss' | 'atom' | 'manual';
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
  lastError?: string;
  etag?: string;
  lastModified?: string;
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
  fetchedAt: number;
  sourceIds: string[];
  matchedTopicIds: string[];
  matchedReasons: string[];
  score: number;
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
export type ArticleContent = { articleId: string; url: string; title: string; text: string; readingMinutes: number; extractedAt: number };

export type OpportunityRegion = 'egypt' | 'mena' | 'remote' | 'other';
export type OpportunityTrack = 'shopify' | 'media_buying' | 'vibe_coding' | 'other_dev';
export type OpportunityJobType = 'freelance' | 'contract' | 'full_time' | 'part_time' | 'unknown';
export type OpportunityWorkMode = 'remote' | 'hybrid' | 'onsite' | 'unknown';
export type JobSource = {
  id: string; adapter: 'wwr' | 'remotive' | 'remoteok' | 'reddit' | 'rss'; displayName: string; endpoint: string;
  enabled: boolean; etag?: string; lastModified?: string; lastFetchedAt?: number; lastSuccessAt?: number; lastError?: string; jobsCount?: number;
};
export type Job = {
  id: string; title: string; company: string; location: string; country?: string; region: OpportunityRegion; workMode: OpportunityWorkMode;
  jobType: OpportunityJobType; track: OpportunityTrack[]; salaryMin?: number; salaryMax?: number; salaryCurrency?: string;
  tags: string[]; sourceId: string; sourceIds: string[]; sourceName: string; url: string; postedAt?: number; fetchedAt: number; snippet?: string;
  matchScore: number; matchReasons: string[]; dedupeKey: string; matchingVersion?: number;
};
export type JobState = { jobId: string; status: 'new' | 'saved' | 'applied' | 'interview' | 'offer' | 'rejected' | 'ignored'; notes?: string; followUpAt?: number; notionSyncState?: 'pending' | 'synced' | 'failed'; updatedAt: number };
export type QuickSearchLink = { id: string; label: string; template: string; track?: OpportunityTrack; region?: OpportunityRegion; openedAt?: number };
export type CommunityLink = { id: string; label: string; url: string; notes?: string; lastCheckedAt?: number };
export type ProposalSnippet = { id: string; label: string; track: OpportunityTrack; body: string };
export type OpportunitySettings = {
  id: 'opportunities'; includeKeywords: string[]; excludeKeywords: string[]; ignoredCompanies: string[]; ignoredKeywords: string[];
  selectedTracks: OpportunityTrack[]; jobType: OpportunityJobType | 'all'; minScore: number; minSalary?: number;
  country: string; workMode: OpportunityWorkMode | 'all'; postedWithin: '24h' | '7d' | '30d' | 'all';
  sort: 'match' | 'newest' | 'salary'; quickSearchLinks: QuickSearchLink[]; communities: CommunityLink[]; proposalSnippets: ProposalSnippet[];
  lastVisitedAt?: number;
};
