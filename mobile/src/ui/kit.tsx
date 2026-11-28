import { forwardRef, useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { haptic, pushBackHandler } from './hooks';

type Tone = 'primary' | 'glass' | 'ghost' | 'danger';

export function Button({ tone = 'primary', size = 'md', block, icon, children, className = '', onClick, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone; size?: 'sm' | 'md' | 'lg'; block?: boolean; icon?: ReactNode }) {
  return <button type="button" className={`btn btn-${tone} btn-${size} ${block ? 'btn-block' : ''} ${className}`} onClick={(event) => { haptic.tap(); onClick?.(event); }} {...props}>{icon}{children !== undefined && <span>{children}</span>}</button>;
}

export function IconButton({ label, children, className = '', badge, onClick, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; badge?: string | number }) {
  return <button type="button" aria-label={label} title={label} className={`icon-btn ${className}`} onClick={(event) => { haptic.tap(); onClick?.(event); }} {...props}>{children}{badge ? <span className="icon-badge" aria-hidden="true">{badge}</span> : null}</button>;
}

export function Chip({ active, tone = 'neutral', children, onClick, className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean; tone?: 'neutral' | 'signal' | 'violet' | 'amber' }) {
  if (!onClick) return <span className={`chip chip-${tone} ${className}`}>{children}</span>;
  return <button type="button" className={`chip chip-${tone} chip-button ${active ? 'is-active' : ''} ${className}`} aria-pressed={active} onClick={(event) => { haptic.tap(); onClick(event); }} {...props}>{children}</button>;
}

export function Eyebrow({ children, className = '' }: { children: ReactNode; className?: string }) { return <span className={`eyebrow ${className}`}>{children}</span>; }

export const Card = forwardRef<HTMLElement, React.HTMLAttributes<HTMLElement>>(function Card({ children, className = '', ...props }, ref) { return <section ref={ref} className={`glass-card ${className}`} {...props}>{children}</section>; });

/** Segmented control with a sliding glass indicator (transform-only animation). */
export function Segmented<T extends string>({ options, value, onChange, label, className = '' }: { options: Array<{ id: T; label: ReactNode; count?: number }>; value: T; onChange: (value: T) => void; label: string; className?: string }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [indicator, setIndicator] = useState<CSSProperties>({ opacity: 0 });
  useLayoutEffect(() => {
    const active = wrap.current?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (!active || !wrap.current) return;
    const measure = () => setIndicator({ opacity: active.offsetWidth ? 1 : 0, width: active.offsetWidth, transform: `translateX(${active.offsetLeft}px)` });
    measure();
    active.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    // Re-measure when the webfont swaps in, counts change, or a hidden screen becomes visible.
    const observer = new ResizeObserver(measure);
    observer.observe(active);
    return () => observer.disconnect();
  }, [value, options.length]);
  return <div ref={wrap} className={`segmented ${className}`} role="radiogroup" aria-label={label}>
    <span className="segmented-indicator" style={indicator} aria-hidden="true" />
    {options.map((option) => <button type="button" role="radio" aria-checked={value === option.id} key={option.id} className={value === option.id ? 'is-active' : ''} onClick={() => { haptic.tap(); onChange(option.id); }}>{option.label}{option.count !== undefined && <small>{option.count}</small>}</button>)}
  </div>;
}

export function Switch({ checked, onChange, label, hint }: { checked: boolean; onChange: (checked: boolean) => void; label: ReactNode; hint?: ReactNode }) {
  const id = useId();
  return <label className="switch-row" htmlFor={id}>
    <span className="switch-copy"><strong>{label}</strong>{hint && <small>{hint}</small>}</span>
    <input id={id} type="checkbox" role="switch" className="switch" checked={checked} onChange={(event) => { haptic.tap(); onChange(event.target.checked); }} />
  </label>;
}

export function Field({ label, hint, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  const id = useId();
  return <label className="field" htmlFor={id}><span>{label}{hint && <em>{hint}</em>}</span><input id={id} {...props} /></label>;
}
export function TextArea({ label, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string }) {
  const id = useId();
  return <label className="field" htmlFor={id}><span>{label}</span><textarea id={id} {...props} /></label>;
}
export function Select({ label, children, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  const id = useId();
  return <label className="field field-select" htmlFor={id}><span>{label}</span><select id={id} {...props}>{children}</select></label>;
}

/** Circular score meter (SVG stroke) used for match %, winning score and reading progress. */
export function Ring({ value, max = 100, size = 52, stroke = 4, label, tone = 'signal', children }: { value: number; max?: number; size?: number; stroke?: number; label: string; tone?: 'signal' | 'violet' | 'amber' | 'rose'; children?: ReactNode }) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const fraction = Math.max(0, Math.min(1, max ? value / max : 0));
  return <span className={`ring ring-${tone}`} style={{ width: size, height: size }} role="img" aria-label={label}>
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={radius} strokeWidth={stroke} className="ring-track" />
      <circle cx={size / 2} cy={size / 2} r={radius} strokeWidth={stroke} className="ring-value" strokeDasharray={circumference} strokeDashoffset={circumference * (1 - fraction)} />
    </svg>
    <span className="ring-label" aria-hidden="true">{children ?? Math.round(value)}</span>
  </span>;
}

export function Empty({ icon, title, body, children }: { icon?: ReactNode; title: string; body: string; children?: ReactNode }) {
  return <div className="empty">
    <span className="empty-orb" aria-hidden="true"><span className="empty-orb-ring" />{icon}</span>
    <h3>{title}</h3><p>{body}</p>
    {children && <div className="empty-actions">{children}</div>}
  </div>;
}

export function SectionHeader({ eyebrow, title, action }: { eyebrow?: string; title: ReactNode; action?: ReactNode }) {
  return <header className="section-header"><div>{eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}<h2>{title}</h2></div>{action}</header>;
}

export function Status({ text, tone = 'info' }: { text?: string; tone?: 'info' | 'error' | 'ok' }) {
  if (!text) return null;
  return <p className={`inline-status is-${tone}`} role="status">{text}</p>;
}

/**
 * Bottom sheet. Drag the grip/header down to dismiss; Android back closes it.
 * Enters with a clip-path + translate reveal (one-shot, kept under reduced motion).
 */
export function Sheet({ open, onClose, title, eyebrow, children, footer, tall }: { open: boolean; onClose: () => void; title: ReactNode; eyebrow?: string; children: ReactNode; footer?: ReactNode; tall?: boolean }) {
  const panel = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);
  const drag = useRef<{ startY: number; dy: number } | null>(null);
  const titleId = useId();

  useEffect(() => {
    if (open) { setMounted(true); setClosing(false); return; }
    if (!mounted) return;
    setClosing(true);
    const timer = setTimeout(() => { setMounted(false); setClosing(false); }, 260);
    return () => clearTimeout(timer);
  }, [open, mounted]);
  useEffect(() => { if (!open) return; return pushBackHandler(onClose); }, [open, onClose]);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const timer = setTimeout(() => panel.current?.focus({ preventScroll: true }), 30);
    return () => { clearTimeout(timer); previous?.focus?.({ preventScroll: true }); };
  }, [open]);

  if (!mounted) return null;
  const onPointerDown = (event: React.PointerEvent) => { drag.current = { startY: event.clientY, dy: 0 }; (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId); };
  const onPointerMove = (event: React.PointerEvent) => {
    if (!drag.current || !panel.current) return;
    drag.current.dy = Math.max(0, event.clientY - drag.current.startY);
    panel.current.style.transform = `translateY(${drag.current.dy}px)`;
  };
  const onPointerUp = () => {
    if (!drag.current || !panel.current) return;
    const { dy } = drag.current; drag.current = null;
    panel.current.style.transform = '';
    if (dy > 110) { haptic.tap(); onClose(); }
  };

  return createPortal(<div className={`sheet-layer ${closing ? 'is-closing' : ''}`}>
    <div className="sheet-backdrop" onClick={onClose} aria-hidden="true" />
    <div ref={panel} className={`sheet ${tall ? 'sheet-tall' : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} onKeyDown={(event) => { if (event.key === 'Escape') onClose(); }}>
      <div className="sheet-head" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
        <span className="sheet-grip" aria-hidden="true" />
        <div className="sheet-title">{eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}<h2 id={titleId} dir="auto">{title}</h2></div>
        <IconButton label="Close" className="sheet-close" onClick={onClose} onPointerDown={(event) => event.stopPropagation()}><X size={18} /></IconButton>
      </div>
      <div className="sheet-body">{children}</div>
      {footer && <div className="sheet-footer">{footer}</div>}
    </div>
  </div>, document.body);
}
