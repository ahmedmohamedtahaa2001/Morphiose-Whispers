import Dexie, { type Table } from 'dexie';
import type { Article, ArticleContent, ArticleState, BehaviorSignal, DigestSnapshot, FetchRun, Job, JobSource, JobState, OpportunitySettings, SearchIndexRecord, Settings, Source, StoredTopic, SyncOutbox, TasteSettings, DailyActivity, HuntListing, HuntSettings, HuntSourceState, HuntState, OfflineMeta } from './types';

export class SignalDatabase extends Dexie {
  sources!: Table<Source, string>;
  articles!: Table<Article, string>;
  articleStates!: Table<ArticleState, string>;
  settings!: Table<Settings, string>;
  fetchRuns!: Table<FetchRun, string>;
  topics!: Table<StoredTopic, string>;
  syncOutbox!: Table<SyncOutbox, string>;
  digests!: Table<DigestSnapshot, string>;
  searchIndex!: Table<SearchIndexRecord, string>;
  signals!: Table<BehaviorSignal, string>;
  articleContent!: Table<ArticleContent, string>;
  jobSources!: Table<JobSource, string>;
  jobs!: Table<Job, string>;
  jobStates!: Table<JobState, string>;
  opportunitySettings!: Table<OpportunitySettings, string>;
  tasteSettings!: Table<TasteSettings, string>;
  activity!: Table<DailyActivity, string>;
  huntListings!: Table<HuntListing, string>;
  huntStates!: Table<HuntState, string>;
  huntSources!: Table<HuntSourceState, string>;
  huntSettings!: Table<HuntSettings, string>;
  offlineMeta!: Table<OfflineMeta, string>;

  constructor(name = 'signal') {
    super(name);
    this.version(1).stores({
      sources: 'id, enabled, feedUrl, createdAt',
      articles: 'id, canonicalUrl, fetchedAt, *sourceIds, *matchedTopicIds',
      articleStates: 'articleId, state, saved, lastUpdatedAt',
      settings: 'id',
      fetchRuns: 'id, startedAt',
      topics: 'id, enabled, label',
      syncOutbox: 'id, articleId, status, nextAttemptAt, idempotencyKey',
      digests: 'id, localDate, createdAt',
    });
    this.version(2).stores({ articles: 'id, canonicalUrl, fetchedAt, score, *sourceIds, *matchedTopicIds' });
    this.version(3).stores({ searchIndex: 'id, version, updatedAt' });
    this.version(4).stores({ topics: 'id, enabled, label' });
    this.version(5).stores({ articles: 'id, canonicalUrl, fetchedAt, score, clusterId, *sourceIds, *matchedTopicIds' });
    this.version(6).stores({ signals: 'id, articleId, kind, updatedAt' });
    this.version(7).stores({ articleContent: 'articleId, extractedAt' });
    this.version(8).stores({ articles: 'id, canonicalUrl, fetchedAt, score, clusterId, *sourceIds, *matchedTopicIds' }).upgrade((tx) => tx.table('articles').toCollection().modify((article: Article) => { if (article.imageUrl !== undefined && typeof article.imageUrl !== 'string') delete article.imageUrl; }));
    this.version(9).stores({ articles: 'id, canonicalUrl, fetchedAt, score, clusterId, *sourceIds, *matchedTopicIds' }).upgrade((tx) => tx.table('articles').toCollection().modify((article: Article) => {
      if (!Array.isArray(article.tags)) { delete article.tags; return; }
      const tags = [...new Set(article.tags.filter((tag): tag is string => typeof tag === 'string').map((tag) => tag.trim()).filter(Boolean))].slice(0, 12);
      if (tags.length) article.tags = tags;
      else delete article.tags;
    }));
    this.version(10).stores({
      jobSources: 'id, enabled, adapter, lastFetchedAt',
      jobs: 'id, url, dedupeKey, region, jobType, fetchedAt, postedAt, matchScore, sourceId, *track',
      jobStates: 'jobId, status, followUpAt, updatedAt',
      opportunitySettings: 'id',
    });
    this.version(11).stores({ tasteSettings: 'id' });
    this.version(12).stores({ activity: 'id' });
    this.version(13).stores({ huntListings: 'id, sourceId, query, type, lastSeenAt, firstSeenAt', huntStates: 'candidateId, status', huntSources: 'id', huntSettings: 'id' });
    // Offline downloads index: lets lists and counts skip loading multi-MB article copies.
    this.version(14).stores({ offlineMeta: 'articleId, offlineAt' }).upgrade(async (tx) => {
      const rows: OfflineMeta[] = [];
      await tx.table('articleContent').each((content: ArticleContent & { offline?: boolean; offlineAt?: number; offlineBytes?: number; offlineImages?: { kept: number; total: number } }) => {
        if (content.offline) rows.push({ articleId: content.articleId, offlineAt: content.offlineAt ?? Date.now(), bytes: content.offlineBytes ?? (content.html?.length ?? 0) + content.text.length, readingMinutes: content.readingMinutes, images: content.offlineImages });
      });
      if (rows.length) await tx.table('offlineMeta').bulkPut(rows);
    });
  }
}

export const db = new SignalDatabase();
