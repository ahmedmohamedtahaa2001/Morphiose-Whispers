import { useEffect, useState } from 'react';
import { BookOpen, Database } from 'lucide-react';
import { Button } from './ui';
import { capturePage } from '../features/capture';
import { capturePageSnapshot, openReaderWindow } from '../infra/browser/reader-window';

export function PopupCapture() {
  const [title, setTitle] = useState(''); const [url, setUrl] = useState(''); const [note, setNote] = useState(''); const [status, setStatus] = useState('');
  const [tabId, setTabId] = useState<number>();
  useEffect(() => {
    if (typeof globalThis.chrome?.tabs?.query !== 'function') return;
    void chrome.tabs.query({ active: true, currentWindow: true }).then((tabs) => {
      const tab = tabs[0];
      if (tab?.url && /^https?:\/\//.test(tab.url)) { setUrl(tab.url); setTitle(tab.title ?? tab.url); setTabId(tab.id); }
      else setStatus('The current page cannot be saved as a web article.');
    });
  }, []);
  async function save() { if (!url) return; const result = await capturePage({ url, title, note, via: 'popup' }); setStatus(result.ok ? (result.existed ? 'Already in your matrix — marked saved.' : 'Saved locally.') : result.message); }

  /** Reads the page as rendered in this tab (works behind logins and for client-rendered sites). */
  async function openInReader(clip: boolean) {
    if (!url) return;
    let capture: string | undefined;
    try {
      // `activeTab` covers this tab; `scripting` is optional and asked for here, inside the click.
      if (tabId !== undefined && await chrome.permissions.request({ permissions: ['scripting'] })) capture = await capturePageSnapshot(tabId);
    } catch { /* restricted page (web store, PDF viewer): the reader fetches the URL instead */ }
    await openReaderWindow(capture ? { capture, clip } : { url, title, clip });
    window.close();
  }

  return <main id="main-content" className="popup-capture">
    <span className="eyebrow">CURRENT TAB</span><h1>Save to MORPHIOSE</h1><p className="lede">Capture this page, read it distraction-free, or clip it to Notion.</p>
    <label>Title<input value={title} onChange={(event) => setTitle(event.target.value)} /></label>
    <label>URL<input value={url} onChange={(event) => setUrl(event.target.value)} /></label>
    <label>Quick note<textarea value={note} onChange={(event) => setNote(event.target.value)} placeholder="Optional takeaway…" /></label>
    <Button onClick={() => void save()}>Save page</Button>
    <div className="backup-actions popup-reader-actions"><Button variant="quiet" disabled={!url} onClick={() => void openInReader(false)}><BookOpen size={14} /> Read in reader</Button><Button variant="quiet" disabled={!url} onClick={() => void openInReader(true)}><Database size={14} /> Clip to Notion</Button></div>
    {status && <span className="action-status" role="status">{status}</span>}
    <p className="popup-tips"><kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> saves instantly · right-click a page or link for Reader and Notion clipping · type <kbd>mo</kbd> + space in the address bar to search</p>
  </main>;
}
