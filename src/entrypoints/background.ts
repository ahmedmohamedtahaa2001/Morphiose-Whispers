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
import { getSyncHours, SYNC_KEY } from '../features/sync-settings';
import { dueFollowUps } from '../features/opportunities/pipeline';

export default defineBackground(() => {
  let newsRefreshInFlight: Promise<{ ok: boolean; skipped?: boolean; nextSyncAt?: number }> | undefined;
  const runRefresh = (force = false): Promise<{ ok: boolean; skipped?: boolean; nextSyncAt?: number }> => {
    if (newsRefreshInFlight) return newsRefreshInFlight;
    newsRefreshInFlight = (async () => {
      const settings = await db.settings.get('settings');
      const stored = await chrome.storage.local.get('newsLastSyncAt');
      const lastSyncAt = typeof stored.newsLastSyncAt === 'number' ? stored.newsLastSyncAt : settings?.newsLastSyncAt;
      const now = Date.now();
      // Same Auto-sync setting as the Android app (default hourly; each sync only checks sources that are due).
      const hours = await getSyncHours();
      if (!force && hours === 0) return { ok: true, skipped: true };
      const every = Math.max(1, hours) * 60 * 60 * 1000;
      if (!force && lastSyncAt && now - lastSyncAt < every - 60_000) return { ok: true, skipped: true, nextSyncAt: lastSyncAt + every };
      // Write the attempt marker before work begins so a suspended/restarted
      // MV3 worker cannot repeat the same feed scan on its next wake-up.
      await chrome.storage.local.set({ newsLastSyncAt: now });
      await db.settings.put({ id: 'settings', topicMode: settings?.topicMode ?? 'source_only', refreshMinutes: settings?.refreshMinutes ?? 1440, retentionDays: settings?.retentionDays ?? 90, ...settings, newsLastSyncAt: now });
      try {
        await ingestConfiguredSources({ force });
        const config = await getNotionConfig();
        if (config) await processNotionOutbox(createNotionClient(config.token, config.databaseId));
        return { ok: true };
      } catch (error) { throw error; }
    })().finally(() => { newsRefreshInFlight = undefined; });
    return newsRefreshInFlight;
  };
  const scheduleNewsRefresh = async (reset = false) => {
    const hours = await getSyncHours();
    const existing = await chrome.alarms.get('signal-refresh-daily');
    if (hours === 0) { if (existing) await chrome.alarms.clear('signal-refresh-daily'); return; }
    const minutes = hours * 60;
    if (reset || !existing || existing.periodInMinutes !== minutes) await chrome.alarms.create('signal-refresh-daily', { delayInMinutes: minutes, periodInMinutes: minutes });
  };
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && SYNC_KEY in changes) void scheduleNewsRefresh(true); });
  // Keep an existing schedule: re-creating it on every browser start meant a full jobs refresh (network + scoring
  // thousands of listings) one minute after each launch. catchUpOpportunities still covers a missed day.
  const scheduleOpportunityRefresh = async () => { if (!(await chrome.alarms.get('morphiose-opportunities-daily'))) await chrome.alarms.create('morphiose-opportunities-daily', { delayInMinutes: 1, periodInMinutes: 1440 }); };
  // Single-flight: the daily alarm, the catch-up check and a manual Refresh can overlap. Two concurrent
  // runs each see the other's inserts as duplicates (so the user is told "0 new") and can double-insert.
  let opportunityRefreshInFlight: ReturnType<typeof runOpportunityRefreshOnce> | undefined;
  const runOpportunityRefresh = () => {
    opportunityRefreshInFlight ??= runOpportunityRefreshOnce().finally(() => { opportunityRefreshInFlight = undefined; });
    return opportunityRefreshInFlight;
  };
  async function runOpportunityRefreshOnce() {
    const summary = await refreshOpportunitySources();
    const settings = await db.opportunitySettings.get('opportunities');
    const jobs = await db.jobs.toArray();
    const states = await db.jobStates.toArray();
    const stateMap = new Map(states.map((state) => [state.jobId, state.status]));
    const newHighMatch = jobs.filter((job) => job.matchScore >= 70 && job.eligibility !== 'restricted' && !job.flags?.length && job.fetchedAt > (settings?.lastVisitedAt ?? 0) && (stateMap.get(job.id) ?? 'new') === 'new').length;
    await chrome.action.setBadgeBackgroundColor({ color: '#00E676' });
    await chrome.action.setBadgeText({ text: newHighMatch > 0 ? String(Math.min(newHighMatch, 99)) : '' });
    return summary;
  }
  const catchUpOpportunities = async () => {
    const enabled = await db.jobSources.filter((source) => source.enabled).toArray();
    if (enabled.some((source) => !source.lastFetchedAt || Date.now() - source.lastFetchedAt > 23 * 60 * 60 * 1000)) await runOpportunityRefresh();
  };
  // New-tab rendering and browser startup are local-only. The first automatic
  // news fetch is due after 24h; explicit resync remains an immediate override.
  chrome.runtime.onInstalled.addListener((details) => { void chrome.alarms.clear('signal-refresh'); void scheduleNewsRefresh(true); void scheduleOpportunityRefresh(); if (details.reason === 'install') void runRefresh(); });
  chrome.runtime.onStartup.addListener(() => { void scheduleNewsRefresh(); void scheduleOpportunityRefresh(); void catchUpOpportunities(); });
  chrome.alarms.onAlarm.addListener((alarm) => { if (alarm.name === 'signal-refresh-daily') void runRefresh(); if (alarm.name === 'morphiose-opportunities-daily') void runOpportunityRefresh(); });
  chrome.runtime.onMessage.addListener((message: { type?: string }, _sender, sendResponse) => {
    if (message.type === 'refresh') { void runRefresh(true).then(async (result) => { await scheduleNewsRefresh(true); sendResponse(result); }).catch(() => sendResponse({ ok: false })); return true; }
    if (message.type === 'refresh-opportunities') { void runOpportunityRefresh().then((summary) => sendResponse({ ok: true, summary })).catch((error) => sendResponse({ ok: false, error: error instanceof Error ? error.message : 'Opportunity refresh failed.' })); return true; }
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
