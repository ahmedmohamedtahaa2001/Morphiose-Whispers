import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';

/**
 * Motion system (epic-design skill, adapted for a phone):
 *  - Only transform / opacity / filter / clip-path are animated.
 *  - Depth layers are driven by one rAF-throttled CSS variable per scene (--sy).
 *  - Reduced motion disables parallax, loops and particles; one-shot reveals stay
 *    but resolve instantly.
 *  - Low-power devices (≤4 cores) get "lite": no float loops / particles / parallax.
 *  - will-change is added only while something animates.
 */

export const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export const isLowPower = () => (navigator.hardwareConcurrency ?? 8) <= 4;

export function applyPerformanceMode(): void {
  const root = document.documentElement;
  const update = () => {
    const reduced = prefersReducedMotion();
    root.classList.toggle('motion-reduced', reduced);
    root.classList.toggle('perf-lite', reduced || isLowPower());
  };
  update();
  window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', update);
  // While any list scrolls, pause the decorative background loops: otherwise every frame repaints
  // the blurred glows and everything composited above them. One capture listener covers every scroller.
  let idle: ReturnType<typeof setTimeout> | undefined;
  window.addEventListener('scroll', () => {
    if (!idle) root.classList.add('is-scrolling');
    clearTimeout(idle);
    idle = setTimeout(() => { idle = undefined; root.classList.remove('is-scrolling'); }, 180);
  }, { capture: true, passive: true });
}

/* ── One shared IntersectionObserver for every reveal on screen ── */

let observer: IntersectionObserver | undefined;
function revealObserver(): IntersectionObserver {
  observer ??= new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const element = entry.target as HTMLElement;
      element.classList.add('is-in');
      observer?.unobserve(element);
      // Drop the compositor hint once the entrance has played.
      element.addEventListener('transitionend', () => { element.style.willChange = 'auto'; }, { once: true });
    }
  }, { rootMargin: '0px 0px -6% 0px', threshold: 0.08 });
  return observer;
}

/** `ref={reveal}` on any element with a `.reveal` / `.reveal-*` class plays its entrance once in view. */
export function reveal(element: HTMLElement | null): void {
  if (!element || element.classList.contains('is-in')) return;
  if (prefersReducedMotion()) { element.classList.add('is-in'); return; }
  element.style.willChange = 'transform, opacity';
  revealObserver().observe(element);
}

/* ── Scroll-driven depth: writes the scroll offset of `scroller` into --sy on `scene` ── */

export function useSceneScroll(scroller: RefObject<HTMLElement>, scene: RefObject<HTMLElement>, range = 420): void {
  useEffect(() => {
    const container = scroller.current;
    const target = scene.current;
    if (!container || !target) return;
    let frame = 0;
    const write = () => {
      frame = 0;
      const y = Math.min(container.scrollTop, range);
      target.style.setProperty('--sy', String(y));
      target.style.setProperty('--sp', (y / range).toFixed(3));
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(write); };
    write();
    container.addEventListener('scroll', onScroll, { passive: true });
    return () => { cancelAnimationFrame(frame); container.removeEventListener('scroll', onScroll); };
  }, [scroller, scene, range]);
}

/* ── Text techniques ── */

/** Masked line reveal: each line slides up from behind a clip. Screen readers get the plain text. */
export function MaskedLines({ lines, className = '', delay = 0 }: { lines: string[]; className?: string; delay?: number }) {
  return <span className={`masked-lines ${className}`} aria-label={lines.join(' ')} role="text">
    {lines.map((line, index) => <span className="masked-line" key={line + index} aria-hidden="true"><span style={{ '--d': `${delay + index * 110}ms` } as CSSProperties}>{line}</span></span>)}
  </span>;
}

/** Split-word stagger (skew + rise) for headings. */
export function SplitWords({ text, className = '', step = 45, delay = 0 }: { text: string; className?: string; step?: number; delay?: number }) {
  const words = text.split(/\s+/).filter(Boolean);
  return <span className={`split-words ${className}`} aria-label={text} role="text">
    {words.map((word, index) => <span className="split-word" aria-hidden="true" key={`${word}-${index}`} style={{ '--d': `${delay + index * step}ms` } as CSSProperties}>{word}{index < words.length - 1 ? ' ' : ''}</span>)}
  </span>;
}

const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789ネハムリナラミヒコツワシモク';
/** Scramble text: characters cycle through glyphs before resolving. */
export function Scramble({ text, duration = 900, className = '' }: { text: string; duration?: number; className?: string }) {
  const [value, setValue] = useState(() => prefersReducedMotion() ? text : text.replace(/\S/g, '·'));
  useEffect(() => {
    if (prefersReducedMotion()) { setValue(text); return; }
    let frame = 0; let start = 0;
    const step = (time: number) => {
      start ||= time;
      const progress = Math.min(1, (time - start) / duration);
      setValue([...text].map((char, index) => char === ' ' || index / text.length < progress ? char : GLYPHS[Math.floor(Math.random() * GLYPHS.length)]).join(''));
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [text, duration]);
  return <span className={className} aria-label={text} role="text"><span aria-hidden="true">{value}</span></span>;
}

/**
 * Word-by-word lighting: words brighten as the block travels up the screen.
 * Colour-only, so it stays on under reduced motion (lit immediately).
 */
export function LitWords({ text, scroller, className = '' }: { text: string; scroller: RefObject<HTMLElement>; className?: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const words = text.split(/\s+/).filter(Boolean);
  useEffect(() => {
    const element = ref.current; const container = scroller.current;
    if (!element || !container) return;
    const spans = [...element.querySelectorAll<HTMLElement>('.lit-word')];
    if (prefersReducedMotion()) { spans.forEach((span) => span.classList.add('is-lit')); return; }
    let frame = 0;
    const update = () => {
      frame = 0;
      const box = element.getBoundingClientRect();
      const view = container.getBoundingClientRect();
      // 0 when the block enters at 85% of the viewport, 1 once it reaches 35%.
      const progress = Math.min(1, Math.max(0, (view.top + view.height * 0.85 - box.top) / (view.height * 0.5 + box.height * 0.5)));
      const lit = Math.round(progress * spans.length);
      spans.forEach((span, index) => span.classList.toggle('is-lit', index < lit));
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    container.addEventListener('scroll', onScroll, { passive: true });
    return () => { cancelAnimationFrame(frame); container.removeEventListener('scroll', onScroll); };
  }, [text, scroller]);
  return <p ref={ref} className={`lit-words ${className}`} aria-label={text}>{words.map((word, index) => <span className="lit-word" aria-hidden="true" key={`${word}-${index}`}>{word} </span>)}</p>;
}

/** Counts up to `value` once on mount (instant under reduced motion). */
export function CountUp({ value, duration = 700 }: { value: number; duration?: number }) {
  const [shown, setShown] = useState(() => prefersReducedMotion() ? value : 0);
  const from = useRef(0);
  useEffect(() => {
    if (prefersReducedMotion()) { setShown(value); return; }
    let frame = 0; let start = 0; const origin = from.current;
    const step = (time: number) => {
      start ||= time;
      const t = Math.min(1, (time - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(Math.round(origin + (value - origin) * eased));
      if (t < 1) frame = requestAnimationFrame(step); else from.current = value;
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, duration]);
  return <>{shown.toLocaleString()}</>;
}
