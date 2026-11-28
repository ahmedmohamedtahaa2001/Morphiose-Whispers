/**
 * Renders a store page in a real browser tab and returns the settled HTML.
 * Uses one minimized window per scan, with the user's own cookies and session.
 * That is what gets past JS-only pages (SPAs) and bot walls that refuse plain
 * HTTP. Requires the optional `scripting` permission plus the store's origin.
 */
export type RenderedPage = { html: string; url: string; /** The homepage had no usable search box (often because a bot wall replaced it). */ searchBoxMissing?: boolean };
export type PageRenderer = {
  renderUrl(url: string): Promise<RenderedPage>;
  renderSearchForm(homepage: string, query: string): Promise<RenderedPage>;
  close(): Promise<void>;
};

const LOAD_TIMEOUT_MS = 25_000;
const SETTLE_MS = 2_500;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function canRender(): boolean {
  return typeof globalThis.chrome?.tabs?.create === 'function' && typeof globalThis.chrome?.scripting?.executeScript === 'function';
}

function waitForComplete(tabId: number, timeoutMs = LOAD_TIMEOUT_MS): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, timeoutMs);
    function done() { clearTimeout(timer); chrome.tabs.onUpdated.removeListener(listener); resolve(); }
    function listener(id: number, info: chrome.tabs.TabChangeInfo) { if (id === tabId && info.status === 'complete') done(); }
    chrome.tabs.onUpdated.addListener(listener);
    void chrome.tabs.get(tabId).then((tab) => { if (tab.status === 'complete') done(); }).catch(done);
  });
}

/* Injected functions run inside the store page: they must be self-contained. */
function scrollAndSnapshot(): Promise<{ html: string; url: string }> {
  return new Promise((resolve) => {
    let step = 0;
    const timer = setInterval(() => {
      window.scrollTo(0, (document.body.scrollHeight / 6) * step);
      step += 1;
      if (step > 6) { clearInterval(timer); window.scrollTo(0, 0); setTimeout(() => resolve({ html: document.documentElement.outerHTML, url: location.href }), 600); }
    }, 350);
  });
}

function submitSearch(query: string): boolean {
  const visible = (element: HTMLElement) => { const box = element.getBoundingClientRect(); return box.width > 40 && box.height > 10 && getComputedStyle(element).visibility !== 'hidden'; };
  const inputs = [...document.querySelectorAll<HTMLInputElement>('input[type="search"],input[type="text"],input:not([type])')].filter((input) => !input.disabled && !input.readOnly && visible(input));
  const rank = (input: HTMLInputElement) => (/(?:^|[^a-z])(?:q|key|kw|keyword|keywords|word|search|so|query)(?:[^a-z]|$)/i.test(`${input.name} ${input.id} ${input.className} ${input.placeholder}`) ? 10 : 0) + (input.getBoundingClientRect().top < 320 ? 5 : 0) + input.getBoundingClientRect().width / 200;
  const input = inputs.sort((a, b) => rank(b) - rank(a))[0];
  if (!input) return false;
  input.focus();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, query);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  const scope = input.form ?? input.closest('div,header,section') ?? document.body;
  const button = scope.querySelector<HTMLElement>('button[type="submit"],input[type="submit"],[class*="search-btn" i],[class*="searchbtn" i],[class*="btn-search" i],[class*="search_btn" i],button');
  setTimeout(() => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
    if (button) button.click();
    else if (input.form) input.form.requestSubmit();
  }, 200);
  return true;
}

export function createTabRenderer(): PageRenderer {
  let windowId: number | undefined;
  /** Opens `url` in the scan window. A blank keeper tab stays open so closing a store tab never closes the window. */
  async function ensureWindow(url: string): Promise<number> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        if (windowId === undefined) {
          const created = await chrome.windows.create({ url: 'about:blank', focused: false, state: 'minimized' });
          windowId = created.id;
        }
        const tab = await chrome.tabs.create({ windowId, url, active: true });
        return tab.id!;
      } catch { windowId = undefined; }
    }
    // No windows API (or it refused): fall back to a background tab in the current window.
    const tab = await chrome.tabs.create({ url, active: false });
    return tab.id!;
  }
  async function snapshot(tabId: number): Promise<RenderedPage> {
    await waitForComplete(tabId);
    await wait(SETTLE_MS);
    const [result] = await chrome.scripting.executeScript({ target: { tabId }, func: scrollAndSnapshot });
    const page = result?.result as RenderedPage | undefined;
    if (!page?.html) throw new Error('The page did not return any content.');
    return page;
  }
  async function closeTab(tabId: number) { try { await chrome.tabs.remove(tabId); } catch { /* already closed */ } }
  return {
    async renderUrl(url) {
      const tabId = await ensureWindow(url);
      try { return await snapshot(tabId); } finally { await closeTab(tabId); }
    },
    async renderSearchForm(homepage, query) {
      const tabId = await ensureWindow(homepage);
      const opened: number[] = [];
      const onCreated = (tab: chrome.tabs.Tab) => { if (tab.openerTabId === tabId && tab.id !== undefined) opened.push(tab.id); };
      chrome.tabs.onCreated.addListener(onCreated);
      try {
        await waitForComplete(tabId);
        await wait(1_200);
        const [result] = await chrome.scripting.executeScript({ target: { tabId }, func: submitSearch, args: [query] });
        // No search box: return the page anyway so the caller can tell a bot wall from a layout change.
        if (!result?.result) return { ...(await snapshot(tabId)), searchBoxMissing: true };
        await wait(1_500);
        // Some stores open results in a new tab (target=_blank).
        return await snapshot(opened[opened.length - 1] ?? tabId);
      } finally {
        chrome.tabs.onCreated.removeListener(onCreated);
        for (const id of opened) await closeTab(id);
        await closeTab(tabId);
      }
    },
    async close() {
      if (windowId !== undefined) { try { await chrome.windows.remove(windowId); } catch { /* closed by user */ } windowId = undefined; }
    },
  };
}
