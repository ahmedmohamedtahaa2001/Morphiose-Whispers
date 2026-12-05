import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { AlertTriangle, BriefcaseBusiness, Clock3, Newspaper, RefreshCw } from 'lucide-react';
import { Button } from './ui';
import { formatInterval, getSyncHours, jobsIntervalHours, setSyncHours, SYNC_CHOICES, syncChoiceLabel } from '../features/sync-settings';
import { getSyncStatus, relativeTime, type SyncLane, type SyncStatus } from '../features/sync-status';

const EVENTS = ['signal-refresh-complete', 'morphiose-jobs-refreshed', 'signal-sources-changed'];

/** Control room › Sync & health: one place to see how fresh news and jobs are, and to fix what isn't. */
export function SyncCenter() {
  const [status, setStatus] = useState<SyncStatus>();
  const [hours, setHours] = useState(1);
  const [busy, setBusy] = useState<'news' | 'jobs'>();
  const [message, setMessage] = useState('');
  const load = useCallback(() => { void getSyncStatus().then(setStatus).catch(() => undefined); }, []);
  useEffect(() => {
    load(); void getSyncHours().then(setHours);
    EVENTS.forEach((name) => window.addEventListener(name, load));
    const timer = window.setInterval(load, 30_000); // keeps "synced 3 min ago" honest
    return () => { EVENTS.forEach((name) => window.removeEventListener(name, load)); window.clearInterval(timer); };
  }, [load]);
  const extension = Boolean(globalThis.chrome?.runtime?.sendMessage);
  async function run(kind: 'news' | 'jobs') {
    if (busy) return;
    if (!extension) { setMessage('Syncing is available in the installed extension.'); return; }
    setBusy(kind); setMessage(kind === 'news' ? 'Checking every news source…' : 'Checking every job source…');
    try {
      const result = await chrome.runtime.sendMessage({ type: kind === 'news' ? 'refresh' : 'refresh-opportunities' }) as { ok?: boolean; added?: number; summary?: { total: number; failures: number } } | undefined;
      if (kind === 'news') setMessage(result?.ok ? `News is up to date${result.added ? ` · ${result.added} new article${result.added === 1 ? '' : 's'}` : ''}.` : 'News synced, but some sources reported problems — see below.');
      else setMessage(result?.summary ? `Jobs refreshed · ${result.summary.total} new${result.summary.failures ? ` · ${result.summary.failures} sources had problems` : ''}.` : 'Jobs refresh finished.');
    } catch { setMessage('The sync could not start. Try again in a moment.'); }
    finally { setBusy(undefined); window.dispatchEvent(new Event(kind === 'news' ? 'signal-refresh-complete' : 'morphiose-jobs-refreshed')); load(); }
  }
  async function changeHours(next: number) {
    setHours(next); await setSyncHours(next); load();
    setMessage(next ? `Auto-sync on: news ${formatInterval(next)}, jobs ${formatInterval(jobsIntervalHours(next))}.` : 'Auto-sync is off. Use the buttons above whenever you want fresh news or jobs.');
  }
  const issues = [...(status?.news.issues ?? []).map((issue) => ({ ...issue, kind: 'News' })), ...(status?.jobs.issues ?? []).map((issue) => ({ ...issue, kind: 'Jobs' }))];
  return <section className="backup-panel sync-center">
    <div className="sync-center-head"><div><span className="eyebrow">LIVE SYNC</span><h2>Sync & health</h2><p>News and jobs update by themselves in the background and whenever you open MORPHIOSE. Each sync only checks sources that are due — busy sites about every 30 minutes, quiet newsletters a couple of times a day — and failing sources back off instead of being hammered.</p></div></div>
    <div className="sync-lanes">
      <Lane icon={<Newspaper size={17} />} title="News" lane={status?.news} every={status?.hours} stats={status ? [[status.news.articles, 'articles'], [status.news.last24h, 'new in 24 h'], [status.news.unread, 'unread']] : []} busy={busy === 'news'} action="Resync news now" onRun={() => void run('news')} />
      <Lane icon={<BriefcaseBusiness size={17} />} title="Jobs" lane={status?.jobs} every={status?.jobsHours} stats={status ? [[status.jobs.listings, 'listings'], [status.jobs.fresh, 'new in 24 h']] : []} busy={busy === 'jobs'} action="Refresh jobs now" onRun={() => void run('jobs')} />
    </div>
    <div className="settings-form sync-schedule">
      <label>Auto-sync<select value={hours} onChange={(event) => void changeHours(Number(event.target.value))}>{SYNC_CHOICES.map((choice) => <option key={choice} value={choice}>{syncChoiceLabel(choice)}</option>)}</select></label>
      <p className="sync-schedule-note"><Clock3 size={13} /> {hours ? `News ${formatInterval(hours)}, jobs ${formatInterval(jobsIntervalHours(hours))}. Also runs when a MORPHIOSE tab opens or you come back to it.` : 'Manual only — nothing is fetched until you press a sync button.'}</p>
    </div>
    {message && <span className="action-status" role="status">{message}</span>}
    <div className="sync-issues">
      <h3><AlertTriangle size={14} /> Sources needing attention <span>{issues.length}</span></h3>
      {issues.length ? <ul>{issues.slice(0, 40).map((issue) => <li key={`${issue.kind}:${issue.id}`}><span className="sync-issue-kind">{issue.kind}</span><strong>{issue.name}</strong><small>{issue.error}{issue.failures > 1 ? ` · failed ${issue.failures}× in a row` : ''}{issue.retryAt ? ` · retries ${relativeTime(issue.retryAt)}` : ''}</small></li>)}</ul> : <p className="sync-all-good">Every enabled source answered on its last check.</p>}
    </div>
  </section>;
}

function Lane({ icon, title, lane, every, stats, busy, action, onRun }: { icon: ReactNode; title: string; lane?: SyncLane; every?: number; stats: Array<[number, string]>; busy: boolean; action: string; onRun: () => void }) {
  const health = !lane?.enabled ? 'idle' : lane.issues.length > lane.enabled / 3 ? 'bad' : lane.issues.length ? 'warn' : 'ok';
  return <article className={`sync-lane sync-lane-${health}`}>
    <header>{icon}<strong>{title}</strong><span className={`status-dot ${health === 'ok' ? 'status-online' : health === 'bad' ? 'status-offline' : ''}`} aria-hidden="true" /></header>
    <dl>
      <div><dt>Last sync</dt><dd>{relativeTime(lane?.lastAt)}</dd></div>
      <div><dt>Next automatic</dt><dd>{every === 0 ? 'manual only' : lane?.nextAt ? relativeTime(lane.nextAt) : '—'}</dd></div>
      <div><dt>Sources</dt><dd>{lane ? `${lane.healthy}/${lane.enabled} healthy` : '—'}</dd></div>
      <div><dt>Due now</dt><dd>{lane ? lane.due : '—'}</dd></div>
    </dl>
    {stats.length > 0 && <div className="sync-lane-stats">{stats.map(([value, label]) => <span key={label}><b>{value}</b>{label}</span>)}</div>}
    <Button onClick={onRun} disabled={busy || !lane?.enabled}><RefreshCw size={14} className={busy ? 'spin' : ''} /> {busy ? 'Syncing…' : action}</Button>
    {!lane?.enabled && <small className="sync-lane-empty">{title === 'Jobs' ? 'No job sources on yet — enable them in Opportunities.' : 'No news sources on yet — enable some in Discover.'}</small>}
  </article>;
}
