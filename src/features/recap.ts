import { db } from '../infra/storage/db';
import type { Article, BehaviorSignalKind, DailyActivity } from '../infra/storage/types';
import { articleFeatures } from './ranking/taste';
import { conceptTags } from './tagging/keywords';
import { dueReminders } from './reminders';

const DAY = 86_400_000;
const COUNTED: Partial<Record<BehaviorSignalKind, keyof Omit<DailyActivity, 'id'>>> = { opened: 'opened', read: 'read', saved: 'saved', hidden: 'hidden' };

export function localDateKey(time: number): string {
  const date = new Date(time);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export async function recordDailyActivity(kind: BehaviorSignalKind, now = Date.now()): Promise<void> {
  const field = COUNTED[kind];
  if (!field) return;
  const id = localDateKey(now);
  await db.transaction('rw', db.activity, async () => {
    const row = await db.activity.get(id) ?? { id, opened: 0, read: 0, saved: 0, hidden: 0 };
    row[field] += 1;
    await db.activity.put(row);
  });
}

export type RecapDay = { date: string; weekday: string; total: number; read: number };
export type WeeklyRecap = {
  days: RecapDay[];
  totals: { opened: number; read: number; saved: number };
  previousTotals: { opened: number; read: number; saved: number };
  streak: number;
  topInterests: { label: string; count: number }[];
  topSources: { label: string; count: number }[];
  backlog: number;
  pick?: Article;
  headline: string;
};

const engagement = (row?: DailyActivity) => (row ? row.opened + row.read + row.saved : 0);

/** Last 7 local days ending today, compared with the 7 days before. */
export async function computeWeeklyRecap(now = Date.now()): Promise<WeeklyRecap> {
  const keys = Array.from({ length: 14 }, (_, i) => localDateKey(now - (13 - i) * DAY));
  const rows = new Map((await db.activity.bulkGet(keys)).filter((row): row is DailyActivity => Boolean(row)).map((row) => [row.id, row]));
  const sum = (slice: string[]) => slice.reduce((acc, key) => { const row = rows.get(key); return { opened: acc.opened + (row?.opened ?? 0), read: acc.read + (row?.read ?? 0), saved: acc.saved + (row?.saved ?? 0) }; }, { opened: 0, read: 0, saved: 0 });
  const thisWeek = keys.slice(7);
  const days = thisWeek.map((key) => { const row = rows.get(key); return { date: key, weekday: new Date(`${key}T12:00:00`).toLocaleDateString(undefined, { weekday: 'narrow' }), total: engagement(row), read: row?.read ?? 0 }; });

  // Streak counts back from today (or yesterday, so an un-started today doesn't break it).
  // One bulk read for a year of days instead of up to 366 sequential reads.
  const yearKeys = Array.from({ length: 366 }, (_, offset) => localDateKey(now - offset * DAY));
  const year = await db.activity.bulkGet(yearKeys);
  let streak = 0;
  for (let offset = engagement(year[0]) > 0 ? 0 : 1; offset < year.length; offset += 1) {
    if (engagement(year[offset]) > 0) streak += 1; else break;
  }

  const weekStart = now - 7 * DAY;
  const positive = (await db.signals.where('updatedAt').aboveOrEqual(weekStart).toArray()).filter((signal) => signal.kind === 'opened' || signal.kind === 'read' || signal.kind === 'saved' || signal.kind === 'more_like_this');
  const articles = (await db.articles.bulkGet([...new Set(positive.map((signal) => signal.articleId))])).filter((article): article is Article => Boolean(article));
  const [topics, sources] = await Promise.all([db.topics.toArray(), db.sources.toArray()]);
  const names = { topics: Object.fromEntries(topics.map((topic) => [topic.id, topic.label])), sources: Object.fromEntries(sources.map((source) => [source.id, source.displayName])) };
  const interestCounts = new Map<string, number>();
  const sourceCounts = new Map<string, number>();
  for (const article of articles) {
    const features = articleFeatures({ ...article, tags: conceptTags({ title: article.title, excerpt: article.excerpt, categories: article.tags }) }, names);
    features.filter((feature) => feature.kind === 'topic' || feature.kind === 'tag').forEach((feature) => interestCounts.set(feature.label, (interestCounts.get(feature.label) ?? 0) + 1));
    features.filter((feature) => feature.kind === 'source' && names.sources[feature.key.slice(7)]).forEach((feature) => sourceCounts.set(feature.label, (sourceCounts.get(feature.label) ?? 0) + 1));
  }
  const top = (map: Map<string, number>, n: number) => [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n).map(([label, count]) => ({ label, count }));

  const due = await dueReminders(now, 50);
  const totals = sum(thisWeek);
  const previousTotals = sum(keys.slice(0, 7));
  const topInterests = top(interestCounts, 5);
  return { days, totals, previousTotals, streak, topInterests, topSources: top(sourceCounts, 3), backlog: due.length, ...(due[0] ? { pick: due[0].article } : {}), headline: recapHeadline(totals.read, previousTotals.read, topInterests[0]?.label) };
}

export function recapHeadline(read: number, previousRead: number, topInterest?: string): string {
  if (read === 0) return 'A quiet week — your feed is ready when you are.';
  const trend = previousRead === 0 ? '' : read > previousRead ? ` (↑${read - previousRead} vs last week)` : read < previousRead ? ` (↓${previousRead - read} vs last week)` : ' (same as last week)';
  return `You read ${read} article${read === 1 ? '' : 's'}${trend}${topInterest ? `, mostly about ${topInterest}` : ''}.`;
}
