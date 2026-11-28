import { db } from '../infra/storage/db';
import { searchArticleIds } from './search';

export type OmniboxSuggestion = { content: string; description: string };

/** Omnibox descriptions are XML; untrusted feed titles must be escaped. */
export function escapeOmniboxXml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char] ?? char);
}

function host(url: string): string { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } }

/** Top local matches for the address-bar keyword, best score first, hidden items excluded. */
export async function omniboxSuggestions(text: string, limit = 5): Promise<OmniboxSuggestion[]> {
  const query = text.trim();
  if (query.length < 2) return [];
  const ids = [...await searchArticleIds(query)];
  if (!ids.length) return [];
  const [articles, states] = await Promise.all([db.articles.bulkGet(ids.slice(0, 50)), db.articleStates.bulkGet(ids.slice(0, 50))]);
  const hidden = new Set(states.filter((state) => state?.state === 'hidden').map((state) => state!.articleId));
  const saved = new Set(states.filter((state) => state?.saved).map((state) => state!.articleId));
  return articles
    .filter((article): article is NonNullable<typeof article> => Boolean(article) && !hidden.has(article!.id))
    .slice(0, limit)
    .map((article) => ({
      content: article.canonicalUrl,
      description: `${saved.has(article.id) ? '★ ' : ''}<match>${escapeOmniboxXml(article.title.slice(0, 120))}</match> <dim>· ${escapeOmniboxXml(host(article.canonicalUrl))}</dim>`,
    }));
}

/** Enter on free text opens the dashboard with the query; Enter on a suggestion opens the article. */
export function omniboxTarget(text: string, dashboardUrl: string): string {
  if (/^https?:\/\//i.test(text.trim())) return text.trim();
  return `${dashboardUrl}?q=${encodeURIComponent(text.trim())}`;
}
