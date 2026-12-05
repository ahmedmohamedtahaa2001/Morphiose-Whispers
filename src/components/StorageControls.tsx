import { useCallback, useEffect, useState } from 'react';
import { Database, Eraser, HardDrive, RefreshCw, Sparkles } from 'lucide-react';
import { Button } from './ui';
import { cacheReport, clearReaderCache, clearSyncHistory, formatBytes, runHousekeeping, type CacheReport } from '../infra/storage/housekeeping';
import { cleanupExpiredArticles } from '../infra/storage/retention';
import { db } from '../infra/storage/db';
import { freeMemoryCaches } from '../features/memory';

/** Data & privacy › Storage & cache: what is kept on this device, and one-click ways to slim it down. */
export function StorageControls() {
  const [report, setReport] = useState<CacheReport>();
  const [busy, setBusy] = useState<string>();
  const [status, setStatus] = useState('');
  const load = useCallback(() => { void cacheReport().then(setReport).catch(() => undefined); }, []);
  useEffect(() => { load(); }, [load]);
  async function act(id: string, run: () => Promise<string>) {
    if (busy) return;
    setBusy(id); setStatus('');
    try { setStatus(await run()); } catch (error) { setStatus(error instanceof Error ? error.message : 'That did not work.'); }
    finally { setBusy(undefined); load(); window.dispatchEvent(new Event('signal-refresh-complete')); }
  }
  const usage = report?.usage;
  const ratio = usage?.ratio ?? 0;
  const rows: Array<[string, string]> = report ? [
    ['Articles', `${report.articles.toLocaleString()}`],
    ['Reader cache', `${report.readerCache.items} · ${formatBytes(report.readerCache.bytes)}`],
    ['Offline downloads', `${report.offline.items} · ${formatBytes(report.offline.bytes)}`],
    ['Search index', formatBytes(report.searchIndexBytes)],
    ['Sync history', `${report.syncHistory} runs`],
    ['Learning signals', `${report.signals}`],
    ['Job listings', `${report.jobs}`],
  ] : [];
  return <section className="backup-panel storage-panel">
    <h2><HardDrive size={16} /> Storage & cache</h2>
    <p>Everything lives in this browser. Caches trim themselves daily (reader copies of read articles after 30 days, sync history after 14, removed articles’ search entries and signals right away). Use these to free space now — saved articles, notes and offline downloads are never touched.</p>
    {usage && <div className="storage-meter"><span>{formatBytes(usage.usedBytes)} used{usage.quotaBytes ? ` of ${formatBytes(usage.quotaBytes)} available` : ''}</span><progress value={Math.min(1, ratio)} max={1} aria-label="Storage used" /></div>}
    {report && <dl className="storage-grid">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
    <div className="backup-actions">
      <Button onClick={() => void act('tidy', async () => { const settings = await db.settings.get('settings'); const removed = await cleanupExpiredArticles(settings?.retentionDays ?? 30); const result = await runHousekeeping(); return `Freed space: ${removed} expired articles, ${result.readerCache} reader copies, ${result.syncHistory} sync runs, ${result.orphanSignals} stale signals.`; })} disabled={Boolean(busy)}><Sparkles size={14} /> {busy === 'tidy' ? 'Tidying…' : 'Free up space now'}</Button>
      <Button variant="quiet" onClick={() => void act('reader', async () => `Cleared ${await clearReaderCache()} reader copies. They are fetched again when you open those articles.`)} disabled={Boolean(busy)}><Eraser size={14} /> Clear reader cache</Button>
      <Button variant="quiet" onClick={() => void act('history', async () => `Cleared ${await clearSyncHistory()} sync runs.`)} disabled={Boolean(busy)}><Database size={14} /> Clear sync history</Button>
      <Button variant="quiet" onClick={() => void act('index', async () => { const { rebuildSearchIndex } = await import('../features/search'); await rebuildSearchIndex(); return 'Search index rebuilt from your library.'; })} disabled={Boolean(busy)}><RefreshCw size={14} className={busy === 'index' ? 'spin' : ''} /> Rebuild search index</Button>
      <Button variant="quiet" onClick={() => void act('memory', async () => { await freeMemoryCaches(); return 'In-memory caches released. They rebuild on demand.'; })} disabled={Boolean(busy)}>Free memory</Button>
    </div>
    {status && <span className="action-status" role="status">{status}</span>}
  </section>;
}
