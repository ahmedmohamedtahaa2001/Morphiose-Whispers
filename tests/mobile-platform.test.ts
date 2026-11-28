import { beforeEach, describe, expect, it, vi } from 'vitest';

// The Android build routes every request through CapacitorHttp; these tests pin the bridge quirks.
const request = vi.fn();
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true },
  CapacitorHttp: { request: (options: unknown) => request(options) },
  registerPlugin: () => ({}),
}));

const { nativeFetch } = await import('../mobile/src/platform/native-fetch');
const { fetchFeed, fetchJson } = await import('../src/infra/http/client');
const { parseShare } = await import('../mobile/src/platform/native');

const b64 = (text: string) => btoa(String.fromCharCode(...new TextEncoder().encode(text)));

beforeEach(() => { request.mockReset(); });

describe('nativeFetch (CapacitorHttp → Response)', () => {
  it('decodes base64 bodies and keeps headers, so feed fetching works unchanged', async () => {
    const xml = '<rss><channel><title>Ünïcode feed</title></channel></rss>';
    request.mockResolvedValue({ status: 200, headers: { 'Content-Type': 'application/rss+xml; charset=utf-8', ETag: '"v1"' }, data: b64(xml), url: 'https://example.com/feed' });
    const result = await fetchFeed('https://example.com/feed', {}, { fetchImpl: nativeFetch });
    expect(result).toMatchObject({ kind: 'ok', text: xml, etag: '"v1"' });
    expect(request.mock.calls[0]![0]).toMatchObject({ url: 'https://example.com/feed', method: 'GET', responseType: 'arraybuffer', disableRedirects: true });
  });

  it('re-serializes JSON the bridge already parsed', async () => {
    request.mockResolvedValue({ status: 200, headers: { 'content-type': 'application/json' }, data: { jobs: [{ id: 1 }] } });
    const result = await fetchJson('https://api.example.com/jobs', {}, { fetchImpl: nativeFetch });
    expect(result).toMatchObject({ kind: 'ok', data: { jobs: [{ id: 1 }] } });
  });

  it('treats error bodies as plain text and surfaces the status', async () => {
    request.mockResolvedValue({ status: 429, headers: { 'Retry-After': '30' }, data: 'Too many requests' });
    const response = await nativeFetch('https://example.com/limited');
    expect(response.status).toBe(429);
    expect(await response.text()).toBe('Too many requests');
  });

  it('returns a body-less 304 for conditional requests', async () => {
    request.mockResolvedValue({ status: 304, headers: {}, data: '' });
    const result = await fetchFeed('https://example.com/feed', { etag: '"v1"' }, { fetchImpl: nativeFetch });
    expect(result).toEqual({ kind: 'not_modified', status: 304 });
    expect((request.mock.calls[0]![0] as { headers: Record<string, string> }).headers['if-none-match']).toBe('"v1"');
  });

  it('follows http → https redirects that HttpURLConnection refuses to follow', async () => {
    request
      .mockResolvedValueOnce({ status: 301, headers: { Location: 'https://example.com/feed.xml' }, data: '' })
      .mockResolvedValueOnce({ status: 200, headers: { 'Content-Type': 'text/xml' }, data: b64('<rss/>') });
    const response = await nativeFetch('http://example.com/feed');
    expect(await response.text()).toBe('<rss/>');
    expect(response.url).toBe('https://example.com/feed.xml');
    expect(request.mock.calls.map(([options]) => (options as { url: string }).url)).toEqual(['http://example.com/feed', 'https://example.com/feed.xml']);
  });

  it('sends POST bodies as strings (Gemini / Notion JSON)', async () => {
    request.mockResolvedValue({ status: 200, headers: { 'content-type': 'application/json' }, data: { ok: true } });
    await nativeFetch('https://api.notion.com/v1/pages', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ a: 1 }) });
    expect(request.mock.calls[0]![0]).toMatchObject({ method: 'POST', data: '{"a":1}', headers: { 'content-type': 'application/json' } });
  });

  it('rejects promptly when the caller aborts, even though the native call keeps running', async () => {
    request.mockReturnValue(new Promise(() => undefined));
    const controller = new AbortController();
    const pending = nativeFetch('https://slow.example.com', { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('parseShare (Android share target → capture fields)', () => {
  it('takes the browser title from the subject and the link from the text', () => {
    expect(parseShare({ subject: 'Checkout extensibility is GA', text: 'https://shopify.dev/changelog/checkout?utm_source=x' })).toEqual({ url: 'https://shopify.dev/changelog/checkout?utm_source=x', title: 'Checkout extensibility is GA' });
  });
  it('keeps a highlighted quote shared together with the link', () => {
    const parsed = parseShare({ subject: '', text: '"Long tasks from third-party apps dominate INP" https://web.dev/inp-in-the-wild.' });
    expect(parsed.url).toBe('https://web.dev/inp-in-the-wild');
    expect(parsed.highlight).toBe('Long tasks from third-party apps dominate INP');
    expect(parsed.title).toBeUndefined();
  });
  it('uses short unquoted text as the title when there is no subject', () => {
    expect(parseShare({ subject: '', text: 'Great read on pricing https://example.com/p' })).toEqual({ url: 'https://example.com/p', title: 'Great read on pricing' });
  });
  it('returns no url for plain text shares', () => {
    expect(parseShare({ subject: '', text: 'just a thought' }).url).toBeUndefined();
  });
});
