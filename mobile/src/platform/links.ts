import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';

function isWebUrl(value: string): boolean {
  try { const url = new URL(value); return url.protocol === 'https:' || url.protocol === 'http:'; } catch { return false; }
}

/** Opens a publisher / job / store page in a Chrome Custom Tab (system browser fallback). */
export async function openExternal(url: string): Promise<void> {
  if (!isWebUrl(url)) return;
  if (!Capacitor.isNativePlatform()) { window.open(url, '_blank', 'noopener,noreferrer'); return; }
  try { await Browser.open({ url, toolbarColor: '#030806', presentationStyle: 'popover' }); }
  catch { window.location.assign(url); }
}

/**
 * Every `<a target="_blank">` and `window.open` in the shared UI would otherwise try
 * to navigate the app's own WebView. Route them to a Custom Tab instead.
 */
export function installLinkRouting(): void {
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0) return;
    const anchor = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!anchor || anchor.hasAttribute('download')) return;
    const href = anchor.href;
    if (!isWebUrl(href) || href.startsWith(window.location.origin)) return;
    event.preventDefault();
    void openExternal(href);
  }, { capture: false });
  const original = window.open.bind(window);
  window.open = ((url?: string | URL, target?: string, features?: string) => {
    const href = url ? String(url) : '';
    if (Capacitor.isNativePlatform() && isWebUrl(href)) { void openExternal(href); return null; }
    return original(url, target, features);
  }) as typeof window.open;
}
