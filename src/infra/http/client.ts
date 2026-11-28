export type HttpCache = { etag?: string; lastModified?: string };
export type FetchResult = { kind: 'ok'; text: string; status: 200; etag?: string; lastModified?: string } | { kind: 'not_modified'; status: 304 } | { kind: 'error'; status?: number; code: 'timeout' | 'too_large' | 'network' | 'http' | 'content_type'; message: string; retryAfterMs?: number };
export type JsonFetchResult = { kind: 'ok'; status: number; data: unknown; etag?: string; lastModified?: string } | { kind: 'not_modified'; status: 304 } | { kind: 'error'; status?: number; code: 'timeout' | 'too_large' | 'network' | 'http' | 'invalid_json'; message: string };

const MAX_BYTES = 1_500_000;
const DEFAULT_TIMEOUT_MS = 12_000;

export async function fetchJson(url: string, init: RequestInit = {}, options: { timeoutMs?: number; maxBytes?: number; fetchImpl?: typeof fetch; etag?: string; lastModified?: string } = {}): Promise<JsonFetchResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    let response: Response;
    const normalizedHeaders = new Headers(init.headers);
    if (options.etag) normalizedHeaders.set('If-None-Match', options.etag);
    if (options.lastModified) normalizedHeaders.set('If-Modified-Since', options.lastModified);
    const headers: Record<string, string> = {};
    normalizedHeaders.forEach((value, key) => { headers[key] = value; });
    try { response = await fetchImpl(url, { ...init, headers, signal: controller.signal }); }
    catch (error) { return { kind: 'error', code: controller.signal.aborted ? 'timeout' : 'network', message: controller.signal.aborted ? 'Request timed out.' : `Request failed: ${error instanceof Error ? error.message : 'network error'}` }; }
    if (response.status === 304) return { kind: 'not_modified', status: 304 };
    const text = await readBounded(response, options.maxBytes ?? 256_000);
    if (text === null) return { kind: 'error', status: response.status, code: 'too_large', message: 'Response exceeded the maximum allowed size.' };
    if (!response.ok) return { kind: 'error', status: response.status, code: 'http', message: `Request returned HTTP ${response.status}.` };
    try { return { kind: 'ok', status: response.status, data: JSON.parse(text) as unknown, ...(response.headers.get('ETag') ? { etag: response.headers.get('ETag')! } : {}), ...(response.headers.get('Last-Modified') ? { lastModified: response.headers.get('Last-Modified')! } : {}) }; }
    catch { return { kind: 'error', status: response.status, code: 'invalid_json', message: 'The response was not valid JSON.' }; }
  } finally { clearTimeout(timeout); }
}

function retryAfterMs(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
}

async function readBounded(response: Response, maxBytes: number): Promise<string | null> {
  if (!response.body) {
    const text = await response.text();
    return new TextEncoder().encode(text).byteLength > maxBytes ? null : text;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > maxBytes) { await reader.cancel(); return null; }
      chunks.push(next.value);
    }
  } finally { reader.releaseLock(); }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(result);
}

export async function fetchFeed(url: string, cache: HttpCache = {}, options: { timeoutMs?: number; maxBytes?: number; fetchImpl?: typeof fetch } = {}): Promise<FetchResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    let response: Response;
    try { response = await fetchImpl(url, { signal: controller.signal, headers: { Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9', ...(cache.etag ? { 'If-None-Match': cache.etag } : {}), ...(cache.lastModified ? { 'If-Modified-Since': cache.lastModified } : {}) }, redirect: 'follow' }); }
    catch (error) { return { kind: 'error', code: controller.signal.aborted ? 'timeout' : 'network', message: controller.signal.aborted ? 'Feed request timed out.' : `Feed request failed: ${error instanceof Error ? error.message : 'network error'}` }; }
    if (response.status === 304) return { kind: 'not_modified', status: 304 };
    if (!response.ok) return { kind: 'error', status: response.status, code: 'http', message: `Feed returned HTTP ${response.status}.`, retryAfterMs: retryAfterMs(response.headers.get('Retry-After')) };
    const contentType = response.headers.get('content-type')?.toLocaleLowerCase() ?? '';
    if (contentType && !/(xml|rss|atom|text\/plain|text\/html)/.test(contentType)) return { kind: 'error', status: response.status, code: 'content_type', message: `Unsupported feed content type: ${contentType}.` };
    const text = await readBounded(response, options.maxBytes ?? MAX_BYTES);
    if (text === null) return { kind: 'error', status: response.status, code: 'too_large', message: 'Feed response exceeded the maximum allowed size.' };
    const etag = response.headers.get('ETag') ?? undefined;
    const lastModified = response.headers.get('Last-Modified') ?? undefined;
    return { kind: 'ok', text, status: 200, ...(etag ? { etag } : {}), ...(lastModified ? { lastModified } : {}) };
  } finally { clearTimeout(timeout); }
}
