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

test('opens reader mode in a pop-up window with sanitized article HTML and the Notion clipper', async () => {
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
        const transaction = database.transaction(['articles', 'articleStates', 'articleContent'], 'readwrite');
        transaction.objectStore('articles').put({ id: 'reader-article', canonicalUrl: 'https://example.com/long-read', title: 'Reader window story', excerpt: 'A stored long read.', fetchedAt: Date.now(), sourceIds: ['e2e-source'], matchedTopicIds: [], matchedReasons: ['E2E'], score: 9 });
        transaction.objectStore('articleStates').put({ articleId: 'reader-article', state: 'unread', saved: false, lastUpdatedAt: Date.now() });
        transaction.objectStore('articleContent').put({ articleId: 'reader-article', url: 'https://example.com/long-read', title: 'Reader window story', text: 'Body text', readingMinutes: 4, extractedAt: Date.now(), via: 'original', siteName: 'Example Journal', html: '<h2>Why it matters</h2><p>Stored <strong>reader</strong> content with <a href="https://example.com/docs" target="_blank" rel="noopener noreferrer nofollow">a link</a>.</p><ul><li>First point</li><li>Second point</li></ul>' });
        transaction.oncomplete = () => { database.close(); resolve(); };
        transaction.onerror = () => reject(transaction.error);
      };
    }));
    await page.reload();
    await page.getByRole('heading', { name: 'Reader window story' }).waitFor();
    await page.locator('details.article-more summary').first().click();
    const [reader] = await Promise.all([context.waitForEvent('page'), page.getByRole('button', { name: 'Reader mode' }).click()]);
    await reader.waitForLoadState();
    expect(reader.url()).toContain('/reader.html?id=reader-article');
    await expect(reader.getByRole('heading', { level: 1, name: 'Reader window story' })).toBeVisible();
    await expect(reader.getByRole('heading', { name: 'Why it matters' })).toBeVisible();
    await expect(reader.locator('.reader-body li')).toHaveCount(2);
    await expect(reader.locator('.reader-body script')).toHaveCount(0);
    await reader.getByRole('button', { name: 'Larger text' }).click();
    await reader.getByRole('button', { name: /Theme/ }).click();
    await expect(reader.locator('.reader-sepia')).toBeVisible();
    await reader.getByRole('button', { name: /Theme/ }).click();
    await reader.getByRole('button', { name: /Theme/ }).click();
    await mkdir('docs/screenshots', { recursive: true });
    await expect(reader.locator('.reader-bar')).toHaveCount(1);
    await reader.screenshot({ path: 'docs/screenshots/extension-reader.png' });
    await reader.getByRole('button', { name: 'Save to Notion' }).click();
    await expect(reader.getByRole('complementary', { name: 'Save to Notion' })).toContainText('Connect Notion once');
    const options = await context.newPage();
    await options.goto(`chrome-extension://${extensionId}/options.html`);
    await expect(options.getByRole('heading', { name: 'Notion web clipper' })).toBeVisible();
    await expect(options.getByRole('checkbox', { name: 'Read Medium articles through Freedium' })).toBeChecked();
  } finally { await context?.close(); }
});

test('connects Notion, picks a database and clips the full article from the reader window', async () => {
  const extensionPath = path.resolve('.output/chrome-mv3');
  let context: BrowserContext | undefined;
  try {
    context = await launchExtension(extensionPath);
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    const extensionId = new URL(worker.url()).host;
    // Stand-in for api.notion.com that answers like the real API (2022-06-28) and records every request.
    const requests: Array<{ method: string; path: string; headers: Record<string, string>; body?: { parent?: unknown; properties?: Record<string, unknown>; children?: Array<{ type: string }> } }> = [];
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS' };
    await context.route('https://api.notion.com/**', async (route) => {
      const request = route.request();
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const url = new URL(request.url());
      const body = request.postData() ? JSON.parse(request.postData()!) : undefined;
      requests.push({ method: request.method(), path: url.pathname, headers: request.headers(), body });
      const reply = (data: unknown, status = 200) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(data) });
      if (url.pathname === '/v1/users/me') return reply({ object: 'user', id: 'bot', type: 'bot', name: 'MORPHIOSE', bot: { workspace_name: 'Test Workspace' } });
      if (url.pathname === '/v1/search' && body?.filter?.value === 'database') return reply({ object: 'list', results: [{ object: 'database', id: 'db-reading-hub', title: [{ plain_text: 'Reading Hub' }], icon: { type: 'emoji', emoji: '📚' } }, { object: 'database', id: 'db-other', title: [{ plain_text: 'Client CRM' }] }] });
      if (url.pathname === '/v1/search') return reply({ object: 'list', results: [{ object: 'page', id: 'page-home', properties: { title: { type: 'title', title: [{ plain_text: 'Home' }] } } }] });
      if (url.pathname === '/v1/databases/db-reading-hub') return reply({ object: 'database', id: 'db-reading-hub', title: [{ plain_text: 'Reading Hub' }], properties: { Name: { id: 't', type: 'title' }, Link: { id: 'u', type: 'url' }, Tags: { id: 'g', type: 'multi_select', multi_select: { options: [] } }, Summary: { id: 's', type: 'rich_text' }, Saved: { id: 'd', type: 'date' } } });
      if (url.pathname === '/v1/pages') return reply({ object: 'page', id: 'new-page', url: 'https://www.notion.so/new-page' });
      if (url.pathname.startsWith('/v1/blocks/')) return reply({ object: 'list', results: [] });
      return reply({ message: 'Unexpected test request' }, 400);
    });
    // Chrome's permission prompt cannot be clicked in automation: grant it for the pages under test.
    const grantPermissions = (page: import('playwright').Page) => page.evaluate(() => { chrome.permissions.contains = (async () => true) as typeof chrome.permissions.contains; chrome.permissions.request = (async () => true) as typeof chrome.permissions.request; });

    const options = await context.newPage();
    await options.goto(`chrome-extension://${extensionId}/options.html`);
    await grantPermissions(options);
    await options.getByLabel('Integration secret').fill('ntn_test_secret_1234567890');
    await options.getByRole('button', { name: /Connect & list databases/ }).click();
    await expect(options.getByText('Connected to Test Workspace · 2 databases shared with this integration. Choose one below.')).toBeVisible();
    await options.getByRole('listitem').filter({ hasText: 'Reading Hub' }).getByRole('button', { name: 'Use' }).click();
    await expect(options.getByText('Articles will be saved to “Reading Hub”.')).toBeVisible();
    await expect(options.getByRole('listitem').filter({ hasText: 'Reading Hub' }).getByText('In use')).toBeVisible();
    await expect(options.getByText('Saving articles to “Reading Hub”')).toBeVisible();

    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/newtab.html`);
    await page.getByRole('heading', { name: /There is a signal/ }).waitFor();
    await page.evaluate(() => new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('signal');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const database = request.result;
        const transaction = database.transaction(['articles', 'articleStates', 'articleContent'], 'readwrite');
        transaction.objectStore('articles').put({ id: 'clip-article', canonicalUrl: 'https://example.com/clip-me', title: 'Clip me to Notion', excerpt: 'A story worth keeping.', fetchedAt: Date.now(), sourceIds: ['e2e'], matchedTopicIds: [], matchedReasons: [], score: 9, tags: ['n8n', 'automation'] });
        transaction.objectStore('articleStates').put({ articleId: 'clip-article', state: 'unread', saved: false, lastUpdatedAt: Date.now() });
        const paragraphs = Array.from({ length: 140 }, (_, index) => `<p>Paragraph ${index} with a <a href="https://example.com/ref-${index}">reference</a>.</p>`).join('');
        transaction.objectStore('articleContent').put({ articleId: 'clip-article', url: 'https://example.com/clip-me', title: 'Clip me to Notion', text: 'Body', readingMinutes: 9, extractedAt: Date.now(), via: 'original', siteName: 'Example', html: `<h2>Setup</h2><ul><li>One</li><li>Two</li></ul>${paragraphs}` });
        transaction.oncomplete = () => { database.close(); resolve(); };
        transaction.onerror = () => reject(transaction.error);
      };
    }));
    await page.reload();
    await page.getByRole('heading', { name: 'Clip me to Notion' }).waitFor();
    await page.locator('details.article-more summary').first().click();
    const [reader] = await Promise.all([context.waitForEvent('page'), page.getByRole('button', { name: 'Clip to Notion' }).click()]);
    await reader.waitForLoadState();
    await grantPermissions(reader);
    const panel = reader.getByRole('complementary', { name: 'Save to Notion' });
    await expect(panel.getByRole('combobox', { name: 'Database' })).toHaveValue(/db-reading-hub/);
    await panel.getByLabel('Your note').fill('Use this in the client audit.');
    await panel.getByRole('button', { name: 'Save to Notion' }).click();
    await expect(panel.getByRole('status')).toContainText('Saved to Notion · 146 blocks');
    await expect(panel.getByRole('link', { name: 'Open in Notion' })).toHaveAttribute('href', 'https://www.notion.so/new-page');

    const create = requests.find((request) => request.method === 'POST' && request.path === '/v1/pages')!;
    expect(create.headers.authorization).toBe('Bearer ntn_test_secret_1234567890');
    expect(create.headers['notion-version']).toBe('2022-06-28');
    expect(create.body?.parent).toEqual({ database_id: 'db-reading-hub' });
    expect(create.body?.properties).toMatchObject({ Name: { title: [{ text: { content: 'Clip me to Notion' } }] }, Link: { url: 'https://example.com/clip-me' }, Tags: { multi_select: [{ name: 'n8n' }, { name: 'automation' }] }, Summary: { rich_text: [{ text: { content: 'A story worth keeping.' } }] } });
    expect(create.body?.children?.slice(0, 6).map((block) => block.type)).toEqual(['callout', 'bookmark', 'divider', 'heading_2', 'bulleted_list_item', 'bulleted_list_item']);
    expect(create.body?.children).toHaveLength(100);
    const appended = requests.filter((request) => request.method === 'PATCH' && request.path === '/v1/blocks/new-page/children');
    expect(appended.map((request) => request.body?.children?.length)).toEqual([46]);
  } finally { await context?.close(); }
});
