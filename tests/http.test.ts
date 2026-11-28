import { describe, expect, it, vi } from 'vitest';
import { fetchFeed, fetchJson } from '../src/infra/http/client';

function response(body: string, init: ResponseInit = {}) { return new Response(body, { status: 200, headers: { 'content-type': 'application/rss+xml', ...init.headers }, ...init }); }

describe('feed HTTP client', () => {
  it('sends conditional headers and returns cache metadata', async () => { const fetchImpl = vi.fn().mockResolvedValue(response('<rss/>', { headers: { ETag: 'v1', 'Last-Modified': 'today' } })); const result = await fetchFeed('https://example.com/feed', { etag: 'old', lastModified: 'yesterday' }, { fetchImpl }); expect(fetchImpl).toHaveBeenCalledWith('https://example.com/feed', expect.objectContaining({ headers: expect.objectContaining({ 'If-None-Match': 'old', 'If-Modified-Since': 'yesterday' }) })); expect(result).toMatchObject({ kind: 'ok', etag: 'v1', lastModified: 'today' }); });
  it('handles 304, 429 retry hints, unsupported content, and oversized bodies', async () => { expect(await fetchFeed('https://example.com/feed', {}, { fetchImpl: vi.fn().mockResolvedValue(new Response(null, { status: 304 })) })).toEqual({ kind: 'not_modified', status: 304 }); expect(await fetchFeed('https://example.com/feed', {}, { fetchImpl: vi.fn().mockResolvedValue(new Response('busy', { status: 429, headers: { 'Retry-After': '4' } })) })).toMatchObject({ kind: 'error', code: 'http', status: 429, retryAfterMs: 4000 }); expect(await fetchFeed('https://example.com/feed', {}, { fetchImpl: vi.fn().mockResolvedValue(new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })) })).toMatchObject({ kind: 'error', code: 'content_type' }); expect(await fetchFeed('https://example.com/feed', {}, { maxBytes: 3, fetchImpl: vi.fn().mockResolvedValue(response('12345')) })).toMatchObject({ kind: 'error', code: 'too_large' }); });
  it('maps aborts to timeout diagnostics', async () => { const fetchImpl = vi.fn((_url: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_, reject) => { init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))); })); await expect(fetchFeed('https://example.com/feed', {}, { timeoutMs: 1, fetchImpl })).resolves.toMatchObject({ kind: 'error', code: 'timeout' }); });
  it('allows HTML responses for safe feed autodiscovery', async () => { const result = await fetchFeed('https://example.com', {}, { fetchImpl: vi.fn().mockResolvedValue(new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html' } })) }); expect(result).toMatchObject({ kind: 'ok', text: '<html></html>' }); });
});

describe('JSON HTTP caching', () => {
  it('sends conditional validators and handles a 304 without reparsing', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(new Response('{"jobs":[]}', { status: 200, headers: { 'content-type': 'application/json', ETag: 'jobs-v1', 'Last-Modified': 'yesterday' } })).mockResolvedValueOnce(new Response(null, { status: 304 }));
    const first = await fetchJson('https://api.example/jobs', {}, { fetchImpl });
    expect(first).toMatchObject({ kind: 'ok', etag: 'jobs-v1', lastModified: 'yesterday' });
    const second = await fetchJson('https://api.example/jobs', {}, { fetchImpl, etag: first.kind === 'ok' ? first.etag : undefined, lastModified: first.kind === 'ok' ? first.lastModified : undefined });
    expect(second).toEqual({ kind: 'not_modified', status: 304 });
    expect(fetchImpl.mock.calls[1]?.[1]).toMatchObject({ headers: expect.objectContaining({ 'if-none-match': 'jobs-v1', 'if-modified-since': 'yesterday' }) });
  });
});
