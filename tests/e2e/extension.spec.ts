import { test, expect } from '@playwright/test';
import { chromium, type BrowserContext } from 'playwright';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';

async function launchExtension(extensionPath: string): Promise<BrowserContext> {
  return chromium.launchPersistentContext('', { channel: 'chromium', headless: false, timeout: 15_000, args: ['--headless=new', `--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`] });
}

test('loads the unpacked MV3 dashboard and options surface', async () => {
  const extensionPath = path.resolve('.output/chrome-mv3');
  let context: BrowserContext | undefined;
  try {
    context = await launchExtension(extensionPath);
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    const extensionId = new URL(worker.url()).host;
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/newtab.html`);
    await expect(page.getByRole('heading', { name: /There is a signal/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Resync news' })).toBeVisible();
    await expect(page.getByPlaceholder('Search stored signals')).toBeVisible();
    const options = await context.newPage();
    await options.goto(`chrome-extension://${extensionId}/options.html`);
    await expect(options.getByRole('heading', { name: 'Settings' })).toBeVisible();
    await expect(options.getByRole('heading', { name: 'Sources', exact: true }).first()).toBeVisible();
    const sidepanel = await context.newPage();
    await sidepanel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
    await sidepanel.setViewportSize({ width: 390, height: 844 });
    await expect(sidepanel.getByRole('heading', { name: /There is a signal/ })).toBeVisible();
    await expect.poll(() => sidepanel.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const popup = await context.newPage();
    await popup.setViewportSize({ width: 390, height: 600 });
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await expect(popup.getByRole('heading', { name: 'Save to MORPHIOSE' })).toBeVisible();
    await expect(popup.getByRole('textbox', { name: 'Quick note' })).toBeVisible();
    await expect.poll(() => popup.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await mkdir('docs/screenshots', { recursive: true });
    await popup.screenshot({ path: 'docs/screenshots/matrix-popup.png', fullPage: true });
    await page.getByRole('combobox', { name: 'Filter by website' }).focus();
    await page.keyboard.press('/');
    await expect(page.getByRole('combobox', { name: 'Filter by website' })).toBeFocused();
    await page.getByRole('button', { name: 'Resync news' }).focus();
    await page.keyboard.press('Control+/');
    await expect(page.getByRole('button', { name: 'Resync news' })).toBeFocused();
    await page.keyboard.press('/');
    await expect(page.getByRole('textbox', { name: 'Search stored signals' })).toBeFocused();
  } finally { await context?.close(); }
});

test('supports local article triage actions after persistence', async () => {
  const extensionPath = path.resolve('.output/chrome-mv3');
  let context: BrowserContext | undefined;
  try {
    context = await launchExtension(extensionPath);
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    const extensionId = new URL(worker.url()).host;
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/newtab.html`);
    await page.getByRole('heading', { name: /There is a signal/ }).waitFor();
    await page.evaluate(() => new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('signal');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const database = request.result;
        const transaction = database.transaction(['articles', 'articleStates'], 'readwrite');
        transaction.objectStore('articles').put({ id: 'e2e-article', canonicalUrl: 'https://example.com/story', title: 'Functional local story', excerpt: 'A persisted test story.', fetchedAt: Date.now(), sourceIds: ['e2e-source'], matchedTopicIds: [], matchedReasons: ['E2E'], score: 4 });
        transaction.objectStore('articleStates').put({ articleId: 'e2e-article', state: 'unread', saved: false, lastUpdatedAt: Date.now() });
        transaction.oncomplete = () => { database.close(); resolve(); };
        transaction.onerror = () => reject(transaction.error);
      };
    }));
    await page.reload();
    await page.getByRole('heading', { name: 'Functional local story' }).waitFor();
    await page.getByRole('button', { name: 'Save: Functional local story' }).click();
    await page.getByRole('button', { name: 'Mark read: Functional local story' }).click();
    await page.getByText('More actions', { exact: true }).click();
    await page.getByRole('button', { name: 'Add note' }).click();
    await page.getByRole('textbox', { name: 'Note for Functional local story' }).fill('Keep this takeaway.');
    await page.getByRole('button', { name: 'Save note' }).click();
    // Wait for the write to land before reloading (reload can abort an in-flight IndexedDB transaction).
    await expect(page.getByText('Note: Keep this takeaway.', { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Unsave: Functional local story' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Mark unread: Functional local story' })).toBeVisible();
    await expect(page.getByText('Note: Keep this takeaway.', { exact: true })).toBeVisible();
    await page.getByText('More actions', { exact: true }).click();
    await page.getByRole('button', { name: 'Hide' }).click();
    await page.getByRole('button', { name: 'Undo hide' }).click();
    await page.getByRole('heading', { name: 'Functional local story' }).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole('heading', { name: 'Functional local story' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByRole('button', { name: 'Saved', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Saved', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('heading', { name: 'Functional local story' })).toBeVisible();
  } finally { await context?.close(); }
});

test('searches and filters the local feed by source and topic', async () => {
  const extensionPath = path.resolve('.output/chrome-mv3');
  let context: BrowserContext | undefined;
  try {
    context = await launchExtension(extensionPath);
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    const extensionId = new URL(worker.url()).host;
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/newtab.html`);
    await page.getByRole('heading', { name: /There is a signal/ }).waitFor();
    await page.evaluate(() => new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('signal');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const database = request.result;
        const transaction = database.transaction(['sources', 'topics', 'articles', 'articleStates'], 'readwrite');
        transaction.objectStore('sources').put({ id: 'e2e-source-a', type: 'rss', siteUrl: 'https://alpha.example', feedUrl: 'https://alpha.example/feed.xml', displayName: 'Alpha Node', enabled: true, priority: 1, topicIds: ['e2e-topic'], createdAt: Date.now() });
        transaction.objectStore('topics').put({ id: 'e2e-topic', label: 'E2E Topic', includePhrases: ['signal'], excludePhrases: [], enabled: true });
        transaction.objectStore('articles').put({ id: 'e2e-filtered', canonicalUrl: 'https://alpha.example/signal', title: 'Unique signal article', excerpt: 'Filterable content', fetchedAt: Date.now(), sourceIds: ['e2e-source-a'], matchedTopicIds: ['e2e-topic'], matchedReasons: ['E2E'], score: 4 });
        transaction.objectStore('articleStates').put({ articleId: 'e2e-filtered', state: 'unread', saved: false, lastUpdatedAt: Date.now() });
        transaction.oncomplete = () => { database.close(); resolve(); };
        transaction.onerror = () => reject(transaction.error);
      };
    }));
    await page.reload();
    await page.getByRole('heading', { name: 'Unique signal article' }).waitFor();
    await page.getByRole('textbox', { name: 'Search stored signals' }).fill('Unique signal');
    await expect(page.getByRole('heading', { name: 'Unique signal article' })).toBeVisible();
    await page.getByRole('combobox', { name: 'Filter by website' }).selectOption('e2e-source-a');
    await expect(page.getByRole('heading', { name: 'Unique signal article' })).toBeVisible();
    await page.getByRole('combobox', { name: 'Filter by topic' }).selectOption('e2e-topic');
    await expect(page.getByRole('heading', { name: 'Unique signal article' })).toBeVisible();
  } finally { await context?.close(); }
});
