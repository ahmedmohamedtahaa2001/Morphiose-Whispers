import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { AlarmClock, BellRing, Check, Flame, Gauge, ListOrdered, Pin, PinOff, Plus, RotateCcw, Sparkles, Volume2, VolumeX, Waves } from 'lucide-react';
import { completeReminder, dueReminders, snoozeReminder, type DueReminder } from '../../../src/features/reminders';
import { computeWeeklyRecap, type WeeklyRecap } from '../../../src/features/recap';
import { recordBehaviorSignal } from '../../../src/features/ranking/adaptive';
import { loadTasteProfile, resetTaste, setInterestPreference, topInterests, updateTasteSettings, type Interest, type TasteProfile } from '../../../src/features/ranking/taste';
import { normalizeTagKey } from '../../../src/features/tagging/keywords';
import { normalizeText } from '../../../src/core/topics';
import { createDigestSnapshot } from '../../../src/features/digest';
import { db } from '../../../src/infra/storage/db';
import { Button, Card, Chip, Empty, Ring, SectionHeader, Switch } from '../ui/kit';
import { Scene, TopBar } from '../ui/chrome';
import { CountUp, LitWords, SplitWords, reveal } from '../ui/motion';
import { emit, haptic, hostOf, toast, useLive } from '../ui/hooks';
import { nudgesEnabled, setNudgesEnabled } from '../platform/background';
import { openExternal } from '../platform/links';

const EVENTS = ['signal-taste-changed', 'signal-reminders-changed', 'signal-refresh-complete', 'signal-state-changed'];

export function PulseScreen({ active }: { active: boolean }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [recap] = useLive<WeeklyRecap>(() => computeWeeklyRecap(), EVENTS, [active]);
  const [library] = useLive(async () => {
    const [articles, states] = await Promise.all([db.articles.count(), db.articleStates.toArray()]);
    return { total: articles, read: states.filter((state) => state.state === 'read').length, saved: states.filter((state) => state.saved).length };
  }, EVENTS, [active]);
  const progress = library?.total ? Math.round((library.read / library.total) * 100) : 0;

  return <div ref={scroller} className={`screen ${active ? '' : 'is-hidden'}`} aria-hidden={!active}>
    <TopBar scroller={scroller} title="Your pulse" eyebrow="Insights" />
    <Scene scroller={scroller} tone="violet" small icon={<Waves size={42} strokeWidth={1.2} />}>
      <span className="eyebrow" style={{ color: 'var(--violet)' }}>Learned on-device</span>
      <h1 className="scene-title"><SplitWords text="Your reading," /> <span className="accent"><SplitWords text="in focus." delay={160} /></span></h1>
      <div className="scene-stats">
        {recap && recap.streak > 0 && <span className="stat-pill" style={{ color: 'var(--amber)' }}><Flame size={12} /><span><b style={{ color: 'var(--amber)' }}>{recap.streak}</b>-day streak</span></span>}
        <span className="stat-pill"><b>{progress}%</b> of library read</span>
      </div>
    </Scene>

    <div className="screen-pad stack">
      {recap ? <RecapCard recap={recap} scroller={scroller} /> : <div className="skeleton" style={{ height: 320 }} />}
      <ReadLater />
      <TasteCard />
      <Digest />
      {library && <Card className="reveal-clip" ref={reveal}>
        <div className="row"><Ring value={progress} label={`Reading progress ${progress}%`} size={64} stroke={5}>{progress}%</Ring><div className="grow"><span className="eyebrow"><Gauge size={12} /> Library</span><h3 style={{ marginTop: 4 }}>{library.total.toLocaleString()} signals stored on this phone</h3><p className="muted" style={{ fontSize: 13 }}>{library.read.toLocaleString()} read · {library.saved.toLocaleString()} saved. Nothing leaves the device unless you export or archive it.</p></div></div>
      </Card>}
    </div>
  </div>;
}

function delta(now: number, before: number) { if (!before) return ''; const diff = now - before; return diff === 0 ? '=' : diff > 0 ? `↑${diff}` : `↓${-diff}`; }

function RecapCard({ recap, scroller }: { recap: WeeklyRecap; scroller: React.RefObject<HTMLElement> }) {
  const peak = Math.max(1, ...recap.days.map((day) => day.total));
  return <Card className="reveal" ref={reveal} aria-label="Weekly recap">
    <div className="row" style={{ justifyContent: 'space-between' }}><span className="eyebrow">This week</span>{recap.streak > 0 && <span className="streak"><Flame size={13} />{recap.streak}-day streak</span>}</div>
    <div style={{ marginTop: 12 }}><LitWords text={recap.headline} scroller={scroller} /></div>
    <div className="recap-bars reveal" ref={reveal} role="img" aria-label={`Daily activity: ${recap.days.map((day) => `${day.weekday} ${day.total}`).join(', ')}`}>
      {recap.days.map((day, index) => <div key={day.date} className={`recap-bar ${index === recap.days.length - 1 ? 'is-today' : ''}`}><span style={{ height: `${Math.max(day.total ? 12 : 4, (day.total / peak) * 100)}%`, '--rd': `${index * 70}ms` } as CSSProperties} /><small>{day.weekday.slice(0, 2)}</small></div>)}
    </div>
    <dl className="stat-grid">
      <div className="stat-tile"><dt>Read</dt><dd><CountUp value={recap.totals.read} /><small>{delta(recap.totals.read, recap.previousTotals.read)}</small></dd></div>
      <div className="stat-tile"><dt>Opened</dt><dd><CountUp value={recap.totals.opened} /><small>{delta(recap.totals.opened, recap.previousTotals.opened)}</small></dd></div>
      <div className="stat-tile"><dt>Saved</dt><dd><CountUp value={recap.totals.saved} /><small>{delta(recap.totals.saved, recap.previousTotals.saved)}</small></dd></div>
    </dl>
    {recap.topInterests.length > 0 && <div className="row wrap" style={{ gap: 6, marginTop: 14 }}>{recap.topInterests.map((interest) => <Chip key={interest.label} tone="violet">{interest.label} <b style={{ fontFamily: 'var(--mono)', fontSize: 11 }}>{interest.count}</b></Chip>)}</div>}
    {recap.topSources.length > 0 && <p className="muted" style={{ fontSize: 13, marginTop: 10 }}>Top sources: {recap.topSources.map((source) => source.label).join(' · ')}</p>}
    {recap.pick && <button type="button" className="banner ok" style={{ marginTop: 12, width: '100%', textAlign: 'left' }} onClick={() => { void recordBehaviorSignal(recap.pick!.id, 'opened'); void openExternal(recap.pick!.canonicalUrl); }}><Sparkles size={14} /><span>Pick up where you left off: <strong>{recap.pick.title}</strong>{recap.backlog > 1 ? ` · +${recap.backlog - 1} more waiting` : ''}</span></button>}
  </Card>;
}

function ReadLater() {
  const [due, reload] = useLive<DueReminder[]>(() => dueReminders(Date.now(), 8), EVENTS);
  const [notify, setNotify] = useState(true);
  useEffect(() => { void nudgesEnabled().then(setNotify); }, []);
  async function toggle(enabled: boolean) {
    const result = await setNudgesEnabled(enabled);
    setNotify(result);
    if (enabled && !result) toast('Notifications are blocked for MORPHIOSE. Allow them in Android settings to get nudges.', { tone: 'error' });
    else toast(enabled ? 'Nudges on: at most one reminder a day, plus a Monday recap.' : 'Nudges off.');
  }
  const changed = () => { emit('signal-reminders-changed'); reload(); };
  return <Card className="reveal" ref={reveal} aria-label="Read later">
    <SectionHeader eyebrow="Read later" title={<span className="row" style={{ gap: 8 }}><AlarmClock size={18} />Waiting for you</span>} />
    {!due ? null : due.length === 0 ? <p className="muted" style={{ fontSize: 14 }}>Nothing waiting. Anything you save resurfaces here after 3 days if you haven’t read it.</p>
      : <ul className="list">{due.map(({ article, overdueDays }) => <li key={article.id} className="list-row">
        <button type="button" className="grow" style={{ textAlign: 'left' }} onClick={() => { void recordBehaviorSignal(article.id, 'opened'); void openExternal(article.canonicalUrl); }}><strong dir="auto">{article.title}</strong><small>{hostOf(article.canonicalUrl)} · {overdueDays <= 0 ? 'due today' : `waiting ${overdueDays}d`}</small></button>
        <Button size="sm" tone="glass" onClick={() => void snoozeReminder(article.id).then(() => { toast('Snoozed for 3 days.'); changed(); })}>3d</Button>
        <button type="button" className="mini-action is-on" aria-label={`Done: ${article.title}`} onClick={() => { haptic.success(); void completeReminder(article.id).then(() => recordBehaviorSignal(article.id, 'read')).then(changed); }}><Check size={18} /></button>
      </li>)}</ul>}
    <Switch checked={notify} onChange={(value) => void toggle(value)} label={<span className="row" style={{ gap: 8 }}><BellRing size={15} />Nudges</span>} hint="One read-later reminder a day at most, and your weekly recap on Monday morning." />
  </Card>;
}

function dedupe(interests: Interest[]) { const seen = new Set<string>(); return interests.filter((interest) => { const key = interest.label.toLocaleLowerCase(); if (seen.has(key)) return false; seen.add(key); return true; }); }

function TasteCard() {
  const [profile, setProfile] = useState<TasteProfile>();
  const [draft, setDraft] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () => void loadTasteProfile().then(setProfile).catch(() => undefined);
    const onChange = () => { clearTimeout(timer); timer = setTimeout(load, 250); };
    load();
    window.addEventListener('signal-taste-changed', onChange);
    return () => { clearTimeout(timer); window.removeEventListener('signal-taste-changed', onChange); };
  }, []);
  if (!profile) return null;
  const { liked, disliked } = topInterests(profile, 8);
  const strongest = Math.max(0.01, ...liked.map((interest) => Math.min(1, interest.strength)));
  const keysFor = (interest: Interest) => [...profile.interests.values()].filter((item) => item.label.toLocaleLowerCase() === interest.label.toLocaleLowerCase()).map((item) => item.key);
  const prefer = async (interest: Interest, preference: 'pin' | 'mute' | 'neutral') => { haptic.tap(); for (const key of keysFor(interest)) await setInterestPreference(key, preference); };
  async function add(event: FormEvent) {
    event.preventDefault();
    const label = draft.trim().slice(0, 60);
    if (!label) return;
    const tokens = normalizeText(label).split(' ').filter(Boolean);
    await setInterestPreference(`tag:${normalizeTagKey(label)}`, 'pin');
    if (tokens.length === 1 && tokens[0]!.length >= 3) await setInterestPreference(`keyword:${tokens[0]}`, 'pin');
    setDraft(''); haptic.success(); toast(`Pinned “${label}”. For You will boost it.`, { tone: 'ok' });
  }
  const row = (interest: Interest) => <li key={interest.key} className="list-row">
    <div className="grow"><strong>{interest.label} <small style={{ display: 'inline', fontFamily: 'var(--mono)', fontSize: 10, textTransform: 'uppercase', letterSpacing: '.08em' }}>{interest.pinned ? 'pinned' : interest.muted ? 'muted' : interest.kind}</small></strong>
      {interest.strength > 0 && <div className="taste-bar reveal" ref={reveal}><span style={{ '--w': (Math.min(1, interest.strength) / strongest).toFixed(3) } as CSSProperties} /></div>}</div>
    {interest.strength > 0 && <button type="button" className={`mini-action ${interest.pinned ? 'is-on' : ''}`} aria-label={interest.pinned ? `Unpin ${interest.label}` : `Pin ${interest.label}`} onClick={() => void prefer(interest, interest.pinned ? 'neutral' : 'pin')}>{interest.pinned ? <PinOff size={17} /> : <Pin size={17} />}</button>}
    <button type="button" className={`mini-action ${interest.muted ? 'is-on' : ''}`} aria-label={interest.muted ? `Unmute ${interest.label}` : `Mute ${interest.label}`} onClick={() => void prefer(interest, interest.muted ? 'neutral' : 'mute')}>{interest.muted ? <Volume2 size={17} /> : <VolumeX size={17} />}</button>
  </li>;
  return <Card className="reveal" ref={reveal} aria-label="Your taste">
    <SectionHeader eyebrow="Your taste · learning" title="What For You learned" />
    <Switch checked={profile.enabled} onChange={(enabled) => void updateTasteSettings({ enabled })} label="Personalize For You" hint={profile.interactions === 0 ? 'Open, read, save or hide articles — the model learns locally.' : `Learned from ${profile.interactions} interaction${profile.interactions === 1 ? '' : 's'} · older behavior fades over 3 weeks.`} />
    {liked.length > 0 && <ul className="list">{dedupe(liked).map(row)}</ul>}
    {disliked.length > 0 && <><span className="eyebrow" style={{ color: 'var(--rose)', marginTop: 10, display: 'block' }}>Less of</span><ul className="list">{dedupe(disliked).map(row)}</ul></>}
    {!liked.length && !disliked.length && <Empty icon={<Sparkles size={22} />} title="Nothing learned yet" body="Interact with a few signals, or pin an interest below." />}
    <form className="row" style={{ marginTop: 12 }} onSubmit={(event) => void add(event)}><input className="input grow" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Add an interest, e.g. Shopify" aria-label="Add an interest" maxLength={60} /><button type="submit" className="icon-btn" aria-label="Pin interest" style={{ color: 'var(--signal)' }}><Plus size={19} /></button></form>
    {(profile.interactions > 0 || profile.interests.size > 0) && (confirmReset
      ? <div className="row" style={{ marginTop: 12 }}><span className="grow muted" style={{ fontSize: 13 }}>Forget everything learned?</span><Button size="sm" tone="danger" onClick={() => { void resetTaste(); setConfirmReset(false); toast('Learning reset.'); }}>Reset</Button><Button size="sm" tone="ghost" onClick={() => setConfirmReset(false)}>Cancel</Button></div>
      : <Button size="sm" tone="ghost" icon={<RotateCcw size={14} />} onClick={() => setConfirmReset(true)} style={{ marginTop: 8 }}>Reset learning</Button>)}
  </Card>;
}

function Digest() {
  const [data] = useLive(async () => {
    const snapshot = await createDigestSnapshot(new Date().toISOString().slice(0, 10), 8);
    const articles = await db.articles.bulkGet(snapshot.articleIds);
    return { articles: articles.filter((article): article is NonNullable<typeof article> => Boolean(article)), history: await db.digests.count() };
  }, ['signal-refresh-complete']);
  if (!data?.articles.length) return null;
  return <Card className="reveal" ref={reveal} aria-label="Today’s digest">
    <SectionHeader eyebrow={`Today · ${data.history} local snapshot${data.history === 1 ? '' : 's'}`} title={<span className="row" style={{ gap: 8 }}><ListOrdered size={18} />Daily digest</span>} />
    <ol className="digest-list">{data.articles.map((article) => <li key={article.id}><button type="button" style={{ textAlign: 'left' }} dir="auto" onClick={() => { void recordBehaviorSignal(article.id, 'opened'); void openExternal(article.canonicalUrl); }}>{article.title}</button></li>)}</ol>
  </Card>;
}
