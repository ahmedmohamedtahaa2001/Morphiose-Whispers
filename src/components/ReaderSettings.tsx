import { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { Button } from './ui';
import { DEFAULT_READER_SETTINGS, FREEDIUM_BASES, getReaderSettings, saveReaderSettings, type ReaderSettings } from '../features/reader/extract';

/** Reader preferences: Medium through Freedium (github.com/Freedium-cfd), with an editable mirror. */
export function ReaderSettingsPanel() {
  const [settings, setSettings] = useState<ReaderSettings>(DEFAULT_READER_SETTINGS);
  const [status, setStatus] = useState('');
  useEffect(() => { void getReaderSettings().then(setSettings); }, []);
  async function update(patch: Partial<ReaderSettings>) {
    const next = await saveReaderSettings(patch);
    setSettings(next);
    if (next.freediumEnabled && typeof globalThis.chrome?.permissions?.request === 'function') {
      const origins = [...new Set([next.freediumBase, ...FREEDIUM_BASES])].map((base) => `${base}/*`);
      setStatus(await chrome.permissions.request({ origins }) ? 'Saved. Medium articles open in full through Freedium.' : 'Saved, but Freedium access was not granted — the reader will ask again when needed.');
    } else setStatus('Saved.');
  }
  return <section className="backup-panel reader-settings-panel">
    <h2><BookOpen size={17} /> Reader</h2>
    <p>Reader mode opens articles in a clean pop-up window. Medium stories (medium.com, its subdomains and custom-domain publications) can be read in full through <a href="https://github.com/Freedium-cfd" target="_blank" rel="noreferrer">Freedium</a>; when it can’t, the reader falls back to the original page.</p>
    <label className="credential-opt-in"><input type="checkbox" checked={settings.freediumEnabled} onChange={(event) => void update({ freediumEnabled: event.target.checked })} /> Read Medium articles through Freedium</label>
    <div className="notion-form"><label>Freedium address<input value={settings.freediumBase} onChange={(event) => setSettings({ ...settings, freediumBase: event.target.value })} placeholder={FREEDIUM_BASES[0]} /></label></div>
    <div className="backup-actions"><Button variant="quiet" onClick={() => void update({ freediumBase: settings.freediumBase || FREEDIUM_BASES[0] })}>Save address</Button><Button variant="quiet" onClick={() => void update({ freediumBase: FREEDIUM_BASES[0] })}>Reset</Button></div>
    {status && <span className="action-status" role="status">{status}</span>}
  </section>;
}
