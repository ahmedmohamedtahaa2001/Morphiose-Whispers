/**
 * Opens MORPHIOSE's reader in a pop-up window (Chrome extension).
 *  - `id`:      a stored article (feed item or capture)
 *  - `url`:     any web page, fetched and extracted by the reader
 *  - `capture`: a page snapshot taken from an open tab (kept in chrome.storage.session)
 *  - `clip`:    open straight into "Save to Notion"
 */
export type ReaderTarget = { id?: string; url?: string; title?: string; capture?: string; clip?: boolean };

export function readerPath(target: ReaderTarget): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(target)) if (value !== undefined && value !== false) params.set(key, value === true ? '1' : String(value));
  return `/reader.html?${params.toString()}`;
}

export async function openReaderWindow(target: ReaderTarget): Promise<void> {
  const url = chrome.runtime.getURL(readerPath(target));
  if (typeof chrome.windows?.create !== 'function') { await chrome.tabs.create({ url }); return; }
  const height = Math.min(1000, (globalThis.screen?.availHeight ?? 1000) - 60);
  const width = Math.min(860, (globalThis.screen?.availWidth ?? 860) - 40);
  const left = Math.max(0, Math.round(((globalThis.screen?.availWidth ?? width) - width) / 2));
  await chrome.windows.create({ url, type: 'popup', width, height, left, top: 30, focused: true });
}

/* ── Page snapshots from an open tab (popup / context menu) ── */

export type PageSnapshot = { url: string; title: string; html: string; selection?: string };

/** Runs in the page: returns its rendered DOM (what the reader sees, including logged-in content). */
function snapshotPage(): PageSnapshot {
  return { url: location.href, title: document.title, html: document.documentElement.outerHTML.slice(0, 3_000_000), selection: String(getSelection() ?? '').slice(0, 2000) };
}

export async function capturePageSnapshot(tabId: number): Promise<string | undefined> {
  if (typeof chrome.scripting?.executeScript !== 'function') return undefined;
  const [result] = await chrome.scripting.executeScript({ target: { tabId }, func: snapshotPage });
  const snapshot = result?.result as PageSnapshot | undefined;
  if (!snapshot?.html) return undefined;
  const key = `capture:${crypto.randomUUID()}`;
  await chrome.storage.session.set({ [key]: snapshot });
  return key;
}

export async function takeSnapshot(key: string): Promise<PageSnapshot | undefined> {
  // Kept for the session (cleared when the browser closes) so reloading the reader window still works.
  return (await chrome.storage.session.get(key))[key] as PageSnapshot | undefined;
}
