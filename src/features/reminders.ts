import { db } from '../infra/storage/db';
import { updateArticleState } from '../infra/storage/repositories';
import type { Article, ArticleState } from '../infra/storage/types';

/**
 * Read-later reminders. Saving an article schedules `remindAt`; once due and
 * still unread it resurfaces in the "Read later" panel and (at most once a day)
 * as a browser notification. Snooze pushes it back; reading it clears it.
 */
export const REMIND_AFTER_DAYS = 3;
export const SNOOZE_DAYS = 3;
const DAY = 86_400_000;

export type DueReminder = { article: Article; state: ArticleState; dueSince: number; overdueDays: number };

export function defaultRemindAt(savedAt: number): number { return savedAt + REMIND_AFTER_DAYS * DAY; }

/** Saved articles had no `remindAt` before reminders existed; fall back to their last update. */
export function effectiveRemindAt(state: Pick<ArticleState, 'remindAt' | 'lastUpdatedAt'>): number {
  return state.remindAt ?? defaultRemindAt(state.lastUpdatedAt);
}

export function isDue(state: ArticleState, now = Date.now()): boolean {
  return state.saved && state.state !== 'read' && state.state !== 'hidden' && effectiveRemindAt(state) <= now;
}

export async function dueReminders(now = Date.now(), limit = 20): Promise<DueReminder[]> {
  const states = (await db.articleStates.toArray()).filter((state) => isDue(state, now));
  const articles = await db.articles.bulkGet(states.map((state) => state.articleId));
  return states
    .flatMap((state, index) => { const article = articles[index]; if (!article) return []; const dueSince = effectiveRemindAt(state); return [{ article, state, dueSince, overdueDays: Math.floor((now - dueSince) / DAY) }]; })
    // Oldest-waiting first, but nudge higher-scored reads up within the same day.
    .sort((a, b) => b.overdueDays - a.overdueDays || b.article.score - a.article.score)
    .slice(0, limit);
}

export async function snoozeReminder(articleId: string, days = SNOOZE_DAYS, now = Date.now()): Promise<void> {
  await updateArticleState(articleId, { remindAt: now + days * DAY });
}

export async function completeReminder(articleId: string): Promise<void> {
  await updateArticleState(articleId, { state: 'read' });
}

export function reminderMessage(count: number, firstTitle?: string): { title: string; message: string } {
  return count === 1 && firstTitle
    ? { title: 'Saved for later: ready when you are', message: firstTitle.slice(0, 140) }
    : { title: `${count} saved reads are waiting`, message: firstTitle ? `Starting with: ${firstTitle.slice(0, 110)}` : 'Open MORPHIOSE to catch up.' };
}
