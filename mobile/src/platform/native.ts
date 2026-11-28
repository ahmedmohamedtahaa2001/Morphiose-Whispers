import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { PageRenderer, RenderedPage } from '../../../src/features/radar/render';

export type SharedPayload = { text: string; subject: string; receivedAt: number };

type MorphioseNativePlugin = {
  getPendingShare(): Promise<{ share?: SharedPayload }>;
  addListener(event: 'shareReceived', handler: (share: SharedPayload) => void): Promise<PluginListenerHandle>;
  render(options: { url: string; snapshotScript: string; actionScript?: string; settleMs?: number; timeoutMs?: number }): Promise<RenderedPage>;
  verify(options: { url: string; title?: string }): Promise<void>;
  getInsets(): Promise<{ top?: number; bottom?: number; left?: number; right?: number; webViewTop?: number }>;
};

export const MorphioseNative = registerPlugin<MorphioseNativePlugin>('MorphioseNative');
export const isNative = () => Capacitor.isNativePlatform();

/* ── Share target ── */

const URL_PATTERN = /https?:\/\/[^\s<>"'）)]+/i;

/** Splits an Android share payload ("Title https://…", or a highlighted quote + link) into capture fields. */
export function parseShare(share: Pick<SharedPayload, 'text' | 'subject'>): { url?: string; title?: string; highlight?: string } {
  const text = share.text.trim();
  const match = text.match(URL_PATTERN) ?? share.subject.match(URL_PATTERN);
  const url = match?.[0].replace(/[.,;:!?]+$/, '');
  const raw = (match ? text.replace(match[0], '') : text).replace(/\s+/g, ' ').trim();
  const rest = raw.replace(/^[\s"“”«»'-]+|[\s"“”«»'-]+$/g, '').trim();
  const subject = share.subject.trim();
  // Chrome shares a text selection as `"quote" url#:~:text=…` → that is a highlight, not a title.
  const quoted = /^["“«']/.test(raw);
  // Browsers send the page title as the subject; short unquoted leftovers can stand in for it.
  const title = subject && !URL_PATTERN.test(subject) ? subject : !quoted && rest && rest.length <= 160 ? rest : undefined;
  const highlight = rest && rest !== title ? rest : undefined;
  return { ...(url ? { url } : {}), ...(title ? { title } : {}), ...(highlight ? { highlight } : {}) };
}

export async function listenForShares(onShare: (share: SharedPayload) => void): Promise<void> {
  if (!isNative()) return;
  await MorphioseNative.addListener('shareReceived', onShare);
  const { share } = await MorphioseNative.getPendingShare();
  if (share) onShare(share);
}

/* ── Product Hunting renderer (offscreen WebView) ── */

/** Injected into the store page: scrolls to trigger lazy-loading, then publishes the HTML for the native poller. */
const SNAPSHOT_SCRIPT = `(function(){
  if (window.__moSnapStarted) return; window.__moSnapStarted = true; window.__moSnap = null;
  var step = 0;
  var timer = setInterval(function(){
    window.scrollTo(0, (document.body.scrollHeight / 6) * step);
    step += 1;
    if (step > 6) { clearInterval(timer); window.scrollTo(0, 0); setTimeout(function(){ window.__moSnap = document.documentElement.outerHTML.slice(0, 4000000); }, 600); }
  }, 350);
})()`;

/** Same heuristics as the extension's submitSearch (features/radar/render.ts), as a self-contained page script. */
function searchScript(query: string): string {
  return `(function(query){
  var visible = function(el){ var b = el.getBoundingClientRect(); return b.width > 40 && b.height > 10 && getComputedStyle(el).visibility !== 'hidden'; };
  var inputs = Array.prototype.slice.call(document.querySelectorAll('input[type="search"],input[type="text"],input:not([type])')).filter(function(i){ return !i.disabled && !i.readOnly && visible(i); });
  var rank = function(i){ return (/(?:^|[^a-z])(?:q|key|kw|keyword|keywords|word|search|so|query)(?:[^a-z]|$)/i.test(i.name + ' ' + i.id + ' ' + i.className + ' ' + i.placeholder) ? 10 : 0) + (i.getBoundingClientRect().top < 320 ? 5 : 0) + i.getBoundingClientRect().width / 200; };
  var input = inputs.sort(function(a, b){ return rank(b) - rank(a); })[0];
  if (!input) return false;
  input.focus();
  var setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value'); if (setter && setter.set) setter.set.call(input, query); else input.value = query;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  var scope = input.form || input.closest('div,header,section') || document.body;
  var button = scope.querySelector('button[type="submit"],input[type="submit"],[class*="search-btn" i],[class*="searchbtn" i],[class*="btn-search" i],[class*="search_btn" i],button');
  setTimeout(function(){
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
    if (button) button.click(); else if (input.form) input.form.requestSubmit();
  }, 200);
  return true;
})(${JSON.stringify(query)})`;
}

export function createWebViewRenderer(): PageRenderer {
  return {
    renderUrl: (url) => MorphioseNative.render({ url, snapshotScript: SNAPSHOT_SCRIPT, settleMs: 2500, timeoutMs: 25_000 }),
    renderSearchForm: (homepage, query) => MorphioseNative.render({ url: homepage, actionScript: searchScript(query), snapshotScript: SNAPSHOT_SCRIPT, settleMs: 2500, timeoutMs: 30_000 }),
    close: async () => undefined,
  };
}

export async function verifyStore(url: string, name: string): Promise<void> {
  if (!isNative()) { window.open(url, '_blank', 'noopener'); return; }
  await MorphioseNative.verify({ url, title: `${name} · pass the check, then Done` });
}

/* ── Safe-area insets (edge-to-edge on Android 15+) ── */

/** Writes the real status/navigation bar sizes into --mo-sat / --mo-sab; re-applied on resize and resume. */
export function installSafeAreaInsets(): void {
  if (!isNative()) return;
  const apply = () => void MorphioseNative.getInsets().then((insets) => {
    const root = document.documentElement.style;
    // When the WebView itself already sits below the status bar, Capacitor padded it: don't double up.
    const padded = (insets.webViewTop ?? 0) > 0;
    root.setProperty('--mo-sat', `${padded ? 0 : insets.top ?? 0}px`);
    root.setProperty('--mo-sab', `${padded ? 0 : insets.bottom ?? 0}px`);
  }).catch(() => undefined);
  apply();
  window.addEventListener('resize', apply);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) apply(); });
  setTimeout(apply, 600);
}
