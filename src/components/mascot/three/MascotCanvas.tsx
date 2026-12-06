import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Sparkles } from '@react-three/drei';
import type * as THREE from 'three';
import { mascotStage, type MascotConfig, type MascotMood } from '../../../../shared/mascots';
import { MascotModel, stageScale, type MascotAction } from './MascotModel';
import { specFor } from './species';
import { Lights, BlobShadow, FIGURE_TARGET, FIGURE_FOV, figureCamera } from './Scene';

export interface MascotCanvasProps {
  config: MascotConfig;
  level: number;
  mood?: MascotMood;
  /** Drag sideways to turn the mascot (no zoom, no pan: the wheel always scrolls the page). */
  interactive?: boolean;
  /** Bump to make the mascot wave and jump. */
  action?: number;
  /** Keep cheering (level-up). */
  celebrate?: boolean;
  /** Animate clothing in when it changes. */
  pop?: boolean;
  /** Reduced motion: a still pose, rendered on demand only. */
  reduced?: boolean;
  /** Called when the stage is clicked/tapped (not dragged). */
  onPoke?: () => void;
  /** Starting turn in degrees. */
  azimuth?: number;
  /** Wave or hop on its own every few seconds (idle life on the big stage). */
  idle?: boolean;
}

/*
 * Performance notes (the mascot page used to scroll at a few fps):
 * - frameloop="demand": nothing is drawn unless the Ticker asks for a frame.
 *   The Ticker runs at ~30 fps for idle life, at full rate only while you drag
 *   or the mascot jumps/waves, and not at all while the page is scrolling,
 *   while the stage is off screen or while the tab is hidden.
 * - No OrbitControls: they registered a non-passive wheel listener and set
 *   touch-action: none, which made the browser route every wheel/touch scroll
 *   over the stage through the busy main thread. Turning is a plain pointer drag.
 * - resize.scroll = false: r3f otherwise re-measures the canvas on every scroll
 *   event of every scrolling ancestor and reconfigures the renderer.
 * - No hover handlers on 3D objects, so the pointer never triggers raycasts.
 */

let scrollingUntil = 0;
let scrollHooked = false;
function hookScroll() {
  if (scrollHooked || typeof window === 'undefined') return;
  scrollHooked = true;
  // Capture catches scrolls of any container (the app scrolls inside <main>, not the window).
  window.addEventListener('scroll', () => { scrollingUntil = performance.now() + 160; }, { capture: true, passive: true });
}

interface Drive { visible: boolean; animate: boolean; dragging: boolean; actionRef: React.MutableRefObject<MascotAction>; celebrate: boolean }

/** Asks for frames only when something should move (see notes above). */
const Ticker: React.FC<{ drive: React.MutableRefObject<Drive> }> = ({ drive }) => {
  const invalidate = useThree(s => s.invalidate);
  useEffect(() => {
    hookScroll();
    let raf = 0;
    let last = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const d = drive.current;
      if (!d.visible || document.visibilityState !== 'visible') return;
      const busy = d.dragging || !!d.actionRef.current || d.celebrate;
      if (!busy && (!d.animate || now < scrollingUntil)) return;
      // Full rate while something is happening, ~30 fps for the gentle idle bob.
      if (!busy && now - last < 32) return;
      last = now;
      invalidate();
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [drive, invalidate]);
  return null;
};

/** Turns the model toward the dragged angle with a little easing. */
const Turntable: React.FC<{ yaw: React.MutableRefObject<number>; children: React.ReactNode }> = ({ yaw, children }) => {
  const g = useRef<THREE.Group>(null);
  const invalidate = useThree(s => s.invalidate);
  useFrame(() => {
    if (!g.current) return;
    const cur = g.current.rotation.y;
    const diff = yaw.current - cur;
    if (Math.abs(diff) < 0.0005) { g.current.rotation.y = yaw.current; return; }
    g.current.rotation.y = cur + diff * 0.25;
    invalidate(); // keep easing even when idle frames are paused
  });
  return <group ref={g} rotation={[0, yaw.current, 0]}>{children}</group>;
};

const LookAt: React.FC<{ redrawKey: string }> = ({ redrawKey }) => {
  const camera = useThree(s => s.camera);
  const invalidate = useThree(s => s.invalidate);
  useLayoutEffect(() => { camera.lookAt(...FIGURE_TARGET); invalidate(); }, [camera, invalidate]);
  // A new character/outfit must show even when frames are paused (reduced motion, scrolling).
  useEffect(() => { invalidate(); const t = window.setTimeout(() => invalidate(), 60); return () => window.clearTimeout(t); }, [redrawKey, invalidate]);
  return null;
};

/** Live WebGL mascot (lazy-loaded: three.js never ships in the main bundle). */
const MascotCanvas: React.FC<MascotCanvasProps> = ({ config, level, mood = 'happy', interactive = false, action = 0, celebrate = false, pop = true, reduced = false, onPoke, azimuth = 18, idle = false }) => {
  const wrap = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(true);
  const actionRef = useRef<MascotAction>(null);
  const yaw = useRef(interactive ? (azimuth * Math.PI) / 180 : 0);
  const drag = useRef<{ x: number; y: number; moved: number; id: number } | null>(null);
  const stage = mascotStage(level).stage;
  const animate = !reduced;
  const drive = useRef<Drive>({ visible, animate, dragging: false, actionRef, celebrate: celebrate && animate });
  drive.current.visible = visible;
  drive.current.animate = animate;
  drive.current.celebrate = celebrate && animate;

  useEffect(() => {
    const el = wrap.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: '40px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => { if (action && animate) actionRef.current = { kind: 'both', t0: -1 }; }, [action, animate]);

  // Idle life: a wave or a hop every 6-12 s while on screen.
  useEffect(() => {
    if (!idle || !animate || !visible) return;
    let t: number;
    const kinds = ['wave', 'jump', 'wave', 'both'] as const;
    const next = () => {
      t = window.setTimeout(() => {
        if (!actionRef.current && document.visibilityState === 'visible' && performance.now() > scrollingUntil) {
          actionRef.current = { kind: kinds[Math.floor(Math.random() * kinds.length)], t0: -1 };
        }
        next();
      }, 6000 + Math.random() * 6000);
    };
    next();
    return () => window.clearTimeout(t);
  }, [idle, animate, visible]);

  // Sideways drag turns the mascot; vertical swipes stay with the page (touch-action: pan-y).
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    drag.current = { x: e.clientX, y: e.clientY, moved: 0, id: e.pointerId };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId || !interactive) return;
    const dx = e.clientX - d.x;
    d.moved += Math.abs(dx) + Math.abs(e.clientY - d.y);
    d.x = e.clientX; d.y = e.clientY;
    if (d.moved > 4) {
      if (!drive.current.dragging) { drive.current.dragging = true; try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* ignore */ } }
      yaw.current += dx * 0.012;
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    const wasDrag = drive.current.dragging || (d ? d.moved > 6 : false);
    drive.current.dragging = false;
    if (!d || d.id !== e.pointerId || wasDrag) return;
    if (animate) actionRef.current = { kind: 'both', t0: -1 };
    onPoke?.();
  };
  const onPointerCancel = () => { drag.current = null; drive.current.dragging = false; };

  const redrawKey = [config.species, config.hat, config.top, config.bottom, config.feet, config.accessory, stage, mood].join('|');

  return (
    <div
      ref={wrap}
      className="h-full w-full select-none"
      style={{ cursor: interactive ? 'grab' : onPoke ? 'pointer' : undefined, touchAction: 'pan-y' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      <Canvas
        frameloop="demand"
        dpr={[1, 1.5]}
        flat
        resize={{ scroll: false }}
        camera={{ position: figureCamera(0), fov: FIGURE_FOV, near: 0.1, far: 40 }}
        gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
        style={{ background: 'transparent', touchAction: 'pan-y' }}
      >
        <Ticker drive={drive} />
        <LookAt redrawKey={redrawKey} />
        <Lights />
        <Turntable yaw={yaw}>
          <MascotModel config={config} stage={stage} mood={mood} animate={animate} pop={pop && animate} actionRef={actionRef} celebrate={celebrate && animate} />
        </Turntable>
        {/* A static blob instead of ContactShadows: that re-rendered the scene into a depth map and blurred it every frame. */}
        {!specFor(config.species).fly && <BlobShadow scale={stageScale(stage)} />}
        {stage >= 4 && animate && <Sparkles count={16} scale={[2.2 * stageScale(stage), 2.2, 2.2]} position={[0, 1.1, 0]} size={3} speed={0.35} color="#fcd34d" />}
      </Canvas>
    </div>
  );
};

export default MascotCanvas;
