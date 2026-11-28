import { useEffect, useState } from 'react';
import { Check, ClipboardPaste, Link2 } from 'lucide-react';
import { Clipboard } from '@capacitor/clipboard';
import { capturePage } from '../../../src/features/capture';
import { Button, Field, Sheet, TextArea } from '../ui/kit';
import { emit, haptic, toast } from '../ui/hooks';
import { parseShare } from '../platform/native';

export type CaptureDraft = { url?: string; title?: string; highlight?: string; via?: 'popup' | 'context-link' | 'context-selection' };

/** Save-anything sheet: from the capture button, or prefilled from Android's share menu. */
export function CaptureSheet({ open, draft, onClose }: { open: boolean; draft?: CaptureDraft; onClose: () => void }) {
  const [url, setUrl] = useState(''); const [title, setTitle] = useState(''); const [note, setNote] = useState(''); const [highlight, setHighlight] = useState('');
  const [done, setDone] = useState<{ existed: boolean }>(); const [busy, setBusy] = useState(false);
  useEffect(() => { if (!open) return; setUrl(draft?.url ?? ''); setTitle(draft?.title ?? ''); setHighlight(draft?.highlight ?? ''); setNote(''); setDone(undefined); }, [open, draft]);

  async function paste() {
    try {
      const { value } = await Clipboard.read();
      const parsed = parseShare({ text: value ?? '', subject: '' });
      if (!parsed.url) { toast('No link found on the clipboard.'); return; }
      setUrl(parsed.url); if (parsed.title && !title) setTitle(parsed.title);
      haptic.tap();
    } catch { toast('Clipboard is not available.', { tone: 'error' }); }
  }
  async function save() {
    setBusy(true);
    try {
      const result = await capturePage({ url: url.trim(), title, note, highlight: highlight || undefined, via: highlight ? 'context-selection' : draft?.via ?? 'popup' });
      if (!result.ok) { toast(result.message, { tone: 'error' }); return; }
      haptic.success(); setDone({ existed: result.existed });
      emit('signal-library-changed'); emit('signal-state-changed');
      setTimeout(onClose, 1300);
    } finally { setBusy(false); }
  }

  return <Sheet open={open} onClose={onClose} eyebrow="Capture" title="Save to your matrix" footer={done ? undefined : <Button size="lg" disabled={!url.trim() || busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save for later'}</Button>}>
    {done ? <div className="capture-success" role="status"><span className="burst"><Check size={40} strokeWidth={2.5} /></span><h3>{done.existed ? 'Already in your matrix — marked saved.' : 'Saved locally.'}</h3><p className="muted">It resurfaces in Read later in 3 days if you don’t get to it.</p></div> : <>
      <div className="row"><div className="grow"><Field label="Link" type="url" inputMode="url" autoCapitalize="off" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://…" /></div><Button tone="glass" size="sm" icon={<ClipboardPaste size={15} />} onClick={() => void paste()} style={{ alignSelf: 'flex-end', minHeight: 48 }} aria-label="Paste link from clipboard" /></div>
      <Field label="Title" dir="auto" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Optional — we’ll use the site name" />
      {highlight && <div className="note-quote selectable" dir="auto">“{highlight}”</div>}
      <TextArea label="Quick note" dir="auto" value={note} onChange={(event) => setNote(event.target.value)} placeholder="Optional takeaway…" />
      <p className="muted" style={{ fontSize: 12.5, display: 'flex', gap: 8 }}><Link2 size={14} style={{ flex: 'none', marginTop: 2 }} />Tip: in Chrome or any app, tap Share → MORPHIOSE to save without opening the app first. Selected text comes along as a highlight.</p>
    </>}
  </Sheet>;
}
