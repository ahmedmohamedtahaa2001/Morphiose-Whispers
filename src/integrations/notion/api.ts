import { htmlToBlocks, richText, type NotionBlock } from './blocks';

/**
 * Notion web clipper (modelled on sameerbajaj/notion-web-clipper, Notion API 2022-06-28):
 * internal-integration token, database picker via /search, schema-aware properties,
 * and the full article as blocks — appended in batches of 100 instead of truncating.
 */
const NOTION = 'https://api.notion.com/v1';
export const NOTION_ORIGIN = 'https://api.notion.com/*';

export type NotionDatabase = { id: string; title: string; icon?: string; url?: string };
export type NotionPage = { id: string; title: string };
export type PropertySchema = { id: string; name: string; type: string; options?: string[] };
export type DatabaseSchema = { id: string; title: string; properties: PropertySchema[] };
export type Clip = {
  title: string; url: string; excerpt?: string; html?: string; text?: string; siteName?: string; author?: string;
  publishedAt?: number; imageUrl?: string; tags?: string[]; note?: string; highlight?: string; type?: string; via?: 'original' | 'freedium';
};

export class NotionError extends Error { constructor(message: string, readonly status?: number, readonly code?: string) { super(message); } }

/* Notion request limits (developers.notion.com/reference/request-limits): ≤100 items per array,
   ≤1000 block elements and ≤500 KB per request, ≤2000 characters per URL. */
const MAX_REQUEST_BYTES = 450_000;
const MAX_URL = 2000;
const okUrl = (url?: string) => Boolean(url && url.length <= MAX_URL && /^https?:\/\//.test(url));

/** Splits blocks into request-sized batches: at most 100 blocks and ~450 KB of JSON each. */
export function batchBlocks(blocks: NotionBlock[]): NotionBlock[][] {
  const batches: NotionBlock[][] = [];
  let current: NotionBlock[] = []; let bytes = 0;
  for (const block of blocks) {
    const size = JSON.stringify(block).length;
    if (current.length && (current.length >= 100 || bytes + size > MAX_REQUEST_BYTES)) { batches.push(current); current = []; bytes = 0; }
    current.push(block); bytes += size;
  }
  if (current.length) batches.push(current);
  return batches;
}

/** Fallback when Notion rejects a batch: images become links (Notion only accepts directly hosted images). */
export function withoutImages(blocks: NotionBlock[]): NotionBlock[] {
  return blocks.map((block) => {
    if (block.type !== 'image') return block;
    const url = (block.image as { external?: { url?: string } }).external?.url ?? '';
    return { object: 'block', type: 'paragraph', paragraph: { rich_text: richText('🖼 Image', { italic: true }, okUrl(url) ? url : undefined) } };
  });
}
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const plain = (items: Array<{ plain_text?: string }> | undefined) => (items ?? []).map((item) => item.plain_text ?? '').join('').trim();

export function createNotionApi(token: string, fetchImpl: typeof fetch = (...args) => fetch(...args)) {
  async function call<T>(path: string, method: 'GET' | 'POST' | 'PATCH', body?: unknown, attempt = 0): Promise<T> {
    const response = await fetchImpl(`${NOTION}${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Notion-Version': '2022-06-28', 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const data = await response.json().catch(() => ({})) as { message?: string; code?: string; additional_data?: { rate_limit_reason?: string } };
    // Rate limits / overload: wait as told (Retry-After, ≤60 s per connection) and retry up to 3 times.
    // Writes are never retried on 5xx: Notion may already have saved them.
    if ((response.status === 429 || response.status === 529) && attempt < 3 && data.additional_data?.rate_limit_reason !== 'public_api_request_blocked') {
      const wait = Number(response.headers.get('Retry-After'));
      await sleep(Number.isFinite(wait) && wait > 0 ? Math.min(wait, 60) * 1000 : 1000 * 2 ** attempt + Math.random() * 400);
      return call<T>(path, method, body, attempt + 1);
    }
    if (!response.ok) {
      const multiSource = /data source/i.test(data.message ?? '');
      const hint = response.status === 401 ? ' Check the integration secret.' : response.status === 404 ? ' Share the database (or page) with your integration: ⋯ → Connections → Add connection.' : response.status === 429 ? ' Notion is rate-limiting; try again in a moment.' : multiSource ? ' This database has several data sources; pick a single-source database for clipping.' : '';
      throw new NotionError(`Notion: ${(data.message ?? `HTTP ${response.status}`).replace(/\.+$/, '')}.${hint}`, response.status, data.code);
    }
    return data as T;
  }

  /** Sends one batch; if Notion rejects it as invalid and it contains images, retries once with images as links. */
  async function sendBatch<T>(send: (children: NotionBlock[]) => Promise<T>, children: NotionBlock[]): Promise<T> {
    try { return await send(children); }
    catch (error) {
      if (error instanceof NotionError && error.status === 400 && children.some((block) => block.type === 'image')) return send(withoutImages(children));
      throw error;
    }
  }

  /** Validates the secret and names the workspace it belongs to (GET /v1/users/me → the integration's bot user). */
  async function me(): Promise<{ name: string; workspace?: string }> {
    const data = await call<{ name?: string; bot?: { workspace_name?: string } }>('/users/me', 'GET');
    return { name: data.name ?? 'Notion integration', ...(data.bot?.workspace_name ? { workspace: data.bot.workspace_name } : {}) };
  }

  async function searchDatabases(query = ''): Promise<NotionDatabase[]> {
    const data = await call<{ results: Array<{ id: string; url?: string; title?: Array<{ plain_text?: string }>; icon?: { type: string; emoji?: string } }> }>('/search', 'POST', { query, filter: { value: 'database', property: 'object' }, page_size: 50 });
    return data.results.map((db) => ({ id: db.id, title: plain(db.title) || 'Untitled database', ...(db.icon?.type === 'emoji' && db.icon.emoji ? { icon: db.icon.emoji } : {}), ...(db.url ? { url: db.url } : {}) }));
  }

  async function searchPages(query = ''): Promise<NotionPage[]> {
    const data = await call<{ results: Array<{ id: string; properties?: Record<string, { type: string; title?: Array<{ plain_text?: string }> }> }> }>('/search', 'POST', { query, filter: { value: 'page', property: 'object' }, page_size: 30 });
    return data.results.map((page) => ({ id: page.id, title: plain(Object.values(page.properties ?? {}).find((prop) => prop.type === 'title')?.title) || 'Untitled page' }));
  }

  async function getSchema(databaseId: string): Promise<DatabaseSchema> {
    const data = await call<{ id: string; title?: Array<{ plain_text?: string }>; properties: Record<string, { id: string; type: string; select?: { options: Array<{ name: string }> }; multi_select?: { options: Array<{ name: string }> } }> }>(`/databases/${databaseId}`, 'GET');
    return { id: data.id, title: plain(data.title) || 'Untitled database', properties: Object.entries(data.properties).map(([name, prop]) => ({ id: prop.id, name, type: prop.type, ...(prop.select || prop.multi_select ? { options: (prop.select ?? prop.multi_select)!.options.map((option) => option.name) } : {}) })) };
  }

  /** Creates a clipping database inside a page the integration can access. */
  async function createClipDatabase(parentPageId: string, title = 'MORPHIOSE Reading Hub'): Promise<NotionDatabase> {
    const data = await call<{ id: string; url?: string }>('/databases', 'POST', {
      parent: { type: 'page_id', page_id: parentPageId }, is_inline: false, icon: { type: 'emoji', emoji: '📡' }, title: richText(title),
      properties: {
        Title: { title: {} }, URL: { url: {} }, Tags: { multi_select: { options: [] } }, Type: { select: { options: ['article', 'newsletter', 'video', 'repository', 'job', 'webpage'].map((name) => ({ name })) } },
        Site: { rich_text: {} }, Author: { rich_text: {} }, Published: { date: {} }, Saved: { date: {} }, Summary: { rich_text: {} }, Status: { select: { options: ['To read', 'Reading', 'Done', 'Saved', 'Applied'].map((name) => ({ name })) } }, Cover: { url: {} },
      },
    });
    return { id: data.id, title, icon: '📡', ...(data.url ? { url: data.url } : {}) };
  }

  async function appendBlocks(blockId: string, blocks: NotionBlock[]): Promise<void> {
    for (const batch of batchBlocks(blocks)) await sendBatch((children) => call(`/blocks/${blockId}/children`, 'PATCH', { children }), batch);
  }

  /** Saves a clip as a database page. Returns the new page's id and URL. */
  async function clip(databaseId: string, clip: Clip, schema?: DatabaseSchema): Promise<{ id: string; url?: string; blocks: number }> {
    const resolved = schema ?? await getSchema(databaseId);
    const children = clipBlocks(clip);
    const [first = [], ...rest] = batchBlocks(children);
    const page = await sendBatch((batch) => call<{ id: string; url?: string }>('/pages', 'POST', {
      parent: { database_id: databaseId }, icon: { type: 'emoji', emoji: clip.type === 'job' ? '💼' : '📰' },
      ...(okUrl(clip.imageUrl) ? { cover: { type: 'external', external: { url: clip.imageUrl } } } : {}),
      properties: clipProperties(resolved, clip), children: batch,
    }), first);
    for (const batch of rest) await sendBatch((next) => call(`/blocks/${page.id}/children`, 'PATCH', { children: next }), batch);
    return { id: page.id, ...(page.url ? { url: page.url } : {}), blocks: children.length };
  }

  return { me, searchDatabases, searchPages, getSchema, createClipDatabase, appendBlocks, clip };
}
export type NotionApi = ReturnType<typeof createNotionApi>;

/* ── Pure helpers (unit-tested) ───────────────────────────────────────── */

const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
const pick = (schema: DatabaseSchema, type: string, pattern?: RegExp) => schema.properties.filter((prop) => prop.type === type).sort((a, b) => Number(pattern?.test(b.name) ?? 0) - Number(pattern?.test(a.name) ?? 0))[0];
const named = (schema: DatabaseSchema, type: string, pattern: RegExp) => schema.properties.find((prop) => prop.type === type && pattern.test(prop.name));

/** Maps a clip onto whatever properties the target database has (by type, then by name). */
export function clipProperties(schema: DatabaseSchema, clip: Clip): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  const title = pick(schema, 'title');
  if (title) properties[title.name] = { title: richText(clip.title.slice(0, 2000) || 'Untitled') };
  const url = pick(schema, 'url', /^(url|link|source|address)$/i);
  if (url && !/cover|image/i.test(url.name) && okUrl(clip.url)) properties[url.name] = { url: clip.url };
  const cover = named(schema, 'url', /cover|image|thumbnail/i);
  if (cover && okUrl(clip.imageUrl)) properties[cover.name] = { url: clip.imageUrl };
  const saved = named(schema, 'date', /saved|created|clipped|added|date/i);
  if (saved && !/publish/i.test(saved.name)) properties[saved.name] = { date: { start: iso(Date.now()) } };
  const published = named(schema, 'date', /publish/i);
  if (published && clip.publishedAt) properties[published.name] = { date: { start: iso(clip.publishedAt) } };
  const tags = pick(schema, 'multi_select', /tag|topic|label|categor/i);
  if (tags && clip.tags?.length) properties[tags.name] = { multi_select: [...new Set(clip.tags.map((tag) => tag.replace(/,/g, ' ').trim().slice(0, 100)).filter(Boolean))].slice(0, 12).map((name) => ({ name })) };
  const type = named(schema, 'select', /^type$|kind|format/i);
  if (type && clip.type) properties[type.name] = { select: { name: clip.type } };
  const status = named(schema, 'select', /status|state/i);
  if (status && status.options?.length) properties[status.name] = { select: { name: status.options.find((option) => /to read|inbox|new|saved/i.test(option)) ?? status.options[0]! } };
  for (const [pattern, value] of [[/^site|source name|publication|domain/i, clip.siteName], [/author|byline|writer/i, clip.author], [/summary|excerpt|description|abstract/i, clip.excerpt], [/note|comment/i, clip.note]] as const) {
    const prop = named(schema, 'rich_text', pattern);
    if (prop && value) properties[prop.name] = { rich_text: richText(value.slice(0, 2000)) };
  }
  return properties;
}

/** Page body: highlight, note, source bookmark, then the full article (or its summary). */
export function clipBlocks(clip: Clip): NotionBlock[] {
  const blocks: NotionBlock[] = [];
  if (clip.highlight) blocks.push({ object: 'block', type: 'callout', callout: { rich_text: richText(clip.highlight.slice(0, 2000)), icon: { type: 'emoji', emoji: '✂️' }, color: 'yellow_background' } });
  if (clip.note) blocks.push({ object: 'block', type: 'callout', callout: { rich_text: richText(clip.note.slice(0, 2000)), icon: { type: 'emoji', emoji: '💭' }, color: 'gray_background' } });
  if (okUrl(clip.url)) blocks.push({ object: 'block', type: 'bookmark', bookmark: { url: clip.url } });
  if (clip.via === 'freedium') blocks.push({ object: 'block', type: 'paragraph', paragraph: { rich_text: richText('Full text read through Freedium (Medium).', { italic: true }) } });
  blocks.push({ object: 'block', type: 'divider', divider: {} });
  const body = clip.html ? htmlToBlocks(clip.html) : [];
  if (body.length) blocks.push(...body);
  else if (clip.text || clip.excerpt) blocks.push({ object: 'block', type: 'paragraph', paragraph: { rich_text: richText((clip.text || clip.excerpt)!.slice(0, 20_000)).slice(0, 100) } });
  return blocks;
}
