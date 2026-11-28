import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ArrowLeft, Archive, Globe2, Loader2, RefreshCw, Share2, Type, Unlock } from 'lucide-react';
import { Share } from '@capacitor/share';
import { Capacitor } from '@capacitor/core';
import type { Article, ArticleContent } from '../../../../src/infra/storage/types';
import { db } from '../../../../src/infra/storage/db';
import { extractAndStoreArticleContent, isMediumUrl } from '../../../../src/features/reader/extract';
import { recordBehaviorSignal } from '../../../../src/features/ranking/adaptive';
import { updateArticleState } from '../../../../src/infra/storage/repositories';
import { validateSourceUrl } from '../../../../src/core/source-url';
import { emit, errorText, haptic, hostOf, pushBackHandler, toast } from '../../ui/hooks';
import { openExternal } from '../../platform/links';

type Theme = 'dark' | 'sepia' | 'light';
type Prefs = { size: number; theme: Theme; font: 'serif' | 'sans'; spacing: 'normal' | 'relaxed' };
const PREFS_KEY = 'morphiose.reader.mobile';
const DEFAULT_PREFS: Prefs = { size: 19, theme: 'dark', font: 'serif', spacing: 'normal' };

/**
 * Full-screen reader: the article laid out like a well-set page — hero image, kicker,
 * title, standfirst, then the body with real headings, lists, quotes, figures and code.
 * The HTML is the sanitized output of features/reader (structural tags, links, images only).
 */
export function ReaderScreen({ article, sourceName, onClose, onArchive }: { article: Article; sourceName: string; onClose: () => void; onArchive: () => void }) {
  const [content, setContent] = useState<ArticleContent>();
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [problem, setProblem] = useState('');
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [panel, setPanel] = useState(false);
  const [closing, setClosing] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const progress = useRef<HTMLDivElement>(null);
  const markedRead = useRef(false);

  const close = () => { setClosing(true); setTimeout(onClose, 240); };
  useEffect(() => pushBackHandler(() => { if (panel) setPanel(false); else close(); }), [panel]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void chrome.storage.local.get(PREFS_KEY).then((stored) => { if (stored[PREFS_KEY]) setPrefs({ ...DEFAULT_PREFS, ...(stored[PREFS_KEY] as Partial<Prefs>) }); }); }, []);
  const update = (patch: Partial<Prefs>) => { haptic.tap(); setPrefs((current) => { const next = { ...current, ...patch }; void chrome.storage.local.set({ [PREFS_KEY]: next }); return next; }); };

  async function load(options: { refresh?: boolean; preferFreedium?: boolean } = {}) {
    setPhase('loading'); setProblem('');
    try {
      const cached = options.refresh || options.preferFreedium ? undefined : await db.articleContent.get(article.id);
      const result = cached?.html ? cached : await extractAndStoreArticleContent(article.id, article.canonicalUrl, options.preferFreedium ? { preferFreedium: true } : {});
      setContent(result); setPhase('ready');
      if (options.preferFreedium && result.via !== 'freedium') toast('Freedium could not open this story — showing the original page.');
      scroller.current?.scrollTo({ top: 0 });
    } catch (error) { setProblem(errorText(error, 'This page could not be turned into a readable article.')); setPhase('error'); }
  }
  useEffect(() => { void load(); void recordBehaviorSignal(article.id, 'opened'); }, [article.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reading progress bar + "read" once the end is reached.
  useEffect(() => {
    const element = scroller.current;
    if (!element || phase !== 'ready') return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const ratio = element.scrollHeight <= element.clientHeight ? 1 : element.scrollTop / (element.scrollHeight - element.clientHeight);
      progress.current?.style.setProperty('transform', `scaleX(${Math.min(1, ratio)})`);
      if (ratio > 0.92 && !markedRead.current) { markedRead.current = true; void updateArticleState(article.id, { state: 'read' }).then(() => recordBehaviorSignal(article.id, 'read')).then(() => emit('signal-state-changed')); }
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(measure); };
    measure();
    element.addEventListener('scroll', onScroll, { passive: true });
    return () => { cancelAnimationFrame(frame); element.removeEventListener('scroll', onScroll); };
  }, [phase, article.id]);

  async function share() {
    try { if (Capacitor.isNativePlatform()) await Share.share({ title: article.title, url: article.canonicalUrl, dialogTitle: 'Share article' }); else await navigator.clipboard.writeText(article.canonicalUrl); }
    catch { /* dismissed */ }
  }

  const title = content?.title || article.title;
  const hero = article.imageUrl && validateSourceUrl(article.imageUrl).ok ? article.imageUrl : undefined;
  const bodyHasHero = Boolean(hero && content?.html?.includes(hero));
  const standfirst = content?.excerpt && !content.html?.slice(0, 600).includes(content.excerpt.slice(0, 50)) ? content.excerpt : undefined;
  const medium = isMediumUrl(article.canonicalUrl) || content?.via === 'freedium';

  return <div className={`rs rs-${prefs.theme} rs-${prefs.font} rs-${prefs.spacing} ${closing ? 'is-closing' : ''}`} role="dialog" aria-modal="true" aria-label={`Reader: ${title}`} style={{ '--rs-size': `${prefs.size}px` } as CSSProperties}>
    <header className="rs-bar">
      <button type="button" className="rs-icon" aria-label="Close reader" onClick={close}><ArrowLeft size={21} /></button>
      <span className="rs-host">{hostOf(article.canonicalUrl)}{content?.via === 'freedium' && <em><Unlock size={11} /> Freedium</em>}</span>
      <button type="button" className={`rs-icon ${panel ? 'is-on' : ''}`} aria-label="Text settings" aria-expanded={panel} onClick={() => { haptic.tap(); setPanel(!panel); }}><Type size={20} /></button>
      <button type="button" className="rs-icon" aria-label="Share" onClick={() => void share()}><Share2 size={19} /></button>
      <div className="rs-progress" ref={progress} aria-hidden="true" />
    </header>

    {panel && <div className="rs-panel" role="group" aria-label="Text settings">
      <div className="rs-panel-row"><span>Size</span><div className="rs-seg"><button type="button" aria-label="Smaller text" onClick={() => update({ size: Math.max(15, prefs.size - 1) })}>A−</button><b>{prefs.size}</b><button type="button" aria-label="Larger text" onClick={() => update({ size: Math.min(26, prefs.size + 1) })}>A+</button></div></div>
      <div className="rs-panel-row"><span>Font</span><div className="rs-seg">{(['serif', 'sans'] as const).map((font) => <button key={font} type="button" aria-pressed={prefs.font === font} className={prefs.font === font ? 'is-on' : ''} onClick={() => update({ font })}>{font === 'serif' ? 'Serif' : 'Sans'}</button>)}</div></div>
      <div className="rs-panel-row"><span>Theme</span><div className="rs-seg rs-swatches">{(['dark', 'sepia', 'light'] as const).map((theme) => <button key={theme} type="button" aria-label={`${theme} theme`} aria-pressed={prefs.theme === theme} className={`rs-swatch rs-swatch-${theme} ${prefs.theme === theme ? 'is-on' : ''}`} onClick={() => update({ theme })} />)}</div></div>
      <div className="rs-panel-row"><span>Spacing</span><div className="rs-seg">{(['normal', 'relaxed'] as const).map((spacing) => <button key={spacing} type="button" aria-pressed={prefs.spacing === spacing} className={prefs.spacing === spacing ? 'is-on' : ''} onClick={() => update({ spacing })}>{spacing === 'normal' ? 'Normal' : 'Airy'}</button>)}</div></div>
    </div>}

    <div className="rs-scroll" ref={scroller} onClick={() => panel && setPanel(false)}>
      {hero && !bodyHasHero && <div className="rs-hero"><img src={hero} alt="" referrerPolicy="no-referrer" /></div>}
      <article className="rs-article">
        <p className="rs-kicker">{[content?.siteName || sourceName || hostOf(article.canonicalUrl), content?.byline, content ? `${content.readingMinutes} min read` : undefined].filter(Boolean).join(' · ')}</p>
        <h1 className="rs-title" dir="auto">{title}</h1>
        {standfirst && <p className="rs-dek" dir="auto">{standfirst}</p>}
        {medium && phase === 'ready' && content?.via !== 'freedium' && <button type="button" className="rs-notice" onClick={() => void load({ preferFreedium: true })}><Unlock size={16} /><span>Cut off by Medium’s paywall? <b>Read the full story via Freedium</b></span></button>}
        <div className="rs-rule" aria-hidden="true" />

        {phase === 'loading' && <div className="rs-skeleton" role="status" aria-label="Preparing the article">{[92, 100, 96, 70, 0, 100, 88, 94, 60].map((width, index) => width ? <span key={index} style={{ width: `${width}%` }} /> : <i key={index} />)}<p><Loader2 size={15} className="spin" /> Preparing a clean copy{medium ? ' (via Freedium for Medium)' : ''}…</p></div>}
        {phase === 'error' && <div className="rs-error"><p>{problem}</p><div className="rs-actions"><button type="button" onClick={() => void load({ refresh: true })}><RefreshCw size={15} /> Try again</button>{medium && <button type="button" onClick={() => void load({ preferFreedium: true })}><Unlock size={15} /> Try Freedium</button>}<button type="button" onClick={() => void openExternal(article.canonicalUrl)}><Globe2 size={15} /> Open original</button></div></div>}
        {phase === 'ready' && content && (content.html
          ? <div className="rs-body selectable" dir="auto" dangerouslySetInnerHTML={{ __html: content.html }} />
          : <div className="rs-body selectable" dir="auto">{content.text.split(/(?<=[.!?])\s+(?=[A-Z])/).reduce<string[][]>((groups, sentence, index) => { if (index % 4 === 0) groups.push([]); groups[groups.length - 1]!.push(sentence); return groups; }, []).map((group, index) => <p key={index}>{group.join(' ')}</p>)}</div>)}

        {phase === 'ready' && <footer className="rs-end">
          <span className="rs-end-mark" aria-hidden="true">◆</span>
          <div className="rs-actions">
            <button type="button" onClick={() => { haptic.success(); onArchive(); }}><Archive size={15} /> Save to Notion</button>
            <button type="button" onClick={() => void openExternal(article.canonicalUrl)}><Globe2 size={15} /> Original</button>
            <button type="button" onClick={() => void load({ refresh: true })}><RefreshCw size={15} /> Re-extract</button>
          </div>
          <small>{content?.via === 'freedium' ? 'Full text read through Freedium · ' : ''}Source: {hostOf(article.canonicalUrl)}</small>
        </footer>}
      </article>
    </div>
  </div>;
}
