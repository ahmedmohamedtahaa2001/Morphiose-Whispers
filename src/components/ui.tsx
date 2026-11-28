import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react';
import { Radio } from 'lucide-react';

export function Button({ children, variant = 'primary', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'quiet' }) {
  return <button className={`button button-${variant}`} {...props}>{children}</button>;
}
export function Card({ children, className = '', ...props }: HTMLAttributes<HTMLElement>) { return <section className={`card ${className}`} {...props}>{children}</section>; }
export function Chip({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'green' | 'violet' }) { return <span className={`chip chip-${tone}`}>{children}</span>; }
export function EmptyState({ title, body }: { title: string; body: string }) { return <div className="empty-state"><span className="empty-orbit" aria-hidden="true"><Radio size={26} strokeWidth={1.3} /></span><span className="eyebrow">MAKE ROOM FOR WHAT MATTERS</span><h2>{title}</h2><p>{body}</p></div>; }
export function ErrorState({ title = 'Something went wrong', body }: { title?: string; body: string }) { return <div className="empty-state error-state" role="alert"><span className="eyebrow">MATRIX FAULT</span><h2>{title}</h2><p>{body}</p></div>; }
export function Tooltip({ label, children }: { label: string; children: ReactNode }) { return <span className="tooltip-wrap"><span className="tooltip-trigger" aria-describedby={`tooltip-${label.replace(/\s+/g, '-')}`}>{children}</span><span className="tooltip" id={`tooltip-${label.replace(/\s+/g, '-')}`} role="tooltip">{label}</span></span>; }
export function StatusDot({ label, online = true }: { label: string; online?: boolean }) { return <span className="status"><span className={`status-dot ${online ? 'status-online' : 'status-offline'}`} aria-hidden="true" />{label}</span>; }
