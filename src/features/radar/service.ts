import { db } from '../../infra/storage/db';
import type { HuntListing, HuntQuery, HuntSettings, HuntSourceState, HuntState, HuntStatus } from '../../infra/storage/types';
import { originPattern } from '../../infra/browser/permissions';
import { extractListings, visibleText } from './extract';
import { suggestChineseQuery } from './lexicon';
import { isRelevant, mergeListing, normalizeListing } from './listings';
import { clusterListings } from './cluster';
import { scoreClusters, type ScoredCandidate } from './score';
import { canRender, createTabRenderer, type PageRenderer } from './render';
import { RADAR_SOURCES, searchUrl, type RadarSourceDef } from './sources';

export function defaultHuntSettings(): HuntSettings {
  return { id: 'hunt', cnyPerUsd: 7.2, retailMin: 15, retailMax: 70, maxUnitCostUsd: 25, maxMoq: 500, pages: 1, queries: [] };
}

export async function ensureHuntDefaults(): Promise<{ settings: HuntSettings; sources: HuntSourceState[] }> {
  return db.transaction('rw', db.huntSettings, db.huntSources, async () => {
    for (const source of RADAR_SOURCES) if (!(await db.huntSources.get(source.id))) await db.huntSources.add({ id: source.id, enabled: true });
    let settings = await db.huntSettings.get('hunt');
    if (!settings) { settings = defaultHuntSettings(); await db.huntSettings.add(settings); }
    return { settings: { ...defaultHuntSettings(), ...settings }, sources: await db.huntSources.toArray() };
  });
}

export async function saveHuntSettings(settings: HuntSettings): Promise<void> { await db.huntSettings.put(settings); }

export function makeQuery(en: string, zh?: string): HuntQuery {
  const english = en.trim().replace(/\s+/g, ' ');
  const chinese = zh?.trim() || suggestChineseQuery(english);
  return { id: `q-${english.toLowerCase().replace(/[^a-z0-9㐀-鿿]+/g, '-')}`, en: english, ...(chinese ? { zh: chinese } : {}) };
}

/** Everything a scan would need to ask for in one permission prompt (it must run inside the click handler). */
export function permissionRequest(sourceIds: string[]): chrome.permissions.Permissions {
  const sources = RADAR_SOURCES.filter((source) => sourceIds.includes(source.id));
  const origins = [...new Set(sources.flatMap((source) => [source.homepage, ...(source.searchTemplate ? [source.searchTemplate.replace('{q}', 'x')] : [])]).map(originPattern))];
  const needsScripting = sources.some((source) => source.strategy !== 'http');
  return { origins, ...(needsScripting ? { permissions: ['scripting'] } : {}) };
}

/** Bot walls, matched against what the page shows, not its scripts (many normal pages mention "captcha" in code). */
export const BLOCKED = /captcha|slide to verify|drag the slider|verify you are human|access denied|forbidden|滑动验证|安全验证|访问验证|请完成验证|人机验证|访问暂时受限|访问受限|安全防护|请求过于频繁/i;
export function isBlockedPage(html: string): boolean { return BLOCKED.test(visibleText(html).slice(0, 4_000)); }

/** Reads the body and decodes it with the page's declared charset (53shop is GB2312, most stores UTF-8). */
export async function fetchHtml(url: string, fetchImpl: typeof fetch = fetch, timeoutMs = 20_000): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, { signal: controller.signal, redirect: 'follow', credentials: 'include', headers: { Accept: 'text/html,application/xhtml+xml' } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > 4_000_000) throw new Error('Page is too large.');
    const header = response.headers.get('content-type')?.match(/charset=([\w-]+)/i)?.[1];
    const sniffed = new TextDecoder('latin1').decode(buffer.slice(0, 4096)).match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1];
    const charset = (header ?? sniffed ?? 'utf-8').toLowerCase().replace(/^gb2312$/, 'gbk');
    try { return new TextDecoder(charset).decode(buffer); } catch { return new TextDecoder('utf-8').decode(buffer); }
  } catch (error) {
    throw new Error(controller.signal.aborted ? 'Timed out' : error instanceof Error ? error.message : 'Network error');
  } finally { clearTimeout(timer); }
}

export type ScanProgress = { done: number; total: number; label: string };
export type SourceOutcome = { sourceId: string; query: string; status: NonNullable<HuntSourceState['lastStatus']>; count: number; message?: string; /** Results dropped as unrelated to the keyword. */ offTopic?: number };
export type ScanOptions = {
  queries: HuntQuery[]; sourceIds?: string[]; now?: number; fetchImpl?: typeof fetch; renderer?: PageRenderer;
  onProgress?: (progress: ScanProgress) => void; signal?: AbortSignal;
};

async function pageHtml(source: RadarSourceDef, query: string, options: ScanOptions, getRenderer: () => PageRenderer): Promise<{ html: string; url: string; searchBoxMissing?: boolean }> {
  if (source.strategy === 'http') {
    const url = searchUrl(source, query)!;
    let html: string | undefined;
    try {
      html = await fetchHtml(url, options.fetchImpl);
      if (!isBlockedPage(html)) return { html, url };
    } catch (error) {
      // 403/429 to a direct request often means "looks like a bot"; a real tab with the user's session usually passes.
      if (!(error instanceof Error && /HTTP (?:403|429|503)/.test(error.message)) || !canFallBack(options)) throw error;
    }
    if (!canFallBack(options)) return { html: html ?? '', url };
    return getRenderer().renderUrl(url);
  }
  const renderer = getRenderer();
  if (source.strategy === 'render-url') return renderer.renderUrl(searchUrl(source, query)!);
  return renderer.renderSearchForm(source.homepage, query);
}

const canFallBack = (options: ScanOptions) => Boolean(options.renderer) || (!options.fetchImpl && canRender());

/**
 * One scan: every enabled store × every query. Stores fail independently.
 * Each result page is extracted, normalised and merged into stored listings
 * (which builds the history momentum is measured from).
 */
export async function scanHunt(options: ScanOptions): Promise<SourceOutcome[]> {
  const now = options.now ?? Date.now();
  const { settings, sources: states } = await ensureHuntDefaults();
  const enabled = new Set(states.filter((state) => state.enabled).map((state) => state.id));
  const sources = RADAR_SOURCES.filter((source) => (options.sourceIds ? options.sourceIds.includes(source.id) : enabled.has(source.id)));
  const jobs = options.queries.flatMap((query) => sources.map((source) => ({ query, source })));
  const outcomes: SourceOutcome[] = [];
  let renderer = options.renderer;
  const getRenderer = () => {
    if (!renderer) { if (!canRender()) throw new Error('Rendering needs the installed extension with the scripting permission.'); renderer = createTabRenderer(); }
    return renderer;
  };
  let done = 0;
  try {
    for (const { query, source } of jobs) {
      if (options.signal?.aborted) break;
      options.onProgress?.({ done, total: jobs.length, label: `${source.name} · ${query.en}` });
      const localized = source.language === 'zh' ? query.zh : query.en;
      let outcome: SourceOutcome;
      if (!localized) outcome = { sourceId: source.id, query: query.id, status: 'skipped', count: 0, message: 'Add a Chinese keyword to search this store' };
      else {
        try {
          const page = await pageHtml(source, localized, options, getRenderer);
          const raws = page.searchBoxMissing ? [] : extractListings(page.html, page.url, source.hints);
          const host = new URL(source.homepage).hostname;
          if (!raws.length) {
            const blocked = isBlockedPage(page.html);
            outcome = blocked
              ? { sourceId: source.id, query: query.id, status: 'blocked', count: 0, message: `${host} showed a bot check: open it in this browser, pass the check (or log in), then rescan` }
              : { sourceId: source.id, query: query.id, status: page.searchBoxMissing ? 'error' : 'empty', count: 0, message: page.searchBoxMissing ? 'Could not find the site search box' : `No products on the results page (${host} may need you to log in, or found nothing for "${localized}")` };
          } else {
            const fresh = raws.map((raw) => normalizeListing(raw, { sourceId: source.id, query: query.id, pageSize: raws.length, cnyPerUsd: settings.cnyPerUsd, now }));
            const relevant = fresh.filter((listing) => isRelevant(listing, query));
            await db.transaction('rw', db.huntListings, async () => {
              // First time this store answered this query: everything found is the baseline, not a "new" signal.
              const firstScan = (await db.huntListings.where('sourceId').equals(source.id).filter((listing) => listing.query === query.id).count()) === 0;
              const existing = await db.huntListings.bulkGet(relevant.map((listing) => listing.id));
              await db.huntListings.bulkPut(relevant.map((listing, index) => mergeListing(existing[index], listing, { baseline: firstScan })));
            });
            const offTopic = fresh.length - relevant.length;
            outcome = relevant.length
              ? { sourceId: source.id, query: query.id, status: 'ok', count: relevant.length, offTopic }
              : { sourceId: source.id, query: query.id, status: 'empty', count: 0, offTopic, message: `All ${fresh.length} results were unrelated to "${localized}": this store may not carry it` };
          }
        } catch (error) {
          outcome = { sourceId: source.id, query: query.id, status: 'error', count: 0, message: error instanceof Error ? error.message : 'Failed' };
        }
      }
      outcomes.push(outcome);
      done += 1;
      // Be polite: one request at a time with a short pause.
      if (done < jobs.length && !options.fetchImpl) await new Promise((resolve) => setTimeout(resolve, 700));
    }
  } finally { await renderer?.close(); }
  // Roll per-query outcomes up into store health.
  for (const source of sources) {
    const mine = outcomes.filter((outcome) => outcome.sourceId === source.id);
    if (!mine.length) continue;
    const count = mine.reduce((sum, outcome) => sum + outcome.count, 0);
    const worst = mine.find((outcome) => outcome.status === 'blocked') ?? mine.find((outcome) => outcome.status === 'error') ?? mine.find((outcome) => outcome.status === 'empty') ?? mine.find((outcome) => outcome.status === 'skipped');
    const status = count ? 'ok' : worst?.status ?? 'empty';
    const previous = await db.huntSources.get(source.id);
    const offTopic = mine.reduce((sum, outcome) => sum + (outcome.offTopic ?? 0), 0);
    await db.huntSources.put({ id: source.id, enabled: previous?.enabled ?? true, lastScanAt: now, lastCount: count, lastStatus: status, lastOffTopic: offTopic, ...(status !== 'ok' && worst?.message ? { lastError: worst.message } : {}) });
  }
  const scanned = new Set(options.queries.map((query) => query.id));
  await db.huntSettings.put({ ...settings, queries: settings.queries.map((query) => (scanned.has(query.id) ? { ...query, lastScannedAt: now } : query)) });
  return outcomes;
}

export type HuntBoard = { candidates: ScoredCandidate[]; states: Record<string, HuntState>; listingCount: number };

export async function loadHuntBoard(options: { queryIds?: string[]; now?: number } = {}): Promise<HuntBoard> {
  const { settings } = await ensureHuntDefaults();
  const all = await db.huntListings.toArray();
  const listings: HuntListing[] = options.queryIds?.length ? all.filter((listing) => options.queryIds!.includes(listing.query)) : all;
  const candidates = scoreClusters(clusterListings(listings), { settings, now: options.now ?? Date.now() });
  const states = Object.fromEntries((await db.huntStates.toArray()).map((state) => [state.candidateId, state]));
  return { candidates, states, listingCount: listings.length };
}

export async function setCandidateStatus(candidateId: string, status: HuntStatus | null, note?: string): Promise<void> {
  if (!status) { await db.huntStates.delete(candidateId); return; }
  await db.huntStates.put({ candidateId, status, ...(note ? { note } : {}), updatedAt: Date.now() });
}

export async function clearQueryListings(queryId: string): Promise<void> { await db.huntListings.where('query').equals(queryId).delete(); }

const csvCell = (value: unknown) => { const text = value === undefined || value === null ? '' : String(value); return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text; };
export function candidatesToCsv(candidates: ScoredCandidate[]): string {
  const header = ['score', 'tier', 'confidence', 'title', 'unit_cost_usd', 'est_retail_usd', 'est_profit_usd', 'moq_min', 'stores', 'suppliers', 'sales_total', 'risks', 'best_listing'];
  const rows = candidates.map((candidate) => [candidate.score, candidate.tier, candidate.confidence, candidate.title, candidate.economics.costUsd?.toFixed(2), candidate.economics.retailUsd?.toFixed(2), candidate.economics.profitUsd?.toFixed(2), candidate.stats.moqMin, candidate.stats.platforms.join(' '), candidate.stats.suppliers, candidate.stats.salesTotal, candidate.risks.map((risk) => risk.risk).join(' '), candidate.listings[0]?.url]);
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');
}
