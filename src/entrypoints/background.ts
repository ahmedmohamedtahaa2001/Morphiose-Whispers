import { ingestConfiguredSources } from '../features/ingestion/service';
import { getNotionConfig } from '../integrations/notion/credentials';
import { createNotionClient } from '../integrations/notion/client';
import { processNotionOutbox } from '../integrations/notion/outbox';
import { refreshOpportunitySources } from '../features/opportunities/service';
import { db } from '../infra/storage/db';
import { capturePage, type CaptureInput } from '../features/capture';
import { omniboxSuggestions, omniboxTarget } from '../features/omnibox';
import { dueReminders, reminderMessage } from '../features/reminders';
import { computeWeeklyRecap } from '../features/recap';
import { capturePageSnapshot, openReaderWindow } from '../infra/browser/reader-window';
import { markSyncStarted, SYNC_KEY, SYNC_TICK_MINUTES, syncDue } from '../features/sync-settings';
import { dueFollowUps } from '../features/opportunities/pipeline';

export default defineBackground(() => {
  type NewsResult = { ok: boolean; skipped?: boolean; nextSyncAt?: number; added?: number };
  /** Tell every open extension page (new tab, side panel, settings) that the library changed. */
  const broadcast = (scope: 'news' | 'jobs', detail: { auto: boolean; added?: number }) => { void chrome.runtime.sendMessage({ type: 'morphiose-sync-complete', scope, ...detail }).catch(() => undefined); };
  let newsRefreshInFlight: Promise<NewsResult> | undefined;
  const runRefresh = (force = false): Promise<NewsResult> => {
    if (newsRefreshInFlight) return newsRefreshInFlight;
    newsRefreshInFlight = (async (): Promise<NewsResult> => {
      const settings = await db.settings.get('settings');
      const now = Date.now();
      // Same Auto-sync setting as the Android app (default hourly; each sync only checks sources that are due).
      const due = await syncDue('news', now, settings?.newsLastSyncAt);
      if (!force && !due.due) return { ok: true, skipped: true, ...(due.nextAt ? { nextSyncAt: due.nextAt } : {}) };
      // Write the attempt marker before work begins so a suspended/restarted
      // MV3 worker cannot repeat the same feed scan on its next wake-up.
      await markSyncStarted('news', now);
      await db.settings.put({ id: 'settings', topicMode: settings?.topicMode ?? 'source_only', refreshMinutes: settings?.refreshMinutes ?? 1440, retentionDays: settings?.retentionDays ?? 90, ...settings, newsLastSyncAt: now });
      const { results, added } = await ingestConfiguredSources({ force });
      broadcast('news', { auto: !force, added });
      const config = await getNotionConfig();
      if (config) await processNotionOutbox(createNotionClient(config.token, config.databaseId)).catch(() => undefined);
      return { ok: results.every((result) => result.status !== 'error'), added };
    })().finally(() => { newsRefreshInFlight = undefined; });
    return newsRefreshInFlight;
  };
  // Single-flight: the tick, the catch-up check and a manual Refresh can overlap. Two concurrent
  // runs each see the other's inserts as duplicates (so the user is told "0 new") and can double-insert.
  let opportunityRefreshInFlight: ReturnType<typeof runOpportunityRefreshOnce> | undefined;
  const runOpportunityRefresh = (scheduled = false) => {
    opportunityRefreshInFlight ??= runOpportunityRefreshOnce(scheduled).finally(() => { opportunityRefreshInFlight = undefined; });
    return opportunityRefreshInFlight;
  };
  async function runOpportunityRefreshOnce(scheduled: boolean) {
    await markSyncStarted('jobs');
    const summary = await refreshOpportunitySources({ scheduled });
    const settings = await db.opportunitySettings.get('opportunities');
    const jobs = await db.jobs.toArray();
    const states = await db.jobStates.toArray();
    const stateMap = new Map(states.map((state) => [state.jobId, state.status]));
    const newHighMatch = jobs.filter((job) => job.matchScore >= 70 && job.eligibility !== 'restricted' && !job.flags?.length && job.fetchedAt > (settings?.lastVisitedAt ?? 0) && (stateMap.get(job.id) ?? 'new') === 'new').length;
    await chrome.action.setBadgeBackgroundColor({ color: '#00E676' });
    await chrome.action.setBadgeText({ text: newHighMatch > 0 ? String(Math.min(newHighMatch, 99)) : '' });
    broadcast('jobs', { auto: scheduled, added: summary.total });
    return summary;
  }
  /**
   * The whole automatic schedule: a cheap tick every few minutes asks "is news due? are jobs due?" and
   * only then touches the network. Unlike one long-period alarm, a sleeping laptop, a suspended worker or
   * a browser restart can't push the next sync back by a full period.
   */
  let tickInFlight: Promise<void> | undefined;
  const syncIfDue = () => {
    tickInFlight ??= (async () => {
      await runRefresh(false).catch(() => undefined);
      const jobsDue = await syncDue('jobs');
      const hasJobSources = await db.jobSources.filter((source) => source.enabled).count();
      if (jobsDue.due && hasJobSources) await runOpportunityRefresh(true).catch(() => undefined);
    })().finally(() => { tickInFlight = undefined; });
    return tickInFlight;
  };
  const TICK = 'morphiose-sync-tick';
  const ensureTick = async () => {
    // Retire the old fixed-period alarms from earlier versions.
    await Promise.all(['signal-refresh', 'signal-refresh-daily', 'morphiose-opportunities-daily'].map((name) => chrome.alarms.clear(name)));
    const existing = await chrome.alarms.get(TICK);
    if (!existing || existing.periodInMinutes !== SYNC_TICK_MINUTES) await chrome.alarms.create(TICK, { delayInMinutes: 1, periodInMinutes: SYNC_TICK_MINUTES });
  };
  // A changed Auto-sync setting applies right away (e.g. switching from "Off" to "Every 30 minutes").
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && SYNC_KEY in changes) void syncIfDue(); });
  // Install: first sync now. Browser start: catch up shortly after launch, if anything is due.
  chrome.runtime.onInstalled.addListener((details) => { void ensureTick(); if (details.reason === 'install') void runRefresh(true); else void syncIfDue(); });
  chrome.runtime.onStartup.addListener(() => { void ensureTick(); void chrome.alarms.create('morphiose-sync-catchup', { delayInMinutes: 0.5 }); });
  chrome.alarms.onAlarm.addListener((alarm) => { if (alarm.name === TICK || alarm.name === 'morphiose-sync-catchup') void syncIfDue(); });
  void ensureTick();
  chrome.runtime.onMessage.addListener((message: { type?: string }, _sender, sendResponse) => {
    if (message.type === 'refresh') { void runRefresh(true).then(sendResponse).catch(() => sendResponse({ ok: false })); return true; }
    // Pages ask on open and whenever they become visible again; answered at once, the sync (if due) runs on.
    if (message.type === 'sync-if-due') { void syncIfDue(); sendResponse({ ok: true }); return false; }
    if (message.type === 'refresh-opportunities') { void runOpportunityRefresh(false).then((summary) => sendResponse({ ok: true, summary })).catch((error) => sendResponse({ ok: false, error: error instanceof Error ? error.message : 'Opportunity refresh failed.' })); return true; }
    if (message.type === 'sync-notion') { void getNotionConfig().then((config) => config ? processNotionOutbox(createNotionClient(config.token, config.databaseId)) : undefined).then(() => sendResponse({ ok: true })).catch(() => sendResponse({ ok: false })); return true; }
    return false;
  });
  // ── Capture anywhere: context menus, shortcut, and a badge confirmation ──
  const flashBadge = async (ok: boolean) => {
    const previous = await chrome.action.getBadgeText({});
    await chrome.action.setBadgeBackgroundColor({ color: ok ? '#00E676' : '#FF5252' });
    await chrome.action.setBadgeText({ text: ok ? '✓' : '!' });
    setTimeout(() => { void chrome.action.setBadgeBackgroundColor({ color: '#00E676' }); void chrome.action.setBadgeText({ text: previous }); }, 1800);
  };
  const capture = async (input: CaptureInput) => {
    try { const result = await capturePage(input); await flashBadge(result.ok); return result; }
    catch { await flashBadge(false); return { ok: false as const, message: 'Capture failed.' }; }
  };
  /** Reader / Notion clip for a tab: use its rendered DOM when `scripting` was granted, else fetch the URL. */
  const openFromTab = async (tab: chrome.tabs.Tab, clip: boolean) => {
    let capture: string | undefined;
    try { if (tab.id !== undefined && await chrome.permissions.contains({ permissions: ['scripting'] })) capture = await capturePageSnapshot(tab.id); } catch { /* restricted page */ }
    await openReaderWindow(capture ? { capture, clip } : { url: tab.url!, title: tab.title, clip });
  };
  const createContextMenus = () => {
    if (!chrome.contextMenus) return;
    chrome.contextMenus.removeAll(() => {
      chrome.contextMenus.create({ id: 'morphiose-save-page', title: 'Save page to MORPHIOSE', contexts: ['page'], documentUrlPatterns: ['http://*/*', 'https://*/*'] });
      chrome.contextMenus.create({ id: 'morphiose-save-link', title: 'Save link to MORPHIOSE', contexts: ['link'], targetUrlPatterns: ['http://*/*', 'https://*/*'] });
      chrome.contextMenus.create({ id: 'morphiose-save-selection', title: 'Save highlight to MORPHIOSE', contexts: ['selection'], documentUrlPatterns: ['http://*/*', 'https://*/*'] });
      chrome.contextMenus.create({ id: 'morphiose-search-selection', title: 'Search "%s" in MORPHIOSE', contexts: ['selection'] });
      chrome.contextMenus.create({ id: 'morphiose-read-page', title: 'Open in MORPHIOSE reader', contexts: ['page', 'selection'], documentUrlPatterns: ['http://*/*', 'https://*/*'] });
      chrome.contextMenus.create({ id: 'morphiose-read-link', title: 'Open link in MORPHIOSE reader', contexts: ['link'], targetUrlPatterns: ['http://*/*', 'https://*/*'] });
      chrome.contextMenus.create({ id: 'morphiose-clip-page', title: 'Clip page to Notion', contexts: ['page', 'selection'], documentUrlPatterns: ['http://*/*', 'https://*/*'] });
    });
  };
  chrome.runtime.onInstalled.addListener(createContextMenus);
  chrome.contextMenus?.onClicked.addListener((info, tab) => {
    if (info.menuItemId === 'morphiose-save-page' && tab?.url) void capture({ url: tab.url, title: tab.title, via: 'context-page' });
    if (info.menuItemId === 'morphiose-save-link' && info.linkUrl) void capture({ url: info.linkUrl, title: info.selectionText, via: 'context-link' });
    if (info.menuItemId === 'morphiose-save-selection' && tab?.url) void capture({ url: tab.url, title: tab.title, highlight: info.selectionText, via: 'context-selection' });
    if ((info.menuItemId === 'morphiose-read-page' || info.menuItemId === 'morphiose-clip-page') && tab?.url) void openFromTab(tab, info.menuItemId === 'morphiose-clip-page');
    if (info.menuItemId === 'morphiose-read-link' && info.linkUrl) void openReaderWindow({ url: info.linkUrl });
    if (info.menuItemId === 'morphiose-search-selection' && info.selectionText) void chrome.tabs.create({ url: omniboxTarget(info.selectionText, chrome.runtime.getURL('/newtab.html')) });
  });
  // ── Address bar: type "mo" + space to search the local library ──
  chrome.omnibox?.setDefaultSuggestion({ description: 'Search your MORPHIOSE library for <match>%s</match>' });
  chrome.omnibox?.onInputChanged.addListener((text, suggest) => { void omniboxSuggestions(text).then(suggest).catch(() => suggest([])); });
  chrome.omnibox?.onInputEntered.addListener((text, disposition) => {
    const url = omniboxTarget(text, chrome.runtime.getURL('/newtab.html'));
    if (disposition === 'currentTab') void chrome.tabs.update({ url }); else void chrome.tabs.create({ url, active: disposition === 'newForegroundTab' });
  });
  // ── Read-later reminders (≤1/day) and the weekly recap (≤1/week) ──
  const DAY_MS = 24 * 60 * 60 * 1000;
  const notify = (id: string, title: string, message: string) => chrome.notifications?.create(id, { type: 'basic', iconUrl: chrome.runtime.getURL('/icon/128.png'), title, message, priority: 0 });
  const runNudges = async (now = Date.now()) => {
    const prefs = await chrome.storage.local.get(['nudgesEnabled', 'lastReminderAt', 'lastRecapAt']);
    if (prefs.nudgesEnabled === false) return;
    const due = await dueReminders(now, 50);
    if (due.length && (typeof prefs.lastReminderAt !== 'number' || now - prefs.lastReminderAt >= DAY_MS)) {
      const { title, message } = reminderMessage(due.length, due[0]?.article.title);
      notify('morphiose-reminders', title, message);
      await chrome.storage.local.set({ lastReminderAt: now });
    }
    const isRecapDay = new Date(now).getDay() === 1 && new Date(now).getHours() >= 9;
    if (isRecapDay && (typeof prefs.lastRecapAt !== 'number' || now - prefs.lastRecapAt >= 6 * DAY_MS)) {
      const recap = await computeWeeklyRecap(now);
      if (recap.totals.opened + recap.totals.read + recap.totals.saved > 0) notify('morphiose-recap', 'Your week in MORPHIOSE', recap.headline);
      await chrome.storage.local.set({ lastRecapAt: now });
    }
    // Job follow-ups that came due (each due date announced once).
    const { followUpsAnnounced } = await chrome.storage.local.get('followUpsAnnounced');
    const announced = (followUpsAnnounced ?? {}) as Record<string, number>;
    const dueJobs = dueFollowUps(await db.jobStates.toArray(), announced, now);
    if (dueJobs.length) {
      const job = await db.jobs.get(dueJobs[0]!.jobId);
      notify('morphiose-followups', dueJobs.length > 1 ? `${dueJobs.length} follow-ups due` : 'Time to follow up', job ? `${job.company} — ${job.title}${dueJobs.length > 1 ? ` and ${dueJobs.length - 1} more` : ''}` : 'An application is waiting on your follow-up.');
      dueJobs.forEach((state) => { announced[state.jobId] = state.followUpAt!; });
      await chrome.storage.local.set({ followUpsAnnounced: announced });
    }
  };
  const scheduleNudges = async () => { if (!(await chrome.alarms.get('morphiose-nudges'))) await chrome.alarms.create('morphiose-nudges', { delayInMinutes: 5, periodInMinutes: 180 }); };
  chrome.runtime.onInstalled.addListener(() => { void scheduleNudges(); });
  chrome.runtime.onStartup.addListener(() => { void scheduleNudges(); });
  chrome.alarms.onAlarm.addListener((alarm) => { if (alarm.name === 'morphiose-nudges') void runNudges().catch(() => undefined); });
  chrome.notifications?.onClicked.addListener((id) => {
    if (id === 'morphiose-reminders') void chrome.tabs.create({ url: chrome.runtime.getURL('/newtab.html?filter=saved') });
    if (id === 'morphiose-recap') void chrome.tabs.create({ url: chrome.runtime.getURL('/newtab.html') });
    if (id === 'morphiose-followups') void chrome.tabs.create({ url: chrome.runtime.getURL('/newtab.html?workspace=opportunities') });
    chrome.notifications.clear(id);
  });
  chrome.commands.onCommand.addListener((command: string) => {
    if (command === 'open-signal') chrome.tabs.create({ url: chrome.runtime.getURL('/newtab.html') });
    if (command === 'save-page') void chrome.tabs.query({ active: true, currentWindow: true }).then(async ([tab]) => { if (tab?.url) await capture({ url: tab.url, title: tab.title, via: 'shortcut' }); else await flashBadge(false); });
  });
});
