import { memo, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Activity, Bookmark, BookmarkCheck, Check, EyeOff, Rss, Search, SlidersHorizontal, Sparkles, X, RefreshCw, Globe2 } from 'lucide-react';
import type { Article, ArticleState } from '../../../../src/infra/storage/types';
import { validateSourceUrl } from '../../../../src/core/source-url';
import { recordBehaviorSignal } from '../../../../src/features/ranking/adaptive';
import { Button, Chip, Empty, IconButton, Segmented, Select, Sheet } from '../../ui/kit';
import { Scene, TopBar, usePullToRefresh } from '../../ui/chrome';
import { MaskedLines, reveal } from '../../ui/motion';
import { emit, haptic, hostOf, relativeTime, toast, useBus } from '../../ui/hooks';
import { runNewsRefresh } from '../../platform/background';
import { openExternal } from '../../platform/links';
import { useFeed, type FeedFilter, type FeedModel, type TimeFilter } from './useFeed';
import { ArticleSheet } from './ArticleSheet';

const FILTERS: Array<{ id: FeedFilter; label: string }> = [{ id: 'all', label: 'For you' }, { id: 'latest', label: 'Latest' }, { id: 'unread', label: 'Unread' }, { id: 'saved', label: 'Saved' }];

export function FeedScreen({ active }: { active: boolean }) {
  const scroller = useRef<HTMLDivElement>(null);
  const feed = useFeed();
  const [syncing, setSyncing] = useState(false);
  const [openId, setOpenId] = useState<string>();
  const [filterOpen, setFilterOpen] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);

  async function resync() {
    if (syncing) return;
    setSyncing(true); haptic.press();
    try {
      const result = await runNewsRefresh(true);
      haptic.success();
      toast(result.ok ? 'News resynced. Your library is up to date.' : 'Some sources could not refresh — check source health in the control room.', { tone: result.ok ? 'ok' : 'error' });
    } catch { toast('Could not refresh. Your saved reading is still here.', { tone: 'error' }); }
    finally { setSyncing(false); }
  }
  const pull = usePullToRefresh(scroller, resync, syncing);

  useEffect(() => {
    const node = sentinel.current;
    if (!node || !scroller.current) return;
    const observer = new IntersectionObserver((entries) => { if (entries[0]?.isIntersecting) void feed.more(); }, { root: scroller.current, rootMargin: '700px' });
    observer.observe(node);
    return () => observer.disconnect();
  });
  useBus('morphiose-feed-top', () => scroller.current?.scrollTo({ top: 0, behavior: 'smooth' }));

  async function hide(article: Article) {
    await feed.changeState(article.id, { state: 'hidden' });
    haptic.warn();
    toast('Hidden from your feed.', { action: { label: 'Undo', run: () => void feed.undoHide() } });
  }
  async function toggleSave(article: Article) {
    const saved = !feed.states[article.id]?.saved;
    await feed.changeState(article.id, { saved });
    if (saved) { haptic.success(); toast('Saved. It comes back in Read later if you don’t get to it.', { tone: 'ok' }); }
  }

  const date = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric' }).format(new Date());
  const open = openId ? feed.articles.find((article) => article.id === openId) : undefined;
  const noSources = !feed.loading && feed.totalCount === 0;

  return <div ref={scroller} className={`screen ${active ? '' : 'is-hidden'}`} aria-hidden={!active}>
    {pull}
    <TopBar scroller={scroller} title="Your signal" eyebrow="Feed" actions={<IconButton label="Resync news" onClick={() => void resync()} disabled={syncing}><RefreshCw size={18} className={syncing ? 'spin' : ''} /></IconButton>} />
    <Scene scroller={scroller} icon={<Activity size={44} strokeWidth={1.2} />}>
      <span className="eyebrow"><span className="health ok" />{date} · live</span>
      <h1 className="scene-title"><MaskedLines lines={['There is a signal.']} /><span className="accent"><MaskedLines lines={['Beyond the noise.']} delay={140} /></span></h1>
      <div className="scene-stats">
        <span className="stat-pill"><b>{feed.counts.unread}</b> to explore</span>
        <span className="stat-pill"><Bookmark size={12} /><b>{feed.counts.saved}</b> saved</span>
        <span className="stat-pill"><Rss size={12} /><b>{feed.sources.filter((source) => source.enabled).length}</b> sources</span>
      </div>
    </Scene>

    <div className="feed-controls">
      <div className="feed-controls-row">
        <Segmented label="Feed view" options={FILTERS} value={feed.filter} onChange={(value) => { feed.setFilter(value); scroller.current?.scrollTo({ top: Math.min(scroller.current.scrollTop, 360), behavior: 'smooth' }); }} />
        <IconButton label="Filters" badge={feed.activeFilters || undefined} onClick={() => setFilterOpen(true)}><SlidersHorizontal size={18} /></IconButton>
      </div>
    </div>
    <div className="feed-search"><label className="search-field"><Search size={16} aria-hidden="true" /><input className="input" type="search" enterKeyHint="search" aria-label="Search your library" placeholder="Search your library…" value={feed.query} onChange={(event) => feed.setQuery(event.target.value)} /></label></div>

    {feed.topics.some((topic) => topic.enabled) && <div className="screen-pad" style={{ marginBottom: 12 }}><div className="chip-scroller">
      <Chip active={feed.filters.topic === 'all'} onClick={() => feed.setFilters({ ...feed.filters, topic: 'all' })}>All topics</Chip>
      {feed.topics.filter((topic) => topic.enabled).map((topic) => <Chip key={topic.id} active={feed.filters.topic === topic.id} onClick={() => feed.setFilters({ ...feed.filters, topic: feed.filters.topic === topic.id ? 'all' : topic.id })}>#{topic.label}</Chip>)}
    </div></div>}

    {feed.anchor && feed.focus && <div className="focus-banner" role="status"><Sparkles size={16} /><span className="grow"><strong>{feed.focus.mode === 'more' ? 'More like' : 'Less like'}:</strong> {feed.anchor.title.slice(0, 60)}</span><IconButton label="Clear focus" onClick={() => feed.setFocus(undefined)}><X size={16} /></IconButton></div>}
    {feed.related.length > 0 && <section className="related" aria-label="Related signals"><div className="related-track">{feed.related.map(({ article, reasons, score }) => <a key={article.id} className="related-card" href={article.canonicalUrl} onClick={() => void recordBehaviorSignal(article.id, 'opened')}><span className="ring ring-violet" style={{ width: 44, height: 44 }}><span className="ring-label" style={{ fontSize: 12 }}>{Math.round(score * 100)}</span></span><span className="grow"><strong>{article.title}</strong><small>{reasons.slice(0, 2).join(' · ')}</small></span></a>)}</div></section>}

    <div className="feed-meta"><span><b>{feed.visible.length}</b> signal{feed.visible.length === 1 ? '' : 's'}</span><span>{feed.filter === 'all' ? 'Local rank · diversified' : feed.filter === 'latest' ? 'Chronological' : feed.filter === 'unread' ? 'Unread' : 'Saved'}</span></div>

    {feed.error ? <div className="screen-pad"><p className="inline-status is-error">{feed.error}</p></div>
      : feed.loading ? <div className="feed-list">{[0, 1, 2].map((index) => <div key={index} className="skeleton" />)}</div>
      : noSources ? <div className="screen-pad"><div className="glass-card"><Empty icon={<Rss size={26} />} title="Your matrix is still quiet" body="Turn on a few trusted sources — or the curated library — and your feed builds itself locally, on this phone."><Button size="lg" icon={<Sparkles size={16} />} onClick={() => emit('morphiose-navigate', 'control:library')}>Browse curated library</Button><Button tone="glass" icon={<Rss size={16} />} onClick={() => emit('morphiose-navigate', 'control:sources')}>Add a source</Button></Empty></div></div>
      : feed.visible.length === 0 ? <div className="screen-pad"><div className="glass-card"><Empty icon={<Search size={24} />} title="No matching signals" body="Try another search, clear filters, or switch views."><Button tone="glass" onClick={() => { feed.setQuery(''); feed.setFilters({ source: 'all', topic: 'all', tag: 'all', time: 'all' }); feed.setFilter('all'); }}>Clear everything</Button></Empty></div></div>
      : <div className="feed-list">{feed.rendered.map((article, index) => <ArticleCard key={article.id} article={article} state={feed.states[article.id]} sourceName={feed.sourceNames[article.sourceIds[0] ?? ''] ?? (article.sourceIds[0] === 'manual' ? 'Captured' : 'Source')} index={index} onOpen={() => { setOpenId(article.id); void recordBehaviorSignal(article.id, 'opened'); }} onSave={() => void toggleSave(article)} onRead={() => void feed.changeState(article.id, { state: feed.states[article.id]?.state === 'read' ? 'unread' : 'read' })} onHide={() => void hide(article)} />)}</div>}
    <div ref={sentinel} className="feed-sentinel" aria-live="polite">{feed.visible.length ? feed.canLoadMore ? 'Loading more signals…' : 'End of local queue · pull down to resync' : ''}</div>

    <ArticleSheet article={open} state={open ? feed.states[open.id] : undefined} feed={feed} onClose={() => setOpenId(undefined)} />
    <FilterSheet open={filterOpen} onClose={() => setFilterOpen(false)} feed={feed} />
  </div>;
}

/* ── Card with swipe gestures (right = save, left = hide) ── */

const ArticleCard = memo(function ArticleCard({ article, state, sourceName, index, onOpen, onSave, onRead, onHide }: { article: Article; state?: ArticleState; sourceName: string; index: number; onOpen: () => void; onSave: () => void; onRead: () => void; onHide: () => void }) {
  const face = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement | null>(null);
  const gesture = useRef<{ x: number; y: number; dx: number; locked?: 'x' | 'y' } | null>(null);
  const moved = useRef(false);
  const [dir, setDir] = useState<'left' | 'right'>();
  const [imageState, setImageState] = useState<'loading' | 'loaded' | 'failed'>('loading');
  const saved = state?.saved ?? false;
  const read = state?.state === 'read';
  const imageUrl = article.imageUrl && validateSourceUrl(article.imageUrl).ok ? article.imageUrl : undefined;

  const onPointerDown = (event: React.PointerEvent) => { if (event.pointerType === 'mouse' && event.button !== 0) return; gesture.current = { x: event.clientX, y: event.clientY, dx: 0 }; moved.current = false; };
  const onPointerMove = (event: React.PointerEvent) => {
    const g = gesture.current; if (!g || !face.current) return;
    const dx = event.clientX - g.x; const dy = event.clientY - g.y;
    if (!g.locked) { if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return; g.locked = Math.abs(dx) > Math.abs(dy) * 1.3 ? 'x' : 'y'; if (g.locked === 'x') (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId); }
    if (g.locked !== 'x') return;
    moved.current = true; g.dx = dx;
    face.current.style.transform = `translate3d(${dx}px,0,0) rotate(${dx / 40}deg)`;
    wrap.current?.classList.add('is-dragging');
    const next = dx > 0 ? 'right' : 'left';
    if (next !== dir) setDir(next);
    if (Math.abs(dx) > 96 && !(face.current.dataset.armed === '1')) { face.current.dataset.armed = '1'; haptic.tap(); }
    if (Math.abs(dx) <= 96) face.current.dataset.armed = '';
  };
  const onPointerUp = () => {
    const g = gesture.current; gesture.current = null;
    if (!face.current) return;
    wrap.current?.classList.remove('is-dragging');
    face.current.style.transform = '';
    face.current.dataset.armed = '';
    if (g?.locked === 'x' && Math.abs(g.dx) > 96) { if (g.dx > 0) onSave(); else onHide(); }
    setTimeout(() => setDir(undefined), 250);
  };

  return <div ref={(node) => { wrap.current = node; reveal(node); }} className={`swipe reveal ${dir ? `dir-${dir}` : ''}`} style={{ '--rd': `${Math.min(index % 6, 4) * 60}ms` } as CSSProperties}
    onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
    <div className="swipe-under" aria-hidden="true"><span className="save"><BookmarkCheck size={18} />{saved ? 'Unsave' : 'Save'}</span><span className="hide">Hide<EyeOff size={18} /></span></div>
    <div ref={face} className="swipe-face">
      <article className={`glass-card article ${read ? 'is-read' : ''}`} onClick={() => { if (!moved.current) onOpen(); }} aria-label={article.title}>
        {saved && <span className="saved-flag"><Bookmark size={11} />SAVED</span>}
        {imageUrl && imageState !== 'failed' && <div className="article-media"><img src={imageUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className={imageState === 'loaded' ? 'is-loaded' : ''} onLoad={() => setImageState('loaded')} onError={() => setImageState('failed')} /></div>}
        <div className="article-body">
          <div className="article-meta"><span className="source">{sourceName}</span><span className="dot" /><span>{hostOf(article.canonicalUrl)}</span><span className="dot" /><time>{relativeTime(article.publishedAt ?? article.fetchedAt)}</time></div>
          <h3 className="article-title" dir="auto">{article.title}</h3>
          {article.excerpt && <p className="article-excerpt" dir="auto">{article.excerpt}</p>}
          {(article.tags?.length ?? 0) > 0 && <div className="article-tags">{article.tags!.slice(0, 4).map((tag) => <Chip key={tag}>#{tag}</Chip>)}</div>}
          <div className="article-foot" onClick={(event) => event.stopPropagation()}>
            <span className="grow">{article.matchedReasons[0] ?? ''}</span>
            <button type="button" className={`mini-action ${read ? 'is-on' : ''}`} aria-label={read ? 'Mark unread' : 'Mark read'} aria-pressed={read} onClick={() => { haptic.tap(); onRead(); }}><Check size={18} /></button>
            <button type="button" className={`mini-action ${saved ? 'is-on' : ''}`} aria-label={saved ? 'Unsave' : 'Save'} aria-pressed={saved} onClick={() => { haptic.tap(); onSave(); }}>{saved ? <BookmarkCheck size={18} /> : <Bookmark size={18} />}</button>
            <button type="button" className="mini-action" aria-label="Open source" onClick={() => { haptic.tap(); void recordBehaviorSignal(article.id, 'opened'); void openExternal(article.canonicalUrl); }}><Globe2 size={18} /></button>
          </div>
        </div>
      </article>
    </div>
  </div>;
});

/* ── Filters (website / topic / tag / time) + scoped web search ── */

function FilterSheet({ open, onClose, feed }: { open: boolean; onClose: () => void; feed: FeedModel }) {
  const [webQuery, setWebQuery] = useState('');
  const tags = [...new Set(feed.articles.flatMap((article) => article.tags ?? []))].sort((a, b) => a.localeCompare(b)).slice(0, 200);
  const enabled = feed.sources.filter((source) => source.enabled);
  function searchWeb() {
    const term = webQuery.trim();
    const chosen = enabled.filter((source) => feed.filters.source === 'all' || source.id === feed.filters.source);
    const domains = [...new Set(chosen.map((source) => hostOf(source.siteUrl || source.feedUrl)).filter(Boolean))].slice(0, 30);
    if (!term) { toast('Enter a search term first.'); return; }
    if (!domains.length) { toast('Enable a source first — web search stays inside your approved websites.'); return; }
    void openExternal(`https://www.google.com/search?q=${encodeURIComponent(`(${domains.map((domain) => `site:${domain}`).join(' OR ')}) ${term}`)}`);
  }
  return <Sheet open={open} onClose={onClose} eyebrow="Tune the stream" title="Filters" footer={<><Button tone="glass" onClick={() => feed.setFilters({ source: 'all', topic: 'all', tag: 'all', time: 'all' })}>Clear</Button><Button onClick={onClose}>Show {feed.visible.length}</Button></>}>
    <Select label="Website" value={feed.filters.source} onChange={(event) => feed.setFilters({ ...feed.filters, source: event.target.value })}>
      <option value="all">All chosen websites</option>
      {enabled.map((source) => <option key={source.id} value={source.id}>{source.displayName} · {hostOf(source.siteUrl || source.feedUrl)}</option>)}
    </Select>
    <Select label="Topic" value={feed.filters.topic} onChange={(event) => feed.setFilters({ ...feed.filters, topic: event.target.value })}>
      <option value="all">All topics</option>
      {feed.topics.filter((topic) => topic.enabled).map((topic) => <option key={topic.id} value={topic.id}>#{topic.label}</option>)}
    </Select>
    <Select label="Tag" value={feed.filters.tag} onChange={(event) => feed.setFilters({ ...feed.filters, tag: event.target.value })}>
      <option value="all">All tags</option>
      {tags.map((tag) => <option key={tag} value={tag}>#{tag}</option>)}
    </Select>
    <div className="field"><span>Time</span><Segmented<TimeFilter> label="Time window" value={feed.filters.time} onChange={(time) => feed.setFilters({ ...feed.filters, time })} options={[{ id: 'all', label: 'All' }, { id: 'today', label: 'Today' }, { id: 'week', label: 'Week' }, { id: 'month', label: 'Month' }]} /></div>
    <div className="glass-card stack" style={{ padding: 14 }}>
      <span className="eyebrow"><Globe2 size={12} /> Search chamber</span>
      <p className="muted" style={{ fontSize: 13 }}>Search the public web, but only inside your approved websites{feed.filters.source !== 'all' ? ' (the website filter applies)' : ''}.</p>
      <div className="row"><input className="input grow" value={webQuery} onChange={(event) => setWebQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') searchWeb(); }} placeholder="Search across your websites…" enterKeyHint="search" /><Button size="sm" onClick={searchWeb}>Go</Button></div>
    </div>
  </Sheet>;
}
