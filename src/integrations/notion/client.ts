import type { Article, Job } from '../../infra/storage/types';
import { db } from '../../infra/storage/db';
import type { NotionClient } from './outbox';
import { createNotionApi, type DatabaseSchema } from './api';

/**
 * Archive client used by the outbox (extension background + Android): every save is a full clip —
 * schema-aware properties plus the article body as Notion blocks when reader content was extracted.
 */
export function createNotionClient(token: string, databaseId: string, fetchImpl: typeof fetch = (...args) => fetch(...args)): NotionClient {
  const api = createNotionApi(token, fetchImpl);
  let schema: Promise<DatabaseSchema> | undefined;
  const getSchema = () => (schema ??= api.getSchema(databaseId));
  return {
    async saveArticle(article: Article) {
      const [content, state] = await Promise.all([db.articleContent.get(article.id), db.articleStates.get(article.id)]);
      await api.clip(databaseId, {
        title: content?.title || article.title, url: article.canonicalUrl, excerpt: article.excerpt ?? content?.excerpt, html: content?.html, text: content?.text,
        siteName: content?.siteName, author: content?.byline, publishedAt: article.publishedAt, imageUrl: article.imageUrl, tags: article.tags, note: state?.note, type: 'article', via: content?.via,
      }, await getSchema());
    },
    async saveJob(job: Job, status: string) {
      await api.clip(databaseId, { title: `${job.title} · ${job.company}`, url: job.url, excerpt: job.snippet, text: job.snippet, siteName: job.sourceName, publishedAt: job.postedAt, tags: [...job.track, status], note: `Status: ${status} · ${job.location}`, type: 'job' }, await getSchema());
    },
  };
}
