import { db } from './db';
import type { Article, ArticleState, BehaviorSignal, FetchRun, Settings, Source, StoredTopic, TasteSettings } from './types';
import { getNotionConfig, type NotionConfig } from '../../integrations/notion/credentials';

export type SignalBackup = { schemaVersion: 1; exportedAt: number; sources: Source[]; topics: StoredTopic[]; articles: Article[]; articleStates: ArticleState[]; settings: Settings[]; fetchRuns: FetchRun[]; /** Learned interests; optional so older backups still import. */ signals?: BehaviorSignal[]; tasteSettings?: TasteSettings[]; notionConfig?: NotionConfig };

export async function exportSignalData(options: { includeCredentials?: boolean } = {}): Promise<SignalBackup> {
  const [sources, topics, articles, articleStates, settings, fetchRuns, signals, tasteSettings] = await Promise.all([db.sources.toArray(), db.topics.toArray(), db.articles.toArray(), db.articleStates.toArray(), db.settings.toArray(), db.fetchRuns.toArray(), db.signals.toArray(), db.tasteSettings.toArray()]);
  const notionConfig = options.includeCredentials ? await getNotionConfig() : undefined;
  return { schemaVersion: 1, exportedAt: Date.now(), sources, topics, articles, articleStates, settings, fetchRuns, signals, tasteSettings, ...(notionConfig ? { notionConfig } : {}) };
}

function isBackup(value: unknown): value is SignalBackup {
  if (!value || typeof value !== 'object') return false;
  const data = value as Partial<SignalBackup>;
  return data.schemaVersion === 1 && Array.isArray(data.sources) && Array.isArray(data.topics) && Array.isArray(data.articles) && Array.isArray(data.articleStates) && Array.isArray(data.settings) && Array.isArray(data.fetchRuns);
}

export async function importSignalData(value: unknown): Promise<{ sources: number; topics: number; articles: number }> {
  if (!isBackup(value)) throw new Error('Unsupported or invalid SIGNAL backup.');
  let sources = 0; let topics = 0; let articles = 0;
  await db.transaction('rw', [db.sources, db.topics, db.articles, db.articleStates, db.settings, db.fetchRuns, db.signals, db.tasteSettings], async () => {
    for (const source of value.sources) { if (!(await db.sources.get(source.id))) { await db.sources.add(source); sources += 1; } }
    for (const topic of value.topics) { if (!(await db.topics.get(topic.id))) { await db.topics.add(topic); topics += 1; } }
    for (const article of value.articles) { if (!(await db.articles.get(article.id))) { await db.articles.add(article); articles += 1; } }
    for (const state of value.articleStates) if (!(await db.articleStates.get(state.articleId))) await db.articleStates.add(state);
    for (const setting of value.settings) if (!(await db.settings.get(setting.id))) await db.settings.add(setting);
    for (const run of value.fetchRuns) if (!(await db.fetchRuns.get(run.id))) await db.fetchRuns.add(run);
    if (Array.isArray(value.signals)) for (const signal of value.signals) if (signal?.id && !(await db.signals.get(signal.id))) await db.signals.add(signal);
    if (Array.isArray(value.tasteSettings)) for (const taste of value.tasteSettings) if (taste?.id === 'taste' && !(await db.tasteSettings.get('taste'))) await db.tasteSettings.add(taste);
  });
  return { sources, topics, articles };
}
