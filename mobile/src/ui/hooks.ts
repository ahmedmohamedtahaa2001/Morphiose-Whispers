import { useCallback, useEffect, useRef, useState } from 'react';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { Capacitor } from '@capacitor/core';

/* ── Event bus: the shared feature modules already talk through window CustomEvents. ── */

export const emit = (name: string, detail?: unknown) => window.dispatchEvent(detail === undefined ? new Event(name) : new CustomEvent(name, { detail }));

export function useBus<T = unknown>(names: string | string[], handler: (detail: T) => void): void {
  const ref = useRef(handler);
  ref.current = handler;
  const key = Array.isArray(names) ? names.join('|') : names;
  useEffect(() => {
    const list = key.split('|');
    const listener = (event: Event) => ref.current((event as CustomEvent<T>).detail);
    list.forEach((name) => window.addEventListener(name, listener));
    return () => list.forEach((name) => window.removeEventListener(name, listener));
  }, [key]);
}

/** Loads async data and reloads (debounced) whenever one of the bus events fires. */
export function useLive<T>(load: () => Promise<T>, events: string[], deps: unknown[] = []): [T | undefined, () => void] {
  const [value, setValue] = useState<T>();
  const loader = useRef(load);
  loader.current = load;
  const run = useCallback(() => { void loader.current().then(setValue).catch(() => undefined); }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(run, deps);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useBus(events, () => { clearTimeout(timer.current); timer.current = setTimeout(run, 250); });
  return [value, run];
}

/* ── Toasts ── */

export type Toast = { id: number; text: string; tone?: 'ok' | 'error' | 'info'; action?: { label: string; run: () => void } };
let toastId = 0;
export function toast(text: string, options: Omit<Toast, 'id' | 'text'> = {}): void {
  emit('morphiose-toast', { id: ++toastId, text, ...options } satisfies Toast);
}
export const errorText = (error: unknown, fallback: string) => error instanceof Error && error.message ? error.message : fallback;

/* ── Haptics (no-ops on web) ── */

const native = Capacitor.isNativePlatform();
export const haptic = {
  tap: () => { if (native) void Haptics.impact({ style: ImpactStyle.Light }).catch(() => undefined); },
  press: () => { if (native) void Haptics.impact({ style: ImpactStyle.Medium }).catch(() => undefined); },
  success: () => { if (native) void Haptics.notification({ type: NotificationType.Success }).catch(() => undefined); },
  warn: () => { if (native) void Haptics.notification({ type: NotificationType.Warning }).catch(() => undefined); },
};

/* ── Back-button stack: sheets and overlays register a closer; Android back pops the top one. ── */

const closers: Array<() => void> = [];
/** A sub-view to open once a lazily loaded screen mounts (e.g. a notification → Jobs › Pipeline). */
export const pendingRoute: { jobsView?: string } = {};

export function pushBackHandler(close: () => void): () => void {
  closers.push(close);
  return () => { const index = closers.lastIndexOf(close); if (index >= 0) closers.splice(index, 1); };
}
export function popBackHandler(): boolean {
  const close = closers.pop();
  if (!close) return false;
  close();
  return true;
}

/* ── Misc ── */

export function useAsyncAction(): [boolean, <T>(work: () => Promise<T>) => Promise<T | undefined>] {
  const [busy, setBusy] = useState(false);
  const run = useCallback(async <T,>(work: () => Promise<T>) => {
    setBusy(true);
    try { return await work(); } finally { setBusy(false); }
  }, []);
  return [busy, run];
}

export function relativeTime(timestamp?: number): string {
  if (!timestamp) return 'Undated';
  const minutes = Math.floor(Math.max(0, Date.now() - timestamp) / 60000);
  if (minutes < 60) return `${Math.max(1, minutes)}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return days < 7 ? `${days}d` : new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function hostOf(url: string): string { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } }
