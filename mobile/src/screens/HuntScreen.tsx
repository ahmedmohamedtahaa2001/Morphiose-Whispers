import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { AlertTriangle, Crosshair, Download, Eye, EyeOff, FlaskConical, Plus, RefreshCw, Search, ShieldAlert, ShieldCheck, Square, Trash2, X } from 'lucide-react';
import type { HuntQuery, HuntSettings, HuntSourceState, HuntState, HuntStatus } from '../../../src/infra/storage/types';
import { candidatesToCsv, clearQueryListings, defaultHuntSettings, ensureHuntDefaults, loadHuntBoard, makeQuery, saveHuntSettings, scanHunt, setCandidateStatus, type ScanProgress } from '../../../src/features/radar/service';
import { RADAR_SOURCES } from '../../../src/features/radar/sources';
import { suggestChineseQuery } from '../../../src/features/radar/lexicon';
import type { ScoredCandidate, Tier } from '../../../src/features/radar/score';
import { db } from '../../../src/infra/storage/db';
import { Button, Card, Chip, Empty, Field, IconButton, Ring, SectionHeader, Segmented, Select, Sheet } from '../ui/kit';
import { Scene, TopBar } from '../ui/chrome';
import { MaskedLines, reveal } from '../ui/motion';
import { errorText, haptic, toast } from '../ui/hooks';
import { createWebViewRenderer, isNative, verifyStore } from '../platform/native';
import { openExternal } from '../platform/links';
import { exportTextFile, today } from '../platform/files';

const TIERS: Array<{ id: Tier | 'all'; label: string }> = [{ id: 'all', label: 'All' }, { id: 'winning', label: 'Winning' }, { id: 'promising', label: 'Promising' }, { id: 'watch', label: 'Watch' }, { id: 'skip', label: 'Skip' }];
const TIER_LABEL: Record<Tier, string> = { winning: 'Winning', promising: 'Promising', watch: 'Watch', skip: 'Skip' };
const SEEDS = ['magnetic phone holder', 'pet hair remover', 'led sunset lamp', 'posture corrector', 'kitchen gadget', 'car organizer', 'neck fan', 'claw clip', 'resistance band', 'knit dress'];
const STRATEGY = { http: 'Direct', 'render-url': 'Rendered', 'render-form': 'Site search' } as const;
type Sort = 'score' | 'profit' | 'demand' | 'newest';
type View = 'products' | 'keywords' | 'stores' | 'economics';
const usd = (value?: number) => value === undefined ? '—' : `$${value < 10 ? value.toFixed(2) : Math.round(value)}`;
const storeName = (id: string) => RADAR_SOURCES.find((source) => source.id === id)?.name ?? id;
const safeUrl = (value: string) => { try { return /^https?:$/.test(new URL(value).protocol); } catch { return false; } };

export function HuntScreen({ active }: { active: boolean }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [settings, setSettings] = useState<HuntSettings>(defaultHuntSettings());
  const [sources, setSources] = useState<HuntSourceState[]>([]);
  const [candidates, setCandidates] = useState<ScoredCandidate[]>([]);
  const [states, setStates] = useState<Record<string, HuntState>>({});
  const [listingCount, setListingCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState<ScanProgress | null>(null);
  const [view, setView] = useState<View>('products');
  const [activeQuery, setActiveQuery] = useState('all');
  const [tier, setTier] = useState<Tier | 'all'>('all');
  const [sort, setSort] = useState<Sort>('score');
  const [text, setText] = useState('');
  const [maxCost, setMaxCost] = useState('');
  const [onlyWatched, setOnlyWatched] = useState(false);
  const [showDismissed, setShowDismissed] = useState(false);
  const [openId, setOpenId] = useState<string>();
  const abort = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    try {
      const defaults = await ensureHuntDefaults();
      setSettings(defaults.settings); setSources(defaults.sources);
      const board = await loadHuntBoard(activeQuery === 'all' ? {} : { queryIds: [activeQuery] });
      setCandidates(board.candidates); setStates(board.states); setListingCount(board.listingCount);
    } catch (error) { toast(errorText(error, 'Could not load Product Hunting data.'), { tone: 'error' }); }
    finally { setLoading(false); }
  }, [activeQuery]);
  useEffect(() => { void load(); }, [load]);

  async function update(patch: Partial<HuntSettings>) { const next = { ...settings, ...patch }; setSettings(next); await saveHuntSettings(next); }

  async function scan(only?: HuntQuery) {
    const queries = only ? [only] : settings.queries;
    if (!queries.length) { toast('Add at least one product keyword to hunt.', { tone: 'error' }); setView('keywords'); return; }
    const enabled = RADAR_SOURCES.filter((source) => sources.find((state) => state.id === source.id)?.enabled ?? true);
    // Rendered stores need the native WebView; in a web preview only direct stores can run.
    const usable = enabled.filter((source) => source.strategy === 'http' || isNative()).map((source) => source.id);
    if (!usable.length) { toast('Turn on at least one store.', { tone: 'error' }); setView('stores'); return; }
    abort.current = new AbortController();
    haptic.press();
    setProgress({ done: 0, total: queries.length * usable.length, label: 'Starting…' });
    try {
      const outcomes = await scanHunt({ queries, sourceIds: usable, renderer: isNative() ? createWebViewRenderer() : undefined, onProgress: setProgress, signal: abort.current.signal });
      const found = outcomes.reduce((sum, outcome) => sum + outcome.count, 0);
      const problems = outcomes.filter((outcome) => outcome.status !== 'ok').length;
      haptic.success();
      toast(`Scan complete · ${found} listings from ${new Set(outcomes.filter((outcome) => outcome.count).map((outcome) => outcome.sourceId)).size} stores${problems ? ` · ${problems} store searches need attention` : ''}.`, { tone: found ? 'ok' : 'error', action: problems ? { label: 'Stores', run: () => setView('stores') } : undefined });
    } catch (error) { toast(errorText(error, 'Scan failed.'), { tone: 'error' }); }
    finally { setProgress(null); abort.current = null; await load(); }
  }

  async function mark(candidate: ScoredCandidate, next: HuntStatus) {
    haptic.tap();
    const value = states[candidate.id]?.status === next ? null : next;
    await setCandidateStatus(candidate.id, value);
    setStates((current) => { const copy = { ...current }; if (value) copy[candidate.id] = { candidateId: candidate.id, status: value, updatedAt: Date.now() }; else delete copy[candidate.id]; return copy; });
  }

  const visible = useMemo(() => {
    const needle = text.trim().toLowerCase(); const cap = Number(maxCost);
    const list = candidates.filter((candidate) => {
      const state = states[candidate.id]?.status;
      if (state === 'dismissed' && !showDismissed) return false;
      if (onlyWatched && state !== 'watching' && state !== 'testing') return false;
      if (tier !== 'all' && candidate.tier !== tier) return false;
      if (cap > 0 && (candidate.economics.costUsd ?? Infinity) > cap) return false;
      return !needle || candidate.listings.some((listing) => listing.title.toLowerCase().includes(needle));
    });
    const factor = (candidate: ScoredCandidate, key: string) => candidate.factors.find((item) => item.key === key)?.value ?? 0;
    if (sort === 'profit') list.sort((a, b) => (b.economics.profitUsd ?? -Infinity) - (a.economics.profitUsd ?? -Infinity));
    if (sort === 'demand') list.sort((a, b) => factor(b, 'demand') - factor(a, 'demand'));
    if (sort === 'newest') list.sort((a, b) => b.stats.firstSeenAt - a.stats.firstSeenAt);
    return list;
  }, [candidates, states, showDismissed, onlyWatched, tier, maxCost, text, sort]);
  const counts = useMemo(() => Object.fromEntries(TIERS.map((item) => [item.id, item.id === 'all' ? candidates.length : candidates.filter((candidate) => candidate.tier === item.id).length])), [candidates]);
  const opened = openId ? candidates.find((candidate) => candidate.id === openId) : undefined;

  return <div ref={scroller} className={`screen ${active ? '' : 'is-hidden'}`} aria-hidden={!active}>
    <TopBar scroller={scroller} title="Product Hunting" eyebrow="China sourcing radar" actions={progress ? <IconButton label="Stop scan" onClick={() => abort.current?.abort()}><Square size={17} /></IconButton> : <IconButton label="Scan all keywords" onClick={() => void scan()}><RefreshCw size={18} /></IconButton>} />
    <Scene scroller={scroller} small icon={<Crosshair size={42} strokeWidth={1.2} />}>
      <span className="eyebrow">Transparent scoring</span>
      <h1 className="scene-title"><MaskedLines lines={['Hunt the']} /><span className="accent"><MaskedLines lines={['next winner.']} delay={120} /></span></h1>
      <div className="scene-stats"><span className="stat-pill"><b>{listingCount.toLocaleString()}</b> listings</span><span className="stat-pill"><b>{candidates.length}</b> products</span><span className="stat-pill"><b>{counts.winning ?? 0}</b> winning</span></div>
    </Scene>

    <div className="subnav"><Segmented<View> label="Product Hunting section" value={view} onChange={setView} options={[{ id: 'products', label: 'Products', count: visible.length }, { id: 'keywords', label: 'Keywords', count: settings.queries.length }, { id: 'stores', label: 'Stores' }, { id: 'economics', label: 'Economics' }]} /></div>

    <div className="screen-pad stack">
      {progress && <Card className="stack" style={{ gap: 10 }} role="status"><div className="row"><RefreshCw size={16} className="spin" style={{ color: 'var(--signal)' }} /><span className="grow" style={{ fontSize: 13.5 }}>Scanning {Math.min(progress.done + 1, progress.total)}/{progress.total} · {progress.label}</span><Button size="sm" tone="danger" icon={<Square size={13} />} onClick={() => abort.current?.abort()}>Stop</Button></div><div className="progress"><span style={{ transform: `scaleX(${progress.total ? progress.done / progress.total : 0})` }} /></div></Card>}

      {view === 'products' && <>
        <div className="chip-scroller">{TIERS.map((item) => <Chip key={item.id} active={tier === item.id} onClick={() => setTier(item.id)}>{item.label} <b style={{ fontFamily: 'var(--mono)', fontSize: 11, opacity: .8 }}>{counts[item.id] ?? 0}</b></Chip>)}</div>
        {settings.queries.length > 1 && <div className="chip-scroller"><Chip tone="violet" active={activeQuery === 'all'} onClick={() => setActiveQuery('all')}>All keywords</Chip>{settings.queries.map((query) => <Chip key={query.id} tone="violet" active={activeQuery === query.id} onClick={() => setActiveQuery(activeQuery === query.id ? 'all' : query.id)}>{query.en}</Chip>)}</div>}
        <label className="search-field"><Search size={16} aria-hidden="true" /><input className="input" value={text} onChange={(event) => setText(event.target.value)} placeholder="Filter products" aria-label="Filter products" /></label>
        <div className="form-grid two"><Field label="Max unit cost $" type="number" inputMode="decimal" min={0} value={maxCost} onChange={(event) => setMaxCost(event.target.value)} placeholder="Any" /><Select label="Sort" value={sort} onChange={(event) => setSort(event.target.value as Sort)}><option value="score">Winning score</option><option value="profit">Profit / order</option><option value="demand">Demand</option><option value="newest">Newest</option></Select></div>
        <div className="btn-row"><Chip active={onlyWatched} onClick={() => setOnlyWatched(!onlyWatched)}><Eye size={13} />Watched only</Chip><Chip active={showDismissed} onClick={() => setShowDismissed(!showDismissed)}><EyeOff size={13} />Show dismissed</Chip><Button size="sm" tone="glass" icon={<Download size={14} />} disabled={!visible.length} onClick={() => void exportTextFile(`product-hunting-${today()}.csv`, candidatesToCsv(visible), 'text/csv')}>CSV</Button></div>
        {loading ? <div className="skeleton" style={{ height: 220 }} /> : !visible.length ? <Card><Empty icon={<Crosshair size={24} />} title={candidates.length ? 'No products match' : 'Nothing hunted yet'} body={candidates.length ? 'Loosen the tier or cost filters.' : 'Add a product keyword, keep the stores you want on, then scan. Rescan every few days — momentum only shows from the second scan.'}>{!candidates.length && <Button icon={<Plus size={15} />} onClick={() => setView('keywords')}>Add a keyword</Button>}</Empty></Card>
          : visible.slice(0, 80).map((candidate, index) => <CandidateCard key={candidate.id} candidate={candidate} state={states[candidate.id]?.status} index={index} onOpen={() => setOpenId(candidate.id)} onMark={(next) => void mark(candidate, next)} />)}
      </>}
      {view === 'keywords' && <KeywordsPanel settings={settings} update={update} scanning={Boolean(progress)} onScan={(query) => void scan(query)} onRemove={async (query) => { await update({ queries: settings.queries.filter((item) => item.id !== query.id) }); await clearQueryListings(query.id); if (activeQuery === query.id) setActiveQuery('all'); else await load(); }} />}
      {view === 'stores' && <StoresPanel sources={sources} onToggle={async (id) => { const current = sources.find((source) => source.id === id); const next = { ...(current ?? { id }), enabled: !(current?.enabled ?? true) } as HuntSourceState; await db.huntSources.put(next); setSources((items) => items.some((item) => item.id === id) ? items.map((item) => item.id === id ? next : item) : [...items, next]); haptic.tap(); }} />}
      {view === 'economics' && <Card className="stack">
        <SectionHeader eyebrow="Economics" title="Margin model" />
        <div className="form-grid two">
          <Field label="CNY per USD" type="number" inputMode="decimal" min={1} step={0.01} value={settings.cnyPerUsd} onChange={(event) => void update({ cnyPerUsd: Number(event.target.value) || 7.2 })} />
          <Field label="Budget / unit $" type="number" inputMode="decimal" min={1} value={settings.maxUnitCostUsd} onChange={(event) => void update({ maxUnitCostUsd: Number(event.target.value) || 25 })} />
          <Field label="Retail min $" type="number" inputMode="decimal" min={1} value={settings.retailMin} onChange={(event) => void update({ retailMin: Number(event.target.value) || 15 })} />
          <Field label="Retail max $" type="number" inputMode="decimal" min={1} value={settings.retailMax} onChange={(event) => void update({ retailMax: Number(event.target.value) || 70 })} />
          <Field label="Max MOQ" type="number" inputMode="numeric" min={1} value={settings.maxMoq} onChange={(event) => void update({ maxMoq: Number(event.target.value) || 500 })} />
        </div>
        <p className="muted" style={{ fontSize: 13 }}>Retail is estimated from landed cost (unit + freight by weight class) with a falling markup curve; profit subtracts 6% fees and 25% of retail for ad cost per order. Exchange-rate changes apply to listings on the next scan.</p>
      </Card>}
    </div>
    <CandidateSheet candidate={opened} state={opened ? states[opened.id]?.status : undefined} onClose={() => setOpenId(undefined)} onMark={(next) => opened && void mark(opened, next)} />
  </div>;
}

function CandidateCard({ candidate, state, index, onOpen, onMark }: { candidate: ScoredCandidate; state?: HuntStatus; index: number; onOpen: () => void; onMark: (status: HuntStatus) => void }) {
  const { economics, stats } = candidate;
  return <article ref={reveal} className="glass-card hunt reveal" style={{ '--rd': `${Math.min(index, 4) * 60}ms`, opacity: state === 'dismissed' ? .55 : undefined } as CSSProperties} onClick={onOpen} aria-label={candidate.title}>
    <div className="hunt-top">
      <div className="hunt-thumb">{candidate.imageUrl && safeUrl(candidate.imageUrl) ? <img src={candidate.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <Crosshair size={24} aria-hidden="true" />}</div>
      <div className="grow stack" style={{ gap: 6 }}>
        <div className="row" style={{ gap: 6 }}><span className={`tier tier-${candidate.tier}`}>{TIER_LABEL[candidate.tier]}</span>{state && state !== 'dismissed' && <span className="tier tier-promising">{state}</span>}</div>
        <h3 dir="auto" style={{ fontSize: 15.5, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{candidate.title}</h3>
        <small className="muted" style={{ fontSize: 12 }}>{stats.platforms.map(storeName).join(' · ')}</small>
      </div>
      <Ring value={candidate.score} label={`Winning score ${candidate.score} of 100`} tone={candidate.tier === 'winning' ? 'signal' : candidate.tier === 'promising' ? 'violet' : candidate.tier === 'watch' ? 'amber' : 'rose'} />
    </div>
    <dl className="econ">
      <div><dt>Unit</dt><dd>{usd(economics.costUsd)}</dd></div>
      <div><dt>Sell ~</dt><dd>{usd(economics.retailUsd)}</dd></div>
      <div><dt>Profit</dt><dd className={(economics.profitUsd ?? 0) >= 8 ? 'good' : (economics.profitUsd ?? 0) < 3 ? 'bad' : ''}>{usd(economics.profitUsd)}</dd></div>
      <div><dt>MOQ</dt><dd>{stats.moqMin?.toLocaleString() ?? '—'}</dd></div>
    </dl>
    {candidate.reasons.length > 0 && <ul className="why-list">{candidate.reasons.slice(0, 2).map((reason) => <li key={reason}>{reason}</li>)}</ul>}
    {candidate.risks.length > 0 && <div className="hunt-risks">{candidate.risks.slice(0, 3).map((risk) => <Chip key={risk.risk} tone="amber"><ShieldAlert size={11} />{risk.label.split(':')[0]}</Chip>)}</div>}
    <div className="btn-row" onClick={(event) => event.stopPropagation()}>
      <Button size="sm" tone={state === 'watching' ? 'primary' : 'glass'} icon={<Eye size={14} />} onClick={() => onMark('watching')}>{state === 'watching' ? 'Watching' : 'Watch'}</Button>
      <Button size="sm" tone={state === 'testing' ? 'primary' : 'glass'} icon={<FlaskConical size={14} />} onClick={() => onMark('testing')}>{state === 'testing' ? 'Testing' : 'Test it'}</Button>
      <Button size="sm" tone="ghost" icon={<X size={14} />} onClick={() => onMark('dismissed')}>{state === 'dismissed' ? 'Restore' : 'Dismiss'}</Button>
    </div>
  </article>;
}

function CandidateSheet({ candidate, state, onClose, onMark }: { candidate?: ScoredCandidate; state?: HuntStatus; onClose: () => void; onMark: (status: HuntStatus) => void }) {
  if (!candidate) return <Sheet open={false} onClose={onClose} title="">{null}</Sheet>;
  const { economics, stats } = candidate;
  return <Sheet open onClose={onClose} tall eyebrow={`${TIER_LABEL[candidate.tier]} · ${Math.round(candidate.confidence * 100)}% real data`} title={candidate.title} footer={<><Button tone={state === 'watching' ? 'primary' : 'glass'} icon={<Eye size={15} />} onClick={() => onMark('watching')}>{state === 'watching' ? 'Watching' : 'Watch'}</Button><Button tone={state === 'testing' ? 'primary' : 'glass'} icon={<FlaskConical size={15} />} onClick={() => onMark('testing')}>{state === 'testing' ? 'Testing' : 'Test it'}</Button></>}>
    <div className="row"><Ring value={candidate.score} size={72} stroke={6} label={`Winning score ${candidate.score}`}>{candidate.score}</Ring><dl className="econ grow" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}><div><dt>Unit cost</dt><dd>{usd(economics.costUsd)}{economics.costHighUsd && economics.costHighUsd > (economics.costUsd ?? 0) * 1.05 ? `–${usd(economics.costHighUsd)}` : ''}</dd></div><div><dt>Landed</dt><dd>{usd(economics.landedUsd)}</dd></div><div><dt>Sell at ~</dt><dd>{usd(economics.retailUsd)}</dd></div><div><dt>Profit / order</dt><dd className={(economics.profitUsd ?? 0) >= 8 ? 'good' : (economics.profitUsd ?? 0) < 3 ? 'bad' : ''}>{usd(economics.profitUsd)}</dd></div></dl></div>
    <dl className="econ"><div><dt>MOQ</dt><dd>{stats.moqMin?.toLocaleString() ?? '—'}</dd></div><div><dt>Sold</dt><dd>{stats.salesTotal?.toLocaleString() ?? '—'}</dd></div><div><dt>Suppliers</dt><dd>{stats.suppliers}</dd></div><div><dt>Stores</dt><dd>{stats.platforms.length}</dd></div></dl>
    {candidate.reasons.length > 0 && <ul className="why-list">{candidate.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>}
    {candidate.risks.length > 0 && <div className="stack" style={{ gap: 6 }}>{candidate.risks.map((risk) => <div key={risk.risk} className="banner warn"><ShieldAlert size={14} />{risk.label}</div>)}</div>}
    <div><span className="eyebrow">Score breakdown</span>{candidate.factors.map((factor) => <div key={factor.key} className="factor"><div className="factor-head"><span>{factor.label}</span><small>{Math.round(factor.weight * 100)}%{factor.known ? '' : ' · estimated'}</small></div><div className="factor-bar" aria-label={`${factor.label} ${Math.round(factor.value * 100)} of 100`}><span className={factor.known ? '' : 'est'} style={{ width: `${Math.round(factor.value * 100)}%` }} /></div><small className="detail">{factor.detail}</small></div>)}</div>
    {candidate.warnings.length > 0 && <div className="stack" style={{ gap: 6 }}>{candidate.warnings.map((warning) => <div key={warning} className="banner warn"><AlertTriangle size={14} />{warning}</div>)}</div>}
    <div><span className="eyebrow">Listings · {candidate.listings.length}</span>{candidate.listings.slice(0, 25).map((listing) => <div key={listing.id} className="listing">
      {safeUrl(listing.url) ? <a href={listing.url} onClick={(event) => { event.preventDefault(); void openExternal(listing.url); }} dir="auto">{listing.title}</a> : <span dir="auto">{listing.title}</span>}
      <small>{storeName(listing.sourceId)} · {listing.priceMinUsd !== undefined ? `${usd(listing.priceMinUsd)}${listing.priceMaxUsd && listing.priceMaxUsd > listing.priceMinUsd ? `–${usd(listing.priceMaxUsd)}` : ''}` : '—'} · MOQ {listing.moq?.toLocaleString() ?? '—'} · sold {listing.sales?.toLocaleString() ?? '—'}{listing.supplierName ? ` · ${listing.supplierName}` : ''}{listing.supplierYears ? ` ${listing.supplierYears}y` : ''}{listing.verified ? ' ✓' : ''}</small>
    </div>)}</div>
    <Button tone="ghost" icon={<X size={15} />} onClick={() => { onMark('dismissed'); onClose(); }}>{state === 'dismissed' ? 'Restore' : 'Dismiss product'}</Button>
  </Sheet>;
}

function KeywordsPanel({ settings, update, scanning, onScan, onRemove }: { settings: HuntSettings; update: (patch: Partial<HuntSettings>) => Promise<void>; scanning: boolean; onScan: (query: HuntQuery) => void; onRemove: (query: HuntQuery) => Promise<void> }) {
  const [form, setForm] = useState({ en: '', zh: '' });
  const suggestion = form.en && !form.zh ? suggestChineseQuery(form.en) : undefined;
  async function add(event: FormEvent) {
    event.preventDefault();
    if (!form.en.trim()) return;
    const query = makeQuery(form.en, form.zh);
    if (settings.queries.some((existing) => existing.id === query.id)) { toast(`"${query.en}" is already on your list.`); return; }
    await update({ queries: [...settings.queries, query] });
    setForm({ en: '', zh: '' }); haptic.success();
    toast(query.zh ? `Added “${query.en}” · Chinese stores will search “${query.zh}”.` : `Added “${query.en}”. Chinese-only stores need a Chinese keyword.`, { tone: 'ok' });
  }
  return <Card className="stack">
    <SectionHeader eyebrow="Keywords" title="What to hunt" />
    <p className="muted" style={{ fontSize: 13.5 }}>English searches global stores; the Chinese keyword searches Chinese-only ones (auto-translated where known).</p>
    <form className="form-grid" onSubmit={(event) => void add(event)}>
      <Field label="Product keyword" value={form.en} onChange={(event) => setForm({ ...form, en: event.target.value })} placeholder="e.g. magnetic phone holder" />
      <Field label="Chinese keyword" hint="optional" lang="zh" value={form.zh} onChange={(event) => setForm({ ...form, zh: event.target.value })} placeholder={suggestion ? `中文: ${suggestion}` : '中文关键词'} />
      <Button type="submit" icon={<Plus size={15} />} onClick={undefined}>Add keyword</Button>
    </form>
    {!settings.queries.length && <div className="chip-scroller">{SEEDS.map((seed) => <Chip key={seed} onClick={() => setForm({ en: seed, zh: '' })}>{seed}</Chip>)}</div>}
    <ul className="list">{settings.queries.map((query) => <li key={query.id} className="list-row" style={{ flexWrap: 'wrap' }}>
      <div className="grow"><strong>{query.en}</strong><small>{query.lastScannedAt ? `scanned ${new Date(query.lastScannedAt).toLocaleDateString()}` : 'not scanned yet'}</small></div>
      <input className="input" style={{ width: 110, minHeight: 40 }} lang="zh" aria-label={`Chinese keyword for ${query.en}`} defaultValue={query.zh ?? ''} placeholder="中文" onBlur={(event) => { if (event.target.value !== (query.zh ?? '')) void update({ queries: settings.queries.map((item) => item.id === query.id ? { ...item, zh: event.target.value.trim() || undefined } as HuntQuery : item) }); }} />
      <IconButton label={`Scan ${query.en}`} disabled={scanning} onClick={() => onScan(query)}><Search size={16} /></IconButton>
      <IconButton label={`Remove ${query.en}`} onClick={() => void onRemove(query)}><Trash2 size={16} /></IconButton>
    </li>)}</ul>
  </Card>;
}

function StoresPanel({ sources, onToggle }: { sources: HuntSourceState[]; onToggle: (id: string) => Promise<void> }) {
  return <Card className="stack">
    <SectionHeader eyebrow="Stores" title="Where to look" />
    <p className="muted" style={{ fontSize: 13.5 }}>“Rendered” and “Site search” stores load in a hidden in-app browser that shares this app’s cookies — that gets past JS-only pages. If a store shows a bot check, tap Verify once and pass it; later scans reuse it.</p>
    <div>{RADAR_SOURCES.map((source) => {
      const state = sources.find((item) => item.id === source.id);
      const enabled = state?.enabled ?? true;
      const health = state?.lastStatus;
      const needsVerify = health === 'blocked' || health === 'error' || health === 'empty';
      return <div key={source.id} className="source-row" style={{ flexWrap: 'wrap' }}>
        <span className={`health ${health === 'ok' ? 'ok' : health && health !== 'skipped' ? 'bad' : ''}`} />
        <div className="grow"><strong style={{ fontSize: 14.5 }}>{source.name} <span className="tier tier-skip" style={{ marginLeft: 4 }}>{source.language.toUpperCase()} · {STRATEGY[source.strategy]}</span></strong><small className="muted" style={{ display: 'block', fontSize: 12 }}>{state?.lastScanAt ? `${state.lastCount ?? 0} listings · ${health === 'ok' ? 'healthy' : state.lastError ?? health}` : source.notes}</small></div>
        {needsVerify && <Button size="sm" tone="glass" icon={<ShieldCheck size={14} />} onClick={() => void verifyStore(source.homepage, source.name).then(() => toast('Session saved. Rescan this store.'))}>Verify</Button>}
        <button type="button" className={`toggle-pill ${enabled ? 'is-on' : ''}`} aria-pressed={enabled} onClick={() => void onToggle(source.id)}>{enabled ? 'On' : 'Off'}</button>
      </div>;
    })}</div>
  </Card>;
}
