import { Capacitor, CapacitorHttp } from '@capacitor/core';

/**
 * A `fetch` that goes through Android's native HTTP stack.
 *
 * The extension relied on host permissions to read feeds, job boards, Notion and
 * Gemini cross-origin. Inside a WebView those requests would hit CORS, so on
 * device every request is routed through CapacitorHttp and re-wrapped as a
 * standard `Response`. The feature code (`infra/http/client`, radar, Notion,
 * Gemini) keeps calling plain `fetch` and never knows the difference.
 *
 * Bridge quirks handled here (see HttpRequestHandler.readData):
 *  - JSON content types are returned pre-parsed as objects,
 *  - error bodies (status >= 400) are returned as plain strings,
 *  - everything else is base64 when `responseType: 'arraybuffer'`.
 */

const NULL_BODY_STATUS = new Set([101, 103, 204, 205, 304]);
const DEFAULT_TIMEOUT_MS = 20_000;

function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value.replace(/\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function headersToRecord(headers: HeadersInit | undefined): Record<string, string> {
  const record: Record<string, string> = {};
  new Headers(headers).forEach((value, key) => { record[key] = value; });
  return record;
}

async function bodyToString(body: BodyInit | null | undefined): Promise<string | undefined> {
  if (body === undefined || body === null) return undefined;
  if (typeof body === 'string') return body;
  if (body instanceof URLSearchParams) return body.toString();
  if (body instanceof Blob) return body.text();
  if (body instanceof ArrayBuffer) return new TextDecoder().decode(body);
  if (ArrayBuffer.isView(body)) return new TextDecoder().decode(body);
  return String(body);
}

function abortError(): DOMException { return new DOMException('The operation was aborted.', 'AbortError'); }

export const nativeFetch: typeof fetch = async (input, init = {}) => {
  const request = input instanceof Request ? input : undefined;
  const url = request ? request.url : input instanceof URL ? input.href : String(input);
  const signal = init.signal ?? request?.signal ?? undefined;
  if (signal?.aborted) throw abortError();

  // Same-origin app assets (and data/blob URLs) never need the native stack.
  if (!/^https?:\/\//i.test(url) || url.startsWith(window.location.origin)) return window.__morphioseWebFetch(input, init);

  let method = (init.method ?? request?.method ?? 'GET').toUpperCase();
  const headers = headersToRecord(init.headers ?? request?.headers);
  if (!Object.keys(headers).some((key) => key.toLowerCase() === 'user-agent')) headers['User-Agent'] = navigator.userAgent.replace(/; wv\)/, ')');
  let data = method === 'GET' || method === 'HEAD' ? undefined : await bodyToString(init.body ?? (request ? await request.clone().text() : undefined));
  const followRedirects = init.redirect !== 'manual' && init.redirect !== 'error';

  // HttpURLConnection never follows redirects across protocols (http → https is
  // common for feeds), so redirects are followed here, up to 5 hops.
  let target = url;
  let response: Awaited<ReturnType<typeof CapacitorHttp.request>>;
  for (let hop = 0; ; hop += 1) {
    const native = CapacitorHttp.request({
      url: target,
      method,
      headers,
      ...(data !== undefined ? { data } : {}),
      responseType: 'arraybuffer',
      connectTimeout: DEFAULT_TIMEOUT_MS,
      readTimeout: DEFAULT_TIMEOUT_MS,
      disableRedirects: true,
      shouldEncodeUrlParams: false,
    });
    // The native request cannot be cancelled mid-flight, but callers' timeouts and
    // Stop buttons must still resolve promptly, so we race it against the signal.
    response = await new Promise<Awaited<typeof native>>((resolve, reject) => {
      const onAbort = () => reject(abortError());
      signal?.addEventListener('abort', onAbort, { once: true });
      native.then(resolve, (error: unknown) => reject(new TypeError(error instanceof Error ? error.message : 'Network request failed'))).finally(() => signal?.removeEventListener('abort', onAbort));
    });
    const location = Object.entries(response.headers ?? {}).find(([key]) => key.toLowerCase() === 'location')?.[1];
    if (!followRedirects || ![301, 302, 303, 307, 308].includes(response.status) || !location) break;
    if (hop >= 5) throw new TypeError('Too many redirects');
    target = new URL(String(location), target).href;
    if (response.status === 303 || ((response.status === 301 || response.status === 302) && method === 'POST')) { method = 'GET'; data = undefined; }
  }

  // `new Response` only accepts 200–599.
  const status = response.status && response.status >= 200 && response.status <= 599 ? response.status : 200;
  const responseHeaders = new Headers();
  for (const [key, value] of Object.entries(response.headers ?? {})) {
    if (key && value !== undefined && value !== null) { try { responseHeaders.set(key, String(value)); } catch { /* skip invalid header names */ } }
  }

  let bytes: Uint8Array<ArrayBuffer>;
  const raw: unknown = response.data;
  if (raw === undefined || raw === null || raw === '') bytes = new Uint8Array();
  else if (typeof raw !== 'string') bytes = new TextEncoder().encode(JSON.stringify(raw));
  else if (status >= 400) bytes = new TextEncoder().encode(raw);
  else { try { bytes = base64ToBytes(raw); } catch { bytes = new TextEncoder().encode(raw); } }

  const result = new Response(NULL_BODY_STATUS.has(status) ? null : bytes, { status, headers: responseHeaders });
  Object.defineProperty(result, 'url', { value: response.url || target });
  Object.defineProperty(result, 'redirected', { value: target !== url });
  return result;
};

declare global {
  interface Window { __morphioseWebFetch: typeof fetch }
}

/** Swap the global fetch for the native one on device; keep the browser fetch in web previews. */
export function installNativeFetch(): void {
  window.__morphioseWebFetch = window.fetch.bind(window);
  if (!Capacitor.isNativePlatform()) return;
  window.fetch = nativeFetch;
}
