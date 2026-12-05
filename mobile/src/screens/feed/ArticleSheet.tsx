import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ReaderScreen } from './ReaderScreen';
import { Archive, BookOpen, CloudDownload, CloudOff, Loader2, Bookmark, BookmarkCheck, Check, EyeOff, Globe2, NotebookPen, RotateCcw, Share2, Sparkles, ThumbsDown, ThumbsUp, WandSparkles } from 'lucide-react';
import { Share } from '@capacitor/share';
import { Capacitor } from '@capacitor/core';
import type { Article, ArticleState } from '../../../../src/infra/storage/types';
import { db } from '../../../../src/infra/storage/db';
import { validateSourceUrl } from '../../../../src/core/source-url';
import { recordBehaviorSignal } from '../../../../src/features/ranking/adaptive';
import { extractAndStoreArticleContent } from '../../../../src/features/reader/extract';
import { requestGeminiPermission, summarizeWithGemini } from '../../../../src/features/ai/gemini';
import { enqueueNotionSave } from '../../../../src/integrations/notion/outbox';
import { getNotionConfig } from '../../../../src/integrations/notion/credentials';
import { Button, Chip, Sheet, TextArea } from '../../ui/kit';
import { emit, errorText, haptic, hostOf, relativeTime, toast } from '../../ui/hooks';
import { openExternal } from '../../platform/links';
import type { FeedModel } from './useFeed';
import { downloadForOffline, getOfflineContent, removeOffline } from '../../platform/offline';

export function ArticleSheet({ article, state, feed, onClose }: { article?: Article; state?: ArticleState; feed: FeedModel; onClose: () => void }) {
  const [reader, setReader] = useState<{ text: string; minutes: number; html?: string; via?: 'original' | 'freedium' }>();
  const [summary, setSummary] = useState('');
  const [busy, setBusy] = useState<'' | 'reader' | 'ai' | 'notion' | 'offline'>('');
  const [offline, setOffline] = useState(false);
  const [dl, setDl] = useState('');
  const [note, setNote] = useState('');
  const [editing, setEditing] = useState(false);
  const [readerOpen, setReaderOpen] = useState(false);

  useEffect(() => {
    setSummary(''); setEditing(false); setNote(state?.note ?? ''); setReader(undefined); setReaderOpen(false); setOffline(false);
    if (!article) return;
    void getOfflineContent(article.id).then((content) => setOffline(Boolean(content)));
    // Reader text extracted earlier stays on the device; show it straight away.
    void db.articleContent.get(article.id).then((content) => { if (content) setReader({ text: content.text, minutes: content.readingMinutes, html: content.html, via: content.via }); });
  }, [article?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!article) return <Sheet open={false} onClose={onClose} title="">{null}</Sheet>;
  const saved = state?.saved ?? false;
  const read = state?.state === 'read';
  const sync = state?.notionSyncState;
  const imageUrl = article.imageUrl && validateSourceUrl(article.imageUrl).ok ? article.imageUrl : undefined;
  const topics = article.matchedTopicIds.map((id) => ({ id, label: feed.topicNames[id] })).filter((topic): topic is { id: string; label: string } => Boolean(topic.label));
  const coveredBy = article.clusterId ? [...new Set(feed.articles.filter((other) => other.clusterId === article.clusterId && other.id !== article.id).map((other) => feed.sourceNames[other.sourceIds[0] ?? ''] ?? 'Another source'))] : [];
  const sourceName = feed.sourceNames[article.sourceIds[0] ?? ''] ?? (article.sourceIds[0] === 'manual' ? 'Captured by you' : 'Source');

  async function summarize() {
    setBusy('ai');
    try {
      if (!(await requestGeminiPermission())) throw new Error('Gemini permission was not granted.');
      setSummary(await summarizeWithGemini(reader?.text || `${article!.title}\n${article!.excerpt ?? ''}`));
      haptic.success();
    } catch (error) { toast(errorText(error, 'AI summary failed.'), { tone: 'error', action: /key/i.test(errorText(error, '')) ? { label: 'Settings', run: () => emit('morphiose-navigate', 'control:ai') } : undefined }); }
    finally { setBusy(''); }
  }
  async function archive() {
    setBusy('notion');
    try {
      if (!(await getNotionConfig())) { toast('Connect Notion in the control room first.', { action: { label: 'Connect', run: () => emit('morphiose-navigate', 'control:data') } }); return; }
      // Archive with the full article: extract it first if the reader hasn't yet (best effort).
      if (!(await db.articleContent.get(article!.id))?.html) await extractAndStoreArticleContent(article!.id, article!.canonicalUrl).catch(() => undefined);
      await enqueueNotionSave(article!.id);
      await feed.changeState(article!.id, { notionSyncState: 'pending', saved: true });
      const result = await chrome.runtime.sendMessage({ type: 'sync-notion' }) as { ok?: boolean } | undefined;
      const fresh = await db.articleStates.get(article!.id);
      if (fresh) await feed.changeState(article!.id, { notionSyncState: fresh.notionSyncState });
      toast(result?.ok && fresh?.notionSyncState === 'synced' ? 'Archived to Notion.' : 'Queued for Notion — it retries on the next sync.', { tone: result?.ok ? 'ok' : 'info' });
    } catch (error) { toast(errorText(error, 'Could not archive to Notion.'), { tone: 'error' }); }
    finally { setBusy(''); }
  }
  async function toggleOffline() {
    if (busy === 'offline') return;
    setBusy('offline'); haptic.tap();
    try {
      if (offline) { await removeOffline(article!.id); setOffline(false); toast('Removed the offline copy.'); return; }
      const content = await downloadForOffline(article!, (step) => setDl(step.phase === 'extracting' ? 'Reading page' : step.phase === 'saving' ? 'Saving' : step.total ? `Images ${step.done}/${step.total}` : 'Images'));
      setOffline(true); setReader({ text: content.text, minutes: content.readingMinutes, html: content.html, via: content.via });
      haptic.success(); toast('Downloaded. Find it under Offline — readable without internet.', { tone: 'ok' });
    } catch (error) { toast(errorText(error, 'Could not download this article.'), { tone: 'error' }); }
    finally { setBusy(''); setDl(''); }
  }
  async function share() {
    const text = `${article!.title}\n${article!.canonicalUrl}`;
    try {
      if (Capacitor.isNativePlatform()) await Share.share({ title: article!.title, text: article!.title, url: article!.canonicalUrl, dialogTitle: 'Share signal' });
      else await navigator.clipboard.writeText(text).then(() => toast('Link copied.'));
    } catch { /* user dismissed the share sheet */ }
  }
  const like = (kind: 'more_like_this' | 'less_like_this') => { void recordBehaviorSignal(article.id, kind); haptic.success(); toast(kind === 'more_like_this' ? 'Tuning toward this. Related signals are on top.' : 'Got it — fewer like this.'); onClose(); emit('morphiose-feed-top'); };

  return <><Sheet open onClose={onClose} tall eyebrow={`${sourceName} · ${relativeTime(article.publishedAt ?? article.fetchedAt)}`} title={article.title}
    footer={<><Button tone="glass" icon={saved ? <BookmarkCheck size={16} /> : <Bookmark size={16} />} onClick={() => void feed.changeState(article.id, { saved: !saved })}>{saved ? 'Saved' : 'Save'}</Button><Button icon={<Globe2 size={16} />} onClick={() => { void recordBehaviorSignal(article.id, 'opened'); void openExternal(article.canonicalUrl); }}>Open source</Button></>}>
    {imageUrl && <div className="sheet-hero-media"><img src={imageUrl} alt="" decoding="async" referrerPolicy="no-referrer" /></div>}
    <div className="article-meta"><span className="source">{hostOf(article.canonicalUrl)}</span>{reader && <><span className="dot" /><span>{reader.minutes} min read</span></>}</div>
    {article.excerpt && <p className="selectable" dir="auto" style={{ color: 'var(--ink-2)', fontSize: 15.5, lineHeight: 1.6 }}>{article.excerpt}</p>}

    <div className="action-grid">
      <button type="button" className={`action-tile ${read ? 'is-on' : ''}`} onClick={() => { haptic.tap(); void feed.changeState(article.id, { state: read ? 'unread' : 'read' }); }}><Check size={20} />{read ? 'Read' : 'Mark read'}</button>
      <button type="button" className="action-tile" onClick={() => { haptic.tap(); setReaderOpen(true); }}><BookOpen size={20} />{reader ? `Read · ${reader.minutes} min` : 'Reader'}</button>
      <button type="button" className={`action-tile ${offline ? 'is-on' : ''}`} onClick={() => void toggleOffline()} disabled={busy === 'offline'}>{busy === 'offline' ? <Loader2 size={20} className="spin" /> : offline ? <CloudOff size={20} /> : <CloudDownload size={20} />}{busy === 'offline' ? 'Downloading…' : offline ? 'Remove offline' : 'Download'}{busy === 'offline' && dl && <small className="tile-progress">{dl}</small>}</button>
      <button type="button" className="action-tile" onClick={() => void summarize()} disabled={busy === 'ai'}><WandSparkles size={20} className={busy === 'ai' ? 'spin' : ''} />AI summary</button>
      <button type="button" className="action-tile" onClick={() => void share()}><Share2 size={20} />Share</button>
      <button type="button" className="action-tile" onClick={() => like('more_like_this')}><ThumbsUp size={20} />More like</button>
      <button type="button" className="action-tile" onClick={() => like('less_like_this')}><ThumbsDown size={20} />Less like</button>
      <button type="button" className={`action-tile ${editing || state?.note ? 'is-on' : ''}`} onClick={() => { haptic.tap(); setEditing(true); }}><NotebookPen size={20} />{state?.note ? 'Edit note' : 'Note'}</button>
      <button type="button" className={`action-tile ${sync === 'synced' ? 'is-on' : ''}`} onClick={() => void archive()} disabled={busy === 'notion' || sync === 'synced' || sync === 'pending'}><Archive size={20} />{sync === 'synced' ? 'In Notion' : sync === 'pending' ? 'Queued' : 'Notion'}</button>
    </div>
    {sync === 'failed' && <Button tone="glass" icon={<RotateCcw size={15} />} onClick={() => void archive()}>Retry Notion archive</Button>}

    {summary && <div className="ai-summary selectable" dir="auto"><span className="eyebrow" style={{ color: 'var(--violet)' }}><Sparkles size={12} /> AI-generated summary · Gemini</span><p style={{ marginTop: 8 }}>{summary}</p></div>}
    {editing ? <div className="stack"><TextArea label="Your note" dir="auto" value={note} autoFocus onChange={(event) => setNote(event.target.value)} placeholder="Capture a takeaway…" /><div className="btn-row"><Button size="sm" onClick={() => { setEditing(false); void feed.changeState(article.id, { note }); toast('Note saved.', { tone: 'ok' }); }}>Save note</Button><Button size="sm" tone="ghost" onClick={() => { setEditing(false); setNote(state?.note ?? ''); }}>Cancel</Button></div></div>
      : state?.note ? <div className="note-quote selectable" dir="auto">{state.note}</div> : null}

    {(topics.length > 0 || (article.tags?.length ?? 0) > 0 || article.matchedReasons.length > 0) && <div className="stack" style={{ gap: 8 }}>
      <span className="eyebrow">Why it’s here</span>
      <div className="row wrap" style={{ gap: 6 }}>
        {topics.map((topic) => <Chip key={topic.id} tone="signal" onClick={() => { emit('signal-topic-filter', topic.id); onClose(); }}>#{topic.label}</Chip>)}
        {(article.tags ?? []).map((tag) => <Chip key={tag} onClick={() => { emit('signal-tag-filter', tag); onClose(); }}>#{tag}</Chip>)}
        {article.matchedReasons.map((reason) => <Chip key={reason} tone="violet">{reason}</Chip>)}
      </div>
    </div>}
    {coveredBy.length > 0 && <p className="muted" style={{ fontSize: 13 }}>Also covered by: {coveredBy.join(', ')}</p>}

    <Button tone="danger" icon={<EyeOff size={16} />} onClick={() => { onClose(); void feed.changeState(article.id, { state: 'hidden' }).then(() => toast('Hidden from your feed.', { action: { label: 'Undo', run: () => void feed.undoHide() } })); }}>Hide this signal</Button>
  </Sheet>
  {readerOpen && createPortal(<ReaderScreen article={article} sourceName={sourceName} onOfflineChange={setOffline} onClose={() => { setReaderOpen(false); void db.articleContent.get(article.id).then((content) => { if (content) setReader({ text: content.text, minutes: content.readingMinutes, html: content.html, via: content.via }); }); }} onArchive={() => void archive()} />, document.body)}
  </>;
}
