import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createNotionClient } from '../src/integrations/notion/client';
import { clipBlocks, clipProperties, createNotionApi, type DatabaseSchema } from '../src/integrations/notion/api';
import { htmlToBlocks } from '../src/integrations/notion/blocks';
import { db } from '../src/infra/storage/db';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const schemaResponse = { id: 'db', title: [{ plain_text: 'Reading Hub' }], properties: { Name: { id: 't', type: 'title' }, Link: { id: 'u', type: 'url' }, Tags: { id: 'g', type: 'multi_select', multi_select: { options: [] } }, Summary: { id: 's', type: 'rich_text' }, Saved: { id: 'd', type: 'date' }, Status: { id: 'x', type: 'select', select: { options: [{ name: 'Done' }, { name: 'To read' }] } } } };
const schema: DatabaseSchema = { id: 'db', title: 'Reading Hub', properties: [{ id: 't', name: 'Name', type: 'title' }, { id: 'u', name: 'Link', type: 'url' }, { id: 'g', name: 'Tags', type: 'multi_select', options: [] }, { id: 's', name: 'Summary', type: 'rich_text' }, { id: 'd', name: 'Saved', type: 'date' }, { id: 'x', name: 'Status', type: 'select', options: ['Done', 'To read'] }] };

beforeEach(async () => { await db.delete(); await db.open(); });

describe('Notion clipper', () => {
  it('maps a clip onto the database’s own property names and types', () => {
    const properties = clipProperties(schema, { title: 'Checkout extensibility', url: 'https://shopify.dev/a', tags: ['shopify', 'checkout'], excerpt: 'Short summary' });
    expect(properties).toMatchObject({ Name: { title: [{ text: { content: 'Checkout extensibility' } }] }, Link: { url: 'https://shopify.dev/a' }, Tags: { multi_select: [{ name: 'shopify' }, { name: 'checkout' }] }, Summary: { rich_text: [{ text: { content: 'Short summary' } }] }, Status: { select: { name: 'To read' } } });
    expect(properties).toHaveProperty('Saved.date.start');
  });

  it('converts article HTML into structured blocks with rich text, links and images', () => {
    const blocks = htmlToBlocks('<h2>Setup</h2><p>Use <strong>Liquid</strong> and <a href="https://shopify.dev">docs</a>.</p><ul><li>One</li><li>Two</li></ul><ol><li>First</li></ol><blockquote>Quote</blockquote><pre>npm i</pre><img src="https://cdn.example/i.png"><hr>');
    expect(blocks.map((block) => block.type)).toEqual(['heading_2', 'paragraph', 'bulleted_list_item', 'bulleted_list_item', 'numbered_list_item', 'quote', 'code', 'image', 'divider']);
    const paragraph = blocks[1]!.paragraph as { rich_text: Array<{ text: { content: string; link?: { url: string } }; annotations?: { bold?: boolean } }> };
    expect(paragraph.rich_text.find((item) => item.annotations?.bold)?.text.content).toBe('Liquid');
    expect(paragraph.rich_text.find((item) => item.text.link)?.text.link?.url).toBe('https://shopify.dev');
  });

  it('splits long text at Notion’s 2,000-character limit', () => {
    const [block] = htmlToBlocks(`<p>${'a'.repeat(4500)}</p>`);
    const parts = (block!.paragraph as { rich_text: Array<{ text: { content: string } }> }).rich_text;
    expect(parts.map((part) => part.text.content.length)).toEqual([2000, 2000, 500]);
  });

  it('puts the highlight, note and source bookmark before the article body', () => {
    expect(clipBlocks({ title: 't', url: 'https://x.com/a', highlight: 'quoted', note: 'my take', html: '<p>Body</p>' }).map((block) => block.type)).toEqual(['callout', 'callout', 'bookmark', 'divider', 'paragraph']);
  });

  it('saves the whole article: first 100 blocks with the page, the rest appended in batches', async () => {
    const fetchImpl = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async (url) => url.endsWith('/pages') ? json({ id: 'page-1', url: 'https://notion.so/page-1' }) : url.includes('/children') ? json({}) : json(schemaResponse));
    const api = createNotionApi('secret', fetchImpl as unknown as typeof fetch);
    const html = Array.from({ length: 230 }, (_, index) => `<p>Paragraph ${index}</p>`).join('');
    const result = await api.clip('db', { title: 'Long read', url: 'https://example.com/long', html });
    expect(result.blocks).toBe(232);
    const calls = fetchImpl.mock.calls.map(([url, init]) => [url, init?.method, init?.body ? JSON.parse(String(init.body)) : undefined] as const);
    const page = calls.find(([url]) => url.endsWith('/pages'))!;
    expect(page[2].children).toHaveLength(100);
    expect(calls.filter(([url]) => url.includes('/blocks/page-1/children')).map(([, , body]) => body.children.length)).toEqual([100, 32]);
    expect(fetchImpl.mock.calls[0]![1]!.headers).toMatchObject({ Authorization: 'Bearer secret', 'Notion-Version': '2022-06-28' });
  });

  it('archives a stored article with its extracted reader content and the user’s note', async () => {
    await db.articles.put({ id: 'a', canonicalUrl: 'https://example.com/a', title: 'Title', fetchedAt: 1, sourceIds: [], matchedTopicIds: [], matchedReasons: [], score: 1, tags: ['ai'] });
    await db.articleContent.put({ articleId: 'a', url: 'https://example.com/a', title: 'Title', text: 'Body', readingMinutes: 1, extractedAt: 1, html: '<h2>Intro</h2><p>Body</p>' });
    await db.articleStates.put({ articleId: 'a', state: 'unread', saved: true, note: 'Use in the audit', lastUpdatedAt: 1 });
    const fetchImpl = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async (url) => url.endsWith("/pages") ? json({ id: "p" }) : json(schemaResponse));
    await createNotionClient('secret', 'db', fetchImpl as unknown as typeof fetch).saveArticle((await db.articles.get('a'))!, 'key');
    const body = JSON.parse(String(fetchImpl.mock.calls.find(([url]) => String(url).endsWith('/pages'))![1]!.body));
    expect(body.parent).toEqual({ database_id: 'db' });
    expect(body.children.map((block: { type: string }) => block.type)).toEqual(['callout', 'bookmark', 'divider', 'heading_2', 'paragraph']);
  });

  it('explains sharing problems instead of failing silently', async () => {
    const api = createNotionApi('secret', vi.fn(async () => json({ message: 'Could not find database' }, 404)) as unknown as typeof fetch);
    await expect(api.getSchema('db')).rejects.toThrow(/Connections → Add connection/);
  });
});

describe('Notion request limits', () => {
  it('batches by size as well as count (≤100 blocks, ~450 KB per request)', async () => {
    const { batchBlocks } = await import('../src/integrations/notion/api');
    const big = htmlToBlocks(Array.from({ length: 60 }, () => `<p>${'x'.repeat(19_000)}</p>`).join(''));
    const batches = batchBlocks(big);
    expect(batches.length).toBeGreaterThan(1);
    for (const batch of batches) { expect(batch.length).toBeLessThanOrEqual(100); expect(JSON.stringify(batch).length).toBeLessThanOrEqual(460_000); }
    expect(batches.flat()).toHaveLength(big.length);
  });

  it('retries a rejected batch with images turned into links', async () => {
    let pageCalls = 0;
    const fetchImpl = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async (url, init) => {
      if (!url.endsWith('/pages')) return json(schemaResponse);
      pageCalls += 1;
      return String(init?.body).includes('"type":"image"') ? json({ code: 'validation_error', message: 'Invalid image url.' }, 400) : json({ id: 'page' });
    });
    const result = await createNotionApi('secret', fetchImpl as unknown as typeof fetch).clip('db', { title: 'Has a proxied image', url: 'https://joshpocock.com/blog/x', html: '<p>Intro</p><img src="https://joshpocock.com/_next/image?url=%2Fa.jpg&w=640"><p>End</p>' });
    expect(result.id).toBe('page');
    expect(pageCalls).toBe(2);
  });

  it('waits for Retry-After on 429 and then succeeds', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const fetchImpl = vi.fn(async () => (++calls === 1 ? new Response(JSON.stringify({ code: 'rate_limited', message: 'Rate limited' }), { status: 429, headers: { 'Retry-After': '2' } }) : json({ results: [] })));
    const pending = createNotionApi('secret', fetchImpl as unknown as typeof fetch).searchDatabases();
    await vi.advanceTimersByTimeAsync(2000);
    await expect(pending).resolves.toEqual([]);
    expect(calls).toBe(2);
    vi.useRealTimers();
  });

  it('drops links, bookmarks and covers longer than 2,000 characters', () => {
    const long = `https://example.com/${'a'.repeat(2100)}`;
    const blocks = htmlToBlocks(`<p><a href="${long}">link</a></p>`);
    expect(JSON.stringify(blocks)).not.toContain(long);
    expect(clipBlocks({ title: 't', url: long }).some((block) => block.type === 'bookmark')).toBe(false);
    expect(clipProperties(schema, { title: 't', url: long })).not.toHaveProperty('Link');
  });
});

describe('Notion secret field', () => {
  it('tells a secret from a pasted database link', async () => {
    const { classifyNotionInput, normalizeNotionId } = await import('../src/integrations/notion/credentials');
    expect(classifyNotionInput(' ntn_abcdefghijklmnopqrstuvwxyz0123456789ABCD ')).toBe('secret');
    expect(classifyNotionInput('secret_abcdefghijklmnopqrstuvwxyz0123456789')).toBe('secret');
    expect(classifyNotionInput('https://www.notion.so/myspace/2b1c3d4e5f6a7b8c9d0e1f2a3b4c5d6e?v=123')).toBe('database-link');
    expect(classifyNotionInput('')).toBe('empty');
    expect(classifyNotionInput('hello')).toBe('invalid');
    expect(normalizeNotionId('https://www.notion.so/myspace/Reading-Hub-2b1c3d4e5f6a7b8c9d0e1f2a3b4c5d6e?v=123')).toBe('2b1c3d4e5f6a7b8c9d0e1f2a3b4c5d6e');
  });
});
