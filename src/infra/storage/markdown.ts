import { db } from './db';

function markdownText(value: string): string { return value.replace(/[\\`*_{}\[\]()<>#+.!|]/g, '\\$&').trim(); }
function safeUrl(value: string): string | undefined { try { const url = new URL(value); return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : undefined; } catch { return undefined; } }

export async function exportSavedArticlesMarkdown(): Promise<string> {
  const [articles, states, sources, topics] = await Promise.all([db.articles.toArray(), db.articleStates.toArray(), db.sources.toArray(), db.topics.toArray()]);
  const sourceNames = Object.fromEntries(sources.map((source) => [source.id, source.displayName]));
  const topicNames = Object.fromEntries(topics.map((topic) => [topic.id, topic.label]));
  const saved = articles.filter((article) => states.find((state) => state.articleId === article.id)?.saved).sort((a, b) => (b.publishedAt ?? b.fetchedAt) - (a.publishedAt ?? a.fetchedAt));
  const entries = saved.map((article) => {
    const url = safeUrl(article.canonicalUrl);
    const title = markdownText(article.title) || 'Untitled article';
    const tags = [...article.matchedTopicIds.map((id) => topicNames[id]).filter((tag): tag is string => Boolean(tag)), ...(article.tags ?? [])].map((tag) => `#${markdownText(tag)}`).join(' ');
    const state = states.find((item) => item.articleId === article.id);
    const source = sourceNames[article.sourceIds[0] ?? ''];
    return [`## ${title}`, url ? `- URL: [Open article](${url})` : '- URL: unavailable', `- Date: ${article.publishedAt ? new Date(article.publishedAt).toISOString().slice(0, 10) : 'Not provided'}`, source ? `- Source: ${markdownText(source)}` : undefined, tags ? `- Tags: ${tags}` : undefined, state?.note ? `\n> ${markdownText(state.note).replace(/\n/g, '\n> ')}` : undefined].filter(Boolean).join('\n');
  });
  return `# MORPHIOSE saved articles\n\n${entries.join('\n\n')}${entries.length ? '\n' : ''}`;
}
