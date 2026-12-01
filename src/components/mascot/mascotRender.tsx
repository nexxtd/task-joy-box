import React, { Suspense, useEffect, useState } from 'react';
import { PawPrint, Cat, Dog, Bird } from 'lucide-react';
import type { MascotConfig, MascotMood } from '../../../shared/mascots';
import { speciesInfo } from '../../../shared/mascots';
import type { MascotCanvasProps } from './three/MascotCanvas';

/*
 * The light half of the 3D mascot: no three.js imports here. The WebGL code
 * (./three/*) is only reached through dynamic import(), so it lands in its
 * own lazy chunk.
 */

export interface SnapRequest {
  config: MascotConfig;
  stage: number;
  mood: MascotMood;
  /** Output size in device pixels. */
  px: number;
  /** Model turn (radians). */
  angle?: number;
  /** 'auto' fits the camera to what is drawn; 'fixed' uses the full-figure framing (shows growth). */
  fit?: 'auto' | 'fixed';
  /** Render only the clothing (wardrobe tiles). */
  only?: boolean;
}

let webgl: boolean | null = null;
export function hasWebGL(): boolean {
  if (webgl !== null) return webgl;
  try {
    const c = document.createElement('canvas');
    webgl = !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch {
    webgl = false;
  }
  return webgl;
}

function readReduced(): boolean {
  if (typeof window === 'undefined') return false;
  const media = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return media || document.documentElement.classList.contains('reduce-motion');
}

/** prefers-reduced-motion or the app's Settings > Appearance > Reduce motion. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(readReduced);
  useEffect(() => {
    const update = () => setReduced(readReduced());
    const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    mq?.addEventListener?.('change', update);
    const mo = typeof MutationObserver !== 'undefined' ? new MutationObserver(update) : null;
    mo?.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => { mq?.removeEventListener?.('change', update); mo?.disconnect(); };
  }, []);
  return reduced;
}

// ---------- snapshots ----------

const snapCache = new Map<string, string>();
const pending = new Map<string, Promise<string>>();

export function snapKey(o: SnapRequest): string {
  const c = o.config;
  return [c.species, c.hat, c.top, c.bottom, c.feet, c.accessory, o.stage, o.mood, Math.round(o.px), o.angle ?? '', o.fit || 'auto', o.only ? 1 : 0].join('|');
}

function requestSnapshot(o: SnapRequest): Promise<string> {
  const key = snapKey(o);
  const hit = snapCache.get(key);
  if (hit) return Promise.resolve(hit);
  let p = pending.get(key);
  if (!p) {
    p = import('./three/snapshot')
      .then(m => m.renderMascotSnapshot(o))
      .then(url => {
        snapCache.set(key, url);
        if (snapCache.size > 240) snapCache.delete(snapCache.keys().next().value as string);
        return url;
      })
      .finally(() => pending.delete(key));
    pending.set(key, p);
  }
  return p;
}

/** A PNG of the mascot rendered by the shared offscreen renderer (null while loading). */
export function useMascotSnapshot(o: SnapRequest | null): { url: string | null; failed: boolean } {
  const key = o ? snapKey(o) : '';
  const [state, setState] = useState<{ key: string; url: string | null; failed: boolean }>(() => ({ key, url: o ? snapCache.get(key) || null : null, failed: false }));
  useEffect(() => {
    if (!o) return;
    const cached = snapCache.get(key);
    if (cached) { setState({ key, url: cached, failed: false }); return; }
    if (!hasWebGL()) { setState({ key, url: null, failed: true }); return; }
    let alive = true;
    setState(s => (s.key === key ? s : { key, url: s.url, failed: false }));
    requestSnapshot(o)
      .then(url => { if (alive) setState({ key, url, failed: false }); })
      .catch(() => { if (alive) setState({ key, url: null, failed: true }); });
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return { url: state.url, failed: state.failed };
}

// ---------- fallbacks ----------

const ICONS: Partial<Record<string, React.ComponentType<{ className?: string; style?: React.CSSProperties }>>> = { cat: Cat, corgi: Dog, owl: Bird };

/** Static stand-in when WebGL is unavailable. */
export const MascotFallback: React.FC<{ species?: string; size: number }> = ({ species, size }) => {
  const sp = speciesInfo(species);
  const Icon = ICONS[sp.id] || PawPrint;
  return (
    <span
      className="mascot-fallback"
      role="img"
      aria-label={sp.label}
      style={{ width: size, height: size, background: 'radial-gradient(circle at 35% 30%, ' + sp.accent + ', ' + sp.color + ')' }}
    >
      <Icon style={{ width: size * 0.46, height: size * 0.46, color: '#fff' }} />
    </span>
  );
};

/** Snapshot image with a soft placeholder while it renders and a static fallback without WebGL. */
export const MascotSnapshotImg: React.FC<SnapRequest & { size: number; className?: string; alt?: string }> = ({ size, className = '', alt = '', ...o }) => {
  // Only render snapshots that are on (or near) the screen: a long wardrobe no
  // longer queues every tile's WebGL render the moment the page opens.
  const holder = React.useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(() => snapCache.has(snapKey(o)) || typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (near) return;
    const el = holder.current;
    if (!el) return;
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { setNear(true); io.disconnect(); } }, { rootMargin: '200px' });
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  const { url, failed } = useMascotSnapshot(near ? o : null);
  if (failed) return <MascotFallback species={o.config.species} size={size} />;
  if (!url) return <span ref={holder} className={'mascot-loading ' + className} style={{ width: size, height: size }} aria-hidden="true" />;
  return <img src={url} width={size} height={size} alt={alt} draggable={false} className={'mascot-img ' + className} style={{ width: size, height: size }} />;
};

// ---------- live canvas ----------

const LazyCanvas = React.lazy(() => import('./three/MascotCanvas'));

class GLBoundary extends React.Component<{ fallback: React.ReactNode; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(err: unknown) { console.warn('Mascot 3D view failed, showing the fallback.', err); }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

/** Live, animated WebGL mascot (lazy chunk) with fallbacks for no-WebGL and load errors. */
export const MascotLive: React.FC<Omit<MascotCanvasProps, 'reduced'> & { size?: number; placeholder?: React.ReactNode }> = ({ size, placeholder, ...props }) => {
  const reduced = useReducedMotion();
  const fallbackSize = size ?? 160;
  const fallback = <div className="h-full w-full flex items-center justify-center"><MascotFallback species={props.config.species} size={Math.min(fallbackSize, 180)} /></div>;
  if (!hasWebGL()) return fallback;
  return (
    <GLBoundary fallback={fallback}>
      <Suspense fallback={placeholder ?? <div className="h-full w-full flex items-center justify-center"><span className="mascot-loading" style={{ width: fallbackSize * 0.5, height: fallbackSize * 0.5 }} /></div>}>
        <LazyCanvas {...props} reduced={reduced} />
      </Suspense>
    </GLBoundary>
  );
};
