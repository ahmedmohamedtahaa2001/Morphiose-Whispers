import { useCallback, useEffect, useState } from 'react';
import { CloudDownload, CloudOff, HardDrive, ImageOff, Loader2, RefreshCw, Trash2, WifiOff } from 'lucide-react';
import type { Article } from '../../../../src/infra/storage/types';
import { downloadAllSaved, downloadForOffline, formatBytes, getAutoDownload, listOffline, removeOffline, removeOfflineMany, setAutoDownload, type OfflineEntry } from '../../platform/offline';
import { errorText, haptic, hostOf, relativeTime, toast, useBus } from '../../ui/hooks';
import { Button, Empty } from '../../ui/kit';
import { getReadPositions } from '../../platform/reading';

/** The "Offline" tab: everything downloaded to this phone, its size, and tools to manage it. */
export function OfflineLibrary({ onOpen, readIds }: { onOpen: (article: Article) => void; readIds: Set<string> }) {
  const [entries, setEntries] = useState<OfflineEntry[]>();
  const [auto, setAuto] = useState(false);
  const [bulk, setBulk] = useState<{ done: number; total: number }>();
  const [busy, setBusy] = useState<Record<string, 'refresh' | 'remove'>>({});
  const [confirm, setConfirm] = useState<string>(); // article id, 'all' or 'read' awaiting a second tap
  const [online, setOnline] = useState(navigator.onLine);
  const [positions, setPositions] = useState<Record<string, number>>({});

  const load = useCallback(() => { void listOffline().then(setEntries); void getAutoDownload().then(setAuto); }, []);
  useEffect(load, [load]);
  useBus('morphiose-offline-changed', load);
  const loadPositions = useCallback(() => { void getReadPositions().then(setPositions); }, []);
  useEffect(loadPositions, [loadPositions]);
  useBus('morphiose-readpos-changed', loadPositions);
  useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    window.addEventListener('online', sync); window.addEventListener('offline', sync);
    return () => { window.removeEventListener('online', sync); window.removeEventListener('offline', sync); };
  }, []);
  useEffect(() => { if (!confirm) return; const timer = setTimeout(() => setConfirm(undefined), 3500); return () => clearTimeout(timer); }, [confirm]);

  const total = entries?.reduce((sum, entry) => sum + (entry.meta.bytes), 0) ?? 0;
  const readOnes = entries?.filter((entry) => readIds.has(entry.article.id)) ?? [];

  async function remove(id: string) {
    if (confirm !== id) { haptic.tap(); setConfirm(id); return; }
    setConfirm(undefined); setBusy((current) => ({ ...current, [id]: 'remove' }));
    await removeOffline(id); haptic.warn(); toast('Offline copy removed.');
  }
  async function refresh(entry: OfflineEntry) {
    if (!online) { toast('Connect to the internet to refresh this copy.'); return; }
    setBusy((current) => ({ ...current, [entry.article.id]: 'refresh' }));
    try { await downloadForOffline(entry.article, undefined, { force: true }); haptic.success(); toast('Offline copy refreshed.', { tone: 'ok' }); }
    catch (error) { toast(errorText(error, 'Could not refresh this copy.'), { tone: 'error' }); }
    finally { setBusy((current) => { const next = { ...current }; delete next[entry.article.id]; return next; }); }
  }
  async function removeGroup(kind: 'all' | 'read') {
    if (confirm !== kind) { haptic.tap(); setConfirm(kind); return; }
    setConfirm(undefined);
    const ids = (kind === 'all' ? entries ?? [] : readOnes).map((entry) => entry.article.id);
    await removeOfflineMany(ids); haptic.warn();
    toast(`Removed ${ids.length} offline ${ids.length === 1 ? 'copy' : 'copies'}.`);
  }
  async function downloadSaved() {
    if (bulk) return;
    if (!online) { toast('You are offline — connect to download.'); return; }
    setBulk({ done: 0, total: 0 });
    const ok = await downloadAllSaved((done, count) => setBulk({ done, total: count }));
    setBulk(undefined);
    toast(ok ? `Downloaded ${ok} saved ${ok === 1 ? 'article' : 'articles'}.` : 'All your saved articles are already offline.', { tone: ok ? 'ok' : 'info' });
  }
  async function toggleAuto() { const next = !auto; setAuto(next); haptic.tap(); await setAutoDownload(next); if (next) toast('Saved articles will download on Wi-Fi after each hourly sync.', { tone: 'ok' }); }

  if (!entries) return <div className="feed-list">{[0, 1].map((index) => <div key={index} className="skeleton" />)}</div>;

  return <div className="screen-pad offline-lib">
    <section className="glass-card offline-summary" aria-label="Offline storage">
      <div className="offline-summary-top">
        <span className="offline-badge"><HardDrive size={18} /></span>
        <div className="grow">
          <strong>{entries.length} article{entries.length === 1 ? '' : 's'} on this phone</strong>
          <small>{formatBytes(total)} used{!online && <> · <WifiOff size={11} /> you’re offline</>}</small>
        </div>
      </div>
      <div className="offline-actions">
        <Button size="sm" icon={bulk ? <Loader2 size={15} className="spin" /> : <CloudDownload size={15} />} onClick={() => void downloadSaved()} disabled={Boolean(bulk)}>{bulk ? bulk.total ? `Downloading ${bulk.done}/${bulk.total}` : 'Checking…' : 'Download all saved'}</Button>
        {readOnes.length > 0 && <Button size="sm" tone="glass" icon={<Trash2 size={15} />} onClick={() => void removeGroup('read')}>{confirm === 'read' ? `Tap to remove ${readOnes.length}` : `Clear read (${readOnes.length})`}</Button>}
        {entries.length > 0 && <Button size="sm" tone="danger" icon={<Trash2 size={15} />} onClick={() => void removeGroup('all')}>{confirm === 'all' ? 'Tap again to confirm' : 'Remove all'}</Button>}
      </div>
      <label className="switch-row offline-toggle">
        <span className="switch-copy"><strong>Auto-download saved articles</strong><small>On Wi-Fi, after each hourly sync</small></span>
        <input type="checkbox" className="switch" checked={auto} onChange={() => void toggleAuto()} aria-label="Auto-download saved articles" />
      </label>
    </section>

    {entries.length === 0
      ? <div className="glass-card"><Empty icon={<CloudOff size={26} />} title="Nothing downloaded yet" body="Open any article and tap Download — it’s kept on this phone with its images, ready to read without internet." /></div>
      : <ul className="offline-list">{entries.map((entry) => {
        const id = entry.article.id;
        const thumb = entry.meta.thumb;
        const images = entry.meta.images;
        const state = busy[id];
        const read = readIds.has(id);
        const pct = read ? 100 : Math.round((positions[id] ?? 0) * 100);
        return <li key={id} className={`offline-row ${read ? 'is-read' : ''} ${state === 'remove' ? 'is-leaving' : ''}`}>
          <button type="button" className="offline-open" onClick={() => onOpen(entry.article)}>
            <span className="offline-thumb">{thumb ? <img src={thumb} alt="" loading="lazy" decoding="async" /> : <CloudDownload size={20} />}</span>
            <span className="grow offline-text">
              <strong dir="auto">{entry.article.title}</strong>
              <small>{hostOf(entry.article.canonicalUrl)} · {entry.meta.readingMinutes} min{read ? ' · read' : pct > 2 ? ` · ${pct}% read` : ''}</small>
              <small className="offline-meta">{formatBytes(entry.meta.bytes)}{images && images.total > 0 && <> · {images.kept < images.total ? <><ImageOff size={10} /> </> : null}{images.kept}/{images.total} images</>} · {relativeTime(entry.meta.offlineAt)}</small>
            </span>
            {pct > 2 && <span className="offline-progress" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>}
          </button>
          <div className="offline-row-actions">
            <button type="button" className="offline-icon" aria-label="Refresh offline copy" disabled={Boolean(state)} onClick={() => void refresh(entry)}>{state === 'refresh' ? <Loader2 size={17} className="spin" /> : <RefreshCw size={17} />}</button>
            <button type="button" className={`offline-icon is-danger ${confirm === id ? 'is-confirm' : ''}`} aria-label={confirm === id ? 'Tap again to remove' : 'Remove offline copy'} disabled={Boolean(state)} onClick={() => void remove(id)}>{confirm === id ? <span>Remove?</span> : <Trash2 size={17} />}</button>
          </div>
        </li>;
      })}</ul>}
  </div>;
}
