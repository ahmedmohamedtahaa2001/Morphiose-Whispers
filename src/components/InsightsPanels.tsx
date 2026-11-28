import { useEffect, useState } from 'react';
import { AlarmClock, Check, ExternalLink, Flame } from 'lucide-react';
import { completeReminder, dueReminders, snoozeReminder, type DueReminder } from '../features/reminders';
import { computeWeeklyRecap, type WeeklyRecap } from '../features/recap';
import { recordBehaviorSignal } from '../features/ranking/adaptive';

const CHANGE_EVENTS = ['signal-taste-changed', 'signal-reminders-changed', 'signal-refresh-complete'];

function useLive<T>(load: () => Promise<T>): T | undefined {
  const [value, setValue] = useState<T>();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = () => { void load().then(setValue).catch(() => undefined); };
    const onChange = () => { clearTimeout(timer); timer = setTimeout(run, 300); };
    run();
    CHANGE_EVENTS.forEach((name) => window.addEventListener(name, onChange));
    return () => { clearTimeout(timer); CHANGE_EVENTS.forEach((name) => window.removeEventListener(name, onChange)); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return value;
}

const changed = () => window.dispatchEvent(new CustomEvent('signal-reminders-changed'));
const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };

export function ReadLaterPanel() {
  const due = useLive<DueReminder[]>(() => dueReminders(Date.now(), 5));
  const [notify, setNotify] = useState(true);
  useEffect(() => { if (typeof globalThis.chrome?.storage?.local?.get === 'function') void chrome.storage.local.get('nudgesEnabled').then((value) => setNotify(value.nudgesEnabled !== false)); }, []);
  if (!due) return null;
  const toggleNotify = (enabled: boolean) => { setNotify(enabled); if (typeof globalThis.chrome?.storage?.local?.set === 'function') void chrome.storage.local.set({ nudgesEnabled: enabled }); };
  return (
    <section className="insight-card later-panel" aria-label="Read later">
      <header><span className="insight-title"><AlarmClock size={12} /> READ LATER</span><label className="taste-toggle" title="Daily reminder and Monday recap notifications"><input type="checkbox" checked={notify} onChange={(event) => toggleNotify(event.target.checked)} /> Nudges</label></header>
      {due.length === 0
        ? <p className="taste-meta">Nothing waiting. Articles you save come back here after 3 days if you haven’t read them.</p>
        : <ul className="later-list">{due.map(({ article, overdueDays }) => (
          <li key={article.id}>
            <a href={article.canonicalUrl} target="_blank" rel="noreferrer" onClick={() => void recordBehaviorSignal(article.id, 'opened')}>{article.title}<ExternalLink size={10} aria-hidden="true" /></a>
            <span className="later-meta">{host(article.canonicalUrl)} · {overdueDays <= 0 ? 'due today' : `waiting ${overdueDays}d`}</span>
            <div className="later-actions">
              <button type="button" onClick={() => void snoozeReminder(article.id).then(changed)}>Snooze 3d</button>
              <button type="button" onClick={() => void completeReminder(article.id).then(() => recordBehaviorSignal(article.id, 'read')).then(changed)}><Check size={11} /> Done</button>
            </div>
          </li>))}</ul>}
    </section>
  );
}

function delta(now: number, before: number): string { if (before === 0) return ''; const diff = now - before; return diff === 0 ? '=' : diff > 0 ? `↑${diff}` : `↓${-diff}`; }

export function RecapPanel() {
  const recap = useLive<WeeklyRecap>(() => computeWeeklyRecap());
  if (!recap) return null;
  const peak = Math.max(1, ...recap.days.map((day) => day.total));
  return (
    <section className="insight-card recap-panel" aria-label="Weekly recap">
      <header><span className="insight-title">THIS WEEK</span>{recap.streak > 0 && <span className="recap-streak" title="Consecutive days with reading activity"><Flame size={12} /> {recap.streak}-day streak</span>}</header>
      <p className="recap-headline">{recap.headline}</p>
      <div className="recap-chart" role="img" aria-label={`Daily activity: ${recap.days.map((day) => `${day.date} ${day.total}`).join(', ')}`}>
        {recap.days.map((day, index) => (
          <div key={day.date} className={`recap-bar ${index === recap.days.length - 1 ? 'is-today' : ''}`} title={`${day.date}: ${day.total} interaction${day.total === 1 ? '' : 's'}`}>
            <span style={{ height: `${Math.max(day.total ? 12 : 4, (day.total / peak) * 100)}%` }} /><small>{day.weekday}</small>
          </div>
        ))}
      </div>
      <dl className="recap-stats">
        <div><dt>Read</dt><dd>{recap.totals.read}<small>{delta(recap.totals.read, recap.previousTotals.read)}</small></dd></div>
        <div><dt>Opened</dt><dd>{recap.totals.opened}<small>{delta(recap.totals.opened, recap.previousTotals.opened)}</small></dd></div>
        <div><dt>Saved</dt><dd>{recap.totals.saved}<small>{delta(recap.totals.saved, recap.previousTotals.saved)}</small></dd></div>
      </dl>
      {recap.topInterests.length > 0 && <div className="recap-chips">{recap.topInterests.map((interest) => <span key={interest.label}>{interest.label}<small>{interest.count}</small></span>)}</div>}
      {recap.topSources.length > 0 && <p className="taste-meta">Top sources: {recap.topSources.map((source) => source.label).join(' · ')}</p>}
      {recap.pick && <p className="recap-pick">Pick up where you left off: <a href={recap.pick.canonicalUrl} target="_blank" rel="noreferrer" onClick={() => void recordBehaviorSignal(recap.pick!.id, 'opened')}>{recap.pick.title}</a>{recap.backlog > 1 && <> · +{recap.backlog - 1} more waiting</>}</p>}
    </section>
  );
}
