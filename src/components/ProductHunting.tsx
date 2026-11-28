import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, Crosshair, Download, Eye, EyeOff, FlaskConical, Plus, RefreshCw, Search, ShieldAlert, Square, Trash2, X } from 'lucide-react';
import { Button, EmptyState } from './ui';
import type { HuntQuery, HuntSettings, HuntSourceState, HuntState, HuntStatus } from '../infra/storage/types';
import { candidatesToCsv, clearQueryListings, defaultHuntSettings, ensureHuntDefaults, loadHuntBoard, makeQuery, permissionRequest, saveHuntSettings, scanHunt, setCandidateStatus, type ScanProgress } from '../features/radar/service';
import { RADAR_SOURCES } from '../features/radar/sources';
import { suggestChineseQuery } from '../features/radar/lexicon';
import type { ScoredCandidate, Tier } from '../features/radar/score';
import { db } from '../infra/storage/db';

const TIERS: Array<{ id: Tier | 'all'; label: string }> = [{ id: 'all', label: 'All' }, { id: 'winning', label: 'Winning' }, { id: 'promising', label: 'Promising' }, { id: 'watch', label: 'Watch' }, { id: 'skip', label: 'Skip' }];
const TIER_LABEL: Record<Tier, string> = { winning: 'Winning candidate', promising: 'Promising', watch: 'Watch', skip: 'Skip' };
const SEEDS = ['magnetic phone holder', 'pet hair remover', 'led sunset lamp', 'posture corrector', 'kitchen gadget', 'car organizer', 'neck fan', 'claw clip', 'resistance band', 'knit dress'];
const STRATEGY_LABEL = { http: 'Direct', 'render-url': 'Browser tab', 'render-form': 'Site search' } as const;
type Sort = 'score' | 'profit' | 'demand' | 'newest';
const usd = (value?: number) => value === undefined ? '—' : `$${value < 10 ? value.toFixed(2) : Math.round(value)}`;
const sourceName = (id: string) => RADAR_SOURCES.find((source) => source.id === id)?.name ?? id;
function safeUrl(value: string): boolean { try { return /^https?:$/.test(new URL(value).protocol); } catch { return false; } }

export function ProductHunting() {
  const [settings, setSettings] = useState<HuntSettings>(defaultHuntSettings());
  const [sources, setSources] = useState<HuntSourceState[]>([]);
  const [candidates, setCandidates] = useState<ScoredCandidate[]>([]);
  const [states, setStates] = useState<Record<string, HuntState>>({});
  const [listingCount, setListingCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState<ScanProgress | null>(null);
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null);
  const [form, setForm] = useState({ en: '', zh: '' });
  const [activeQuery, setActiveQuery] = useState<string>('all');
  const [tier, setTier] = useState<Tier | 'all'>('all');
  const [sort, setSort] = useState<Sort>('score');
  const [text, setText] = useState('');
  const [maxCost, setMaxCost] = useState('');
  const [showDismissed, setShowDismissed] = useState(false);
  const [onlyWatched, setOnlyWatched] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const abort = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    try {
      const defaults = await ensureHuntDefaults();
      setSettings(defaults.settings); setSources(defaults.sources);
      const board = await loadHuntBoard(activeQuery === 'all' ? {} : { queryIds: [activeQuery] });
      setCandidates(board.candidates); setStates(board.states); setListingCount(board.listingCount);
    } catch (error) { setStatus({ text: error instanceof Error ? error.message : 'Could not load Product Hunting data.', error: true }); }
    finally { setLoading(false); }
  }, [activeQuery]);
  useEffect(() => { void load(); }, [load]);

  async function updateSettings(patch: Partial<HuntSettings>) { const next = { ...settings, ...patch }; setSettings(next); await saveHuntSettings(next); }

  async function addQuery(event: FormEvent) {
    event.preventDefault();
    if (!form.en.trim()) return;
    const query = makeQuery(form.en, form.zh);
    if (settings.queries.some((existing) => existing.id === query.id)) { setStatus({ text: `"${query.en}" is already on your list.` }); return; }
    await updateSettings({ queries: [...settings.queries, query] });
    setForm({ en: '', zh: '' });
    setStatus({ text: query.zh ? `Added "${query.en}" · Chinese stores will search "${query.zh}".` : `Added "${query.en}". Chinese-only stores need a Chinese keyword; edit it below.` });
  }
  async function removeQuery(query: HuntQuery) {
    await updateSettings({ queries: settings.queries.filter((item) => item.id !== query.id) });
    await clearQueryListings(query.id);
    if (activeQuery === query.id) setActiveQuery('all'); else await load();
  }
  async function editChinese(query: HuntQuery, zh: string) {
    await updateSettings({ queries: settings.queries.map((item) => item.id === query.id ? { ...item, zh: zh.trim() || undefined } as HuntQuery : item) });
  }
  async function toggleSource(id: string) {
    const current = sources.find((source) => source.id === id);
    const next = { ...(current ?? { id }), enabled: !(current?.enabled ?? true) } as HuntSourceState;
    await db.huntSources.put(next);
    setSources((items) => items.map((item) => item.id === id ? next : item));
  }

  async function scan(only?: HuntQuery) {
    const queries = only ? [only] : settings.queries;
    if (!queries.length) { setStatus({ text: 'Add at least one product keyword to hunt.', error: true }); return; }
    const enabledIds = sources.filter((source) => source.enabled).map((source) => source.id);
    if (!enabledIds.length) { setStatus({ text: 'Turn on at least one store.', error: true }); return; }
    // Permission prompt must happen synchronously inside the click.
    if (typeof globalThis.chrome?.permissions?.request === 'function') {
      const granted = await chrome.permissions.request(permissionRequest(enabledIds)).catch(() => false);
      if (!granted) { setStatus({ text: 'Store access was not granted, so nothing was scanned.', error: true }); return; }
    }
    abort.current = new AbortController();
    setProgress({ done: 0, total: queries.length * enabledIds.length, label: 'Starting…' }); setStatus(null);
    try {
      const outcomes = await scanHunt({ queries, sourceIds: enabledIds, onProgress: setProgress, signal: abort.current.signal });
      const found = outcomes.reduce((sum, outcome) => sum + outcome.count, 0);
      const problems = outcomes.filter((outcome) => outcome.status !== 'ok').length;
      setStatus({ text: `Scan complete · ${found} listings read from ${new Set(outcomes.filter((outcome) => outcome.count).map((outcome) => outcome.sourceId)).size} stores${problems ? ` · ${problems} store searches need attention (see Stores)` : ''}.`, error: !found });
    } catch (error) { setStatus({ text: error instanceof Error ? error.message : 'Scan failed.', error: true }); }
    finally { setProgress(null); abort.current = null; await load(); }
  }

  async function mark(candidate: ScoredCandidate, next: HuntStatus) {
    const value = states[candidate.id]?.status === next ? null : next;
    await setCandidateStatus(candidate.id, value);
    setStates((current) => { const copy = { ...current }; if (value) copy[candidate.id] = { candidateId: candidate.id, status: value, updatedAt: Date.now() }; else delete copy[candidate.id]; return copy; });
  }

  function exportCsv() {
    const blob = new Blob([candidatesToCsv(visible)], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `product-hunting-${new Date().toISOString().slice(0, 10)}.csv`; link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1_000);
  }

  const visible = useMemo(() => {
    const needle = text.trim().toLowerCase(); const cap = Number(maxCost);
    const list = candidates.filter((candidate) => {
      const state = states[candidate.id]?.status;
      if (state === 'dismissed' && !showDismissed) return false;
      if (onlyWatched && state !== 'watching' && state !== 'testing') return false;
      if (tier !== 'all' && candidate.tier !== tier) return false;
      if (cap > 0 && (candidate.economics.costUsd ?? Infinity) > cap) return false;
      if (needle && !candidate.listings.some((listing) => listing.title.toLowerCase().includes(needle))) return false;
      return true;
    });
    const factor = (candidate: ScoredCandidate, key: string) => candidate.factors.find((item) => item.key === key)?.value ?? 0;
    if (sort === 'profit') list.sort((a, b) => (b.economics.profitUsd ?? -Infinity) - (a.economics.profitUsd ?? -Infinity));
    if (sort === 'demand') list.sort((a, b) => factor(b, 'demand') - factor(a, 'demand'));
    if (sort === 'newest') list.sort((a, b) => b.stats.firstSeenAt - a.stats.firstSeenAt);
    return list;
  }, [candidates, states, showDismissed, onlyWatched, tier, maxCost, text, sort]);
  const counts = useMemo(() => Object.fromEntries(TIERS.map((item) => [item.id, item.id === 'all' ? candidates.length : candidates.filter((candidate) => candidate.tier === item.id).length])), [candidates]);
  const suggestion = form.en && !form.zh ? suggestChineseQuery(form.en) : undefined;

  return <main id="main-content" className="main-content opportunities-page hunt-page">
    <header className="opportunities-hero">
      <div><span className="eyebrow"><Crosshair size={13} /> PRODUCT HUNTING · CHINA SOURCING RADAR</span><h1>Product Hunting</h1>
        <p>Scans {RADAR_SOURCES.length} Chinese wholesale stores, groups the same product across stores and languages, and ranks each one with a transparent scoring model: demand, cross-market validation, margin after shipping and ads, MOQ, momentum between scans, product appeal, competition and supplier quality, minus shipping and IP risks. No AI; every score shows its working.</p></div>
      <div className="opportunities-hero-actions">
        <span className="opportunity-new-count">{listingCount.toLocaleString()} listings · {candidates.length} products</span>
        {progress ? <Button variant="quiet" onClick={() => abort.current?.abort()}><Square size={14} />Stop</Button> : <Button onClick={() => void scan()} disabled={!settings.queries.length}><RefreshCw size={15} />Scan all keywords</Button>}
      </div>
    </header>

    {progress && <div className="opportunity-status hunt-progress" role="status"><div className="hunt-progress-bar"><span style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} /></div>Scanning {progress.done + 1}/{progress.total} · {progress.label}</div>}
    {status && !progress && <div className={`opportunity-status ${status.error ? 'is-error' : ''}`} role="status">{status.text}</div>}

    <section className="hunt-setup">
      <div className="opportunity-panel hunt-queries">
        <div className="opportunity-panel-heading"><div><span className="eyebrow">KEYWORDS</span><h2>What to hunt</h2><p>English searches the global stores; the Chinese keyword searches the Chinese-only ones (auto-translated where known).</p></div></div>
        <form className="hunt-query-form" onSubmit={(event) => void addQuery(event)}>
          <input aria-label="Product keyword" placeholder="e.g. magnetic phone holder" value={form.en} onChange={(event) => setForm({ ...form, en: event.target.value })} />
          <input aria-label="Chinese keyword" placeholder={suggestion ? `中文: ${suggestion}` : '中文 (optional)'} value={form.zh} onChange={(event) => setForm({ ...form, zh: event.target.value })} lang="zh" />
          <Button type="submit"><Plus size={14} />Add</Button>
        </form>
        {!settings.queries.length && <div className="hunt-seeds"><span>Try:</span>{SEEDS.map((seed) => <button key={seed} type="button" onClick={() => setForm({ en: seed, zh: '' })}>{seed}</button>)}</div>}
        <div className="hunt-query-list">
          {settings.queries.map((query) => <div key={query.id} className={`hunt-query-row ${activeQuery === query.id ? 'is-active' : ''}`}>
            <button type="button" className="hunt-query-name" onClick={() => setActiveQuery(activeQuery === query.id ? 'all' : query.id)} aria-pressed={activeQuery === query.id}><strong>{query.en}</strong><small>{query.lastScannedAt ? `scanned ${new Date(query.lastScannedAt).toLocaleDateString()}` : 'not scanned yet'}</small></button>
            <input aria-label={`Chinese keyword for ${query.en}`} defaultValue={query.zh ?? ''} placeholder="中文" lang="zh" onBlur={(event) => { if (event.target.value !== (query.zh ?? '')) void editChinese(query, event.target.value); }} />
            <button type="button" className="opportunity-remove" aria-label={`Scan ${query.en}`} title="Scan this keyword" disabled={Boolean(progress)} onClick={() => void scan(query)}><Search size={13} /></button>
            <button type="button" className="opportunity-remove" aria-label={`Remove ${query.en}`} title="Remove keyword and its listings" onClick={() => void removeQuery(query)}><Trash2 size={13} /></button>
          </div>)}
        </div>
      </div>

      <div className="opportunity-panel">
        <div className="opportunity-panel-heading"><div><span className="eyebrow">STORES</span><h2>Where to look</h2><p>"Browser tab" and "Site search" stores open in a minimized window with your own session, which gets past JS-only pages and bot checks.</p></div></div>
        <div className="opportunity-source-list">
          {RADAR_SOURCES.map((source) => { const state = sources.find((item) => item.id === source.id); const enabled = state?.enabled ?? true; const health = state?.lastStatus; return <div key={source.id} className="opportunity-source-row">
            <span className={`opportunity-health ${health === 'ok' ? 'is-healthy' : health && health !== 'skipped' ? 'has-error' : ''}`} aria-hidden="true" />
            <span className="opportunity-source-name"><strong>{source.name} <em className="hunt-lang">{source.language.toUpperCase()} · {STRATEGY_LABEL[source.strategy]}</em></strong><small title={state?.lastError ?? source.notes}>{state?.lastScanAt ? `${state.lastCount ?? 0} listings${state.lastOffTopic ? ` · ${state.lastOffTopic} off-topic dropped` : ''} · ${health === 'ok' ? 'healthy' : state.lastError ?? health}` : source.notes}</small></span>
            <button type="button" className={`opportunity-enable ${enabled ? 'is-enabled' : ''}`} aria-pressed={enabled} onClick={() => void toggleSource(source.id)}>{enabled ? 'On' : 'Off'}</button>
          </div>; })}
        </div>
      </div>
    </section>

    <div className="opportunity-filter-card hunt-filters">
      <div className="opportunity-region-tabs hunt-tier-tabs" role="tablist" aria-label="Tier">{TIERS.map((item) => <button key={item.id} type="button" role="tab" aria-selected={tier === item.id} className={tier === item.id ? 'is-active' : ''} onClick={() => setTier(item.id)}>{item.label} <small>{counts[item.id] ?? 0}</small></button>)}</div>
      <div className="opportunity-filter-row">
        <label className="opportunity-search"><Search size={14} /><input aria-label="Filter products" placeholder="Filter products" value={text} onChange={(event) => setText(event.target.value)} /></label>
        <label>MAX UNIT COST $<input type="number" min="0" step="0.5" value={maxCost} onChange={(event) => setMaxCost(event.target.value)} placeholder="any" /></label>
        <label>SORT<select value={sort} onChange={(event) => setSort(event.target.value as Sort)}><option value="score">Winning score</option><option value="profit">Profit / order</option><option value="demand">Demand</option><option value="newest">Newest</option></select></label>
        <button type="button" className="opportunity-toggle" aria-pressed={onlyWatched} onClick={() => setOnlyWatched(!onlyWatched)}><Eye size={13} />Watched only</button>
        <button type="button" className="opportunity-toggle" aria-pressed={showDismissed} onClick={() => setShowDismissed(!showDismissed)}><EyeOff size={13} />Show dismissed</button>
        <Button variant="quiet" onClick={exportCsv} disabled={!visible.length}><Download size={14} />CSV</Button>
        <Button variant="quiet" onClick={() => setShowSettings(!showSettings)}>{showSettings ? <ChevronUp size={14} /> : <ChevronDown size={14} />}Economics</Button>
      </div>
      {showSettings && <div className="opportunity-filter-row hunt-settings">
        <label>CNY PER USD<input type="number" min="1" step="0.01" value={settings.cnyPerUsd} onChange={(event) => void updateSettings({ cnyPerUsd: Number(event.target.value) || 7.2 })} /></label>
        <label>RETAIL BAND MIN $<input type="number" min="1" value={settings.retailMin} onChange={(event) => void updateSettings({ retailMin: Number(event.target.value) || 15 })} /></label>
        <label>RETAIL BAND MAX $<input type="number" min="1" value={settings.retailMax} onChange={(event) => void updateSettings({ retailMax: Number(event.target.value) || 70 })} /></label>
        <label>BUDGET PER UNIT $<input type="number" min="1" value={settings.maxUnitCostUsd} onChange={(event) => void updateSettings({ maxUnitCostUsd: Number(event.target.value) || 25 })} /></label>
        <label>MAX MOQ<input type="number" min="1" value={settings.maxMoq} onChange={(event) => void updateSettings({ maxMoq: Number(event.target.value) || 500 })} /></label>
        <p className="hunt-settings-note">Retail is estimated from landed cost (unit + freight by weight class) with a falling markup curve; profit subtracts 6% fees and 25% of retail for ad cost per order. Exchange-rate changes apply to listings on the next scan.</p>
      </div>}
    </div>

    <div className="opportunity-result-heading"><div><span className="eyebrow">{activeQuery === 'all' ? 'ALL KEYWORDS' : settings.queries.find((query) => query.id === activeQuery)?.en.toUpperCase()}</span><h2>{visible.length} ranked product{visible.length === 1 ? '' : 's'}</h2></div></div>

    {loading ? <div className="opportunity-empty card" aria-busy="true">Loading…</div> : !visible.length ? <div className="opportunity-empty card"><EmptyState title={candidates.length ? 'No products match these filters' : 'No products hunted yet'} body={candidates.length ? 'Loosen the tier or cost filters.' : 'Add a product keyword, keep the stores you want switched on, then press Scan. Rescan every few days: momentum (new sellers, rising sales, climbing rank) only shows from the second scan.'} /></div> :
      <div className="hunt-list">{visible.map((candidate) => <CandidateCard key={candidate.id} candidate={candidate} state={states[candidate.id]?.status} open={open === candidate.id} onToggle={() => setOpen(open === candidate.id ? null : candidate.id)} onMark={(next) => void mark(candidate, next)} />)}</div>}
  </main>;
}

function CandidateCard({ candidate, state, open, onToggle, onMark }: { candidate: ScoredCandidate; state?: HuntStatus; open: boolean; onToggle: () => void; onMark: (status: HuntStatus) => void }) {
  const { economics, stats } = candidate;
  // Some stores refuse hot-linked images; fall back to the placeholder instead of a broken-image box.
  const [imageFailed, setImageFailed] = useState(false);
  return <article className={`card hunt-card tier-${candidate.tier} ${state === 'dismissed' ? 'is-dismissed' : ''}`}>
    <div className="hunt-card-media">{candidate.imageUrl && safeUrl(candidate.imageUrl) && !imageFailed ? <img src={candidate.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setImageFailed(true)} /> : <Crosshair size={26} aria-hidden="true" />}</div>
    <div className="hunt-card-main">
      <div className="hunt-card-top">
        <span className={`hunt-tier tier-${candidate.tier}`}>{TIER_LABEL[candidate.tier]}</span>
        <span className="hunt-stores">{stats.platforms.map(sourceName).join(' · ')}</span>
        {state && state !== 'dismissed' && <span className="hunt-state">{state === 'testing' ? 'Testing' : 'Watching'}</span>}
      </div>
      <h3 dir="auto">{candidate.title}</h3>
      <dl className="hunt-economics">
        <div><dt>Unit cost</dt><dd title={economics.costUsd === undefined && candidate.listings.some((listing) => listing.priceHidden) ? 'This store shows prices only after you log in' : undefined}>{economics.costUsd === undefined && candidate.listings.some((listing) => listing.priceHidden) ? 'log in' : usd(economics.costUsd)}{economics.costHighUsd && economics.costHighUsd > (economics.costUsd ?? 0) * 1.05 ? `–${usd(economics.costHighUsd)}` : ''}</dd></div>
        <div><dt>Landed</dt><dd>{usd(economics.landedUsd)}</dd></div>
        <div><dt>Sell at ~</dt><dd>{usd(economics.retailUsd)}</dd></div>
        <div><dt>Profit / order</dt><dd className={(economics.profitUsd ?? 0) >= 8 ? 'is-good' : (economics.profitUsd ?? 0) < 3 ? 'is-bad' : ''}>{usd(economics.profitUsd)}</dd></div>
        <div><dt>MOQ</dt><dd>{stats.moqMin?.toLocaleString() ?? '—'}</dd></div>
        <div><dt>Sold</dt><dd>{stats.salesTotal?.toLocaleString() ?? '—'}</dd></div>
        <div><dt>Suppliers</dt><dd>{stats.suppliers}</dd></div>
      </dl>
      {candidate.reasons.length > 0 && <ul className="hunt-reasons">{candidate.reasons.slice(0, open ? 4 : 2).map((reason) => <li key={reason}>{reason}</li>)}</ul>}
      {candidate.risks.length > 0 && <div className="hunt-risks">{candidate.risks.map((risk) => <span key={risk.risk} title={risk.label}><ShieldAlert size={11} />{risk.label.split(':')[0]}</span>)}</div>}
      {open && <div className="hunt-detail">
        <div className="hunt-factors">{candidate.factors.map((factor) => <div key={factor.key} className="hunt-factor">
          <span className="hunt-factor-label">{factor.label}<small>{Math.round(factor.weight * 100)}%{factor.known ? '' : ' · estimated'}</small></span>
          <span className="hunt-bar" aria-label={`${factor.label} ${Math.round(factor.value * 100)} of 100`}><span style={{ width: `${Math.round(factor.value * 100)}%` }} className={factor.known ? '' : 'is-estimated'} /></span>
          <span className="hunt-factor-detail">{factor.detail}</span>
        </div>)}</div>
        {candidate.warnings.length > 0 && <ul className="hunt-warnings">{candidate.warnings.map((warning) => <li key={warning}><AlertTriangle size={11} />{warning}</li>)}</ul>}
        <table className="hunt-listings"><thead><tr><th>Store</th><th>Listing</th><th>Price</th><th>MOQ</th><th>Sold</th><th>Supplier</th></tr></thead><tbody>
          {candidate.listings.slice(0, 25).map((listing) => <tr key={listing.id}>
            <td>{sourceName(listing.sourceId)}</td>
            <td>{safeUrl(listing.url) ? <a href={listing.url} target="_blank" rel="noopener noreferrer" dir="auto">{listing.title}</a> : listing.title}</td>
            <td>{listing.priceMinUsd !== undefined ? `${usd(listing.priceMinUsd)}${listing.priceMaxUsd && listing.priceMaxUsd > listing.priceMinUsd ? `–${usd(listing.priceMaxUsd)}` : ''}` : listing.priceHidden ? 'log in to see' : '—'}</td>
            <td>{listing.moq?.toLocaleString() ?? '—'}</td><td>{listing.sales?.toLocaleString() ?? '—'}</td>
            <td dir="auto">{listing.supplierName ?? '—'}{listing.supplierYears ? ` · ${listing.supplierYears}y` : ''}{listing.verified ? ' ✓' : ''}</td>
          </tr>)}
        </tbody></table>
      </div>}
    </div>
    <div className="hunt-card-side">
      <div className="hunt-score" aria-label={`Winning score ${candidate.score} of 100`}><strong>{candidate.score}</strong><small>/100</small></div>
      <span className="hunt-confidence" title="Share of the score backed by real data rather than estimates">{Math.round(candidate.confidence * 100)}% data</span>
      <Button variant={state === 'watching' ? 'primary' : 'quiet'} onClick={() => onMark('watching')}><Eye size={13} />{state === 'watching' ? 'Watching' : 'Watch'}</Button>
      <Button variant={state === 'testing' ? 'primary' : 'quiet'} onClick={() => onMark('testing')}><FlaskConical size={13} />{state === 'testing' ? 'Testing' : 'Test it'}</Button>
      <Button variant="quiet" onClick={() => onMark('dismissed')}><X size={13} />{state === 'dismissed' ? 'Restore' : 'Dismiss'}</Button>
      <button type="button" className="opportunity-toggle" aria-expanded={open} onClick={onToggle}>{open ? <ChevronUp size={13} /> : <ChevronDown size={13} />}{open ? 'Less' : 'Breakdown'}</button>
    </div>
  </article>;
}
