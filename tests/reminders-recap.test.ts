import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/infra/storage/db';
import { updateArticleState, upsertArticle } from '../src/infra/storage/repositories';
import { completeReminder, dueReminders, effectiveRemindAt, reminderMessage, snoozeReminder } from '../src/features/reminders';
import { computeWeeklyRecap, localDateKey, recapHeadline, recordDailyActivity } from '../src/features/recap';
import { recordBehaviorSignal } from '../src/features/ranking/adaptive';
import type { Article } from '../src/infra/storage/types';

const DAY = 86_400_000;
const art = (id: string, title: string, tags: string[] = []): Article => ({ id, canonicalUrl: `https://ex.com/${id}`, title, tags, fetchedAt: 1, sourceIds: ['s'], matchedTopicIds: [], matchedReasons: [], score: 10 });

describe('read-later reminders', () => {
  beforeEach(async () => { await db.delete(); await db.open(); });

  it('schedules on save, surfaces after 3 days, snoozes, and clears on read or unsave', async () => {
    await upsertArticle(art('a', 'Long read on Shopify'));
    await upsertArticle(art('b', 'Unsaved later'));
    await updateArticleState('a', { saved: true });
    await updateArticleState('b', { saved: true });
    await updateArticleState('b', { saved: false });
    expect((await db.articleStates.get('b'))?.remindAt).toBeUndefined();
    const now = Date.now();
    expect(await dueReminders(now)).toHaveLength(0);
    expect((await dueReminders(now + 3 * DAY + 1000)).map((d) => d.article.id)).toEqual(['a']);
    await snoozeReminder('a', 3, now + 3 * DAY + 1000);
    expect(await dueReminders(now + 4 * DAY)).toHaveLength(0);
    expect(await dueReminders(now + 7 * DAY)).toHaveLength(1);
    await completeReminder('a');
    expect(await dueReminders(now + 30 * DAY)).toHaveLength(0);
  });

  it('re-saving an already saved article does not postpone its reminder', async () => {
    await upsertArticle(art('a', 'x'));
    await updateArticleState('a', { saved: true });
    const first = (await db.articleStates.get('a'))?.remindAt;
    await updateArticleState('a', { saved: true, note: 'more' });
    expect((await db.articleStates.get('a'))?.remindAt).toBe(first);
  });

  it('falls back to lastUpdatedAt for saves made before reminders existed', () => {
    expect(effectiveRemindAt({ lastUpdatedAt: 1000 })).toBe(1000 + 3 * DAY);
    expect(reminderMessage(1, 'T').message).toBe('T');
    expect(reminderMessage(4, 'T').title).toBe('4 saved reads are waiting');
  });
});

describe('weekly recap', () => {
  beforeEach(async () => { await db.delete(); await db.open(); });

  it('counts daily activity, streaks and week-over-week change', async () => {
    const now = Date.now();
    for (const offset of [0, 1, 2]) await recordDailyActivity('read', now - offset * DAY);
    await recordDailyActivity('opened', now);
    await recordDailyActivity('read', now - 9 * DAY);
    const recap = await computeWeeklyRecap(now);
    expect(recap.days).toHaveLength(7);
    expect(recap.days[6]).toMatchObject({ date: localDateKey(now), total: 2 });
    expect(recap.totals).toEqual({ opened: 1, read: 3, saved: 0 });
    expect(recap.previousTotals.read).toBe(1);
    expect(recap.streak).toBe(3);
  });

  it('derives top interests from what you engaged with and records activity via signals', async () => {
    await upsertArticle(art('a', 'Shopify checkout update', ['Shopify']));
    await upsertArticle(art('b', 'Shopify markets', ['Shopify']));
    await recordBehaviorSignal('a', 'read');
    await recordBehaviorSignal('b', 'opened');
    const recap = await computeWeeklyRecap();
    expect(recap.topInterests[0]).toEqual({ label: 'Shopify', count: 2 });
    expect(recap.totals).toMatchObject({ read: 1, opened: 1 });
    expect(recap.headline).toBe('You read 1 article, mostly about Shopify.');
  });

  it('writes honest headlines', () => {
    expect(recapHeadline(0, 5)).toMatch(/quiet week/);
    expect(recapHeadline(5, 2, 'AI')).toBe('You read 5 articles (↑3 vs last week), mostly about AI.');
  });
});
