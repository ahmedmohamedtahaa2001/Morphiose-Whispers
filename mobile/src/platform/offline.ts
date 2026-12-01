import type { Article, ArticleContent, OfflineMeta } from '../../../src/infra/storage/types';
import { db } from '../../../src/infra/storage/db';
import { extractAndStoreArticleContent } from '../../../src/features/reader/extract';
import { updateArticleState } from '../../../src/infra/storage/repositories';
import { validateSourceUrl } from '../../../src/core/source-url';

/** Reader content kept on the device for offline reading (images inlined as compressed data URLs). */
export type OfflineContent = ArticleContent & {
  offline?: boolean; offlineAt?: number; heroData?: string; heroInBody?: boolean;
  /** Approximate bytes on the device (text + images). */ offlineBytes?: number;
  /** Images kept vs. found, so the UI can say "12/14 images". */ offlineImages?: { kept: number; total: number };
};
export type OfflineEntry = { article: Article; meta: OfflineMeta };
export type Progress = (step: { phase: 'extracting' | 'images' | 'saving'; done?: number; total?: number }) => void;

const MAX_SOURCE_BYTES = 12_000_000; // refuse giant originals before decoding
const MAX_EDGE = 1280;               // downscale anything wider/taller than this
const QUALITY = 0.78;
const MAX_IMAGES = 40;
const CONCURRENCY = 4;
const TRACKER = /(pixel|tracker|beacon|analytics|doubleclick|facebook\.com\/tr|\/1x1|spacer\.gif|blank\.gif)/i;
const EVENT = 'morphiose-offline-changed';
const changed = () => window.dispatchEvent(new Event(EVENT));

/* ── Images ── */

async function fetchWithRetry(url: string, attempts = 2): Promise<Response | undefined> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(url, { headers: { Accept: 'image/avif,image/webp,image/*;q=0.9,*/*;q=0.5' } });
      if (response.ok) return response;
      if (response.status < 500) return undefined; // 4xx: no point retrying
    } catch { /* network blip: retry */ }
    await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
  }
  return undefined;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error); reader.readAsDataURL(blob); });
}

/** Downloads an image and re-encodes it at phone size (WebP, JPEG fallback). SVG/GIF are kept as-is. */
async function imageToDataUrl(url: string): Promise<string | undefined> {
  if (!validateSourceUrl(url).ok || TRACKER.test(url)) return undefined;
  const response = await fetchWithRetry(url);
  if (!response) return undefined;
  const raw = await response.blob().catch(() => undefined);
  if (!raw || raw.size < 200 || raw.size > MAX_SOURCE_BYTES) return undefined;
  const type = raw.type.startsWith('image/') ? raw.type : response.headers.get('content-type')?.split(';')[0] ?? '';
  if (type && !type.startsWith('image/')) return undefined;
  const blob = type && raw.type !== type ? new Blob([raw], { type }) : raw;
  if (/svg|gif/.test(type)) return blob.size < 1_500_000 ? blobToDataUrl(blob) : undefined;
  try {
    const bitmap = await createImageBitmap(blob);
    if (bitmap.width < 4 || bitmap.height < 4) { bitmap.close(); return undefined; } // tracking pixel
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const webp = canvas.toDataURL('image/webp', QUALITY);
    const encoded = webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', QUALITY);
    // Keep whichever is smaller: re-encoding an already small image can make it bigger.
    return encoded.length < blob.size * 1.37 ? encoded : blobToDataUrl(blob);
  } catch { return blob.size < 2_000_000 ? blobToDataUrl(blob) : undefined; }
}

/** Picks the best real image URL, including lazy-loading attributes and srcset. */
function bestSource(image: HTMLImageElement): string | undefined {
  const candidates = [image.getAttribute('data-src'), image.getAttribute('data-original'), image.getAttribute('data-lazy-src'), image.getAttribute('src')];
  const srcset = image.getAttribute('srcset') || image.getAttribute('data-srcset');
  if (srcset) {
    const options = srcset.split(',').map((part) => { const [url, size] = part.trim().split(/\s+/); return { url, width: Number.parseInt(size ?? '', 10) || 0 }; }).filter((option) => option.url);
    // Largest candidate that is still phone-sized, else the smallest one.
    const fit = options.filter((option) => option.width && option.width <= MAX_EDGE * 1.25).sort((a, b) => b.width - a.width)[0] ?? [...options].sort((a, b) => a.width - b.width)[0];
    if (fit?.url) candidates.unshift(fit.url);
  }
  return candidates.find((value): value is string => Boolean(value && /^https?:\/\//i.test(value)));
}

async function pool<T>(items: T[], worker: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => { while (next < items.length) await worker(items[next++]!); }));
}

async function inlineImages(html: string, onProgress?: Progress): Promise<{ html: string; kept: number; total: number }> {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  doc.querySelectorAll('picture source').forEach((source) => source.remove());
  const images = [...doc.querySelectorAll('img')];
  images.slice(MAX_IMAGES).forEach((image) => image.remove());
  const targets = images.slice(0, MAX_IMAGES);
  const cache = new Map<string, Promise<string | undefined>>(); // the same URL twice is downloaded once
  let done = 0; let kept = 0;
  onProgress?.({ phase: 'images', done: 0, total: targets.length });
  await pool(targets, async (image) => {
    const src = bestSource(image);
    ['srcset', 'data-srcset', 'data-src', 'data-original', 'data-lazy-src', 'loading', 'sizes'].forEach((name) => image.removeAttribute(name));
    let data: string | undefined;
    if (src) { if (!cache.has(src)) cache.set(src, imageToDataUrl(src)); data = await cache.get(src); }
    if (data) { image.setAttribute('src', data); kept += 1; }
    else {
      // No broken-image icons offline: drop the image (and an otherwise empty figure).
      const figure = image.closest('figure');
      image.remove();
      if (figure && !figure.querySelector('img') && !figure.textContent?.trim()) figure.remove();
    }
    done += 1; onProgress?.({ phase: 'images', done, total: targets.length });
  });
  return { html: doc.body.innerHTML, kept, total: targets.length };
}

/* ── Library ── */

export async function getOfflineContent(articleId: string): Promise<OfflineContent | undefined> {
  const content = await db.articleContent.get(articleId) as OfflineContent | undefined;
  return content?.offline ? content : undefined;
}

export async function listOfflineIds(): Promise<string[]> {
  return db.offlineMeta.toCollection().primaryKeys();
}

/** Newest first. Reads only the small index rows, never the article copies. */
export async function listOffline(): Promise<OfflineEntry[]> {
  const metas = await db.offlineMeta.orderBy('offlineAt').reverse().toArray();
  const articles = await db.articles.bulkGet(metas.map((meta) => meta.articleId));
  return metas.map((meta, index) => ({ meta, article: articles[index] })).filter((entry): entry is OfflineEntry => Boolean(entry.article));
}

/** A ~200px thumbnail, so list rows never decode full-size images. */
async function makeThumb(dataUrl?: string): Promise<string | undefined> {
  if (!dataUrl) return undefined;
  try {
    const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
    const scale = Math.min(1, 200 / Math.min(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas.toDataURL('image/webp', 0.7);
  } catch { return undefined; }
}

export function formatBytes(bytes = 0): string {
  return bytes < 1024 ? `${bytes} B` : bytes < 1_048_576 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1_048_576).toFixed(1)} MB`;
}

const inFlight = new Map<string, Promise<OfflineContent>>();
export function isDownloading(articleId: string): boolean { return inFlight.has(articleId); }

/**
 * Extract (or reuse) the clean article, download its images in parallel (retrying, skipping trackers,
 * resized to phone size), keep it on the phone and mark it saved so cleanup never removes it.
 * `force` re-downloads a fresh copy (e.g. the article was updated, or images were missing).
 */
export function downloadForOffline(article: Article, onProgress?: Progress, options: { force?: boolean } = {}): Promise<OfflineContent> {
  const running = inFlight.get(article.id);
  if (running) return running;
  const job = (async () => {
    const cached = await db.articleContent.get(article.id) as OfflineContent | undefined;
    if (cached?.offline && !options.force) return cached;
    onProgress?.({ phase: 'extracting' });
    // Inlined copies have lost their image URLs, so a re-download always starts from a fresh extraction.
    const reuse = !options.force && !cached?.offline && (cached?.html || cached?.text);
    const content: OfflineContent = reuse ? cached! : await extractAndStoreArticleContent(article.id, article.canonicalUrl);
    if (!content.html && !content.text?.trim()) throw new Error('This page has no readable text to save.');
    const heroUrl = article.imageUrl && validateSourceUrl(article.imageUrl).ok ? article.imageUrl : undefined;
    const heroInBody = Boolean(heroUrl && content.html?.includes(heroUrl));
    const [inlined, heroData] = await Promise.all([
      content.html ? inlineImages(content.html, onProgress) : Promise.resolve(undefined),
      heroUrl && !heroInBody ? imageToDataUrl(heroUrl) : Promise.resolve(undefined),
    ]);
    onProgress?.({ phase: 'saving' });
    const html = inlined?.html ?? content.html;
    const offlineBytes = (html?.length ?? 0) + (content.text?.length ?? 0) + (heroData?.length ?? 0);
    const stored: OfflineContent = { ...content, articleId: article.id, html, heroData, heroInBody, offline: true, offlineAt: Date.now(), offlineBytes, offlineImages: inlined ? { kept: inlined.kept, total: inlined.total } : undefined };
    const thumb = await makeThumb(heroData || html?.match(/<img[^>]+src="(data:image\/[^"]+)"/)?.[1]);
    await db.transaction('rw', db.articleContent, db.offlineMeta, async () => {
      await db.articleContent.put(stored);
      await db.offlineMeta.put({ articleId: article.id, offlineAt: stored.offlineAt!, bytes: offlineBytes, readingMinutes: content.readingMinutes, images: stored.offlineImages, thumb });
    });
    await updateArticleState(article.id, { saved: true });
    await enforceStorageCap(article.id).catch(() => undefined);
    changed();
    return stored;
  })().finally(() => inFlight.delete(article.id));
  inFlight.set(article.id, job);
  return job;
}

export async function removeOffline(articleId: string): Promise<void> {
  // Drop the whole copy (inlined images are heavy); the reader re-extracts online when needed.
  await db.transaction('rw', db.articleContent, db.offlineMeta, async () => { await db.articleContent.delete(articleId); await db.offlineMeta.delete(articleId); });
  changed();
}

export async function removeOfflineMany(articleIds: string[]): Promise<void> {
  await db.transaction('rw', db.articleContent, db.offlineMeta, async () => { await db.articleContent.bulkDelete(articleIds); await db.offlineMeta.bulkDelete(articleIds); });
  changed();
}

/** Downloads every saved, unread article that isn't offline yet, one at a time. Returns how many succeeded. */
export async function downloadAllSaved(onEach?: (done: number, total: number) => void): Promise<number> {
  const saved = (await db.articleStates.filter((state) => state.saved && state.state !== 'read' && state.state !== 'hidden').toArray()).map((state) => state.articleId);
  const already = new Set(await listOfflineIds());
  const articles = (await db.articles.bulkGet(saved.filter((id) => !already.has(id)))).filter((article): article is Article => Boolean(article));
  let ok = 0;
  for (const [index, article] of articles.entries()) {
    if (!navigator.onLine) break;
    if (await downloadForOffline(article).then(() => true, () => false)) ok += 1;
    onEach?.(index + 1, articles.length);
  }
  return ok;
}

const AUTO_KEY = 'offlineAutoDownload';
export async function getAutoDownload(): Promise<boolean> { return (await chrome.storage.local.get(AUTO_KEY))[AUTO_KEY] === true; }
export async function setAutoDownload(enabled: boolean): Promise<void> { await chrome.storage.local.set({ [AUTO_KEY]: enabled }); changed(); }

/** After each hourly sync: keep saved articles readable offline, when the user turned it on. Wi-Fi only. */
export async function autoDownloadSaved(): Promise<number> {
  if (!(await getAutoDownload()) || !navigator.onLine) return 0;
  const connection = (navigator as Navigator & { connection?: { type?: string; saveData?: boolean } }).connection;
  if (connection?.saveData || connection?.type === 'cellular') return 0;
  return downloadAllSaved();
}

const STORAGE_CAP = 300 * 1_048_576;
/** Keeps offline storage under the cap by dropping the oldest downloads you've already read (never unread ones). */
async function enforceStorageCap(keepId: string): Promise<void> {
  const entries = await db.offlineMeta.toArray();
  let total = entries.reduce((sum, entry) => sum + entry.bytes, 0);
  if (total <= STORAGE_CAP) return;
  const states = await db.articleStates.bulkGet(entries.map((entry) => entry.articleId));
  const readOldest = entries.filter((entry, index) => entry.articleId !== keepId && states[index]?.state === 'read').sort((a, b) => a.offlineAt - b.offlineAt);
  const drop: string[] = [];
  for (const entry of readOldest) { if (total <= STORAGE_CAP) break; drop.push(entry.articleId); total -= entry.bytes; }
  if (drop.length) await db.transaction('rw', db.articleContent, db.offlineMeta, async () => { await db.articleContent.bulkDelete(drop); await db.offlineMeta.bulkDelete(drop); });
}
