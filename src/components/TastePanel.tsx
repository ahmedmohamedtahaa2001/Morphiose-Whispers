import { useEffect, useState, type FormEvent } from 'react';
import { Pin, PinOff, Plus, RotateCcw, VolumeX, Volume2 } from 'lucide-react';
import { loadTasteProfile, resetTaste, setInterestPreference, topInterests, updateTasteSettings, type Interest, type TasteProfile } from '../features/ranking/taste';
import { normalizeTagKey } from '../features/tagging/keywords';
import { normalizeText } from '../core/topics';

const KIND_LABEL: Record<Interest['kind'], string> = { topic: 'topic', tag: 'tag', source: 'source', keyword: 'word' };

function dedupeByLabel(interests: Interest[]): Interest[] {
  const seen = new Set<string>();
  return interests.filter((interest) => { const key = interest.label.toLocaleLowerCase(); if (seen.has(key)) return false; seen.add(key); return true; });
}

/** "Your taste" — what the local interest model learned, with direct controls. */
export function TastePanel() {
  const [profile, setProfile] = useState<TasteProfile | undefined>();
  const [draft, setDraft] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () => { void loadTasteProfile().then(setProfile).catch(() => undefined); };
    const onChange = () => { clearTimeout(timer); timer = setTimeout(load, 250); };
    load();
    window.addEventListener('signal-taste-changed', onChange);
    return () => { clearTimeout(timer); window.removeEventListener('signal-taste-changed', onChange); };
  }, []);
  if (!profile) return null;
  const { liked, disliked } = topInterests(profile, 8);
  const strongest = Math.max(0.01, ...liked.map((interest) => Math.min(1, interest.strength)));

  async function addInterest(event: FormEvent) {
    event.preventDefault();
    const label = draft.trim().slice(0, 60);
    if (!label) return;
    const tagKey = normalizeTagKey(label);
    const tokens = normalizeText(label).split(' ').filter(Boolean);
    await setInterestPreference(`tag:${tagKey}`, 'pin');
    if (tokens.length === 1 && tokens[0]!.length >= 3) await setInterestPreference(`keyword:${tokens[0]}`, 'pin');
    setDraft('');
  }
  const pinKeysFor = (interest: Interest) => [...profile.interests.values()].filter((item) => item.label.toLocaleLowerCase() === interest.label.toLocaleLowerCase()).map((item) => item.key);
  async function setPreference(interest: Interest, preference: 'pin' | 'mute' | 'neutral') { for (const key of pinKeysFor(interest)) await setInterestPreference(key, preference); }

  const row = (interest: Interest) => (
    <li key={interest.key} className={`taste-row ${interest.strength < 0 ? 'taste-row-negative' : ''}`}>
      <div className="taste-row-main">
        <span className="taste-label">{interest.label}<small>{interest.pinned ? 'pinned' : interest.muted ? 'muted' : KIND_LABEL[interest.kind]}</small></span>
        {interest.strength > 0 && <span className="taste-bar" aria-hidden="true"><span style={{ width: `${Math.round((Math.min(1, interest.strength) / strongest) * 100)}%` }} /></span>}
      </div>
      <div className="taste-actions">
        {interest.strength > 0 && <button type="button" aria-label={interest.pinned ? `Unpin ${interest.label}` : `Pin ${interest.label}`} title={interest.pinned ? 'Unpin' : 'Always boost'} onClick={() => void setPreference(interest, interest.pinned ? 'neutral' : 'pin')}>{interest.pinned ? <PinOff size={12} /> : <Pin size={12} />}</button>}
        <button type="button" aria-label={interest.muted ? `Unmute ${interest.label}` : `Mute ${interest.label}`} title={interest.muted ? 'Unmute' : 'Show me less'} onClick={() => void setPreference(interest, interest.muted ? 'neutral' : 'mute')}>{interest.muted ? <Volume2 size={12} /> : <VolumeX size={12} />}</button>
      </div>
    </li>
  );

  return (
    <section className="taste-panel" aria-label="Your taste">
      <header>
        <span className="taste-title">YOUR TASTE · LEARNING</span>
        <label className="taste-toggle"><input type="checkbox" checked={profile.enabled} onChange={(event) => void updateTasteSettings({ enabled: event.target.checked })} /> Personalize</label>
      </header>
      <p className="taste-meta">{profile.interactions === 0 ? 'Open, read, save or hide articles — For You learns from it, locally.' : `Learned from ${profile.interactions} interaction${profile.interactions === 1 ? '' : 's'} · older behavior fades`}</p>
      {liked.length > 0 && <ul className="taste-list">{dedupeByLabel(liked).map(row)}</ul>}
      {disliked.length > 0 && <><span className="taste-subhead">Less of</span><ul className="taste-list">{dedupeByLabel(disliked).map(row)}</ul></>}
      <form className="taste-add" onSubmit={(event) => void addInterest(event)}>
        <input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Add an interest, e.g. Shopify" aria-label="Add an interest" maxLength={60} />
        <button type="submit" aria-label="Pin interest"><Plus size={13} /></button>
      </form>
      {profile.interactions > 0 || profile.interests.size > 0 ? (
        confirmReset
          ? <div className="taste-reset-confirm"><span>Forget everything learned?</span><button type="button" onClick={() => { void resetTaste(); setConfirmReset(false); }}>Reset</button><button type="button" onClick={() => setConfirmReset(false)}>Cancel</button></div>
          : <button type="button" className="taste-reset" onClick={() => setConfirmReset(true)}><RotateCcw size={11} /> Reset learning</button>
      ) : null}
    </section>
  );
}
