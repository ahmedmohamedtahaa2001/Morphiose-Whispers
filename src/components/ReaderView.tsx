import { useCallback, useEffect, useRef, useState } from 'react';
import { BookmarkCheck, Bookmark, Database, ExternalLink, Loader2, Minus, Plus, RefreshCw, ShieldCheck, Unlock, Moon, Sun, Coffee, StretchHorizontal } from 'lucide-react';
import { db } from '../infra/storage/db';
import type { Article, ArticleState } from '../infra/storage/types';
import { updateArticleState } from '../infra/storage/repositories';
import { extractAndStoreArticleContent, extractReadableContent, FREEDIUM_BASES, getReaderSettings, isMediumUrl, looksLikeMediumPage, readArticle, type ReadableArticle } from '../features/reader/extract';
import { recordBehaviorSignal, recordDwell } from '../features/ranking/adaptive';
import { capturePage } from '../features/capture';
import { takeSnapshot } from '../infra/browser/reader-window';
import { NotionClipPanel } from './NotionClipper';

type Theme = 'dark' | 'sepia' | 'light';
const PREFS_KEY = 'morphiose.reader.view';
const originOf = (url: string) => { try { return `${new URL(url).origin}/*`; } catch { return undefined; } };
const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };

export function ReaderView() {
  const params = new URLSearchParams(location.search);
  const id = params.get('id') ?? undefined;
  const captureKey = params.get('capture') ?? undefined;
  const [article, setArticle] = useState<Article>();
  const [state, setState] = useState<ArticleState>();
  const [content, setContent] = useState<ReadableArticle>();
  const [url, setUrl] = useState(params.get('url') ?? '');
  const [highlight, setHighlight] = useState('');
  const [phase, setPhase] = useState<'loading' | 'ready' | 'blocked' | 'error'>('loading');
  const [problem, setProblem] = useState('');
  const [mediumLike, setMediumLike] = useState(false);
  const [clipOpen, setClipOpen] = useState(params.get('clip') === '1');
  const [view, setView] = useState<{ size: number; theme: Theme; wide: boolean }>({ size: 19, theme: 'dark', wide: false });
  const markedRead = useRef(false);

  useEffect(() => { void chrome.storage.local.get(PREFS_KEY).then((stored) => { if (stored[PREFS_KEY]) setView((current) => ({ ...current, ...(stored[PREFS_KEY] as object) })); }); }, []);
  const updateView = (patch: Partial<typeof view>) => setView((current) => { const next = { ...current, ...patch }; void chrome.storage.local.set({ [PREFS_KEY]: next }); return next; });

  const load = useCallback(async (options: { preferFreedium?: boolean; refresh?: boolean } = {}) => {
    setPhase('loading'); setProblem('');
    try {
      let target = url;
      let stored: Article | undefined;
      if (id) {
        stored = await db.articles.get(id);
        setArticle(stored); setState(await db.articleStates.get(id));
        target = stored?.canonicalUrl ?? target;
        setUrl(target);
        const cached = await db.articleContent.get(id);
        if (cached?.html && !options.refresh && options.preferFreedium === undefined) { setContent(cached as ReadableArticle); setMediumLike(isMediumUrl(target) || cached.via === 'freedium'); setPhase('ready'); return; }
      }
      if (captureKey && !options.refresh && options.preferFreedium === undefined) {
        const snapshot = await takeSnapshot(captureKey);
        if (snapshot) {
          target = snapshot.url; setUrl(snapshot.url); setHighlight(snapshot.selection ?? '');
          const medium = isMediumUrl(snapshot.url) || looksLikeMediumPage(snapshot.html);
          setMediumLike(medium);
          const fromPage = await extractReadableContent(snapshot.html, snapshot.url);
          const settings = await getReaderSettings();
          // A Medium page captured from a tab is usually the paywalled teaser: prefer Freedium when allowed.
          if (medium && settings.freediumEnabled && await chrome.permissions.contains({ origins: FREEDIUM_BASES.map((base) => `${base}/*`) })) {
            try { const full = await readArticle(snapshot.url, { preferFreedium: true }); if (full.via === 'freedium') { setContent(full); setPhase('ready'); return; } } catch { /* use the page copy */ }
          }
          if (fromPage) { setContent({ ...fromPage, via: 'original', readUrl: snapshot.url }); setPhase('ready'); return; }
        }
      }
      if (!target) throw new Error('Nothing to read: no article or address was given.');
      setMediumLike(isMediumUrl(target));
      const result = id ? await extractAndStoreArticleContent(id, target, options) : await readArticle(target, options);
      setContent(result); setMediumLike((current) => current || result.via === 'freedium');
      setPhase('ready');
    } catch (error) {
      const text = error instanceof Error ? error.message : 'Reader mode failed.';
      setProblem(text);
      // Extension pages can only fetch origins the user granted: offer to grant instead of failing.
      setPhase(/network|failed to fetch|request failed/i.test(text) ? 'blocked' : 'error');
    }
  }, [id, captureKey, url]);

  useEffect(() => { void load(); if (id) void recordBehaviorSignal(id, 'opened'); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Reading time strengthens the "opened" signal (same dwell rule as the Android reader). Recorded when the
  // window is hidden or closed; only ever raises the stored bucket, so repeated flushes are harmless.
  useEffect(() => {
    if (!id) return;
    let activeMs = 0;
    let since = document.visibilityState === 'visible' ? Date.now() : 0;
    const flush = () => { if (since) { activeMs += Date.now() - since; since = 0; } void recordDwell(id, activeMs / 1000); };
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush(); else since = Date.now(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    return () => { document.removeEventListener('visibilitychange', onVisibility); window.removeEventListener('pagehide', flush); flush(); };
  }, [id]);
  useEffect(() => { if (content?.title) document.title = `${content.title} · MORPHIOSE Reader`; }, [content?.title]);

  // Reaching the end of the article counts as reading it.
  useEffect(() => {
    if (!id || phase !== 'ready') return;
    const onScroll = () => {
      const progress = (window.scrollY + window.innerHeight) / document.documentElement.scrollHeight;
      document.documentElement.style.setProperty('--read-progress', String(Math.min(1, progress)));
      if (progress > 0.9 && !markedRead.current) { markedRead.current = true; void updateArticleState(id, { state: 'read' }).then(() => recordBehaviorSignal(id, 'read')); }
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [id, phase]);

  async function allowAccess(withFreedium = false) {
    const origins = [originOf(url), ...(withFreedium || mediumLike ? FREEDIUM_BASES.map((base) => `${base}/*`) : [])].filter((origin): origin is string => Boolean(origin));
    if (await chrome.permissions.request({ origins })) void load(withFreedium ? { preferFreedium: true } : { refresh: true });
  }
  async function toggleSaved() {
    if (id) { const saved = !state?.saved; await updateArticleState(id, { saved }); setState(await db.articleStates.get(id)); return; }
    const result = await capturePage({ url, title: content?.title, highlight: highlight || undefined, via: 'popup' });
    if (result.ok) { setState(await db.articleStates.get(result.articleId)); }
  }

  const saved = state?.saved ?? false;
  const title = content?.title ?? article?.title ?? 'Loading…';
  const freediumOffer = phase === 'ready' && mediumLike && content?.via !== 'freedium';

  return <div className={`reader reader-${view.theme} ${view.wide ? 'reader-wide' : ''}`} style={{ '--reader-size': `${view.size}px` } as React.CSSProperties}>
    <div className="reader-progress" aria-hidden="true" />
    <header className="reader-bar">
      <span className="reader-brand" aria-hidden="true">M</span>
      <span className="reader-host" title={url}>{hostOf(url)}{content?.via === 'freedium' && <em className="reader-badge"><Unlock size={11} /> Freedium</em>}</span>
      <div className="reader-tools" role="toolbar" aria-label="Reader controls">
        <button type="button" aria-label="Smaller text" onClick={() => updateView({ size: Math.max(15, view.size - 1) })}><Minus size={15} /></button>
        <button type="button" aria-label="Larger text" onClick={() => updateView({ size: Math.min(26, view.size + 1) })}><Plus size={15} /></button>
        <button type="button" aria-label={`Theme: ${view.theme}`} onClick={() => updateView({ theme: view.theme === 'dark' ? 'sepia' : view.theme === 'sepia' ? 'light' : 'dark' })}>{view.theme === 'dark' ? <Moon size={15} /> : view.theme === 'sepia' ? <Coffee size={15} /> : <Sun size={15} />}</button>
        <button type="button" aria-label="Toggle wide column" aria-pressed={view.wide} onClick={() => updateView({ wide: !view.wide })}><StretchHorizontal size={15} /></button>
        <button type="button" aria-label={saved ? 'Saved' : 'Save for later'} aria-pressed={saved} onClick={() => void toggleSaved()}>{saved ? <BookmarkCheck size={15} /> : <Bookmark size={15} />}</button>
        <button type="button" aria-label="Re-extract" onClick={() => void load({ refresh: true })}><RefreshCw size={15} /></button>
        <button type="button" className="reader-primary" onClick={() => setClipOpen(true)}><Database size={15} /> Save to Notion</button>
        <a className="reader-open" href={url} target="_blank" rel="noreferrer"><ExternalLink size={15} /> Original</a>
      </div>
    </header>

    <main className="reader-page">
      {freediumOffer && <div className="reader-notice"><Unlock size={16} /><span>This is a Medium story. If it’s cut off by the paywall, read the full text through Freedium.</span><button type="button" onClick={() => void allowAccess(true)}>Read via Freedium</button></div>}
      {phase === 'loading' && <div className="reader-state"><Loader2 size={22} className="refresh-spinning" /> Extracting the article{mediumLike ? ' (trying Freedium for Medium)' : ''}…</div>}
      {phase === 'blocked' && <div className="reader-state"><ShieldCheck size={22} /><p>MORPHIOSE needs your permission to read <strong>{hostOf(url)}</strong>{mediumLike ? ' and Freedium' : ''}. Nothing else is accessed.</p><button type="button" className="reader-primary" onClick={() => void allowAccess()}>Allow access &amp; read</button><a href={url} target="_blank" rel="noreferrer">Open the original instead</a></div>}
      {phase === 'error' && <div className="reader-state"><p>{problem}</p><div className="reader-row">{mediumLike && <button type="button" onClick={() => void allowAccess(true)}>Try Freedium</button>}<a href={url} target="_blank" rel="noreferrer">Open the original</a></div></div>}
      {phase === 'ready' && content && <article className="reader-article">
        <p className="reader-kicker">{[content.siteName ?? hostOf(url), content.byline, `${content.readingMinutes} min read`].filter(Boolean).join(' · ')}</p>
        <h1 dir="auto">{title}</h1>
        {content.excerpt && !content.html.includes(content.excerpt.slice(0, 60)) && <p className="reader-dek" dir="auto">{content.excerpt}</p>}
        {highlight && <blockquote className="reader-highlight" dir="auto">{highlight}</blockquote>}
        {/* Sanitized by features/reader/sanitize.ts: structural tags, http(s) links and images only. */}
        <div className="reader-body" dir="auto" dangerouslySetInnerHTML={{ __html: content.html }} />
        <footer className="reader-end"><a href={url} target="_blank" rel="noreferrer">Read on {hostOf(url)} <ExternalLink size={13} /></a>{content.via === 'freedium' && <span>Full text via Freedium</span>}</footer>
      </article>}
    </main>

    {/* Only once the article is ready, so the clip carries the real title, text and tags. */}
    {clipOpen && phase === 'ready' && <NotionClipPanel onClose={() => setClipOpen(false)} clip={{ title, url, excerpt: content?.excerpt ?? article?.excerpt, html: content?.html, text: content?.text, siteName: content?.siteName ?? hostOf(url), author: content?.byline, publishedAt: article?.publishedAt, imageUrl: article?.imageUrl ?? content?.html.match(/<img[^>]+src="([^"]+)"/)?.[1], tags: article?.tags, note: state?.note, highlight: highlight || undefined, type: 'article', via: content?.via }} onSaved={() => { if (id) void updateArticleState(id, { notionSyncState: 'synced', saved: true }); }} />}
  </div>;
}
