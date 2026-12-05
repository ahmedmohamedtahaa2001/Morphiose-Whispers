import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { HardDrive, Sparkles as Broom, Archive, ArrowLeft, BookOpen, BriefcaseBusiness, ClipboardPaste, Eye, EyeOff, BellRing, BrainCircuit, ChevronRight, Database, Globe2, Layers, Newspaper, RefreshCw, Rss, ShieldCheck, SlidersHorizontal, Sparkles, Tags, Trash2, Upload, Download } from 'lucide-react';
import { cacheReport, clearReaderCache, clearSyncHistory, formatBytes, runHousekeeping, type CacheReport } from '../../../src/infra/storage/housekeeping';
import { cleanupExpiredArticles } from '../../../src/infra/storage/retention';
import { freeMemoryCaches } from '../../../src/features/memory';
import { getSyncStatus, relativeTime as relativeSyncTime, type SyncStatus } from '../../../src/features/sync-status';
import { formatInterval, jobsIntervalHours, syncChoiceLabel } from '../../../src/features/sync-settings';
import { db } from '../../../src/infra/storage/db';
import type { Source, StoredTopic } from '../../../src/infra/storage/types';
import { addSource, addTopic, removeSource, updateSource } from '../../../src/infra/storage/repositories';
import { DEFAULT_SOURCES, ensureDefaultSources } from '../../../src/features/sources/defaults';
import { DIGEST_TOPICS } from '../../../src/features/sources/digest-sources';
import { sourceHealth } from '../../../src/features/sources/diagnostics';
import { previewSource, type SourcePreview } from '../../../src/features/ingestion/service';
import { exportSignalData, importSignalData } from '../../../src/infra/storage/backup';
import { exportSavedArticlesMarkdown } from '../../../src/infra/storage/markdown';
import { classifyNotionInput, clearNotionConfig, getNotionConfig, normalizeNotionId, saveNotionConfig, type NotionConfig } from '../../../src/integrations/notion/credentials';
import { Clipboard } from '@capacitor/clipboard';
import { createNotionApi, type NotionDatabase, type NotionPage } from '../../../src/integrations/notion/api';
import { DEFAULT_READER_SETTINGS, getReaderSettings, saveReaderSettings, type ReaderSettings } from '../../../src/features/reader/extract';
import { clearAiCredential, getAiCredential, saveAiCredential } from '../../../src/features/ai/credentials';
import { testGeminiConnection, GEMINI_MODEL } from '../../../src/features/ai/gemini';
import { Button, Chip, Field, IconButton, Segmented, Select, Status, Switch } from '../ui/kit';
import { emit, errorText, haptic, hostOf, pushBackHandler, relativeTime, toast } from '../ui/hooks';
import { getSyncHours, nudgesEnabled, runNewsRefresh, runOpportunityRefresh, setNudgesEnabled, setSyncHours, SYNC_CHOICES } from '../platform/background';
import { exportTextFile, today } from '../platform/files';
import { openExternal } from '../platform/links';

export type ControlSection = 'storage' | 'sync' | 'reader' | 'sources' | 'following' | 'library' | 'medium' | 'topics' | 'feed' | 'nudges' | 'ai' | 'data';
type ControlTab = 'sync' | 'sources' | 'feed' | 'app' | 'data';
/** Deep links name a section; each section lives in one tab. */
const TAB_OF: Record<ControlSection, ControlTab> = { storage: 'data', sync: 'sync', sources: 'sources', following: 'sources', library: 'sources', medium: 'sources', topics: 'feed', feed: 'feed', nudges: 'app', reader: 'app', ai: 'app', data: 'data' };

export function ControlRoom({ section, onClose }: { section?: ControlSection; onClose: () => void }) {
  const [closing, setClosing] = useState(false);
  const close = () => { setClosing(true); setTimeout(onClose, 260); };
  useEffect(() => pushBackHandler(close), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [sources, setSources] = useState<Source[]>([]);
  const [issues, setIssues] = useState(0);
  const [tab, setTab] = useState<ControlTab>(section ? TAB_OF[section] : 'sync');
  useEffect(() => { if (section) setTab(TAB_OF[section]); }, [section]);
  const scroller = useRef<HTMLDivElement>(null);
  const reload = async () => { await ensureDefaultSources(); const [next, jobSources] = await Promise.all([db.sources.toArray(), db.jobSources.toArray()]); setSources(next); setIssues([...next, ...jobSources].filter((source) => source.enabled && source.lastError).length); };
  useEffect(() => { void reload(); const onChange = () => void reload(); const events = ['signal-sources-changed', 'signal-refresh-complete', 'morphiose-jobs-refreshed']; events.forEach((name) => window.addEventListener(name, onChange)); return () => events.forEach((name) => window.removeEventListener(name, onChange)); }, []);
  const changed = () => { emit('signal-sources-changed'); void reload(); };
  const enabled = sources.filter((source) => source.enabled);
  const pick = (next: ControlTab) => { setTab(next); scroller.current?.scrollTo({ top: 0 }); };

  return <div ref={scroller} className={`overlay-screen ${closing ? 'is-closing' : ''}`} role="dialog" aria-modal="true" aria-label="Control room">
    <header className="topbar is-solid"><IconButton label="Back" onClick={close}><ArrowLeft size={19} /></IconButton><div className="topbar-title"><small>Control room</small><strong>Settings</strong></div></header>
    <div className="control-tabs"><Segmented label="Settings sections" value={tab} onChange={pick} options={[
      { id: 'sync', label: <><RefreshCw size={14} /> Sync</>, ...(issues ? { count: issues } : {}) },
      { id: 'sources', label: <><Rss size={14} /> Sources</>, count: enabled.length },
      { id: 'feed', label: <><SlidersHorizontal size={14} /> Feed</> },
      { id: 'app', label: <><BellRing size={14} /> App</> },
      { id: 'data', label: <><Database size={14} /> Data</> },
    ]} /></div>

    {tab === 'sync' && <>
      <SyncSection />
      <div className="privacy-hero"><ShieldCheck size={30} style={{ color: 'var(--signal)', flex: 'none' }} /><div><strong style={{ fontFamily: 'var(--display)', fontSize: 16 }}>Your mind. Your matrix.</strong><p>No account, no ads, no tracking. Feeds, notes and learning live on this phone; only the sources you enable are contacted.</p></div></div>
    </>}
    {tab === 'sources' && <>
      <Group id="sources" open={section} defaultOpen={!section} icon={<Rss size={19} />} title="Your sources" hint={`${enabled.length} enabled · ${sources.length} total`}><SourcesSection sources={sources} changed={changed} /></Group>
      <Group id="library" open={section} icon={<Sparkles size={19} />} title="Curated library" hint={`${DEFAULT_SOURCES.length} hand-picked sources`}><LibrarySection sources={sources} changed={changed} /></Group>
      <Group id="medium" open={section} icon={<Newspaper size={19} />} title="Medium topics" hint="Follow Medium tags as feeds"><MediumSection sources={sources} changed={changed} /></Group>
      <Group id="following" open={section} icon={<Globe2 size={19} />} title="Following" hint={`${new Set(enabled.map((source) => hostOf(source.siteUrl || source.feedUrl))).size} websites`}><FollowingSection sources={enabled} /></Group>
    </>}
    {tab === 'feed' && <>
      <Group id="feed" open={section} defaultOpen={!section} icon={<SlidersHorizontal size={19} />} title="Feed behavior" hint="Matching & retention"><FeedSection /></Group>
      <Group id="topics" open={section} icon={<Tags size={19} />} title="Topics" hint="Your frequencies"><TopicsSection /></Group>
    </>}
    {tab === 'app' && <>
      <Group id="nudges" open={section} defaultOpen={!section} icon={<BellRing size={19} />} title="Notifications" hint="Read-later & weekly recap"><NudgeSection /></Group>
      <Group id="reader" open={section} icon={<BookOpen size={19} />} title="Reader" hint="Medium via Freedium"><ReaderPrefs /></Group>
      <Group id="ai" open={section} icon={<BrainCircuit size={19} />} title="AI summaries" hint="Optional · Gemini"><AiSection /></Group>
    </>}
    {tab === 'data' && <>
      <Group id="storage" open={section} defaultOpen={!section} icon={<HardDrive size={19} />} title="Storage & cache" hint="What’s on this phone · free up space"><StorageSection /></Group>
      <Group id="data" open={section} icon={<Database size={19} />} title="Data & archive" hint="Backup, export, Notion clipper"><DataSection /></Group>
    </>}
    <p className="feed-sentinel">MORPHIOSE · Android · local-first</p>
  </div>;
}

/** Sync & health: how fresh news and jobs are, when the next automatic check runs, and what is failing. */
function SyncSection() {
  const [status, setStatus] = useState<SyncStatus>();
  const [hours, setHours] = useState(1);
  const [busy, setBusy] = useState<'news' | 'jobs'>();
  const load = () => void getSyncStatus().then(setStatus).catch(() => undefined);
  useEffect(() => {
    load(); void getSyncHours().then(setHours);
    const events = ['signal-refresh-complete', 'morphiose-jobs-refreshed', 'signal-sources-changed'];
    events.forEach((name) => window.addEventListener(name, load));
    const timer = setInterval(load, 30_000);
    return () => { events.forEach((name) => window.removeEventListener(name, load)); clearInterval(timer); };
  }, []);
  async function run(kind: 'news' | 'jobs') {
    if (busy) return;
    setBusy(kind); haptic.press();
    try {
      if (kind === 'news') { const result = await runNewsRefresh(true); toast(result.ok ? `News is up to date${result.added ? ` · ${result.added} new` : ''}.` : 'Synced — some sources reported problems.', { tone: result.ok ? 'ok' : 'info' }); }
      else { const summary = await runOpportunityRefresh(); toast(`Jobs refreshed · ${summary.total} new${summary.failures ? ` · ${summary.failures} sources had problems` : ''}.`, { tone: summary.failures ? 'info' : 'ok' }); }
      haptic.success();
    } catch (error) { toast(errorText(error, 'Sync failed.'), { tone: 'error' }); }
    finally { setBusy(undefined); load(); }
  }
  const issues = [...(status?.news.issues ?? []).map((issue) => ({ ...issue, kind: 'News' })), ...(status?.jobs.issues ?? []).map((issue) => ({ ...issue, kind: 'Jobs' }))];
  const lane = (kind: 'news' | 'jobs') => {
    const data = status?.[kind];
    const every = kind === 'news' ? status?.hours : status?.jobsHours;
    return <div className="glass-card sync-card">
      <div className="row"><span className="group-icon">{kind === 'news' ? <Newspaper size={18} /> : <BriefcaseBusiness size={18} />}</span><div className="grow"><strong>{kind === 'news' ? 'News' : 'Jobs'}</strong><small className="muted" style={{ display: 'block', fontSize: 12 }}>{data ? `${data.healthy}/${data.enabled} sources healthy · ${data.due} due now` : 'Loading…'}</small></div><span className={`health ${!data?.enabled ? '' : data.issues.length ? 'bad' : 'ok'}`} /></div>
      <div className="sync-facts">
        <span><small>Last sync</small><b>{syncTime(data?.lastAt)}</b></span>
        <span><small>Next auto</small><b>{every === 0 ? 'manual' : syncTime(data?.nextAt)}</b></span>
        <span><small>{kind === 'news' ? 'New in 24 h' : 'New in 24 h'}</small><b>{kind === 'news' ? status?.news.last24h ?? '—' : status?.jobs.fresh ?? '—'}</b></span>
      </div>
      <Button tone="glass" disabled={Boolean(busy) || !data?.enabled} icon={<RefreshCw size={15} className={busy === kind ? 'spin' : ''} />} onClick={() => void run(kind)}>{busy === kind ? 'Syncing…' : kind === 'news' ? 'Resync all news' : 'Refresh all jobs'}</Button>
    </div>;
  };
  return <section className="settings-group sync-section" aria-label="Sync and health">
    <div className="settings-body">
      <p>News and jobs update by themselves while the app is open, whenever you return to it, and when the connection comes back. Each sync only checks sources that are due — busy sites about every 30 minutes, quiet ones a couple of times a day — and pauses below 20% battery.</p>
      {lane('news')}
      {lane('jobs')}
      <Select label="Auto-sync" value={hours} onChange={(event) => { const next = Number(event.target.value); setHours(next); void setSyncHours(next).then(() => { load(); toast(next ? `News ${formatInterval(next)}, jobs ${formatInterval(jobsIntervalHours(next))}.` : 'Automatic sync is off — use the buttons above or pull down on the feed.', { tone: 'ok' }); }); }}>
        {SYNC_CHOICES.map((choice) => <option key={choice} value={choice}>{syncChoiceLabel(choice)}</option>)}
      </Select>
      <span className="eyebrow">Needs attention · {issues.length}</span>
      {issues.length ? <ul className="list">{issues.slice(0, 30).map((issue) => <li key={`${issue.kind}:${issue.id}`} className="list-row"><span className="health bad" /><div className="grow"><strong style={{ fontSize: 14 }}>{issue.name}</strong><small style={{ wordBreak: 'break-word' }}>{issue.kind} · {issue.error}{issue.failures > 1 ? ` · ${issue.failures}× in a row` : ''}{issue.retryAt ? ` · retries ${syncTime(issue.retryAt)}` : ''}</small></div></li>)}</ul> : <p className="muted">Every enabled source answered on its last check.</p>}
    </div>
  </section>;
}
const syncTime = (at?: number) => relativeSyncTime(at);

function Group({ id, open, defaultOpen, icon, title, hint, children }: { id: ControlSection; open?: ControlSection; defaultOpen?: boolean; icon: ReactNode; title: string; hint: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const [isOpen, setOpen] = useState(open === id || Boolean(defaultOpen));
  useEffect(() => { if (open === id) setTimeout(() => ref.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 350); }, [open, id]);
  return <details ref={ref} className="settings-group" open={isOpen} onToggle={(event) => { setOpen((event.target as HTMLDetailsElement).open); haptic.tap(); }}>
    <summary><span className="group-icon">{icon}</span><span className="grow"><strong>{title}</strong><small>{hint}</small></span><ChevronRight size={18} className="chev" /></summary>
    {isOpen && <div className="settings-body">{children}</div>}
  </details>;
}

/* ── Sources: preview-first add + list ── */
function SourcesSection({ sources, changed }: { sources: Source[]; changed: () => void }) {
  const [name, setName] = useState(''); const [url, setUrl] = useState(''); const [site, setSite] = useState('');
  const [preview, setPreview] = useState<SourcePreview>(); const [status, setStatus] = useState<{ text: string; tone?: 'error' | 'ok' }>(); const [busy, setBusy] = useState(false);
  const [view, setView] = useState<'enabled' | 'all' | 'issues'>('enabled');
  async function check() { setBusy(true); setStatus(undefined); setPreview(undefined); try { setPreview(await previewSource(url.trim(), site.trim() || url.trim())); if (!name.trim()) setName(hostOf(site || url)); } catch (error) { setStatus({ text: errorText(error, 'Could not preview this source.'), tone: 'error' }); } finally { setBusy(false); } }
  async function confirm() { if (!preview) return; const source = await addSource({ feedUrl: preview.feedUrl, siteUrl: site.trim() || url.trim(), displayName: name.trim() || hostOf(url), type: 'rss' }); setName(''); setUrl(''); setSite(''); setPreview(undefined); setStatus({ text: `Added ${source.displayName}. Resync to pull its latest signals.`, tone: 'ok' }); haptic.success(); changed(); }
  async function toggle(source: Source) { await updateSource(source.id, { enabled: !source.enabled }); haptic.tap(); changed(); }
  async function remove(source: Source) { await removeSource(source.id); toast(`Removed ${source.displayName}.`); changed(); }
  const shown = sources.filter((source) => view === 'all' || (view === 'enabled' ? source.enabled : sourceHealth(source) === 'error'));
  return <>
    <p>Paste a feed URL or any publisher page. MORPHIOSE finds the RSS/Atom feed and shows sample entries before following it.</p>
    <div className="form-grid">
      <Field label="Feed or page URL" type="url" inputMode="url" autoCapitalize="off" value={url} onChange={(event) => { setUrl(event.target.value); setPreview(undefined); }} placeholder="https://example.com/blog" />
      <Field label="Name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Example News" />
      <Field label="Publisher page" hint="optional" type="url" inputMode="url" autoCapitalize="off" value={site} onChange={(event) => { setSite(event.target.value); setPreview(undefined); }} placeholder="https://example.com" />
    </div>
    <div className="btn-row"><Button tone="glass" disabled={busy || !url.trim()} onClick={() => void check()}>{busy ? 'Checking…' : 'Preview feed'}</Button><Button disabled={!preview} onClick={() => void confirm()}>Follow source</Button></div>
    {preview && <div className="preview-box" role="status"><strong>{preview.discovered ? 'Feed discovered ✓' : 'Feed verified ✓'}</strong><small>{preview.feedUrl}</small>{preview.articles.map((article) => <span key={article.id} dir="auto">• {article.title}</span>)}</div>}
    <Status text={status?.text} tone={status?.tone} />
    <Segmented label="Source list filter" value={view} onChange={setView} options={[{ id: 'enabled', label: 'On', count: sources.filter((source) => source.enabled).length }, { id: 'all', label: 'All', count: sources.length }, { id: 'issues', label: 'Issues', count: sources.filter((source) => sourceHealth(source) === 'error').length }]} />
    <div>{shown.map((source) => { const health = sourceHealth(source); return <div key={source.id} className="source-row">
      <span className={`health ${health === 'healthy' ? 'ok' : health === 'error' ? 'bad' : ''}`} aria-label={health.replace('_', ' ')} />
      <div className="grow"><strong style={{ fontSize: 14.5 }}>{source.displayName}</strong><small className="muted" style={{ display: 'block', fontSize: 12, wordBreak: 'break-all' }}>{source.noFeed ? 'Website only · no RSS/Atom feed' : source.lastError ? `⚠ ${source.lastError}` : `${hostOf(source.feedUrl)} · ${source.type === 'page' ? 'read from the blog page · ' : ''}${source.lastSuccessAt ? `updated ${relativeTime(source.lastSuccessAt)} ago` : 'not fetched yet'}`}</small></div>
      <button type="button" className={`toggle-pill ${source.enabled ? 'is-on' : ''}`} aria-pressed={source.enabled} onClick={() => void toggle(source)}>{source.enabled ? 'On' : 'Off'}</button>
      {!source.group && <IconButton label={`Remove ${source.displayName}`} onClick={() => void remove(source)}><Trash2 size={16} /></IconButton>}
    </div>; })}{!shown.length && <p>No sources in this view.</p>}</div>
  </>;
}

function FollowingSection({ sources }: { sources: Source[] }) {
  const groups = useMemo(() => {
    const byHost = new Map<string, Source[]>();
    for (const source of sources) { const host = hostOf(source.siteUrl || source.feedUrl); byHost.set(host, [...(byHost.get(host) ?? []), source]); }
    const grouped = new Map<string, Array<{ host: string; sources: Source[] }>>();
    for (const [host, list] of byHost) { const group = list.find((source) => source.group)?.group ?? 'Your own sources'; grouped.set(group, [...(grouped.get(group) ?? []), { host, sources: list }]); }
    return [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [sources]);
  if (!groups.length) return <p>No websites followed yet. Enable sources in the curated library, or add your own.</p>;
  return <div className="stack" style={{ gap: 18 }}>{groups.map(([group, entries]) => <div key={group}><span className="eyebrow">{group} · {entries.length}</span><ul className="list">{entries.sort((a, b) => a.host.localeCompare(b.host)).map(({ host, sources: list }) => { const freshest = [...list].sort((a, b) => (b.lastSuccessAt ?? 0) - (a.lastSuccessAt ?? 0))[0]; const issues = list.filter((source) => sourceHealth(source) === 'error').length; return <li key={host} className="list-row"><span className={`health ${issues === list.length ? 'bad' : freshest?.lastSuccessAt ? 'ok' : ''}`} /><button type="button" className="grow" style={{ textAlign: 'left' }} onClick={() => void openExternal(list[0]?.siteUrl ?? `https://${host}`)}><strong>{host}</strong><small>{list.length} feed{list.length === 1 ? '' : 's'} · {issues ? `${issues} with issues` : freshest?.lastSuccessAt ? `updated ${relativeTime(freshest.lastSuccessAt)} ago` : 'awaiting first fetch'}</small></button></li>; })}</ul></div>)}</div>;
}

function LibrarySection({ sources, changed }: { sources: Source[]; changed: () => void }) {
  const groups = [...new Set(DEFAULT_SOURCES.map((source) => source.group))];
  const [busy, setBusy] = useState(false);
  async function enable(group?: string) {
    const pool = sources.filter((source) => source.group && !source.enabled && (!group || source.group === group));
    // Website-only entries publish no feed: switching them on would only produce errors.
    const candidates = pool.filter((source) => !source.noFeed);
    if (!candidates.length) { toast(pool.length ? 'The rest of this category are websites without a feed — open them from Following.' : group ? 'Every source in this category is already on.' : 'All curated sources are already on.'); return; }
    await Promise.all(candidates.map((source) => updateSource(source.id, { enabled: true })));
    changed(); haptic.success();
    toast(`Enabled ${candidates.length} sources. Pulling their feeds now…`, { tone: 'ok' });
    setBusy(true);
    void runNewsRefresh(true).finally(() => setBusy(false));
  }
  async function disable(group: string) { const list = sources.filter((source) => source.group === group && source.enabled); await Promise.all(list.map((source) => updateSource(source.id, { enabled: false }))); changed(); toast(`Paused ${list.length} sources.`); }
  return <>
    <p>Hand-picked publishers, independent blogs, Medium tags and Substack newsletters, grouped by what they cover. Every site was checked for a live feed; sites without one are listed as “website only” and stay off.</p>
    <Button icon={<Layers size={16} />} disabled={busy} onClick={() => void enable()}>{busy ? 'Syncing…' : `Enable all ${sources.filter((source) => source.group && !source.noFeed).length} feeds`}</Button>
    <ul className="list">{groups.map((group) => { const inGroup = sources.filter((source) => source.group === group); const feeds = inGroup.filter((source) => !source.noFeed).length; const on = inGroup.filter((source) => source.enabled).length; const websiteOnly = inGroup.length - feeds; return <li key={group} className="list-row"><div className="grow"><strong>{group}</strong><small>{on} of {feeds} feeds on{websiteOnly ? ` · ${websiteOnly} website-only` : ''}</small><div className="progress" style={{ marginTop: 6 }}><span style={{ transform: `scaleX(${feeds ? Math.min(1, on / feeds) : 0})` }} /></div></div>{feeds > 0 && on >= feeds ? <Button size="sm" tone="ghost" onClick={() => void disable(group)}>Pause</Button> : <Button size="sm" tone="glass" disabled={!feeds} onClick={() => void enable(group)}>Enable</Button>}</li>; })}</ul>
  </>;
}

function MediumSection({ sources, changed }: { sources: Source[]; changed: () => void }) {
  const [topic, setTopic] = useState('');
  const medium = sources.filter((source) => source.group === 'Medium Topics').sort((a, b) => a.displayName.localeCompare(b.displayName));
  async function add(event: FormEvent) {
    event.preventDefault();
    const label = topic.trim().replace(/^#/, '');
    if (!label) return;
    const slug = label.toLocaleLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const feedUrl = `https://medium.com/feed/tag/${slug}`;
    if (medium.some((source) => source.feedUrl.replace(/\/$/, '') === feedUrl)) { toast('That Medium topic is already in your list.'); return; }
    try { const source = await addSource({ feedUrl, siteUrl: `https://medium.com/tag/${slug}`, displayName: `Medium · ${label}`, type: 'rss' }); await updateSource(source.id, { group: 'Medium Topics' }); setTopic(''); changed(); toast(`Added #${label}. It joins the next sync.`, { tone: 'ok' }); }
    catch (error) { toast(errorText(error, 'Could not add this topic.'), { tone: 'error' }); }
  }
  async function remove(source: Source) {
    const curated = DEFAULT_SOURCES.some((item) => item.group === 'Medium Topics' && item.displayName === source.displayName);
    if (curated) { await updateSource(source.id, { enabled: false }); toast('Curated topic paused.'); } else { await removeSource(source.id); toast('Custom Medium topic removed.'); }
    changed();
  }
  return <>
    <p>Each Medium tag is a local RSS source. Paused topics are never fetched.</p>
    <form className="row" onSubmit={(event) => void add(event)}><input className="input grow" value={topic} onChange={(event) => setTopic(event.target.value)} placeholder="e.g. lifecycle marketing" maxLength={80} aria-label="Medium topic" /><Button type="submit" size="sm" disabled={!topic.trim()} onClick={undefined}>Add</Button></form>
    <ul className="list">{medium.map((source) => <li key={source.id} className="list-row"><div className="grow"><strong>{source.displayName.replace(/^Medium · /, '#')}</strong><small>{source.lastError ? `Needs attention · ${source.lastError}` : source.lastSuccessAt ? `Fetched ${relativeTime(source.lastSuccessAt)} ago` : 'Not fetched yet'}</small></div><button type="button" className={`toggle-pill ${source.enabled ? 'is-on' : ''}`} onClick={() => void updateSource(source.id, { enabled: !source.enabled }).then(changed)}>{source.enabled ? 'On' : 'Off'}</button><IconButton label={`Remove ${source.displayName}`} onClick={() => void remove(source)}><Trash2 size={16} /></IconButton></li>)}</ul>
  </>;
}

function TopicsSection() {
  const [topics, setTopics] = useState<StoredTopic[]>([]);
  const [form, setForm] = useState({ label: '', include: '', exclude: '', synonyms: '' });
  const load = () => void db.topics.toArray().then(setTopics);
  useEffect(load, []);
  async function submit(event: FormEvent) {
    event.preventDefault();
    try { await addTopic({ label: form.label, includePhrases: form.include.split(','), excludePhrases: form.exclude.split(','), synonyms: form.synonyms.split(',') }); setForm({ label: '', include: '', exclude: '', synonyms: '' }); load(); emit('signal-library-changed'); toast('Topic added.', { tone: 'ok' }); }
    catch (error) { toast(errorText(error, 'Could not add topic.'), { tone: 'error' }); }
  }
  async function toggle(topic: StoredTopic) { await db.topics.update(topic.id, { enabled: !topic.enabled }); load(); emit('signal-library-changed'); }
  async function addDigestTopics() {
    const existing = new Set(topics.map((topic) => topic.label.toLowerCase()));
    const missing = DIGEST_TOPICS.filter((topic) => !existing.has(topic.label.toLowerCase()));
    for (const topic of missing) await addTopic({ ...topic, synonyms: [] });
    load(); emit('signal-library-changed'); haptic.success();
    toast(missing.length ? `Added ${missing.length} digest topics. They tag your feed; nothing is hidden.` : 'All seven digest topics are already here.', { tone: 'ok' });
  }
  async function remove(topic: StoredTopic) { await db.topics.delete(topic.id); load(); emit('signal-library-changed'); }
  return <>
    <p>Comma-separated phrases. Exclusions always win. Topics tag and filter your feed; with source-only matching (the default) nothing is hidden.</p>
    <Button tone="glass" icon={<Sparkles size={15} />} onClick={() => void addDigestTopics()}>Add the 7 digest topics</Button>
    <form className="form-grid" onSubmit={(event) => void submit(event)}>
      <Field label="Topic name" required value={form.label} onChange={(event) => setForm({ ...form, label: event.target.value })} placeholder="Shopify" />
      <Field label="Include phrases" required value={form.include} onChange={(event) => setForm({ ...form, include: event.target.value })} placeholder="shopify, ecommerce" />
      <Field label="Exclude phrases" value={form.exclude} onChange={(event) => setForm({ ...form, exclude: event.target.value })} placeholder="jobs, hiring" />
      <Field label="Synonyms" hint="optional" value={form.synonyms} onChange={(event) => setForm({ ...form, synonyms: event.target.value })} placeholder="ads, advertising" />
      <Button type="submit" onClick={undefined}>Add topic</Button>
    </form>
    <ul className="list">{topics.map((topic) => <li key={topic.id} className="list-row"><div className="grow"><strong dir="auto">#{topic.label}</strong><small>{topic.includePhrases.join(' · ')}{topic.excludePhrases.length ? ` · not: ${topic.excludePhrases.join(', ')}` : ''}</small></div><button type="button" className={`toggle-pill ${topic.enabled ? 'is-on' : ''}`} onClick={() => void toggle(topic)}>{topic.enabled ? 'On' : 'Off'}</button><IconButton label={`Delete ${topic.label}`} onClick={() => void remove(topic)}><Trash2 size={16} /></IconButton></li>)}</ul>
  </>;
}

function FeedSection() {
  const [mode, setMode] = useState<'strict' | 'source_only'>('source_only');
  const [retention, setRetention] = useState(30);
  useEffect(() => { void db.settings.get('settings').then((settings) => { if (settings) { setMode(settings.topicMode); setRetention(settings.retentionDays); } }); }, []);
  async function save() { const current = await db.settings.get('settings'); await db.settings.put({ id: 'settings', topicMode: mode, refreshMinutes: 1440, retentionDays: Math.max(1, retention), newsLastSyncAt: current?.newsLastSyncAt }); haptic.success(); toast('Feed settings saved.', { tone: 'ok' }); }
  return <>
    <p>The feed reads from this phone’s local library, so it opens instantly and works offline. The sync schedule lives in the Sync tab.</p>
    <Select label="Topic matching" value={mode} onChange={(event) => setMode(event.target.value as 'strict' | 'source_only')}><option value="source_only">Source-only — show all feed items</option><option value="strict">Strict — only items matching your topics</option></Select>
    <Field label="Retention days" type="number" inputMode="numeric" min={1} value={retention} onChange={(event) => setRetention(Number(event.target.value))} />
    <Button onClick={() => void save()}>Save feed settings</Button>
  </>;
}

function NudgeSection() {
  const [enabled, setEnabled] = useState(true);
  useEffect(() => { void nudgesEnabled().then(setEnabled); }, []);
  return <>
    <Switch checked={enabled} onChange={(value) => void setNudgesEnabled(value).then((result) => { setEnabled(result); if (value && !result) toast('Notifications are blocked. Allow them for MORPHIOSE in Android settings.', { tone: 'error' }); })} label="Read-later & recap nudges" hint="At most one reminder a day for saved-but-unread reads, plus your weekly recap on Monday at 09:00. Scheduled on-device." />
    <p>Share any link to MORPHIOSE from Chrome or any app (Share → MORPHIOSE) to save it with an optional highlight — the phone version of the extension’s right-click capture.</p>
  </>;
}

function AiSection() {
  const [key, setKey] = useState(''); const [hasKey, setHasKey] = useState(false); const [status, setStatus] = useState<{ text: string; tone?: 'ok' | 'error' }>(); const [busy, setBusy] = useState(false);
  useEffect(() => { void getAiCredential().then((config) => setHasKey(Boolean(config))); }, []);
  async function save() { try { await saveAiCredential(key); setKey(''); setHasKey(true); setStatus({ text: 'Gemini key saved on this device only.', tone: 'ok' }); } catch (error) { setStatus({ text: errorText(error, 'Could not save the key.'), tone: 'error' }); } }
  async function test() { setBusy(true); try { await testGeminiConnection(); setStatus({ text: 'Gemini connection OK. AI summaries are ready on every article.', tone: 'ok' }); haptic.success(); } catch (error) { setStatus({ text: errorText(error, 'Gemini connection failed.'), tone: 'error' }); } finally { setBusy(false); } }
  return <>
    <p>Summaries run only when you tap “AI summary” on an article; that sends the article text to Google’s Gemini API ({GEMINI_MODEL}). The key stays on this phone and is excluded from normal backups. Chrome’s built-in on-device summarizer isn’t available inside Android apps.</p>
    <Field label="Gemini API key" type="password" autoComplete="off" value={key} onChange={(event) => setKey(event.target.value)} placeholder={hasKey ? 'A key is stored — paste to replace' : 'Paste a restricted Gemini key'} />
    <div className="btn-row"><Button disabled={!key.trim()} onClick={() => void save()}>Save key</Button><Button tone="glass" disabled={!hasKey || busy} onClick={() => void test()}>{busy ? 'Testing…' : 'Test connection'}</Button><Button tone="ghost" disabled={!hasKey} onClick={() => void clearAiCredential().then(() => { setHasKey(false); setStatus({ text: 'AI key removed from this device.' }); })}>Remove</Button></div>
    <Status text={status?.text} tone={status?.tone} />
  </>;
}

/** Storage & cache: what this phone keeps, and one-tap ways to slim it down (saved, notes, offline untouched). */
function StorageSection() {
  const [report, setReport] = useState<CacheReport>();
  const [busy, setBusy] = useState<string>();
  const load = () => void cacheReport().then(setReport).catch(() => undefined);
  useEffect(load, []);
  async function act(id: string, run: () => Promise<string>) {
    if (busy) return;
    setBusy(id); haptic.press();
    try { toast(await run(), { tone: 'ok' }); haptic.success(); } catch (error) { toast(errorText(error, 'That did not work.'), { tone: 'error' }); }
    finally { setBusy(undefined); load(); emit('signal-refresh-complete'); }
  }
  const usage = report?.usage;
  return <>
    <p>Caches trim themselves daily: reader copies of read articles after 30 days, sync history after 14, and removed articles’ search entries right away. Saved articles, notes and offline downloads are never touched here.</p>
    {usage && <div className="stack" style={{ gap: 6 }}><small className="mono">{formatBytes(usage.usedBytes)} used{usage.quotaBytes ? ` of ${formatBytes(usage.quotaBytes)}` : ''}</small><div className="progress"><span style={{ transform: `scaleX(${Math.min(1, usage.ratio)})` }} /></div></div>}
    {report && <ul className="list">
      {([['Articles', report.articles.toLocaleString()], ['Reader cache', `${report.readerCache.items} · ${formatBytes(report.readerCache.bytes)}`], ['Offline downloads', `${report.offline.items} · ${formatBytes(report.offline.bytes)}`], ['Search index', formatBytes(report.searchIndexBytes)], ['Sync history', `${report.syncHistory} runs`], ['Job listings', String(report.jobs)]] as const).map(([label, value]) => <li key={label} className="list-row"><div className="grow"><strong style={{ fontSize: 14 }}>{label}</strong></div><span className="mono" style={{ fontSize: 13 }}>{value}</span></li>)}
    </ul>}
    <Button icon={<Broom size={15} />} disabled={Boolean(busy)} onClick={() => void act('tidy', async () => { const settings = await db.settings.get('settings'); const removed = await cleanupExpiredArticles(settings?.retentionDays ?? 30); const result = await runHousekeeping(); return `Freed ${removed} expired articles and ${result.readerCache} reader copies.`; })}>{busy === 'tidy' ? 'Tidying…' : 'Free up space now'}</Button>
    <div className="btn-row">
      <Button tone="glass" disabled={Boolean(busy)} onClick={() => void act('reader', async () => `Cleared ${await clearReaderCache()} reader copies.`)}>Clear reader cache</Button>
      <Button tone="glass" disabled={Boolean(busy)} onClick={() => void act('history', async () => `Cleared ${await clearSyncHistory()} sync runs.`)}>Clear sync history</Button>
    </div>
    <div className="btn-row">
      <Button tone="ghost" disabled={Boolean(busy)} onClick={() => void act('index', async () => { const { rebuildSearchIndex } = await import('../../../src/features/search'); await rebuildSearchIndex(); return 'Search index rebuilt.'; })}>{busy === 'index' ? 'Rebuilding…' : 'Rebuild search index'}</Button>
      <Button tone="ghost" disabled={Boolean(busy)} onClick={() => void act('memory', async () => { await freeMemoryCaches(); return 'Memory caches released.'; })}>Free memory</Button>
    </div>
  </>;
}

function DataSection() {
  const [includeCredentials, setIncludeCredentials] = useState(false);
  const share = async (name: string, content: string, type: string, message: string) => { try { const result = await exportTextFile(name, content, type); if (result !== 'cancelled') toast(message, { tone: 'ok' }); } catch (error) { toast(errorText(error, 'Export failed.'), { tone: 'error' }); } };
  async function importBackup(file?: File) { if (!file) return; try { const result = await importSignalData(JSON.parse(await file.text()) as unknown); emit('signal-sources-changed'); emit('signal-library-changed'); toast(`Imported ${result.sources} sources, ${result.topics} topics and ${result.articles} articles.`, { tone: 'ok' }); } catch (error) { toast(errorText(error, 'Backup import failed.'), { tone: 'error' }); } }
  return <>
    <span className="eyebrow"><Archive size={12} /> Portability</span>
    <p>Export a JSON backup of your whole library, or merge one in without overwriting existing records. Files go to Android’s share sheet — save to Files, Drive, or send anywhere.</p>
    <div className="btn-row">
      <Button icon={<Download size={15} />} onClick={() => void exportSignalData().then((backup) => share(`morphiose-backup-${today()}.json`, JSON.stringify(backup, null, 2), 'application/json', 'Backup exported.'))}>Export backup</Button>
      <label className="btn btn-glass btn-md"><Upload size={15} /><span>Import backup</span><input className="visually-hidden" type="file" accept="application/json,.json" onChange={(event) => { void importBackup(event.target.files?.[0]); event.target.value = ''; }} /></label>
    </div>
    <Button tone="glass" onClick={() => void exportSavedArticlesMarkdown().then((markdown) => share(`morphiose-saved-${today()}.md`, markdown, 'text/markdown', 'Saved articles exported as Markdown.'))}>Export saved as Markdown</Button>
    <label className="check-row"><input type="checkbox" checked={includeCredentials} onChange={(event) => setIncludeCredentials(event.target.checked)} />I understand a credentials backup includes my Notion token in plain text.</label>
    <Button tone="ghost" disabled={!includeCredentials} onClick={() => void exportSignalData({ includeCredentials: true }).then((backup) => share(`morphiose-credential-backup-${today()}.json`, JSON.stringify(backup, null, 2), 'application/json', 'Credential backup exported. Protect this file.'))}>Export credentials backup</Button>

    <NotionClipperSettings />
  </>;
}

/**
 * Notion web clipper: paste the integration secret → it connects by itself and lists the databases
 * shared with the integration → Use one, or create a new clipping database inside a shared page.
 * The secret field is a masked *text* field (not type=password) so Android keyboards allow pasting,
 * and a Paste button reads the clipboard directly.
 */
function NotionClipperSettings() {
  const [config, setConfig] = useState<NotionConfig>();
  const [secret, setSecret] = useState('');
  const [reveal, setReveal] = useState(false);
  const [link, setLink] = useState('');
  const [phase, setPhase] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const [workspace, setWorkspace] = useState('');
  const [databases, setDatabases] = useState<NotionDatabase[]>([]);
  const [pages, setPages] = useState<NotionPage[]>([]);
  const [parent, setParent] = useState('');
  const [newTitle, setNewTitle] = useState('MORPHIOSE Reading Hub');
  const [creating, setCreating] = useState(false);
  const lastTried = useRef('');

  const connect = async (value = secret, preferredLink = link) => {
    const kind = classifyNotionInput(value);
    if (kind === 'empty') { setPhase('error'); setMessage('Paste your Notion integration secret first (it starts with ntn_).'); return; }
    if (kind === 'database-link') { setPhase('error'); setMessage('That’s a database link, not the secret. Put the link in the field below, and paste the secret (ntn_…) here.'); return; }
    lastTried.current = value.trim();
    setPhase('connecting'); setMessage('Connecting to Notion…');
    try {
      const api = createNotionApi(value.trim());
      const [who, found, parents] = await Promise.all([api.me(), api.searchDatabases(), api.searchPages()]);
      setWorkspace(who.workspace ?? who.name); setPages(parents); setParent((current) => current || parents[0]?.id || '');
      let list = found;
      const wanted = preferredLink.trim() ? normalizeNotionId(preferredLink) : '';
      if (wanted && !found.some((db) => db.id.replace(/-/g, '') === wanted)) {
        try { const schema = await api.getSchema(wanted); list = [{ id: schema.id, title: schema.title }, ...found]; }
        catch (error) { toast(errorText(error, 'Could not open that database link.'), { tone: 'error' }); }
      }
      setDatabases(list); setPhase('connected'); haptic.success();
      setMessage(list.length ? `Connected · ${list.length} database${list.length === 1 ? '' : 's'} shared with this integration.` : parents.length ? 'Connected. No databases are shared yet — create one below.' : 'Connected, but nothing is shared with the integration yet. In Notion open a page → ⋯ → Connections → add your integration, then tap Refresh.');
      const target = wanted ? list.find((db) => db.id.replace(/-/g, '') === wanted) : undefined;
      // Keep the secret right away; the database is chosen next (or the linked one is used directly).
      if (target) await choose(target, value.trim());
      else if (config && config.token === value.trim()) setConfig(config);
    } catch (error) { setPhase('error'); setMessage(errorText(error, 'Could not reach Notion.')); }
  };

  async function choose(database: NotionDatabase, token = secret.trim()) {
    const next = { token, databaseId: database.id, databaseTitle: database.title };
    await saveNotionConfig(next); setConfig(next); haptic.success();
    toast(`Articles will be saved to “${database.title}”.`, { tone: 'ok' });
  }
  async function create() {
    if (!parent) return;
    setCreating(true);
    try { const database = await createNotionApi(secret.trim()).createClipDatabase(parent, newTitle.trim() || 'MORPHIOSE Reading Hub'); setDatabases((current) => [database, ...current]); await choose(database); }
    catch (error) { toast(errorText(error, 'Could not create the database.'), { tone: 'error' }); }
    finally { setCreating(false); }
  }
  async function paste() {
    try {
      const { value } = await Clipboard.read();
      const text = (value ?? '').trim();
      if (!text) { toast('The clipboard is empty — copy the secret in Notion first.'); return; }
      if (classifyNotionInput(text) === 'database-link') { setLink(text); toast('Database link pasted below. Now copy and paste the secret.'); return; }
      setSecret(text); void connect(text);
    } catch { toast('Couldn’t read the clipboard — long-press the field and choose Paste.', { tone: 'error' }); }
  }
  async function disconnect() {
    await clearNotionConfig(); setConfig(undefined); setSecret(''); setDatabases([]); setPages([]); setWorkspace(''); setPhase('idle'); setMessage(''); lastTried.current = '';
    toast('Notion disconnected from this phone.');
  }

  // Saved connection: list its databases straight away when the panel opens.
  useEffect(() => { void getNotionConfig().then((stored) => { setConfig(stored); if (stored) { setSecret(stored.token); void connect(stored.token, ''); } }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // A complete secret connects by itself (typed, pasted from the keyboard, or autofilled).
  useEffect(() => {
    const value = secret.trim();
    if (classifyNotionInput(value) !== 'secret' || value === lastTried.current) return;
    const timer = setTimeout(() => void connect(value), 500);
    return () => clearTimeout(timer);
  }, [secret]); // eslint-disable-line react-hooks/exhaustive-deps

  const inUse = (database: NotionDatabase) => config?.databaseId.replace(/-/g, '') === database.id.replace(/-/g, '');
  return <>
    <span className="eyebrow" style={{ marginTop: 10 }}>Notion web clipper</span>
    {phase === 'connected' || config
      ? <div className={`notion-status ${phase === 'connected' ? 'is-ok' : ''}`}><span className="health ok" /><div className="grow"><strong>{phase === 'connected' ? `Connected${workspace ? ` to ${workspace}` : ''}` : 'Saved connection'}</strong><small>{config ? `Saving articles to “${config.databaseTitle ?? 'your database'}”` : 'Choose a database below'}</small></div><Button size="sm" tone="ghost" onClick={() => void disconnect()}>Disconnect</Button></div>
      : <ol className="notion-steps">
          <li>On notion.so/profile/integrations create an <b>Internal</b> integration and copy its <b>Internal Integration Secret</b> (ntn_…).</li>
          <li>In Notion, open the page you want to save into → <b>⋯ → Connections → Add connection</b> → pick your integration.</li>
          <li>Paste the secret below — MORPHIOSE connects and lists your databases. The secret stays on this phone.</li>
        </ol>}
    <div className="field"><span>Integration secret</span>
      <div className="secret-row">
        <input className={`input grow ${reveal ? '' : 'masked'}`} type="text" inputMode="text" autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} value={secret} onChange={(event) => setSecret(event.target.value)} onInput={(event) => setSecret((event.target as HTMLInputElement).value)} placeholder="ntn_…" aria-label="Notion integration secret" />
        <button type="button" className="icon-btn" aria-label={reveal ? 'Hide secret' : 'Show secret'} onClick={() => setReveal(!reveal)}>{reveal ? <EyeOff size={17} /> : <Eye size={17} />}</button>
        <Button size="sm" tone="glass" icon={<ClipboardPaste size={15} />} onClick={() => void paste()}>Paste</Button>
      </div>
    </div>
    <Field label="Database link" hint="optional" value={link} onChange={(event) => setLink(event.target.value)} placeholder="https://www.notion.so/…?v=…" />
    <Button onClick={() => void connect()} disabled={phase === 'connecting'}>{phase === 'connecting' ? 'Connecting…' : phase === 'connected' ? 'Refresh databases' : 'Connect & list databases'}</Button>
    {message && <Status text={message} tone={phase === 'error' ? 'error' : phase === 'connected' ? 'ok' : 'info'} />}

    {phase === 'connected' && <>
      {databases.length > 0 && <><span className="eyebrow">Your databases</span><ul className="list">{databases.map((database) => <li key={database.id} className="list-row"><span aria-hidden="true" style={{ fontSize: 20 }}>{database.icon ?? '🗂️'}</span><div className="grow"><strong>{database.title}</strong>{inUse(database) && <small>Articles are saved here</small>}</div>{inUse(database) ? <Chip tone="signal">In use</Chip> : <Button size="sm" tone="glass" onClick={() => void choose(database)}>Use</Button>}</li>)}</ul></>}
      <div className="glass-card stack" style={{ padding: 14 }}>
        <span className="eyebrow">Create a new database</span>
        {pages.length
          ? <><Select label="Inside page" value={parent} onChange={(event) => setParent(event.target.value)}>{pages.map((page) => <option key={page.id} value={page.id}>{page.title}</option>)}</Select>
              <Field label="Name" value={newTitle} onChange={(event) => setNewTitle(event.target.value)} />
              <Button tone="glass" disabled={creating || !parent} onClick={() => void create()}>{creating ? 'Creating…' : 'Create & use this database'}</Button>
              <p style={{ fontSize: 12.5 }}>Comes with Title, URL, Tags, Type, Site, Author, Published, Saved, Summary, Status and Cover columns.</p></>
          : <p>Share a page with your integration first (in Notion: ⋯ → Connections → Add connection), then tap Refresh databases.</p>}
      </div>
    </>}
  </>;
}

/** Reader: Medium stories through Freedium (github.com/Freedium-cfd). */
export function ReaderPrefs() {
  const [settings, setSettings] = useState<ReaderSettings>(DEFAULT_READER_SETTINGS);
  useEffect(() => { void getReaderSettings().then(setSettings); }, []);
  const update = (patch: Partial<ReaderSettings>) => void saveReaderSettings(patch).then((next) => { setSettings(next); toast('Reader settings saved.', { tone: 'ok' }); });
  return <>
    <Switch checked={settings.freediumEnabled} onChange={(freediumEnabled) => update({ freediumEnabled })} label="Read Medium through Freedium" hint="Medium stories (including custom-domain publications) open in full; falls back to the original page." />
    <div className="row"><div className="grow"><Field label="Freedium address" value={settings.freediumBase} onChange={(event) => setSettings({ ...settings, freediumBase: event.target.value })} /></div><Button size="sm" tone="glass" style={{ alignSelf: 'flex-end', minHeight: 48 }} onClick={() => update({ freediumBase: settings.freediumBase })}>Save</Button></div>
  </>;
}
