import { App } from '@capacitor/app';
import { LocalNotifications } from '@capacitor/local-notifications';
import { getNotionConfig } from '../../../src/integrations/notion/credentials';
import { createNotionClient } from '../../../src/integrations/notion/client';
import { processNotionOutbox } from '../../../src/integrations/notion/outbox';
import type { OpportunityRefreshResult } from '../../../src/features/opportunities/service';
import { db } from '../../../src/infra/storage/db';
import { effectiveRemindAt, reminderMessage } from '../../../src/features/reminders';
import { computeWeeklyRecap } from '../../../src/features/recap';
import { onRuntimeMessage } from './chrome-shim';
import { isNative } from './native';
import { autoDownloadSaved } from './offline';

/**
 * The extension's service worker, re-hosted for Android.
 *
 * Chrome alarms become "catch up when the app opens or returns to the foreground",
 * which matches the extension's own onStartup catch-up. Notifications are
 * pre-scheduled with the OS (AlarmManager via LocalNotifications), so the daily
 * read-later reminder and the Monday recap still arrive while the app is closed.
 */

const DAY = 86_400_000;
/**
 * Automatic news sync: every N hours (user setting, default 1; 0 = manual only), on open/resume and on a
 * timer while the app is open. Paused on low battery. Each sync only checks sources that are due
 * (adaptive per-source schedules, see ingestion/service nextFetchDelay); pull-to-refresh checks all.
 */
export { getSyncHours, setSyncHours, SYNC_CHOICES } from '../../../src/features/sync-settings';
import { markSyncStarted, syncDue } from '../../../src/features/sync-settings';

/** Below 20% and not charging, automatic work waits (manual resync still runs). */
async function lowBattery(): Promise<boolean> {
  try {
    const battery = await (navigator as Navigator & { getBattery?: () => Promise<{ level: number; charging: boolean }> }).getBattery?.();
    return Boolean(battery && !battery.charging && battery.level < 0.2);
  } catch { return false; }
}
const REMINDER_ID = 101;
const RECAP_ID = 102;
const FOLLOW_UP_ID = 103;

type RefreshResult = { ok: boolean; skipped?: boolean; nextSyncAt?: number; added?: number };
let newsInFlight: Promise<RefreshResult> | undefined;
let jobsInFlight: Promise<OpportunityRefreshResult> | undefined;

const emit = (name: string) => window.dispatchEvent(new Event(name));

// Feed/job sync pulls in the XML parser and every source adapter (~200 KB). None of it is needed
// to paint the feed from the local library, so it loads on the first sync instead of at startup.
const ingestion = () => import('../../../src/features/ingestion/service');
const opportunities = () => import('../../../src/features/opportunities/service');
const feedText = () => import('../../../src/adapters/feed');

export function runNewsRefresh(force = false): Promise<RefreshResult> {
  if (newsInFlight) return newsInFlight;
  newsInFlight = (async () => {
    const settings = await db.settings.get('settings');
    const now = Date.now();
    if (!force) {
      const due = await syncDue('news', now, settings?.newsLastSyncAt);
      if (!due.due) return { ok: true, skipped: true, ...(due.nextAt ? { nextSyncAt: due.nextAt } : {}) };
      if (await lowBattery()) return { ok: true, skipped: true };
    }
    await markSyncStarted('news', now);
    await db.settings.put({ id: 'settings', topicMode: settings?.topicMode ?? 'source_only', refreshMinutes: settings?.refreshMinutes ?? 1440, retentionDays: settings?.retentionDays ?? 90, ...settings, newsLastSyncAt: now });
    const { ingestConfiguredSources } = await ingestion();
    const { results, added } = await ingestConfiguredSources({ force });
    const config = await getNotionConfig();
    if (config) await processNotionOutbox(createNotionClient(config.token, config.databaseId)).catch(() => undefined);
    // Manual resyncs show their own toast; automatic (hourly / on-open) syncs announce what arrived.
    if (!force && added > 0) window.dispatchEvent(new CustomEvent('morphiose-toast', { detail: { id: Date.now(), text: `${added} new signal${added === 1 ? '' : 's'} in your feed.`, tone: 'ok', action: { label: 'Show', run: () => { window.dispatchEvent(new CustomEvent('morphiose-navigate', { detail: 'feed' })); window.dispatchEvent(new CustomEvent('signal-filter', { detail: 'latest' })); window.dispatchEvent(new Event('morphiose-feed-top')); } } } }));
    return { ok: results.every((result) => result.status !== 'error'), added };
  })().finally(() => { newsInFlight = undefined; emit('signal-refresh-complete'); });
  return newsInFlight;
}

export async function countNewHighMatches(): Promise<number> {
  const settings = await db.opportunitySettings.get('opportunities');
  const [jobs, states] = await Promise.all([db.jobs.toArray(), db.jobStates.toArray()]);
  const status = new Map(states.map((state) => [state.jobId, state.status]));
  return jobs.filter((job) => job.matchScore >= 70 && job.eligibility !== 'restricted' && !job.flags?.length && job.fetchedAt > (settings?.lastVisitedAt ?? 0) && (status.get(job.id) ?? 'new') === 'new').length;
}

/** Manual refresh checks every job source; `scheduled` (automatic) runs only fetch sources that are due. */
export function runOpportunityRefresh(scheduled = false): Promise<OpportunityRefreshResult> {
  if (jobsInFlight) return jobsInFlight;
  jobsInFlight = (async () => {
    await markSyncStarted('jobs');
    const { refreshOpportunitySources } = await opportunities();
    const summary = await refreshOpportunitySources({ scheduled });
    if (scheduled && summary.total > 0) window.dispatchEvent(new CustomEvent('morphiose-toast', { detail: { id: Date.now(), text: `${summary.total} new opportunit${summary.total === 1 ? 'y' : 'ies'} found.`, tone: 'ok', action: { label: 'Show', run: () => window.dispatchEvent(new CustomEvent('morphiose-navigate', { detail: 'jobs' })) } } }));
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
  const { htmlToText } = await feedText();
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
    const { ingestSource } = await ingestion();
    for (let index = 0; index < failed.length; index += 4) {
      if (document.hidden) break; // left the app again: stop, resume next time
      const results = await Promise.all(failed.slice(index, index + 4).map((source) => ingestSource(source, topics, mode).catch(() => undefined)));
      recovered += results.filter((result) => result?.status === 'success').length;
      if (index % 20 === 0) emit('signal-refresh-complete');
    }
    const jobFailures = await db.jobSources.filter((source) => source.enabled && Boolean(source.lastError && NETWORK_FAILURE.test(source.lastError))).count();
    if (jobFailures && !document.hidden) await runOpportunityRefresh(true).catch(() => undefined);
    return recovered;
  })().finally(() => { retryInFlight = undefined; emit('signal-refresh-complete'); });
  return retryInFlight;
}

/** Jobs on the shared cadence (half the news rate, at least every 2 h); only due sources are fetched. */
async function runJobsIfDue(): Promise<void> {
  if (!(await syncDue('jobs')).due || await lowBattery()) return;
  if (!(await db.jobSources.filter((source) => source.enabled).count())) return;
  await runOpportunityRefresh(true).catch(() => undefined);
}

async function catchUp(): Promise<void> {
  const repaired = await repairBrokenArticles().catch(() => false);
  await runNewsRefresh(repaired).catch(() => undefined);
  await runJobsIfDue();
  await retryNetworkFailures().catch(() => undefined);
  await autoDownloadSaved().catch(() => undefined);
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
  await LocalNotifications.cancel({ notifications: [{ id: REMINDER_ID }, { id: RECAP_ID }, { id: FOLLOW_UP_ID }] }).catch(() => undefined);
  if (!(await nudgesEnabled())) return;
  let permission = await LocalNotifications.checkPermissions();
  if (permission.display !== 'granted') {
    // Ask once, in context: the first time something is saved that a reminder could bring back.
    const { notificationPrompted } = await chrome.storage.local.get('notificationPrompted');
    const hasSaved = (await db.articleStates.filter((state) => state.saved).count()) > 0 || (await db.jobStates.filter((state) => Boolean(state.followUpAt)).count()) > 0;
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
  // Job follow-ups: the next one still ahead (overdue ones are listed in Jobs › Pipeline — scheduling
  // them would re-fire a minute after every app open). Several due the same day share one notification.
  const followUps = (await db.jobStates.toArray()).filter((state) => state.followUpAt && state.followUpAt > now && ['saved', 'applied', 'interview', 'offer'].includes(state.status));
  if (followUps.length) {
    const at = Math.min(...followUps.map((state) => state.followUpAt!));
    const sameDay = followUps.filter((state) => state.followUpAt! - at < 12 * 3_600_000).sort((a, b) => a.followUpAt! - b.followUpAt!);
    const job = await db.jobs.get(sameDay[0]!.jobId);
    notifications.push({ id: FOLLOW_UP_ID, title: sameDay.length > 1 ? `${sameDay.length} follow-ups due` : 'Time to follow up', body: job ? `${job.company} — ${job.title}${sameDay.length > 1 ? ` and ${sameDay.length - 1} more` : ''}` : 'An application is waiting on your follow-up.', schedule: { at: new Date(at), allowWhileIdle: true }, extra: { route: 'jobs:pipeline' }, smallIcon: 'ic_stat_morphiose', iconColor: '#00E676' });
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
  // Auto-update while the app is on screen (checked every minute so a sleep/resume never skips one).
  setInterval(() => {
    if (document.hidden) return;
    void runNewsRefresh().then((result) => { if (!result.skipped) void autoDownloadSaved().catch(() => undefined); }).catch(() => undefined).then(runJobsIfDue);
  }, 60_000);
  // Back online (Wi-Fi switch, leaving airplane mode): retry what failed for lack of network, then anything due.
  window.addEventListener('online', () => { void retryNetworkFailures().catch(() => undefined).then(() => runNewsRefresh()).catch(() => undefined).then(runJobsIfDue); });
  if (!isNative()) return;
  void App.addListener('appStateChange', ({ isActive }) => { if (isActive) void catchUp(); });
  void LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
    const route = (action.notification.extra as { route?: string } | undefined)?.route;
    window.dispatchEvent(new CustomEvent('morphiose-navigate', { detail: route === 'later' ? 'insights' : route ?? 'feed' }));
  });
}
