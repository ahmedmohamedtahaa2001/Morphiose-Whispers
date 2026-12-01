import type { Impression } from '../../../src/features/ranking/foryou';

/**
 * Which feed cards were actually seen, for the "For you" fatigue rule (see ranking/foryou):
 * a card counts as seen after it is ≥60% on screen for a second, at most once per 30 minutes
 * (so hopping between apps does not inflate it). Stored locally and capped.
 */
const KEY = 'feed.impressions';
const LIMIT = 800;
const VISIBLE_MS = 1000;
const SESSION_GAP_MS = 30 * 60_000;

let store: Record<string, Impression> | undefined;
let loading: Promise<Record<string, Impression>> | undefined;
let flushTimer: ReturnType<typeof setTimeout> | undefined;
let observer: IntersectionObserver | undefined;
const timers = new Map<Element, ReturnType<typeof setTimeout>>();
const idOf = new WeakMap<Element, string>();

function load(): Promise<Record<string, Impression>> {
  if (store) return Promise.resolve(store);
  loading ??= chrome.storage.local.get(KEY).then((stored) => (store = { ...(stored[KEY] as Record<string, Impression> | undefined) }));
  return loading;
}

export async function getImpressions(): Promise<Record<string, Impression>> {
  return { ...await load() };
}

function record(articleId: string): void {
  void load().then((all) => {
    const now = Date.now();
    const entry = all[articleId] ?? { n: 0, last: 0 };
    if (now - entry.last < SESSION_GAP_MS) return;
    all[articleId] = { n: entry.n + 1, last: now };
    clearTimeout(flushTimer);
    flushTimer = setTimeout(() => {
      const kept = Object.entries(all).sort((a, b) => b[1].last - a[1].last).slice(0, LIMIT);
      store = Object.fromEntries(kept);
      void chrome.storage.local.set({ [KEY]: store });
    }, 2000);
  });
}

function ensureObserver(): IntersectionObserver | undefined {
  if (observer || typeof IntersectionObserver === 'undefined') return observer;
  observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const id = idOf.get(entry.target);
      if (!id) continue;
      // A screen on another tab is laid out but hidden: geometry alone would count it as seen.
      if (entry.isIntersecting && !document.hidden && !entry.target.closest('.screen.is-hidden')) {
        if (!timers.has(entry.target)) timers.set(entry.target, setTimeout(() => { timers.delete(entry.target); record(id); }, VISIBLE_MS));
      } else {
        clearTimeout(timers.get(entry.target));
        timers.delete(entry.target);
      }
    }
  }, { threshold: 0.6 });
  return observer;
}

export function trackImpression(element: Element, articleId: string): void {
  idOf.set(element, articleId);
  ensureObserver()?.observe(element);
}

export function untrackImpression(element: Element): void {
  clearTimeout(timers.get(element));
  timers.delete(element);
  observer?.unobserve(element);
}
