import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { RefreshCw, Settings2 } from 'lucide-react';
import { emit, haptic } from './hooks';
import { IconButton } from './kit';
import { useSceneScroll } from './motion';

const RAIN = ['0101 ネ ハ 01 ム 10 リ 001 ナ 10 ラ 1', 'ラ 101 ミ 0 ヒ 11 コ 010 ツ 01 ワ 0', '10 ワ 011 シ 01 モ 10 ク 001 ネ 11', '0 ツ 1 ハ 0110 リ 01 ミ 1 ム 010 シ'];
const PARTICLES = [{ x: 12, y: 30, d: 0 }, { x: 78, y: 18, d: 1.2 }, { x: 64, y: 62, d: 2.1 }, { x: 30, y: 70, d: 0.6 }, { x: 88, y: 48, d: 2.8 }, { x: 46, y: 22, d: 1.7 }];

export type SceneTone = 'signal' | 'violet' | 'amber';

/**
 * Hero scene with the six depth layers (epic-design):
 *  0 matrix rain (blurred, slowest) · 1 glow (screen blend) · 2 orbit rings
 *  3 floating core (the "product", float loop + shrinks on scroll) · 4 copy · 5 particles
 */
export function Scene({ scroller, tone = 'signal', icon, small, children }: { scroller: RefObject<HTMLElement>; tone?: SceneTone; icon: ReactNode; small?: boolean; children: ReactNode }) {
  const scene = useRef<HTMLElement>(null);
  useSceneScroll(scroller, scene, small ? 260 : 340);
  const toneClass = tone === 'signal' ? '' : tone;
  return <section ref={scene} className={`scene ${small ? 'scene-sm' : ''}`} data-scene>
    <div className="layer depth-0" data-depth="0" aria-hidden="true">
      <div className="matrix-rain">{Array.from({ length: 9 }, (_, index) => <span key={index} style={{ '--i': index % 5, '--t': `${9 + (index % 4) * 3}s` } as CSSProperties}>{RAIN[index % RAIN.length]}</span>)}</div>
    </div>
    <div className="layer depth-1" data-depth="1" aria-hidden="true"><div className={`scene-glow ${toneClass}`} /></div>
    <div className="layer depth-2" data-depth="2" aria-hidden="true"><div className={`orbit ${toneClass}`} /></div>
    <div className="layer depth-3" data-depth="3" aria-hidden="true"><div className={`core ${toneClass}`}>{icon}</div></div>
    <div className="layer depth-4" data-depth="4"><div className="scene-copy">{children}</div></div>
    <div className="layer depth-5" data-depth="5" aria-hidden="true">{PARTICLES.map((particle, index) => <span key={index} className="particle" style={{ left: `${particle.x}%`, top: `${particle.y}%`, '--delay': `${particle.d}s` } as CSSProperties} />)}</div>
  </section>;
}

export function useScrolled(scroller: RefObject<HTMLElement>, threshold = 140): boolean {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    let frame = 0;
    const check = () => { frame = 0; setScrolled((current) => (element.scrollTop > threshold) === current ? current : !current); };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(check); };
    element.addEventListener('scroll', onScroll, { passive: true });
    check();
    return () => { cancelAnimationFrame(frame); element.removeEventListener('scroll', onScroll); };
  }, [scroller, threshold]);
  return scrolled;
}

/** Sticky app bar overlaying the hero; turns solid and shows the screen title once the hero scrolls away. */
export function TopBar({ scroller, title, eyebrow, actions }: { scroller: RefObject<HTMLElement>; title: string; eyebrow: string; actions?: ReactNode }) {
  const solid = useScrolled(scroller);
  return <header className={`topbar topbar-overlay ${solid ? 'is-solid' : ''}`}>
    <span className="brand-mark" aria-hidden="true">M</span>
    <div className="topbar-title">
      {solid ? <><small>{eyebrow}</small><strong>{title}</strong></> : <span className="wordmark"><strong>MORPHIOSE</strong><small>PRIVATE INTELLIGENCE</small></span>}
    </div>
    {actions}
    <IconButton label="Control room" onClick={() => emit('morphiose-navigate', 'control')}><Settings2 size={19} /></IconButton>
  </header>;
}

/**
 * Pull-to-refresh on a scroll container. Pull past 72px at the top and release.
 * Returns the indicator element to render inside the screen.
 */
export function usePullToRefresh(scroller: RefObject<HTMLElement>, onRefresh: () => Promise<unknown>, busy: boolean): ReactNode {
  const [pull, setPull] = useState(0);
  const start = useRef<number | null>(null);
  const armed = pull > 72;
  const refresh = useRef(onRefresh);
  refresh.current = onRefresh;
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    let current = 0; let didArm = false;
    const down = (event: TouchEvent) => { start.current = element.scrollTop <= 0 ? event.touches[0]?.clientY ?? null : null; current = 0; didArm = false; };
    const move = (event: TouchEvent) => {
      if (start.current === null) return;
      const dy = (event.touches[0]?.clientY ?? 0) - start.current;
      if (dy <= 0 || element.scrollTop > 0) { if (current) { current = 0; setPull(0); } return; }
      current = Math.min(120, dy * 0.5);
      if (current > 72 && !didArm) { didArm = true; haptic.press(); }
      setPull(current);
    };
    const up = () => {
      if (start.current !== null && current > 72) void refresh.current();
      start.current = null; current = 0; setPull(0);
    };
    element.addEventListener('touchstart', down, { passive: true });
    element.addEventListener('touchmove', move, { passive: true });
    element.addEventListener('touchend', up);
    element.addEventListener('touchcancel', up);
    return () => { element.removeEventListener('touchstart', down); element.removeEventListener('touchmove', move); element.removeEventListener('touchend', up); element.removeEventListener('touchcancel', up); };
  }, [scroller]);
  const shown = busy ? 90 : pull;
  if (!shown) return null;
  return <div className={`pull-indicator ${armed ? 'is-armed' : ''} ${busy ? 'is-busy' : ''}`} style={{ '--pull': shown } as CSSProperties} aria-hidden="true"><RefreshCw size={18} /></div>;
}
