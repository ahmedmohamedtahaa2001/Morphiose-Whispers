import type { Article } from '../../infra/storage/types';
import type { Job } from '../../infra/storage/types';
import type { NotionClient } from './outbox';

export function createNotionClient(token: string, databaseId: string, fetchImpl: typeof fetch = fetch): NotionClient {
  const post = async (title: string, url: string, idempotencyKey: string) => { const response = await fetchImpl('https://api.notion.com/v1/pages', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Notion-Version': '2022-06-28', 'Content-Type': 'application/json', 'X-SIGNAL-Idempotency-Key': idempotencyKey }, body: JSON.stringify({ parent: { database_id: databaseId }, properties: { title: { title: [{ text: { content: title.slice(0, 2000) } }] }, URL: { url } } }) }); if (!response.ok) throw new Error(`Notion returned HTTP ${response.status}.`); };
  return { saveArticle: async (article: Article, idempotencyKey: string) => post(article.title, article.canonicalUrl, idempotencyKey), saveJob: async (job: Job, status: string, idempotencyKey: string) => post(`${job.title} · ${job.company} · ${status}`, job.url, idempotencyKey) };
}
