import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Canvas, useThree, type ThreeEvent } from '@react-three/fiber';
import { ContactShadows, OrbitControls, Sparkles } from '@react-three/drei';
import { mascotStage, type MascotConfig, type MascotMood } from '../../../../shared/mascots';
import { MascotModel, stageScale, type MascotAction } from './MascotModel';
import { Lights, FIGURE_TARGET, FIGURE_FOV, figureCamera } from './Scene';

export interface MascotCanvasProps {
  config: MascotConfig;
  level: number;
  mood?: MascotMood;
  /** Drag to rotate (OrbitControls, no zoom/pan). */
  interactive?: boolean;
  /** Bump to make the mascot wave and jump. */
  action?: number;
  /** Keep cheering (level-up). */
  celebrate?: boolean;
  /** Animate clothing in when it changes. */
  pop?: boolean;
  /** Reduced motion: a still pose, rendered on demand only. */
  reduced?: boolean;
  /** Called when the mascot itself is clicked/tapped. */
  onPoke?: () => void;
  azimuth?: number;
}

const LookAt: React.FC = () => {
  const camera = useThree(s => s.camera);
  const invalidate = useThree(s => s.invalidate);
  useLayoutEffect(() => { camera.lookAt(...FIGURE_TARGET); invalidate(); }, [camera, invalidate]);
  return null;
};

/** Live WebGL mascot (lazy-loaded: three.js never ships in the main bundle). */
const MascotCanvas: React.FC<MascotCanvasProps> = ({ config, level, mood = 'happy', interactive = false, action = 0, celebrate = false, pop = true, reduced = false, onPoke, azimuth = 18 }) => {
  const wrap = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(true);
  const actionRef = useRef<MascotAction>(null);
  const stage = mascotStage(level).stage;
  const animate = !reduced;

  useEffect(() => {
    const el = wrap.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: '80px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => { if (action && animate) actionRef.current = { kind: 'both', t0: -1 }; }, [action, animate]);

  const poke = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 6) return; // that was a drag
    e.stopPropagation();
    if (animate) actionRef.current = { kind: 'both', t0: -1 };
    onPoke?.();
  };

  return (
    <div ref={wrap} className="h-full w-full" style={{ cursor: interactive ? 'grab' : undefined, touchAction: interactive ? 'none' : undefined }}>
      <Canvas
        frameloop={visible && animate ? 'always' : 'demand'}
        dpr={[1, 2]}
        flat
        camera={{ position: figureCamera(interactive ? azimuth : 0), fov: FIGURE_FOV, near: 0.1, far: 40 }}
        gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
        style={{ background: 'transparent' }}
      >
        <Lights />
        <group onClick={poke} onPointerOver={() => { document.body.style.cursor = 'pointer'; }} onPointerOut={() => { document.body.style.cursor = ''; }}>
          <MascotModel config={config} stage={stage} mood={mood} animate={animate} pop={pop && animate} actionRef={actionRef} celebrate={celebrate && animate} />
        </group>
        <ContactShadows position={[0, 0, 0]} opacity={0.42} scale={3.2} blur={2.4} far={2.4} resolution={384} color="#3b2a1a" frames={animate ? Infinity : 1} />
        {stage >= 4 && animate && <Sparkles count={22} scale={[2.2 * stageScale(stage), 2.2, 2.2]} position={[0, 1.1, 0]} size={3} speed={0.35} color="#fcd34d" />}
        {interactive
          ? <OrbitControls makeDefault enableZoom={false} enablePan={false} target={FIGURE_TARGET} minPolarAngle={1.05} maxPolarAngle={1.72} enableDamping dampingFactor={0.12} rotateSpeed={0.8} />
          : <LookAt />}
      </Canvas>
    </div>
  );
};

export default MascotCanvas;
