import { Preferences } from '@capacitor/preferences';
import { openExternal } from './links';

/**
 * A minimal `chrome.*` surface so the shared feature modules run unchanged on Android.
 *
 *  storage.local  → Capacitor Preferences (Android SharedPreferences), cached in memory
 *  permissions.*  → always granted: an installed app has network access, and the
 *                   user still opts in per source exactly as in the extension
 *  runtime.*      → messages go to the in-process background (platform/background.ts)
 *  tabs.create    → Chrome Custom Tab / system browser
 *  action badge   → kept in memory and surfaced on the Jobs tab
 */

const PREFIX = 'chrome.storage.';
const cache = new Map<string, unknown>();
let ready: Promise<void> | undefined;

export function loadChromeStorage(): Promise<void> {
  ready ??= (async () => {
    const { keys } = await Preferences.keys();
    await Promise.all(keys.filter((key) => key.startsWith(PREFIX)).map(async (key) => {
      const { value } = await Preferences.get({ key });
      if (value === null) return;
      try { cache.set(key.slice(PREFIX.length), JSON.parse(value)); } catch { /* ignore corrupt entry */ }
    }));
  })();
  return ready;
}

type Keys = string | string[] | Record<string, unknown> | null | undefined;
async function storageGet(keys?: Keys): Promise<Record<string, unknown>> {
  await loadChromeStorage();
  if (keys === null || keys === undefined) return Object.fromEntries(cache);
  if (typeof keys === 'string') return cache.has(keys) ? { [keys]: cache.get(keys) } : {};
  if (Array.isArray(keys)) return Object.fromEntries(keys.filter((key) => cache.has(key)).map((key) => [key, cache.get(key)]));
  return Object.fromEntries(Object.entries(keys).map(([key, fallback]) => [key, cache.has(key) ? cache.get(key) : fallback]));
}
async function storageSet(items: Record<string, unknown>): Promise<void> {
  await loadChromeStorage();
  await Promise.all(Object.entries(items).map(async ([key, value]) => {
    cache.set(key, value);
    await Preferences.set({ key: PREFIX + key, value: JSON.stringify(value) });
  }));
}
async function storageRemove(keys: string | string[]): Promise<void> {
  await loadChromeStorage();
  await Promise.all((Array.isArray(keys) ? keys : [keys]).map(async (key) => { cache.delete(key); await Preferences.remove({ key: PREFIX + key }); }));
}

/* ── runtime messaging → in-process handlers ── */
type MessageHandler = (message: { type?: string }) => Promise<unknown> | undefined;
const handlers: MessageHandler[] = [];
export function onRuntimeMessage(handler: MessageHandler): void { handlers.push(handler); }
async function sendMessage(message: { type?: string }): Promise<unknown> {
  for (const handler of handlers) { const result = handler(message); if (result) return result; }
  return undefined;
}

/* ── badge → observable count for the tab bar ── */
let badge = '';
export function badgeText(): string { return badge; }

export function installChromeShim(): void {
  const shim = {
    storage: { local: { get: storageGet, set: storageSet, remove: storageRemove } },
    permissions: {
      request: async () => true,
      contains: async () => true,
      remove: async () => true,
    },
    runtime: {
      id: 'morphiose-android',
      sendMessage,
      getURL: (path: string) => path,
      openOptionsPage: () => { window.dispatchEvent(new CustomEvent('morphiose-navigate', { detail: 'control' })); },
    },
    tabs: {
      create: async ({ url }: { url?: string }) => { if (url) await openExternal(url); return {}; },
      query: async () => [],
    },
    action: {
      setBadgeText: async ({ text }: { text: string }) => { badge = text; window.dispatchEvent(new CustomEvent('morphiose-badge', { detail: text })); },
      getBadgeText: async () => badge,
      setBadgeBackgroundColor: async () => undefined,
    },
  };
  (globalThis as unknown as { chrome: unknown }).chrome = shim;
}
