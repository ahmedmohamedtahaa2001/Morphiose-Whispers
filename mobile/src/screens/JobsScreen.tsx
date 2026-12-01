import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { AlertTriangle, BellRing, Bookmark, BriefcaseBusiness, CircleDollarSign, Clock3, Copy, Download, ExternalLink, MapPin, Plus, Radio, RefreshCw, Search, ShieldAlert, ShieldCheck, SlidersHorizontal, Sparkles, Trash2, Upload, X } from 'lucide-react';
import { Clipboard } from '@capacitor/clipboard';
import { buildOpportunitySearchQuery, filterAndSortJobs, normalizeJobText, type OpportunityView } from '../../../src/core/jobs';
import { formatPay, learnJobPreferences, postedLabel, rankJobs, type RankedJob } from '../../../src/core/opportunity-intel';
import { db } from '../../../src/infra/storage/db';
import type { CommunityLink, Job, JobSource, JobState, OpportunityJobType, OpportunitySettings, OpportunityTrack, QuickSearchLink } from '../../../src/infra/storage/types';
import { addManualJobFeed, ensureOpportunityDefaults, recommendedSources } from '../../../src/features/opportunities/service';
import { defaultOpportunitySettings } from '../../../src/features/opportunities/defaults';
import { validateSourceUrl } from '../../../src/core/source-url';
import { createNotionClient } from '../../../src/integrations/notion/client';
import { getNotionConfig } from '../../../src/integrations/notion/credentials';
import { Button, Card, Chip, Empty, Field, IconButton, Ring, SectionHeader, Segmented, Select, Sheet, Switch, TextArea } from '../ui/kit';
import { Scene, TopBar, usePullToRefresh } from '../ui/chrome';
import { MaskedLines, reveal } from '../ui/motion';
import { errorText, haptic, hostOf, pendingRoute, toast, useBus } from '../ui/hooks';
import { runOpportunityRefresh } from '../platform/background';
import { openExternal } from '../platform/links';
import { exportTextFile, today } from '../platform/files';

const REGIONS: Array<{ id: OpportunityView; label: string }> = [{ id: 'radar', label: 'Remote & freelance' }, { id: 'egypt', label: 'Egypt' }, { id: 'mena', label: 'MENA' }, { id: 'remote', label: 'Global remote' }];
const TRACKS: Array<{ id: OpportunityTrack; label: string }> = [{ id: 'shopify', label: 'Shopify' }, { id: 'media_buying', label: 'Media buying' }, { id: 'vibe_coding', label: 'AI builder' }, { id: 'other_dev', label: 'Other dev' }];
const JOB_TYPES: Array<{ id: OpportunityJobType | 'all'; label: string }> = [{ id: 'all', label: 'All' }, { id: 'freelance', label: 'Freelance' }, { id: 'contract', label: 'Contract' }, { id: 'full_time', label: 'Full-time' }, { id: 'part_time', label: 'Part-time' }];
const STATUSES: JobState['status'][] = ['new', 'saved', 'applied', 'interview', 'offer', 'rejected', 'ignored'];
type View = 'matches' | 'pipeline' | 'sources' | 'search' | 'toolkit';
const PIPELINE: JobState['status'][] = ['interview', 'offer', 'applied', 'saved'];
const FOLLOW_UP_DAYS = 7;
const byId = <T extends { id: string }>(items: T[], id: string, patch: Partial<T>) => items.map((item) => item.id === id ? { ...item, ...patch } : item);
const safeUrl = (value: string) => { try { return /^https?:$/.test(new URL(value).protocol); } catch { return false; } };
const renderSearchLink = (link: QuickSearchLink) => link.template.replaceAll('{query}', encodeURIComponent(buildOpportunitySearchQuery(link.track, link.region))).replaceAll('{location}', encodeURIComponent(link.region === 'egypt' ? 'Egypt' : link.region === 'mena' ? 'Middle East' : 'Remote'));
const posted = (job: Job) => postedLabel(job).text;
const pay = (job: Job) => !job.salaryMin && !job.salaryMax ? undefined : job.payPeriod ? formatPay({ min: job.salaryMin, max: job.salaryMax, currency: job.salaryCurrency ?? 'USD', period: job.payPeriod }) : `${job.salaryCurrency ?? ''} ${job.salaryMin?.toLocaleString() ?? ''}${job.salaryMax ? `–${job.salaryMax.toLocaleString()}` : '+'}`;

export function JobsScreen({ active }: { active: boolean }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [states, setStates] = useState<Record<string, JobState>>({});
  const [sources, setSources] = useState<JobSource[]>([]);
  const [settings, setSettings] = useState<OpportunitySettings>(defaultOpportunitySettings());
  const [visitCutoff, setVisitCutoff] = useState(0);
  const [region, setRegion] = useState<OpportunityView>('radar');
  const [view, setView] = useState<View>('matches');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [openJob, setOpenJob] = useState<string>();
  const [filtersOpen, setFiltersOpen] = useState(false);
  // The learned ranking uses the states as of the last load: opening a job's details (a learning
  // signal) must not reshuffle the list behind it.
  const [learnStates, setLearnStates] = useState<JobState[]>([]);
  useEffect(() => { if (pendingRoute.jobsView) { setView(pendingRoute.jobsView as View); pendingRoute.jobsView = undefined; } }, []);
  useBus<string>('morphiose-jobs-view', (next) => { if (next) { setView(next as View); pendingRoute.jobsView = undefined; } });

  const load = useCallback(async () => {
    try {
      await ensureOpportunityDefaults();
      const [nextJobs, nextStates, nextSources, saved] = await Promise.all([db.jobs.orderBy('matchScore').reverse().toArray(), db.jobStates.toArray(), db.jobSources.toArray(), db.opportunitySettings.get('opportunities')]);
      setJobs(nextJobs); setStates(Object.fromEntries(nextStates.map((state) => [state.jobId, state]))); setLearnStates(nextStates); setSources(nextSources); setSettings(saved ?? defaultOpportunitySettings());
    } catch (error) { toast(errorText(error, 'Could not load your local opportunities.'), { tone: 'error' }); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useBus('morphiose-jobs-refreshed', () => void load());
  // Visiting the workspace marks matches as seen (drives the "new high matches" badge), like the extension.
  useEffect(() => {
    if (!active) return;
    void (async () => {
      const saved = await db.opportunitySettings.get('opportunities');
      setVisitCutoff(saved?.lastVisitedAt ?? 0);
      if (saved) await db.opportunitySettings.put({ ...saved, lastVisitedAt: Date.now() });
      await chrome.action.setBadgeText({ text: '' });
    })();
  }, [active]);

  async function saveSettings(patch: Partial<OpportunitySettings>) { const next = { ...settings, ...patch }; setSettings(next); await db.opportunitySettings.put(next); }
  async function refresh() {
    if (busy) return;
    setBusy(true); haptic.press();
    try {
      const summary = await runOpportunityRefresh();
      await load(); haptic.success();
      toast(summary.failures ? `Saved ${summary.total} new opportunities · ${summary.failures} sources reported an issue.` : `Refresh complete · ${summary.total} new opportunities.`, { tone: summary.failures ? 'info' : 'ok' });
    } catch (error) { toast(errorText(error, 'Could not refresh opportunities.'), { tone: 'error' }); }
    finally { setBusy(false); }
  }
  const pull = usePullToRefresh(scroller, refresh, busy);
  async function setJobStatus(jobId: string, patch: Partial<JobState>) {
    const previous = (await db.jobStates.get(jobId)) ?? states[jobId];
    // Applying starts the clock: a follow-up a week later is the usual nudge, unless one is already set.
    const autoFollowUp = patch.status === 'applied' && previous?.status !== 'applied' && !previous?.followUpAt && patch.followUpAt === undefined;
    const followUpAt = autoFollowUp ? (() => { const date = new Date(Date.now() + FOLLOW_UP_DAYS * 86_400_000); date.setHours(10, 0, 0, 0); return date.getTime(); })() : undefined;
    const next = { ...(previous ?? { jobId, status: 'new' as const, updatedAt: Date.now() }), ...patch, ...(followUpAt ? { followUpAt } : {}), updatedAt: Date.now() };
    await db.jobStates.put(next);
    setStates((current) => ({ ...current, [jobId]: next }));
    if (followUpAt) toast(`Applied ✓ — we’ll remind you to follow up on ${new Date(followUpAt).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}.`, { tone: 'ok', action: { label: 'Pipeline', run: () => { setOpenJob(undefined); setView('pipeline'); } } });
    if (patch.status !== undefined || patch.followUpAt !== undefined || followUpAt) window.dispatchEvent(new Event('signal-reminders-changed'));
  }
  /** Implicit interest (a light learning signal). Leaves `updatedAt` alone: that dates the pipeline status. */
  async function trackJob(jobId: string, kind: 'view' | 'listing') {
    const current = (await db.jobStates.get(jobId)) ?? { jobId, status: 'new' as const, updatedAt: Date.now() };
    const next: JobState = { ...current, ...(kind === 'view' ? { views: (current.views ?? 0) + 1 } : { listingOpens: (current.listingOpens ?? 0) + 1 }), lastViewedAt: Date.now() };
    await db.jobStates.put(next);
    setStates((all) => ({ ...all, [jobId]: next }));
  }
  async function exportToNotion(job: Job) {
    try {
      const config = await getNotionConfig();
      if (!config) throw new Error('Connect Notion in the control room before exporting opportunities.');
      await setJobStatus(job.id, { notionSyncState: 'pending' });
      const client = createNotionClient(config.token, config.databaseId);
      if (!client.saveJob) throw new Error('Job export is not available in this Notion client.');
      await client.saveJob(job, states[job.id]?.status ?? 'saved', `job:${job.id}:notion:v1`);
      await setJobStatus(job.id, { notionSyncState: 'synced' });
      toast(`Exported “${job.title}” to Notion.`, { tone: 'ok' });
    } catch (error) { await setJobStatus(job.id, { notionSyncState: 'failed' }); toast(errorText(error, 'Could not export to Notion.'), { tone: 'error' }); }
  }
  async function enableRecommended() {
    const pack = recommendedSources(sources);
    if (!pack.length) { toast('The remote & freelance pack is already on.'); return; }
    await Promise.all(pack.map((source) => db.jobSources.update(source.id, { enabled: true, lastError: undefined })));
    await load(); toast(`Enabled ${pack.length} remote & freelance sources. Refreshing…`);
    void refresh();
  }

  const ranked = useMemo(() => rankJobs(jobs, learnJobPreferences(jobs, learnStates), Date.now()), [jobs, learnStates]);
  const pipelineJobs = useMemo(() => ranked.filter((job) => PIPELINE.includes(states[job.id]?.status ?? 'new')), [ranked, states]);
  const visible = useMemo(() => filterAndSortJobs(ranked, settings, region).filter((job) => states[job.id]?.status !== 'ignored' && (!query || normalizeJobText(`${job.title} ${job.company} ${job.location} ${job.country ?? ''} ${job.snippet ?? ''} ${job.tags.join(' ')}`).includes(normalizeJobText(query)))), [ranked, settings, region, query, states]);
  const fresh = jobs.filter((job) => job.matchScore >= 70 && job.eligibility !== 'restricted' && !job.flags?.length && job.fetchedAt > visitCutoff && (states[job.id]?.status ?? 'new') === 'new').length;
  const enabledCount = sources.filter((source) => source.enabled).length;
  const pipeline = Object.values(states).filter((state) => ['applied', 'interview', 'offer'].includes(state.status)).length;
  const opened = openJob ? ranked.find((job) => job.id === openJob) : undefined;
  const filterCount = (settings.jobType !== 'all' ? 1 : 0) + (settings.postedWithin !== 'all' ? 1 : 0) + (settings.workMode !== 'all' ? 1 : 0) + (settings.minScore ? 1 : 0) + (settings.minSalary ? 1 : 0) + (settings.country !== 'all' ? 1 : 0) + settings.includeKeywords.length + settings.excludeKeywords.length;

  return <div ref={scroller} className={`screen ${active ? '' : 'is-hidden'}`} aria-hidden={!active}>
    {pull}
    <TopBar scroller={scroller} title="Opportunities" eyebrow="Jobs · local matching" actions={<IconButton label="Refresh opportunities" onClick={() => void refresh()} disabled={busy}><RefreshCw size={18} className={busy ? 'spin' : ''} /></IconButton>} />
    <Scene scroller={scroller} tone="amber" small icon={<BriefcaseBusiness size={40} strokeWidth={1.2} />}>
      <span className="eyebrow" style={{ color: 'var(--amber)' }}>Matched on-device</span>
      <h1 className="scene-title"><MaskedLines lines={['Find your']} /><span className="accent"><MaskedLines lines={['next move.']} delay={120} /></span></h1>
      <div className="scene-stats"><span className="stat-pill"><b>{fresh}</b> new high matches</span><span className="stat-pill"><Radio size={12} /><b>{enabledCount}</b> sources</span>{pipeline > 0 && <span className="stat-pill"><b>{pipeline}</b> in pipeline</span>}</div>
    </Scene>
    <div className="subnav"><Segmented<View> label="Opportunities section" value={view} onChange={setView} options={[{ id: 'matches', label: 'Matches', count: visible.length }, { id: 'pipeline', label: 'Pipeline', count: pipelineJobs.length || undefined }, { id: 'sources', label: 'Sources' }, { id: 'search', label: 'Search' }, { id: 'toolkit', label: 'Tools' }]} /></div>

    <div className="screen-pad stack">
      {view === 'matches' && <>
        <div className="chip-scroller">{REGIONS.map((item) => <Chip key={item.id} active={region === item.id} onClick={() => setRegion(item.id)}>{item.label}</Chip>)}</div>
        <div className="chip-scroller">{TRACKS.map((track) => <Chip key={track.id} tone="violet" active={settings.selectedTracks.includes(track.id)} onClick={() => void saveSettings({ selectedTracks: settings.selectedTracks.includes(track.id) ? settings.selectedTracks.filter((item) => item !== track.id) : [...settings.selectedTracks, track.id] })}>{track.label}</Chip>)}</div>
        <div className="row"><label className="search-field grow"><Search size={16} aria-hidden="true" /><input className="input" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Titles, companies, skills…" aria-label="Search opportunities" /></label><IconButton label="Match filters" badge={filterCount || undefined} onClick={() => setFiltersOpen(true)}><SlidersHorizontal size={18} /></IconButton></div>
        {loading ? [0, 1].map((index) => <div key={index} className="skeleton" style={{ height: 190 }} />)
          : visible.length ? visible.slice(0, 120).map((job, index) => <JobCard key={job.id} job={job} state={states[job.id]} index={index} onOpen={() => { setOpenJob(job.id); void trackJob(job.id, 'view'); }} onListing={() => void trackJob(job.id, 'listing')} onSave={() => { haptic.tap(); void setJobStatus(job.id, { status: states[job.id]?.status === 'saved' ? 'new' : 'saved' }); }} />)
          : <Card><Empty icon={<BriefcaseBusiness size={24} />} title={sources.some((source) => source.enabled && source.lastError) ? 'Sources need a check' : 'No matches yet'} body={recommendedSources(sources).length ? 'Turn on the remote & freelance pack: job boards with location data plus freelance marketplaces and hiring boards.' : 'Broaden your filters, or pull down to refresh your sources.'}>{recommendedSources(sources).length > 0 && <Button icon={<Sparkles size={15} />} onClick={() => void enableRecommended()}>Enable pack ({recommendedSources(sources).length})</Button>}<Button tone="glass" onClick={() => setView('sources')}>Manage sources</Button></Empty></Card>}
        {visible.length > 120 && <p className="feed-sentinel">Showing the top 120 · refine filters to see more</p>}
      </>}
      {view === 'pipeline' && <PipelinePanel jobs={pipelineJobs} states={states} onOpen={(id) => { setOpenJob(id); void trackJob(id, 'view'); }} onBrowse={() => setView('matches')} />}
      {view === 'sources' && <SourcesPanel sources={sources} reload={load} onPack={() => void enableRecommended()} />}
      {view === 'search' && <SearchPanel settings={settings} save={saveSettings} />}
      {view === 'toolkit' && <ToolkitPanel settings={settings} save={saveSettings} reload={load} />}
    </div>

    <JobFilters open={filtersOpen} onClose={() => setFiltersOpen(false)} settings={settings} save={saveSettings} count={visible.length} />
    <JobSheet job={opened} state={opened ? states[opened.id] : undefined} onListing={(id) => void trackJob(id, 'listing')} onClose={() => setOpenJob(undefined)} onStatus={setJobStatus} onExport={exportToNotion} onIgnore={async (company) => { await saveSettings({ ignoredCompanies: [...new Set([...settings.ignoredCompanies, company])] }); setOpenJob(undefined); toast(`${company} hidden from future matches.`); }} snippets={settings.proposalSnippets} />
  </div>;
}

function JobCard({ job, state, index, onOpen, onSave, onListing }: { job: Job & Partial<RankedJob>; state?: JobState; index: number; onOpen: () => void; onSave: () => void; onListing: () => void }) {
  const salary = pay(job);
  return <article ref={reveal} className="glass-card job reveal" style={{ '--rd': `${Math.min(index, 4) * 60}ms` } as React.CSSProperties} onClick={onOpen} aria-label={`${job.title} at ${job.company}`}>
    <div className="job-top">
      <div className="grow"><span className="eyebrow" style={{ color: 'var(--muted)' }}>{job.sourceName}</span><h3 className="job-title" dir="auto" style={{ marginTop: 4 }}>{job.title}</h3><p className="job-company" dir="auto">{job.company}</p></div>
      <Ring value={job.matchScore} label={`${job.matchScore}% match`} tone={job.matchScore >= 70 ? 'signal' : job.matchScore >= 45 ? 'amber' : 'rose'} />
    </div>
    <div className="meta-row"><span><MapPin size={13} />{job.location}</span><span className={postedLabel(job).fresh ? 'is-fresh' : undefined}><Clock3 size={13} />{posted(job)}</span>{salary && <span><CircleDollarSign size={13} />{salary}</span>}</div>
    <div className="row wrap" style={{ gap: 6 }}><Chip tone="signal">{job.workMode}</Chip><Chip>{job.jobType.replace('_', '-')}</Chip>{job.track.slice(0, 2).map((track) => <Chip key={track} tone="violet">{TRACKS.find((item) => item.id === track)?.label ?? track}</Chip>)}</div>
    {job.eligibility === 'restricted' ? <div className="banner bad"><ShieldAlert size={14} />Not open to you · {job.eligibilityNote}</div> : job.flags?.length ? <div className="banner warn"><AlertTriangle size={14} />Be careful: {job.flags.join(' · ')}</div> : job.eligibility === 'worldwide' ? <div className="banner ok"><ShieldCheck size={14} />Open worldwide</div> : null}
    <div className="row" onClick={(event) => event.stopPropagation()}>
      <span className="grow muted" style={{ fontSize: 12 }}>{state && state.status !== 'new' ? `Status · ${state.status}` : ''}</span>
      <button type="button" className={`mini-action ${state?.status === 'saved' ? 'is-on' : ''}`} aria-label={state?.status === 'saved' ? 'Unsave' : 'Save'} onClick={onSave}><Bookmark size={18} /></button>
      <button type="button" className="mini-action" aria-label="Open listing" onClick={() => { onListing(); void openExternal(job.url); }}><ExternalLink size={18} /></button>
    </div>
  </article>;
}

function JobSheet({ job, state, onClose, onStatus, onExport, onIgnore, snippets, onListing }: { job?: Job & Partial<RankedJob>; state?: JobState; onListing: (id: string) => void; onClose: () => void; onStatus: (id: string, patch: Partial<JobState>) => Promise<void>; onExport: (job: Job) => Promise<void>; onIgnore: (company: string) => Promise<void>; snippets: OpportunitySettings['proposalSnippets'] }) {
  const [notes, setNotes] = useState('');
  const [followUp, setFollowUp] = useState('');
  useEffect(() => { setNotes(state?.notes ?? ''); }, [job?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Follows the stored value too: marking "applied" sets a follow-up while the sheet is open, and a stale
  // empty field would otherwise erase it on "Save tracking".
  useEffect(() => { setFollowUp(state?.followUpAt ? new Date(state.followUpAt).toISOString().slice(0, 10) : ''); }, [job?.id, state?.followUpAt]);
  if (!job) return <Sheet open={false} onClose={onClose} title="">{null}</Sheet>;
  const status = state?.status ?? 'new';
  const reasons = [...(job.rankReasons ?? []), ...job.matchReasons.filter((reason) => !reason.startsWith('⚠') && !reason.startsWith('Not open'))].slice(0, 6);
  const salary = pay(job);
  const relevant = snippets.filter((snippet) => job.track.includes(snippet.track));
  return <Sheet open onClose={onClose} tall eyebrow={`${job.sourceName} · ${posted(job)}`} title={job.title} footer={<><Button tone="glass" icon={<Bookmark size={16} />} onClick={() => void onStatus(job.id, { status: status === 'saved' ? 'new' : 'saved' })}>{status === 'saved' ? 'Saved' : 'Save'}</Button><Button icon={<ExternalLink size={16} />} onClick={() => { onListing(job.id); void openExternal(job.url); }}>Open listing</Button></>}>
    <div className="row"><Ring value={job.matchScore} size={64} stroke={5} label={`${job.matchScore}% match`}>{job.matchScore}%</Ring><div className="grow"><h3 dir="auto">{job.company}</h3><div className="meta-row" style={{ marginTop: 4 }}><span><MapPin size={13} />{job.location}</span>{salary && <span><CircleDollarSign size={13} />{salary}</span>}</div></div></div>
    {job.eligibility && <div className={`banner ${job.eligibility === 'restricted' ? 'bad' : job.eligibility === 'unknown' ? 'warn' : 'ok'}`}>{job.eligibility === 'restricted' ? <ShieldAlert size={14} /> : <ShieldCheck size={14} />}{job.eligibility === 'worldwide' ? 'Open worldwide' : job.eligibility === 'region_ok' ? job.eligibilityNote : job.eligibility === 'restricted' ? `Not open to you · ${job.eligibilityNote}` : 'Eligibility not stated — check before applying'}</div>}
    {job.flags?.length ? <div className="banner warn"><AlertTriangle size={14} />Be careful: {job.flags.join(' · ')}</div> : null}
    {reasons.length > 0 && <div className="stack" style={{ gap: 6 }}><span className="eyebrow">Why it ranks here</span><ul className="why-list">{reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul></div>}
    <div className="row wrap" style={{ gap: 6 }}>{job.track.map((track) => <Chip key={track} tone="violet">{TRACKS.find((item) => item.id === track)?.label ?? track}</Chip>)}{job.tags.slice(0, 6).map((tag) => <Chip key={tag}>{tag}</Chip>)}</div>
    {job.snippet && <p className="selectable" dir="auto" style={{ color: 'var(--ink-2)', fontSize: 14, lineHeight: 1.6 }}>{job.snippet.slice(0, 900)}</p>}
    <div className="stack" style={{ gap: 8 }}><span className="eyebrow">Pipeline</span><div className="pipeline" role="radiogroup" aria-label="Application status">{STATUSES.map((value, index) => <button key={value} type="button" role="radio" aria-checked={status === value} className={status === value ? 'is-active' : index < STATUSES.indexOf(status) && index <= 4 ? 'is-past' : ''} onClick={() => { haptic.tap(); void onStatus(job.id, { status: value }); }}>{value}</button>)}</div></div>
    <TextArea label="Notes" dir="auto" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Contacts, salary talk, next steps…" />
    <Field label="Follow up on" type="date" value={followUp} onChange={(event) => setFollowUp(event.target.value)} />
    <Button tone="glass" onClick={() => void onStatus(job.id, { notes, followUpAt: followUp ? new Date(`${followUp}T12:00:00`).getTime() : undefined }).then(() => toast('Tracking saved.', { tone: 'ok' }))}>Save tracking</Button>
    {relevant.length > 0 && <div className="stack" style={{ gap: 8 }}><span className="eyebrow">Your pitches for this track</span>{relevant.map((snippet) => <Button key={snippet.id} tone="glass" icon={<Copy size={15} />} onClick={() => void Clipboard.write({ string: snippet.body }).then(() => toast(`Copied “${snippet.label}”.`, { tone: 'ok' }))}>{snippet.label}</Button>)}</div>}
    {['saved', 'applied', 'interview', 'offer'].includes(status) && <Button tone="glass" onClick={() => void onExport(job)}>{state?.notionSyncState === 'synced' ? 'In Notion ✓' : state?.notionSyncState === 'pending' ? 'Sending…' : state?.notionSyncState === 'failed' ? 'Retry Notion export' : 'Export to Notion'}</Button>}
    <Button tone="danger" icon={<X size={15} />} onClick={() => void onIgnore(job.company)}>Ignore {job.company}</Button>
  </Sheet>;
}

function JobFilters({ open, onClose, settings, save, count }: { open: boolean; onClose: () => void; settings: OpportunitySettings; save: (patch: Partial<OpportunitySettings>) => Promise<void>; count: number }) {
  const [keyword, setKeyword] = useState('');
  const add = (field: 'includeKeywords' | 'excludeKeywords' | 'ignoredKeywords') => { const value = keyword.trim(); if (!value) return; void save({ [field]: [...new Set([...settings[field], value])] }); setKeyword(''); };
  return <Sheet open={open} onClose={onClose} eyebrow="Match filters" title="Tune your matches" footer={<Button onClick={onClose}>Show {count}</Button>}>
    <div className="field"><span>Job type</span><Segmented label="Job type" value={settings.jobType} onChange={(jobType) => void save({ jobType })} options={JOB_TYPES} /></div>
    <div className="form-grid two">
      <Select label="Posted" value={settings.postedWithin} onChange={(event) => void save({ postedWithin: event.target.value as OpportunitySettings['postedWithin'] })}><option value="24h">Last 24 hours</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="all">Any time</option></Select>
      <Select label="Work mode" value={settings.workMode} onChange={(event) => void save({ workMode: event.target.value as OpportunitySettings['workMode'] })}><option value="all">Any mode</option><option value="remote">Remote</option><option value="hybrid">Hybrid</option><option value="onsite">On-site</option></Select>
      <Select label="Min match" value={settings.minScore} onChange={(event) => void save({ minScore: Number(event.target.value) })}><option value={0}>Any score</option><option value={35}>35+</option><option value={55}>55+</option><option value={70}>70+</option><option value={85}>85+</option></Select>
      <Select label="Sort" value={settings.sort} onChange={(event) => void save({ sort: event.target.value as OpportunitySettings['sort'] })}><option value="match">Best match</option><option value="newest">Newest</option><option value="salary">Salary</option></Select>
      <Field label="Min salary" type="number" inputMode="numeric" min={0} value={settings.minSalary ?? ''} onChange={(event) => void save({ minSalary: Number(event.target.value) || undefined })} placeholder="Any" />
      <Field label="Country" value={settings.country === 'all' ? '' : settings.country} onChange={(event) => void save({ country: event.target.value || 'all' })} placeholder="Any" />
    </div>
    <Switch checked={settings.hideRestricted !== false} onChange={(hideRestricted) => void save({ hideRestricted })} label="Only roles I can take" hint="Hide remote roles limited to other countries (e.g. “US only”)." />
    <div className="field"><span>Keywords</span><input className="input" value={keyword} onChange={(event) => setKeyword(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') add('includeKeywords'); }} placeholder="Keyword to include / exclude" /></div>
    <div className="btn-row"><Button size="sm" tone="glass" onClick={() => add('includeKeywords')}>Include</Button><Button size="sm" tone="glass" onClick={() => add('excludeKeywords')}>Exclude</Button><Button size="sm" tone="ghost" onClick={() => add('ignoredKeywords')}>Ignore forever</Button></div>
    <div className="row wrap" style={{ gap: 6 }}>
      {settings.includeKeywords.map((value) => <Chip key={`i${value}`} tone="signal" onClick={() => void save({ includeKeywords: settings.includeKeywords.filter((item) => item !== value) })}>+ {value} <X size={11} /></Chip>)}
      {settings.excludeKeywords.map((value) => <Chip key={`e${value}`} tone="amber" onClick={() => void save({ excludeKeywords: settings.excludeKeywords.filter((item) => item !== value) })}>− {value} <X size={11} /></Chip>)}
      {settings.ignoredKeywords.map((value) => <Chip key={`x${value}`} onClick={() => void save({ ignoredKeywords: settings.ignoredKeywords.filter((item) => item !== value) })}>Ignored: {value} <X size={11} /></Chip>)}
      {settings.ignoredCompanies.map((value) => <Chip key={`c${value}`} onClick={() => void save({ ignoredCompanies: settings.ignoredCompanies.filter((item) => item !== value) })}>Company: {value} <X size={11} /></Chip>)}
    </div>
  </Sheet>;
}

/** When a follow-up is due, in words, and how urgent it is. */
export function followUpStatus(followUpAt: number | undefined, now = Date.now()): { label: string; tone: 'overdue' | 'today' | 'soon' | 'later' } | undefined {
  if (!followUpAt) return undefined;
  const startOfToday = new Date(now); startOfToday.setHours(0, 0, 0, 0);
  const dueDay = new Date(followUpAt); dueDay.setHours(0, 0, 0, 0);
  const days = Math.round((dueDay.getTime() - startOfToday.getTime()) / 86_400_000);
  if (days < 0) return { label: `Follow up · ${-days}d overdue`, tone: 'overdue' };
  if (days === 0) return { label: 'Follow up today', tone: 'today' };
  if (days === 1) return { label: 'Follow up tomorrow', tone: 'soon' };
  return { label: `Follow up in ${days}d`, tone: days <= 3 ? 'soon' : 'later' };
}

function PipelinePanel({ jobs, states, onOpen, onBrowse }: { jobs: RankedJob[]; states: Record<string, JobState>; onOpen: (id: string) => void; onBrowse: () => void }) {
  const now = Date.now();
  const due = jobs.filter((job) => { const tone = followUpStatus(states[job.id]?.followUpAt, now)?.tone; return tone === 'overdue' || tone === 'today'; });
  if (!jobs.length) return <Card><Empty icon={<BriefcaseBusiness size={24} />} title="Your pipeline is empty" body="Save a match or mark it applied, and it is tracked here — with a follow-up reminder a week after you apply."><Button tone="glass" onClick={onBrowse}>Browse matches</Button></Empty></Card>;
  const row = (job: RankedJob) => {
    const state = states[job.id];
    const follow = followUpStatus(state?.followUpAt, now);
    return <button key={job.id} type="button" className="pipe-row" onClick={() => onOpen(job.id)}>
      <span className="grow"><strong dir="auto">{job.title}</strong><small dir="auto">{job.company} · {job.sourceName}</small></span>
      {follow && <span className={`pipe-follow is-${follow.tone}`}>{follow.label}</span>}
    </button>;
  };
  return <>
    {due.length > 0 && <Card className="stack pipe-due"><span className="eyebrow"><BellRing size={12} /> {due.length} follow-up{due.length === 1 ? '' : 's'} due</span>{due.map(row)}</Card>}
    {PIPELINE.map((status) => {
      const group = jobs.filter((job) => (states[job.id]?.status ?? 'new') === status && !due.includes(job));
      return group.length ? <Card key={status} className="stack"><span className="eyebrow">{status} · {group.length}</span>{group.map(row)}</Card> : null;
    })}
  </>;
}

function SourcesPanel({ sources, reload, onPack }: { sources: JobSource[]; reload: () => Promise<void>; onPack: () => void }) {
  const [filter, setFilter] = useState<'all' | 'enabled' | 'issues'>('all');
  const [search, setSearch] = useState('');
  const [form, setForm] = useState({ label: '', url: '' });
  const pack = recommendedSources(sources);
  const shown = sources.filter((source) => (!search || normalizeJobText(`${source.displayName} ${source.endpoint} ${source.adapter}`).includes(normalizeJobText(search))) && (filter === 'all' || (filter === 'enabled' ? source.enabled : Boolean(source.lastError))));
  async function toggle(source: JobSource) { haptic.tap(); await db.jobSources.update(source.id, { enabled: !source.enabled, lastError: undefined }); await reload(); toast(source.enabled ? `${source.displayName} paused.` : `${source.displayName} enabled. Pull down to refresh.`); }
  async function enableAll() { const off = sources.filter((source) => !source.enabled); await Promise.all(off.map((source) => db.jobSources.update(source.id, { enabled: true, lastError: undefined }))); await reload(); toast(`Enabled ${off.length} sources.`); }
  async function add(event: FormEvent) {
    event.preventDefault();
    try { const check = validateSourceUrl(form.url); if (!check.ok) throw new Error(check.message); await addManualJobFeed(form.label, check.url.href); setForm({ label: '', url: '' }); await reload(); toast('RSS source added and enabled.', { tone: 'ok' }); }
    catch (error) { toast(errorText(error, 'Could not add this feed.'), { tone: 'error' }); }
  }
  return <>
    <Card className="stack">
      <SectionHeader eyebrow="Tier 1 · live sources" title="Opportunity sources" />
      <p className="muted" style={{ fontSize: 13.5 }}>Public job boards, APIs and marketplace feeds. Disabled until you switch them on; nothing is scraped behind a login.</p>
      <div className="btn-row">{pack.length > 0 && <Button size="sm" icon={<Sparkles size={14} />} onClick={onPack}>Remote & freelance pack ({pack.length})</Button>}<Button size="sm" tone="glass" onClick={() => void enableAll()}>Enable all</Button></div>
      <label className="search-field"><Search size={16} aria-hidden="true" /><input className="input" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a source or domain…" aria-label="Search sources" /></label>
      <Segmented label="Source filter" value={filter} onChange={setFilter} options={[{ id: 'all', label: 'All', count: sources.length }, { id: 'enabled', label: 'On', count: sources.filter((source) => source.enabled).length }, { id: 'issues', label: 'Issues', count: sources.filter((source) => source.lastError).length }]} />
      <div>{shown.map((source) => <div key={source.id} className="source-row"><span className={`health ${source.lastError ? 'bad' : source.lastSuccessAt ? 'ok' : ''}`} /><div className="grow"><strong style={{ fontSize: 14.5 }}>{source.displayName}</strong><small className="muted" style={{ display: 'block', fontSize: 12 }}>{source.lastError ?? (source.lastSuccessAt ? `Updated ${new Date(source.lastSuccessAt).toLocaleDateString()} · ${source.jobsCount ?? 0} found` : 'Not fetched yet')} · {source.adapter.toUpperCase()}</small></div><button type="button" className={`toggle-pill ${source.enabled ? 'is-on' : ''}`} aria-pressed={source.enabled} onClick={() => void toggle(source)}>{source.enabled ? 'On' : 'Off'}</button></div>)}{!shown.length && <p className="muted">No sources match.</p>}</div>
    </Card>
    <Card><form className="form-grid" onSubmit={(event) => void add(event)}><SectionHeader eyebrow="Bring your own" title="Add an RSS / Atom job feed" /><Field label="Name" hint="optional" value={form.label} onChange={(event) => setForm({ ...form, label: event.target.value })} placeholder="My niche board" /><Field label="Feed URL" type="url" inputMode="url" required value={form.url} onChange={(event) => setForm({ ...form, url: event.target.value })} placeholder="https://…/feed.xml" /><Button icon={<Plus size={15} />} type="submit" onClick={undefined}>Add feed</Button></form></Card>
  </>;
}

function SearchPanel({ settings, save }: { settings: OpportunitySettings; save: (patch: Partial<OpportunitySettings>) => Promise<void> }) {
  const [track, setTrack] = useState<OpportunityTrack | 'all' | 'other'>('all');
  const [search, setSearch] = useState('');
  const [quick, setQuick] = useState({ label: '', template: '' });
  const [community, setCommunity] = useState({ label: '', url: '' });
  const [editing, setEditing] = useState<string>();
  const links = settings.quickSearchLinks.filter((link) => (!search || normalizeJobText(`${link.label} ${link.template}`).includes(normalizeJobText(search))) && (track === 'all' || (track === 'other' ? !link.track : link.track === track)));
  async function open(link: QuickSearchLink) { const url = renderSearchLink(link); if (!safeUrl(url)) { toast('That search template is not a valid web link.', { tone: 'error' }); return; } await openExternal(url); await save({ quickSearchLinks: byId(settings.quickSearchLinks, link.id, { openedAt: Date.now() }) }); }
  async function addQuick(event: FormEvent) { event.preventDefault(); const label = quick.label.trim(); const template = quick.template.trim(); if (!label || !template || !safeUrl(renderSearchLink({ id: 'preview', label, template }))) { toast('Add a label and an http(s) URL template. Use {query} and {location}.', { tone: 'error' }); return; } await save({ quickSearchLinks: [...settings.quickSearchLinks, { id: `custom-${crypto.randomUUID()}`, label, template }] }); setQuick({ label: '', template: '' }); }
  async function addCommunity(event: FormEvent) { event.preventDefault(); if (!community.label.trim() || !safeUrl(community.url)) { toast('Add a name and a valid http(s) URL.', { tone: 'error' }); return; } await save({ communities: [...settings.communities, { id: `community-${crypto.randomUUID()}`, label: community.label.trim(), url: community.url.trim() }] }); setCommunity({ label: '', url: '' }); }
  return <>
    <Card className="stack">
      <SectionHeader eyebrow="Tier 2 · no scraping" title="Quick search" />
      <p className="muted" style={{ fontSize: 13.5 }}>Opens public search pages pre-filled with profile-aware keywords.</p>
      <label className="search-field"><Search size={16} aria-hidden="true" /><input className="input" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a board…" aria-label="Search quick links" /></label>
      <div className="chip-scroller"><Chip active={track === 'all'} onClick={() => setTrack('all')}>All {settings.quickSearchLinks.length}</Chip>{TRACKS.map((item) => <Chip key={item.id} active={track === item.id} onClick={() => setTrack(item.id)}>{item.label}</Chip>)}<Chip active={track === 'other'} onClick={() => setTrack('other')}>Other</Chip></div>
      <ul className="list">{links.map((link) => <QuickRow key={link.id} link={link} editing={editing === link.id} onEdit={() => setEditing(editing === link.id ? undefined : link.id)} onOpen={() => void open(link)} onSave={(patch) => { void save({ quickSearchLinks: byId(settings.quickSearchLinks, link.id, patch) }); setEditing(undefined); }} onRemove={() => void save({ quickSearchLinks: settings.quickSearchLinks.filter((item) => item.id !== link.id) })} />)}</ul>
      <form className="form-grid" onSubmit={(event) => void addQuick(event)}><Field label="Link name" value={quick.label} onChange={(event) => setQuick({ ...quick, label: event.target.value })} placeholder="My board" /><Field label="URL template" value={quick.template} onChange={(event) => setQuick({ ...quick, template: event.target.value })} placeholder="https://site/jobs?q={query}" /><Button tone="glass" type="submit" icon={<Plus size={15} />} onClick={undefined}>Add resource</Button></form>
    </Card>
    <Card className="stack">
      <SectionHeader eyebrow="Tier 3 · lead sources" title="Communities to check" />
      <ul className="list">{settings.communities.map((item) => <CommunityRow key={item.id} community={item} onSave={(patch) => void save({ communities: byId(settings.communities, item.id, patch) })} onRemove={() => void save({ communities: settings.communities.filter((other) => other.id !== item.id) })} />)}</ul>
      <form className="form-grid" onSubmit={(event) => void addCommunity(event)}><Field label="Community" value={community.label} onChange={(event) => setCommunity({ ...community, label: event.target.value })} placeholder="Shopify Partners Slack" /><Field label="URL" type="url" inputMode="url" value={community.url} onChange={(event) => setCommunity({ ...community, url: event.target.value })} placeholder="https://…" /><Button tone="glass" type="submit" icon={<Plus size={15} />} onClick={undefined}>Add community</Button></form>
    </Card>
  </>;
}

function QuickRow({ link, editing, onEdit, onOpen, onSave, onRemove }: { link: QuickSearchLink; editing: boolean; onEdit: () => void; onOpen: () => void; onSave: (patch: Partial<QuickSearchLink>) => void; onRemove: () => void }) {
  const [label, setLabel] = useState(link.label); const [template, setTemplate] = useState(link.template);
  const host = hostOf(template.replaceAll('{query}', 'q').replaceAll('{location}', 'remote'));
  const openedToday = link.openedAt && new Date(link.openedAt).toDateString() === new Date().toDateString();
  return <li className="stack" style={{ gap: 8, padding: '10px 0', borderBottom: '1px solid var(--hair)' }}>
    <div className="row"><button type="button" className="grow" style={{ textAlign: 'left' }} onClick={onEdit}><strong style={{ fontSize: 14.5 }}>{link.label}</strong><small className="muted" style={{ display: 'block', fontSize: 12 }}>{host} · {openedToday ? <span style={{ color: 'var(--signal)' }}>opened today</span> : 'not checked today'}</small></button><Button size="sm" icon={<ExternalLink size={14} />} onClick={onOpen}>Open</Button></div>
    {editing && <div className="form-grid"><input className="input" aria-label="Label" value={label} onChange={(event) => setLabel(event.target.value)} /><input className="input" aria-label="URL template" value={template} onChange={(event) => setTemplate(event.target.value)} /><div className="btn-row"><Button size="sm" tone="glass" onClick={() => { if (safeUrl(renderSearchLink({ ...link, template }))) onSave({ label: label.trim(), template: template.trim() }); else toast('Not a valid http(s) template.', { tone: 'error' }); }}>Save</Button><Button size="sm" tone="danger" icon={<Trash2 size={14} />} onClick={onRemove}>Remove</Button></div></div>}
  </li>;
}

function CommunityRow({ community, onSave, onRemove }: { community: CommunityLink; onSave: (patch: Partial<CommunityLink>) => void; onRemove: () => void }) {
  const [notes, setNotes] = useState(community.notes ?? '');
  const [open, setOpen] = useState(false);
  return <li className="stack" style={{ gap: 8, padding: '10px 0', borderBottom: '1px solid var(--hair)' }}>
    <div className="row"><button type="button" className="grow" style={{ textAlign: 'left' }} onClick={() => setOpen(!open)}><strong style={{ fontSize: 14.5 }}>{community.label}</strong><small className="muted" style={{ display: 'block', fontSize: 12 }}>{community.lastCheckedAt ? `Checked ${new Date(community.lastCheckedAt).toLocaleDateString()}` : 'Not checked yet'}{community.notes ? ` · ${community.notes}` : ''}</small></button><Button size="sm" tone="glass" icon={<ExternalLink size={14} />} onClick={() => { if (safeUrl(community.url)) { onSave({ lastCheckedAt: Date.now() }); void openExternal(community.url); } }}>Visit</Button></div>
    {open && <div className="row"><input className="input grow" aria-label={`Notes for ${community.label}`} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Notes…" /><Button size="sm" tone="glass" onClick={() => onSave({ notes })}>Save</Button><IconButton label={`Remove ${community.label}`} onClick={onRemove}><Trash2 size={16} /></IconButton></div>}
  </li>;
}

function ToolkitPanel({ settings, save, reload }: { settings: OpportunitySettings; save: (patch: Partial<OpportunitySettings>) => Promise<void>; reload: () => Promise<void> }) {
  const [form, setForm] = useState({ label: '', track: 'shopify' as OpportunityTrack, body: '' });
  async function addSnippet(event: FormEvent) { event.preventDefault(); if (!form.label.trim() || !form.body.trim()) return; await save({ proposalSnippets: [...settings.proposalSnippets, { ...form, id: `snippet-${crypto.randomUUID()}` }] }); setForm({ label: '', track: 'shopify', body: '' }); toast('Snippet saved.', { tone: 'ok' }); }
  async function exportData() { const payload = { schemaVersion: 1, exportedAt: new Date().toISOString(), jobs: await db.jobs.toArray(), states: await db.jobStates.toArray(), sources: await db.jobSources.toArray(), settings }; await exportTextFile(`morphiose-opportunities-${today()}.json`, JSON.stringify(payload, null, 2), 'application/json'); }
  async function importData(file?: File) {
    if (!file) return;
    try {
      const data = JSON.parse(await file.text()) as { jobs?: Job[]; states?: JobState[]; sources?: JobSource[]; settings?: OpportunitySettings };
      if (data.jobs) await db.jobs.bulkPut(data.jobs.filter((job) => Boolean(job.title?.trim()) && validateSourceUrl(job.url).ok));
      if (data.states) await db.jobStates.bulkPut(data.states);
      if (data.sources) await db.jobSources.bulkPut(data.sources);
      if (data.settings?.id === 'opportunities') await db.opportunitySettings.put(data.settings);
      await reload(); toast('Opportunities backup merged.', { tone: 'ok' });
    } catch { toast('That file is not a valid Opportunities backup.', { tone: 'error' }); }
  }
  return <>
    <Card className="stack">
      <SectionHeader eyebrow="Freelance toolkit" title="Proposal snippets" />
      <p className="muted" style={{ fontSize: 13.5 }}>Reusable pitches stored on this phone. Copy them; nothing is auto-sent.</p>
      <ul className="list">{settings.proposalSnippets.map((snippet) => <li key={snippet.id} className="list-row"><div className="grow"><strong>{snippet.label}</strong><small>{TRACKS.find((track) => track.id === snippet.track)?.label}</small></div><Button size="sm" tone="glass" icon={<Copy size={14} />} onClick={() => void Clipboard.write({ string: snippet.body }).then(() => { haptic.success(); toast(`Copied “${snippet.label}”.`, { tone: 'ok' }); })}>Copy</Button><IconButton label={`Remove ${snippet.label}`} onClick={() => void save({ proposalSnippets: settings.proposalSnippets.filter((item) => item.id !== snippet.id) })}><Trash2 size={16} /></IconButton></li>)}</ul>
      <form className="form-grid" onSubmit={(event) => void addSnippet(event)}><Field label="Snippet name" value={form.label} onChange={(event) => setForm({ ...form, label: event.target.value })} placeholder="Shopify speed audit pitch" /><Select label="Track" value={form.track} onChange={(event) => setForm({ ...form, track: event.target.value as OpportunityTrack })}>{TRACKS.map((track) => <option key={track.id} value={track.id}>{track.label}</option>)}</Select><TextArea label="Pitch" dir="auto" value={form.body} onChange={(event) => setForm({ ...form, body: event.target.value })} placeholder="Your reusable pitch…" /><Button type="submit" icon={<Plus size={15} />} onClick={undefined}>Save snippet</Button></form>
    </Card>
    <Card className="stack">
      <SectionHeader eyebrow="Portability" title="Backup opportunities" />
      <div className="btn-row"><Button tone="glass" icon={<Download size={15} />} onClick={() => void exportData()}>Export JSON</Button><label className="btn btn-glass btn-md"><Upload size={15} /><span>Import JSON</span><input className="visually-hidden" type="file" accept="application/json,.json" onChange={(event) => { void importData(event.target.files?.[0]); event.target.value = ''; }} /></label></div>
      <p className="muted" style={{ fontSize: 12.5 }}>Imports merge with what’s here; nothing is cleared.</p>
    </Card>
  </>;
}
