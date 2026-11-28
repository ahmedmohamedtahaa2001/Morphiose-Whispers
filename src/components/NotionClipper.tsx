import { useEffect, useRef, useState } from 'react';
import { Check, ClipboardPaste, Database, ExternalLink, Eye, EyeOff, Loader2, Plus, RefreshCw, Unplug } from 'lucide-react';
import { Button } from './ui';
import { createNotionApi, NOTION_ORIGIN, type Clip, type NotionDatabase, type NotionPage } from '../integrations/notion/api';
import { classifyNotionInput, clearNotionConfig, credentialWarning, getNotionConfig, normalizeNotionId, saveNotionConfig, type NotionConfig } from '../integrations/notion/credentials';

const message = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;

/** Notion API access is an optional host permission: ask inside the click that needs it. */
export async function ensureNotionPermission(): Promise<boolean> {
  if (!globalThis.chrome?.permissions?.request) return true;
  if (await chrome.permissions.contains({ origins: [NOTION_ORIGIN] })) return true;
  return chrome.permissions.request({ origins: [NOTION_ORIGIN] });
}

/**
 * Options page — same flow as the Android app: paste the integration secret → it connects by itself
 * and lists the databases shared with the integration → Use one, or create a new clipping database.
 */
export function NotionConnect() {
  const [config, setConfig] = useState<NotionConfig>();
  const [token, setToken] = useState('');
  const [reveal, setReveal] = useState(false);
  const [link, setLink] = useState('');
  const [workspace, setWorkspace] = useState('');
  const [connected, setConnected] = useState(false);
  const [databases, setDatabases] = useState<NotionDatabase[]>([]);
  const [pages, setPages] = useState<NotionPage[]>([]);
  const [parent, setParent] = useState('');
  const [newTitle, setNewTitle] = useState('MORPHIOSE Reading Hub');
  const [busy, setBusy] = useState('');
  const [status, setStatus] = useState<{ text: string; error?: boolean }>();
  const lastTried = useRef('');

  async function load(currentToken = token, preferredLink = link) {
    const kind = classifyNotionInput(currentToken);
    if (kind === 'empty' || kind === 'database-link') {
      setStatus({ error: true, text: kind === 'empty' ? 'Paste your integration secret first (it starts with ntn_).' : 'That’s a database link, not the secret. Put the link in “Database link” below and paste the secret (ntn_…) here.' });
      if (kind === 'database-link') { setLink(currentToken.trim()); setToken(''); }
      return;
    }
    lastTried.current = currentToken.trim();
    setBusy('load'); setStatus({ text: 'Connecting to Notion…' });
    try {
      if (!(await ensureNotionPermission())) throw new Error('Notion access was not granted.');
      const api = createNotionApi(currentToken.trim());
      const [who, found, parents] = await Promise.all([api.me(), api.searchDatabases(), api.searchPages()]);
      let list = found;
      const wanted = preferredLink.trim() ? normalizeNotionId(preferredLink) : '';
      if (wanted && !found.some((db) => db.id.replace(/-/g, '') === wanted)) {
        try { const schema = await api.getSchema(wanted); list = [{ id: schema.id, title: schema.title }, ...found]; }
        catch (error) { setStatus({ error: true, text: message(error, 'Could not open that database link.') }); }
      }
      setDatabases(list); setPages(parents); setParent((current) => current || parents[0]?.id || '');
      setWorkspace(who.workspace ?? who.name); setConnected(true);
      const where = who.workspace ? ` to ${who.workspace}` : '';
      setStatus({ text: list.length ? `Connected${where} · ${list.length} database${list.length === 1 ? '' : 's'} shared with this integration. Choose one below.` : `Connected${where}, but no databases are shared with this integration yet. Create one below, or share a database: ⋯ → Connections → Add connection.` });
      const target = wanted ? list.find((db) => db.id.replace(/-/g, '') === wanted) : undefined;
      if (target) await choose(target, currentToken.trim());
    } catch (error) { setConnected(false); setStatus({ text: message(error, 'Could not reach Notion.'), error: true }); }
    finally { setBusy(''); }
  }
  async function choose(database: NotionDatabase, secret = token.trim()) {
    const next = { token: secret, databaseId: database.id, databaseTitle: database.title };
    await saveNotionConfig(next); setConfig(next);
    setStatus({ text: `Articles will be saved to “${database.title}”.` });
  }
  async function create() {
    setBusy('create');
    try { const database = await createNotionApi(token.trim()).createClipDatabase(parent, newTitle.trim() || 'MORPHIOSE Reading Hub'); setDatabases((current) => [database, ...current]); await choose(database); }
    catch (error) { setStatus({ text: message(error, 'Could not create the database.'), error: true }); }
    finally { setBusy(''); }
  }
  async function paste() {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) { setStatus({ error: true, text: 'The clipboard is empty — copy the secret in Notion first.' }); return; }
      if (classifyNotionInput(text) === 'database-link') { setLink(text); setStatus({ text: 'Database link added below. Now copy and paste the secret.' }); return; }
      setToken(text); void load(text);
    } catch { setStatus({ error: true, text: 'Couldn’t read the clipboard — click the field and press Ctrl/⌘+V.' }); }
  }
  async function disconnect() {
    await clearNotionConfig(); setConfig(undefined); setToken(''); setDatabases([]); setPages([]); setConnected(false); setWorkspace(''); lastTried.current = '';
    setStatus({ text: 'Notion disconnected from this browser.' });
  }

  // A saved connection lists its databases straight away (no prompt needed: access was granted before).
  useEffect(() => { void getNotionConfig().then(async (stored) => { setConfig(stored); if (stored) { setToken(stored.token); if (await chrome.permissions.contains({ origins: [NOTION_ORIGIN] })) void load(stored.token, ''); } }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const inUse = (database: NotionDatabase) => config?.databaseId.replace(/-/g, '') === database.id.replace(/-/g, '');
  return <section className="backup-panel notion-panel">
    <h2><Database size={17} /> Notion web clipper</h2>
    {connected || config
      ? <div className={`notion-status ${connected ? 'is-ok' : ''}`}><span className={`status-dot ${connected ? 'status-online' : ''}`} aria-hidden="true" /><div><strong>{connected ? `Connected${workspace ? ` to ${workspace}` : ''}` : 'Saved connection'}</strong><small>{config ? `Saving articles to “${config.databaseTitle ?? config.databaseId}”` : 'Choose a database below'}</small></div><Button variant="quiet" onClick={() => void disconnect()}><Unplug size={14} /> Disconnect</Button></div>
      : <ol className="notion-steps">
          <li>On <a href="https://www.notion.so/profile/integrations" target="_blank" rel="noreferrer">notion.so/profile/integrations</a> create an <b>Internal</b> integration and copy its <b>Internal Integration Secret</b> (ntn_…).</li>
          <li>In Notion, open the page you want to save into → <b>⋯ → Connections → Add connection</b> → pick your integration.</li>
          <li>Paste the secret below — MORPHIOSE connects and lists your databases. {credentialWarning()}</li>
        </ol>}
    <div className="notion-form">
      <label>Integration secret<span className="notion-secret-row"><input type={reveal ? 'text' : 'password'} value={token} onChange={(event) => setToken(event.target.value)} onPaste={(event) => { const pasted = event.clipboardData.getData('text').trim(); if (pasted && pasted !== lastTried.current) setTimeout(() => void load(pasted), 0); }} placeholder="ntn_… or secret_…" autoComplete="off" spellCheck={false} aria-label="Notion integration secret" /><button type="button" className="icon-button" aria-label={reveal ? 'Hide secret' : 'Show secret'} onClick={() => setReveal(!reveal)}>{reveal ? <EyeOff size={15} /> : <Eye size={15} />}</button><Button variant="quiet" onClick={() => void paste()}><ClipboardPaste size={14} /> Paste</Button></span></label>
      <label>Database link <span>(optional)</span><input value={link} onChange={(event) => setLink(event.target.value)} placeholder="https://www.notion.so/…?v=…" /></label>
    </div>
    <div className="backup-actions"><Button onClick={() => void load()} disabled={busy === 'load'}>{busy === 'load' ? <Loader2 size={14} className="refresh-spinning" /> : <RefreshCw size={14} />} {busy === 'load' ? 'Connecting…' : connected ? 'Refresh databases' : 'Connect & list databases'}</Button></div>
    {status && <span className={`action-status ${status.error ? 'is-error' : ''}`} role="status">{status.text}</span>}
    {connected && <>
      {databases.length > 0 && <div className="notion-db-list" role="list" aria-label="Your Notion databases">{databases.map((database) => <div role="listitem" key={database.id} className={`notion-db ${inUse(database) ? 'is-active' : ''}`}><span>{database.icon ?? '🗂️'}</span><strong>{database.title}{inUse(database) && <small> · articles are saved here</small>}</strong>{inUse(database) ? <span className="notion-in-use"><Check size={14} /> In use</span> : <Button variant="quiet" onClick={() => void choose(database)}>Use</Button>}</div>)}</div>}
      <div className="notion-create">
        <strong>Create a new database</strong>
        {pages.length
          ? <><label>Inside page<select value={parent} onChange={(event) => setParent(event.target.value)}>{pages.map((page) => <option key={page.id} value={page.id}>{page.title}</option>)}</select></label>
              <label>Name<input value={newTitle} onChange={(event) => setNewTitle(event.target.value)} /></label>
              <div className="backup-actions"><Button variant="quiet" onClick={() => void create()} disabled={!parent || busy === 'create'}><Plus size={14} /> {busy === 'create' ? 'Creating…' : 'Create & use this database'}</Button></div>
              <small>Comes with Title, URL, Tags, Type, Site, Author, Published, Saved, Summary, Status and Cover columns.</small></>
          : <small>Share a page with your integration first (in Notion: ⋯ → Connections → Add connection), then click Refresh databases.</small>}
      </div>
    </>}
  </section>;
}

/** Reader / popup: clip the current article into the chosen database. */
export function NotionClipPanel({ clip, onClose, onSaved }: { clip: Clip; onClose: () => void; onSaved?: (url?: string) => void }) {
  const [config, setConfig] = useState<NotionConfig>();
  const [databases, setDatabases] = useState<NotionDatabase[]>([]);
  const [databaseId, setDatabaseId] = useState('');
  const [title, setTitle] = useState(clip.title);
  const [tags, setTags] = useState((clip.tags ?? []).slice(0, 6).join(', '));
  const [note, setNote] = useState(clip.note ?? '');
  const [highlight, setHighlight] = useState(clip.highlight ?? '');
  const [state, setState] = useState<{ phase: 'idle' | 'saving' | 'done' | 'error'; text?: string; url?: string }>({ phase: 'idle' });
  // Fields follow the article as it finishes loading, until the user edits them.
  const [edited, setEdited] = useState<Record<string, boolean>>({});
  const tagText = (clip.tags ?? []).slice(0, 6).join(', ');
  useEffect(() => { if (!edited.title) setTitle(clip.title); }, [clip.title]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!edited.tags) setTags(tagText); }, [tagText]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!edited.note) setNote(clip.note ?? ''); }, [clip.note]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!edited.highlight) setHighlight(clip.highlight ?? ''); }, [clip.highlight]); // eslint-disable-line react-hooks/exhaustive-deps
  const mark = (field: string) => setEdited((current) => current[field] ? current : { ...current, [field]: true });
  useEffect(() => {
    void getNotionConfig().then(async (stored) => {
      setConfig(stored);
      if (!stored) return;
      setDatabaseId(stored.databaseId);
      setDatabases([{ id: stored.databaseId, title: stored.databaseTitle ?? 'Default database' }]);
      try { if (await chrome.permissions.contains({ origins: [NOTION_ORIGIN] })) { const found = await createNotionApi(stored.token).searchDatabases(); if (found.length) setDatabases(found.some((db) => db.id.replace(/-/g, '') === stored.databaseId.replace(/-/g, '')) ? found : [{ id: stored.databaseId, title: stored.databaseTitle ?? 'Default database' }, ...found]); } } catch { /* keep the default */ }
    });
  }, []);

  async function save() {
    if (!config) return;
    setState({ phase: 'saving', text: 'Saving to Notion…' });
    try {
      if (!(await ensureNotionPermission())) throw new Error('Notion access was not granted.');
      const result = await createNotionApi(config.token).clip(databaseId || config.databaseId, { ...clip, title: title.trim() || clip.title, tags: tags.split(',').map((tag) => tag.trim()).filter(Boolean), note: note.trim() || undefined, highlight: highlight.trim() || undefined });
      setState({ phase: 'done', text: `Saved to Notion · ${result.blocks} blocks`, url: result.url });
      onSaved?.(result.url);
    } catch (error) { setState({ phase: 'error', text: message(error, 'Could not save to Notion.') }); }
  }

  if (!config) return <aside className="clip-panel" aria-label="Save to Notion"><h2>Save to Notion</h2><p>Connect Notion once in the extension’s Options (Data &amp; privacy → Notion web clipper), then clip from here.</p><div className="backup-actions"><Button onClick={() => chrome.runtime.openOptionsPage()}>Open Options</Button><Button variant="quiet" onClick={onClose}>Close</Button></div></aside>;
  return <aside className="clip-panel" aria-label="Save to Notion">
    <h2>Save to Notion</h2>
    <label>Database<select value={databaseId} onChange={(event) => setDatabaseId(event.target.value)}>{databases.map((database) => <option key={database.id} value={database.id}>{database.icon ? `${database.icon} ` : ''}{database.title}</option>)}</select></label>
    <label>Title<input value={title} onChange={(event) => { mark('title'); setTitle(event.target.value); }} /></label>
    <label>Tags<input value={tags} onChange={(event) => { mark('tags'); setTags(event.target.value); }} placeholder="shopify, ads, n8n" /></label>
    <label>Highlight<textarea value={highlight} onChange={(event) => { mark('highlight'); setHighlight(event.target.value); }} placeholder="Paste or select a passage worth keeping" rows={2} /></label>
    <label>Your note<textarea value={note} onChange={(event) => { mark('note'); setNote(event.target.value); }} placeholder="Why this matters…" rows={3} /></label>
    <p className="clip-meta">{clip.html ? 'Full article with images, headings and links' : 'Summary and link'}{clip.via === 'freedium' ? ' · read through Freedium' : ''}</p>
    <div className="backup-actions">
      {state.phase === 'done' && state.url ? <a className="button button-primary" href={state.url} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Open in Notion</a> : <Button onClick={() => void save()} disabled={state.phase === 'saving'}>{state.phase === 'saving' ? <Loader2 size={14} className="refresh-spinning" /> : <Database size={14} />} Save to Notion</Button>}
      <Button variant="quiet" onClick={onClose}>Close</Button>
    </div>
    {state.text && <span className={`action-status ${state.phase === 'error' ? 'is-error' : ''}`} role="status">{state.text}</span>}
  </aside>;
}
