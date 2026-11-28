import { App } from '@capacitor/app';
import { LocalNotifications } from '@capacitor/local-notifications';
import { ingestConfiguredSources, ingestSource } from '../../../src/features/ingestion/service';
import { getNotionConfig } from '../../../src/integrations/notion/credentials';
import { createNotionClient } from '../../../src/integrations/notion/client';
import { processNotionOutbox } from '../../../src/integrations/notion/outbox';
import { refreshOpportunitySources, type OpportunityRefreshResult } from '../../../src/features/opportunities/service';
import { db } from '../../../src/infra/storage/db';
import { htmlToText } from '../../../src/adapters/feed';
import { effectiveRemindAt, reminderMessage } from '../../../src/features/reminders';
import { computeWeeklyRecap } from '../../../src/features/recap';
import { onRuntimeMessage } from './chrome-shim';
import { isNative } from './native';

/**
 * The extension's service worker, re-hosted for Android.
 *
 * Chrome alarms become "catch up when the app opens or returns to the foreground",
 * which matches the extension's own onStartup catch-up. Notifications are
 * pre-scheduled with the OS (AlarmManager via LocalNotifications), so the daily
 * read-later reminder and the Monday recap still arrive while the app is closed.
 */

const DAY = 86_400_000;
const NEWS_REFRESH_MS = DAY;
const REMINDER_ID = 101;
const RECAP_ID = 102;

type RefreshResult = { ok: boolean; skipped?: boolean; nextSyncAt?: number };
let newsInFlight: Promise<RefreshResult> | undefined;
let jobsInFlight: Promise<OpportunityRefreshResult> | undefined;

const emit = (name: string) => window.dispatchEvent(new Event(name));

export function runNewsRefresh(force = false): Promise<RefreshResult> {
  if (newsInFlight) return newsInFlight;
  newsInFlight = (async () => {
    const settings = await db.settings.get('settings');
    const stored = await chrome.storage.local.get('newsLastSyncAt');
    const lastSyncAt = typeof stored.newsLastSyncAt === 'number' ? stored.newsLastSyncAt : settings?.newsLastSyncAt;
    const now = Date.now();
    if (!force && lastSyncAt && now - lastSyncAt < NEWS_REFRESH_MS) return { ok: true, skipped: true, nextSyncAt: lastSyncAt + NEWS_REFRESH_MS };
    await chrome.storage.local.set({ newsLastSyncAt: now });
    await db.settings.put({ id: 'settings', topicMode: settings?.topicMode ?? 'source_only', refreshMinutes: settings?.refreshMinutes ?? 1440, retentionDays: settings?.retentionDays ?? 90, ...settings, newsLastSyncAt: now });
    const { results } = await ingestConfiguredSources();
    const config = await getNotionConfig();
    if (config) await processNotionOutbox(createNotionClient(config.token, config.databaseId)).catch(() => undefined);
    return { ok: results.every((result) => result.status !== 'error') };
  })().finally(() => { newsInFlight = undefined; emit('signal-refresh-complete'); });
  return newsInFlight;
}

export async function countNewHighMatches(): Promise<number> {
  const settings = await db.opportunitySettings.get('opportunities');
  const [jobs, states] = await Promise.all([db.jobs.toArray(), db.jobStates.toArray()]);
  const status = new Map(states.map((state) => [state.jobId, state.status]));
  return jobs.filter((job) => job.matchScore >= 70 && job.eligibility !== 'restricted' && !job.flags?.length && job.fetchedAt > (settings?.lastVisitedAt ?? 0) && (status.get(job.id) ?? 'new') === 'new').length;
}

export function runOpportunityRefresh(): Promise<OpportunityRefreshResult> {
  if (jobsInFlight) return jobsInFlight;
  jobsInFlight = (async () => {
    const summary = await refreshOpportunitySources();
    const fresh = await countNewHighMatches();
    await chrome.action.setBadgeText({ text: fresh > 0 ? String(Math.min(fresh, 99)) : '' });
    return summary;
  })().finally(() => { jobsInFlight = undefined; emit('morphiose-jobs-refreshed'); });
  return jobsInFlight;
}

/** One-off repair: articles stored before the CDATA parser fix may carry "[object Object]" text. */
async function repairBrokenArticles(): Promise<boolean> {
  const broken = await db.articles.filter((article) => article.title.includes('[object Object]') || Boolean(article.excerpt?.includes('[object Object]'))).primaryKeys();
  if (broken.length) await db.articles.bulkDelete(broken);
  // Articles stored before HTML-to-text cleanup: tidy their title/excerpt in place.
  const messy = await db.articles.filter((article) => /<[a-z/!]|&(#\d+|#x[0-9a-f]+|[a-z]+);/i.test(`${article.title} ${article.excerpt ?? ''}`)).toArray();
  if (messy.length) await db.articles.bulkPut(messy.map((article) => { const excerpt = article.excerpt ? htmlToText(article.excerpt) : ''; return { ...article, title: htmlToText(article.title), ...(excerpt ? { excerpt: excerpt.length > 420 ? `${excerpt.slice(0, 417)}…` : excerpt } : { excerpt: undefined }) }; }));
  return broken.length > 0;
}

/**
 * Android cuts network for apps that aren't on screen (and always under Battery Saver), so a sync
 * interrupted by leaving the app records "Unable to resolve host" / timeouts for sources that are fine.
 * Those — and only those — are retried as soon as the app is visible again.
 */
const NETWORK_FAILURE = /unable to resolve host|no address associated|timed out|failed to connect|network|connection (reset|refused|abort)|software caused|failed to fetch|socket/i;
let retryInFlight: Promise<number> | undefined;
export function retryNetworkFailures(): Promise<number> {
  if (retryInFlight || newsInFlight) return retryInFlight ?? Promise.resolve(0);
  retryInFlight = (async () => {
    const failed = await db.sources.filter((source) => source.enabled && Boolean(source.lastError && NETWORK_FAILURE.test(source.lastError))).toArray();
    if (!failed.length) return 0;
    const settings = await db.settings.get('settings');
    const topics = await db.topics.filter((topic) => topic.enabled).toArray();
    const mode = settings?.topicMode ?? (topics.length > 0 ? 'strict' : 'source_only');
    let recovered = 0;
    for (let index = 0; index < failed.length; index += 4) {
      if (document.hidden) break; // left the app again: stop, resume next time
      const results = await Promise.all(failed.slice(index, index + 4).map((source) => ingestSource(source, topics, mode).catch(() => undefined)));
      recovered += results.filter((result) => result?.status === 'success').length;
      if (index % 20 === 0) emit('signal-refresh-complete');
    }
    const jobFailures = await db.jobSources.filter((source) => source.enabled && Boolean(source.lastError && NETWORK_FAILURE.test(source.lastError))).count();
    if (jobFailures && !document.hidden) await runOpportunityRefresh().catch(() => undefined);
    return recovered;
  })().finally(() => { retryInFlight = undefined; emit('signal-refresh-complete'); });
  return retryInFlight;
}

async function catchUp(): Promise<void> {
  const repaired = await repairBrokenArticles().catch(() => false);
  await runNewsRefresh(repaired).catch(() => undefined);
  const enabled = await db.jobSources.filter((source) => source.enabled).toArray();
  if (enabled.some((source) => !source.lastFetchedAt || Date.now() - source.lastFetchedAt > 23 * 60 * 60 * 1000)) await runOpportunityRefresh().catch(() => undefined);
  await retryNetworkFailures().catch(() => undefined);
  await scheduleNudges().catch(() => undefined);
}

/* ── Notifications ── */

export async function nudgesEnabled(): Promise<boolean> {
  const prefs = await chrome.storage.local.get('nudgesEnabled');
  return prefs.nudgesEnabled !== false;
}

export async function setNudgesEnabled(enabled: boolean): Promise<boolean> {
  await chrome.storage.local.set({ nudgesEnabled: enabled });
  if (enabled && isNative()) {
    const permission = await LocalNotifications.checkPermissions();
    if (permission.display !== 'granted') {
      const requested = await LocalNotifications.requestPermissions();
      if (requested.display !== 'granted') return false;
    }
  }
  await scheduleNudges();
  return enabled;
}

function nextMondayNine(now: number): number {
  const date = new Date(now);
  date.setHours(9, 0, 0, 0);
  const daysAhead = (8 - date.getDay()) % 7;
  date.setDate(date.getDate() + daysAhead);
  if (date.getTime() <= now) date.setDate(date.getDate() + 7);
  return date.getTime();
}

/**
 * Re-plans the two OS notifications from the current library:
 *  - one read-later reminder, at most once a day, when the oldest saved-unread item comes due;
 *  - the weekly recap on Monday at 09:00, skipped when there was no activity.
 */
export async function scheduleNudges(now = Date.now()): Promise<void> {
  if (!isNative()) return;
  await LocalNotifications.cancel({ notifications: [{ id: REMINDER_ID }, { id: RECAP_ID }] }).catch(() => undefined);
  if (!(await nudgesEnabled())) return;
  let permission = await LocalNotifications.checkPermissions();
  if (permission.display !== 'granted') {
    // Ask once, in context: the first time something is saved that a reminder could bring back.
    const { notificationPrompted } = await chrome.storage.local.get('notificationPrompted');
    const hasSaved = (await db.articleStates.filter((state) => state.saved).count()) > 0;
    if (permission.display.startsWith('prompt') && !notificationPrompted && hasSaved) {
      await chrome.storage.local.set({ notificationPrompted: true });
      permission = await LocalNotifications.requestPermissions();
    }
    if (permission.display !== 'granted') return;
  }

  const prefs = await chrome.storage.local.get(['lastReminderAt', 'reminderPlannedAt']);
  // A planned reminder whose time has passed is assumed delivered.
  let lastReminderAt = typeof prefs.lastReminderAt === 'number' ? prefs.lastReminderAt : 0;
  if (typeof prefs.reminderPlannedAt === 'number' && prefs.reminderPlannedAt <= now) { lastReminderAt = Math.max(lastReminderAt, prefs.reminderPlannedAt); await chrome.storage.local.set({ lastReminderAt }); }

  const notifications: Parameters<typeof LocalNotifications.schedule>[0]['notifications'] = [];
  const waiting = (await db.articleStates.toArray()).filter((state) => state.saved && state.state !== 'read' && state.state !== 'hidden');
  if (waiting.length) {
    const firstDue = Math.min(...waiting.map(effectiveRemindAt));
    const at = Math.max(firstDue, lastReminderAt + DAY, now + 60_000);
    const dueThen = waiting.filter((state) => effectiveRemindAt(state) <= at).sort((a, b) => effectiveRemindAt(a) - effectiveRemindAt(b));
    const first = dueThen[0] ? await db.articles.get(dueThen[0].articleId) : undefined;
    const { title, message } = reminderMessage(Math.max(1, dueThen.length), first?.title);
    notifications.push({ id: REMINDER_ID, title, body: message, schedule: { at: new Date(at), allowWhileIdle: true }, extra: { route: 'later' }, smallIcon: 'ic_stat_morphiose', iconColor: '#00E676' });
    await chrome.storage.local.set({ reminderPlannedAt: at });
  }
  const recap = await computeWeeklyRecap(now);
  if (recap.totals.opened + recap.totals.read + recap.totals.saved > 0) {
    notifications.push({ id: RECAP_ID, title: 'Your week in MORPHIOSE', body: recap.headline, schedule: { at: new Date(nextMondayNine(now)), allowWhileIdle: true }, extra: { route: 'insights' }, smallIcon: 'ic_stat_morphiose', iconColor: '#00E676' });
  }
  if (notifications.length) await LocalNotifications.schedule({ notifications });
}

/* ── Wiring ── */

export function startBackground(): void {
  onRuntimeMessage((message) => {
    if (message.type === 'refresh') return runNewsRefresh(true).catch(() => ({ ok: false }));
    if (message.type === 'refresh-opportunities') return runOpportunityRefresh().then((summary) => ({ ok: true, summary })).catch((error: unknown) => ({ ok: false, error: error instanceof Error ? error.message : 'Opportunity refresh failed.' }));
    if (message.type === 'sync-notion') return getNotionConfig().then((config) => config ? processNotionOutbox(createNotionClient(config.token, config.databaseId)) : undefined).then(() => ({ ok: true })).catch(() => ({ ok: false }));
    return undefined;
  });

  // Saving, reading or snoozing changes what the next reminder should say.
  let replan: ReturnType<typeof setTimeout> | undefined;
  const queueReplan = () => { clearTimeout(replan); replan = setTimeout(() => void scheduleNudges().catch(() => undefined), 1500); };
  ['signal-state-changed', 'signal-reminders-changed', 'signal-taste-changed'].forEach((name) => window.addEventListener(name, queueReplan));

  void countNewHighMatches().then((count) => chrome.action.setBadgeText({ text: count > 0 ? String(Math.min(count, 99)) : '' })).catch(() => undefined);
  // Let the first screen paint from the local library before any network work.
  setTimeout(() => void catchUp(), 2500);
  if (!isNative()) return;
  void App.addListener('appStateChange', ({ isActive }) => { if (isActive) void catchUp(); });
  void LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
    const route = (action.notification.extra as { route?: string } | undefined)?.route;
    window.dispatchEvent(new CustomEvent('morphiose-navigate', { detail: route === 'later' ? 'insights' : route ?? 'feed' }));
  });
}
