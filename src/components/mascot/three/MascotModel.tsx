import React, { useContext, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import type * as THREE from 'three';
import type { MascotConfig, MascotMood } from '../../../../shared/mascots';
import { MASCOT_STAGES, wearableById } from '../../../../shared/mascots';
import { specFor, Eye, Smile, type Ctx } from './species';
import { Ell, Surf, Pair } from './parts';
import { capsuleGeo, sphereGeo, taperTubeGeo, circleGeo, mat } from './geom';
import { ExportCtx, LiveOnly, condShown, type CondFlags } from './layers';
import { useMascotGlb, clonePart, type MascotGlb } from './glb';
import { AnimCtx, Pop, HatItem, FaceItem, TopItem, SleeveItem, BottomItem, PantsLeg, ShoeItem, BodyAccessory, isFaceAccessory } from './wearables';

export type MascotAction = { kind: 'wave' | 'jump' | 'both'; t0: number } | null;

export interface MascotModelProps {
  config: MascotConfig;
  stage: number;
  mood?: MascotMood;
  /** Idle breathing, blinking, tail wag... (live canvas only). */
  animate?: boolean;
  /** Pop clothing in when it appears. */
  pop?: boolean;
  /** false renders only the clothing (wardrobe previews). */
  showBody?: boolean;
  /** Set .current to trigger a wave / jump. */
  actionRef?: React.MutableRefObject<MascotAction>;
  /** Keep cheering (level-up popup). */
  celebrate?: boolean;
}

const HEAD_K = [1.1, 1.05, 1, 1];
const ARM_REST: Record<string, number> = { paw: 0.38, wing: 0.14, tentacle: 0.2 };

/** One Blender-made part, with its clothing-dependent details switched on or off. */
const GlbPart: React.FC<{ glb: MascotGlb; name: string; flags: CondFlags }> = ({ glb, name, flags }) => {
  const obj = useMemo(() => clonePart(glb, 'part_' + name), [glb, name]);
  useLayoutEffect(() => {
    obj?.traverse(o => { if (o.name.startsWith('cond_')) o.visible = condShown(o.name.slice(5).replace(/\d+$/, ''), flags); });
  });
  return obj ? <primitive object={obj} /> : null;
};

/** Scale for an evolution stage (1-4). */
export function stageScale(stage: number): number {
  return MASCOT_STAGES.find(s => s.stage === stage)?.scale ?? 1;
}

export const MascotModel: React.FC<MascotModelProps> = ({ config, stage, mood = 'happy', animate = false, pop = false, showBody = true, actionRef, celebrate }) => {
  const s = specFor(config.species);
  const hat = wearableById(config.hat);
  const top = wearableById(config.top);
  const bottom = wearableById(config.bottom);
  const feet = wearableById(config.feet);
  const acc = wearableById(config.accessory);
  const ctx: Ctx = { s, stage, mood, top: !!top, bottom: !!bottom, feet: !!feet, hat: !!hat };
  const exporting = useContext(ExportCtx);
  const glb = useMascotGlb(config.species || 'red-panda', !exporting);
  /*
   * Anatomy goes through part(): with a Blender model loaded it draws that
   * part from the .glb and keeps only the live bits (mouths, wings) from code;
   * otherwise (loading, missing file, export page) the procedural shapes,
   * wrapped in a part_<name> group the export page looks for.
   */
  const part = (name: string, children: React.ReactNode) => glb
    ? <><GlbPart glb={glb} name={name} flags={ctx} /><LiveOnly>{children}</LiveOnly></>
    : <group name={'part_' + name}>{children}</group>;
  const scale = stageScale(stage);
  const hk = HEAD_K[Math.max(0, Math.min(3, stage - 1))];
  const sx = (s.head.sx ?? 1) * hk, sy = (s.head.sy ?? 1) * hk;
  const quad = s.form === 'quad';
  const rest = quad ? 0 : ARM_REST[s.arms.kind];
  const headYaw = s.headYaw ?? 0;
  const fly = s.fly;
  // In flight the front legs fold back under the chest and the hind legs trail.
  const FRONT_TUCK = fly ? 0.75 : 0, HIND_TUCK = fly ? 1.05 : 0;

  const root = useRef<THREE.Group>(null);
  const bodyG = useRef<THREE.Group>(null);
  const headG = useRef<THREE.Group>(null);
  const armL = useRef<THREE.Group>(null);
  const armR = useRef<THREE.Group>(null);
  const tailG = useRef<THREE.Group>(null);
  const legL = useRef<THREE.Group>(null);
  const legR = useRef<THREE.Group>(null);
  const eyeL = useRef<THREE.Group>(null);
  const eyeR = useRef<THREE.Group>(null);
  const shadowG = useRef<THREE.Group>(null);
  const nextBlink = useRef(2);
  const lastCheer = useRef(0);

  useFrame(state => {
    if (!animate) return;
    const t = state.clock.elapsedTime;
    let jump = 0, wave = 0;
    let act = actionRef?.current || null;
    if (celebrate && t - lastCheer.current > 1.6) {
      lastCheer.current = t;
      if (actionRef) actionRef.current = act = { kind: 'both', t0: t };
    }
    if (act) {
      if (act.t0 < 0) act.t0 = t; // set by a click outside the frame loop
      const p = (t - act.t0) / 1.1;
      if (p >= 1) { if (actionRef) actionRef.current = null; }
      else {
        if (act.kind !== 'wave') jump = Math.max(0, Math.sin(Math.min(1, p / 0.6) * Math.PI));
        if (act.kind !== 'jump') wave = Math.sin(Math.min(1, p) * Math.PI);
      }
    }
    if (root.current && fly) {
      // Hover, bob with the wing beats and loop gently across the stage.
      const loop = t * 0.55;
      const x = fly.drift * Math.sin(loop);
      root.current.position.set(x, fly.height + 0.07 * Math.sin(t * 5.2 - 0.9) + jump * 0.22, 0.12 * Math.sin(loop * 2));
      root.current.rotation.set(0.1, (s.yaw ?? 0) + 0.5 * Math.cos(loop), -0.16 * Math.cos(loop));
      root.current.scale.setScalar(scale);
      if (shadowG.current) {
        shadowG.current.position.x = x;
        shadowG.current.scale.setScalar(scale * (0.55 - 0.05 * Math.sin(t * 5.2 - 0.9)));
      }
    } else if (root.current) {
      root.current.position.y = 0.012 + 0.012 * Math.sin(t * 2.2) + jump * 0.32;
      const sq = jump > 0 ? 1 + 0.05 * Math.sin(jump * Math.PI) : 1;
      root.current.scale.set(scale / Math.sqrt(sq), scale * sq, scale / Math.sqrt(sq));
    }
    if (bodyG.current) {
      const br = Math.sin(t * 2.2 + 0.8);
      bodyG.current.scale.set(1 - 0.006 * br, 1 + 0.012 * br, 1 - 0.006 * br);
    }
    if (headG.current) {
      headG.current.rotation.z = 0.05 * Math.sin(t * 0.7);
      headG.current.rotation.x = 0.03 * Math.sin(t * 0.9 + 1);
      headG.current.rotation.y = headYaw + 0.08 * Math.sin(t * 0.45);
    }
    if (quad) {
      // Front legs: tuck on a hop; the right paw lifts forward to wave.
      const paddle = fly ? 0.08 * Math.sin(t * 5.2) : 0;
      if (armL.current) armL.current.rotation.x = FRONT_TUCK + paddle - jump * 0.55;
      if (armR.current) armR.current.rotation.x = FRONT_TUCK + paddle - jump * 0.55 - wave * (1.25 + 0.15 * Math.sin(t * 16));
      if (legL.current) legL.current.rotation.x = HIND_TUCK - paddle + jump * 0.45;
      if (legR.current) legR.current.rotation.x = HIND_TUCK - paddle + jump * 0.45;
    } else {
      if (armL.current) armL.current.rotation.z = -rest - 0.05 * Math.sin(t * 2.2) - jump * 0.6;
      if (armR.current) {
        const base = rest + 0.05 * Math.sin(t * 2.2) + jump * 0.6;
        armR.current.rotation.z = base + wave * (2.3 + 0.25 * Math.sin(t * 16) - base);
      }
    }
    if (tailG.current) tailG.current.rotation.y = (quad ? 0.3 : 0.22) * Math.sin(t * (quad ? 3.2 : 2.6));
    // Blink
    if (t > nextBlink.current + 0.14) nextBlink.current = t + 2.5 + Math.random() * 3;
    const blinking = t > nextBlink.current && mood !== 'cheer';
    const ey = blinking ? 0.12 : 1;
    if (eyeL.current) eyeL.current.scale.y = ey;
    if (eyeR.current) eyeR.current.scale.y = ey;
  });

  const anim = useMemo(() => ({ animate, pop }), [animate, pop]);
  const fur = mat(s.fur);
  const B = s.body, H = s.head, A = s.arms, L = s.legs;
  const bz = B.z ?? 0;
  const armTube = (side: number) => taperTubeGeo('arm-' + side, [[0, 0.04, 0], [0, -0.12, 0.02], [side * 0.04, -0.26, 0.06], [side * 0.11, -0.33, 0.11]], A.r * 1.1, A.r * 0.4);

  const arm = (side: 1 | -1) => (
    <group ref={side > 0 ? armR : armL} position={[side * A.x, A.y, A.z ?? 0.03]} rotation={[FRONT_TUCK, 0, side * rest]}>
      {showBody && part(side > 0 ? 'armR' : 'armL', <>
        {A.kind === 'paw' && (
          <>
            <mesh geometry={capsuleGeo(A.r, A.len)} material={mat(A.color)} position={[0, -A.len / 2, 0]} />
            {A.paw && <Ell c={A.paw} s={A.r * 1.04} p={[0, -A.len, 0]} />}
          </>
        )}
        {A.kind === 'wing' && (
          <>
            <Ell c={A.color} s={[A.r, A.len * 0.75, A.r * 2.3]} p={[0, -A.len * 0.55, -0.02]} r={[0.1, 0, 0]} />
            <Ell c={s.dark} s={[A.r * 0.8, A.len * 0.4, A.r * 1.6]} p={[0, -A.len * 0.95, -0.06]} r={[0.25, 0, 0]} />
          </>
        )}
        {A.kind === 'tentacle' && (
          <>
            <mesh geometry={armTube(side)} material={mat(A.color)} />
            <Ell c={A.color} s={A.r * 0.4} p={[side * 0.11, -0.33, 0.11]} />
          </>
        )}
      </>)}
      {top && <Pop key={top.id}><SleeveItem item={top} s={s} /></Pop>}
      {quad && shoe(side, 0, 0, -(A.len + A.r))}
    </group>
  );

  const shoe = (side: 1 | -1, x: number, z: number, y = 0) => feet && (
    <group position={[x, y, z]}><Pop key={feet.id} at={[0, 0.08, 0]}><ShoeItem item={feet} s={s} side={side} /></Pop></group>
  );

  return (
    <AnimCtx.Provider value={anim}>
      {/* Flyers cast a small shadow that follows them across the floor. */}
      {showBody && fly && (
        <group ref={shadowG} scale={scale * 0.55}>
          <mesh geometry={circleGeo()} material={mat('#000000', { opacity: 0.16 })} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.006, 0]} />
        </group>
      )}
      <group ref={root} scale={scale} position={[0, fly ? fly.height : 0, 0]} rotation={[fly ? 0.1 : 0, s.yaw ?? 0, 0]}>
        <group ref={bodyG}>
          {/* Body */}
          {showBody && part('body', <>
            <mesh geometry={sphereGeo()} material={fur} position={[0, B.y, bz]} scale={[B.rx, B.ry, B.rz]} />
            {s.neck && <mesh geometry={taperTubeGeo('neck:' + s.neck.pts.join('|'), s.neck.pts, s.neck.r0, s.neck.r1, 12)} material={mat(s.neck.color ?? s.fur)} />}
            {s.Body && <s.Body {...ctx} />}
          </>)}
          {top && <Pop key={top.id} at={[0, B.y, bz]}><TopItem item={top} s={s} accessory={acc?.id} /></Pop>}
          {bottom && <Pop key={bottom.id} at={quad ? [0, B.y, bz - B.rz * 0.5] : [0, B.y - B.ry * 0.5, 0]}><BottomItem item={bottom} s={s} /></Pop>}
          {acc && !isFaceAccessory(acc.id) && <Pop key={acc.id} at={[0, B.y + B.ry * 0.5, bz]}><BodyAccessory item={acc} s={s} /></Pop>}

          {/* Legs */}
          {L && (
            <Pair>{side => (
              <group ref={quad ? (side > 0 ? legR : legL) : undefined} position={[side * L.x, quad ? L.len + 2 * L.r : 0, L.z ?? 0]} rotation={[HIND_TUCK, 0, 0]}>
               <group position={[0, quad ? -(L.len + 2 * L.r) : 0, 0]}>
                {showBody && part('leg', <>
                  <mesh geometry={capsuleGeo(L.r, L.len)} material={mat(L.color)} position={[0, L.r + L.len / 2, 0]} />
                  {quad && <Ell c={s.fur} s={[L.r * 1.5, L.r * 2.3, L.r * 2.4]} p={[0, L.len + L.r * 1.4, -0.01]} />}
                </>)}
                {bottom && <Pop key={bottom.id} at={[0, L.len + L.r, 0]}><PantsLeg item={bottom} s={s} side={side} /></Pop>}
                {shoe(side, 0, 0)}
               </group>
              </group>
            )}</Pair>
          )}
          {!L && s.feet && s.feet.map(([x, z]) => <React.Fragment key={x}>{shoe(x < 0 ? -1 : 1, x, z)}</React.Fragment>)}

          {/* Arms */}
          {arm(-1)}
          {arm(1)}

          {/* Tail */}
          {showBody && s.Tail && s.tailAt && <group ref={tailG} position={s.tailAt}>{part('tail', <s.Tail {...ctx} />)}</group>}

          {/* Head */}
          <group ref={headG} position={[0, H.y, H.z || 0]} rotation={[0, headYaw, 0]}>
            <group scale={[sx, sy, hk]}>
              {showBody && (
                <>
                  {part('head', <>
                    <mesh geometry={sphereGeo()} material={fur} scale={H.r} />
                    {s.Head && <s.Head {...ctx} />}
                  </>)}
                  <Pair>{side => (
                    <Surf r={H.r} yaw={side * s.eyes.yaw} pitch={s.eyes.pitch} out={-0.012}>
                      <group ref={side > 0 ? eyeR : eyeL}><Eye s={s} mood={mood} sparkle={stage >= 3} /></group>
                    </Surf>
                  )}</Pair>
                  {s.mouth && <Surf r={H.r} pitch={s.mouth.pitch} out={0}><Smile w={s.mouth.w} mood={mood} /></Surf>}
                  {stage >= 2 && <Pair>{side => (
                    <Surf r={H.r} yaw={side * Math.min(70, s.eyes.yaw + 17)} pitch={s.eyes.pitch - 15} out={-0.014}>
                      <Ell c="#ff9fb2" s={[0.06, 0.036, 0.02]} m={{ rough: 0.9 }} />
                    </Surf>
                  )}</Pair>}
                  {stage >= 3 && !hat && config.species !== 'capybara' && (
                    <group position={[0, H.r * 0.97, 0.02]}>
                      {[-1, 0, 1].map(i => <Ell key={i} c={s.fur} s={[0.035, 0.09, 0.035]} p={[i * 0.04, 0.03, 0]} r={[0, 0, -i * 0.5]} />)}
                    </group>
                  )}
                </>
              )}
              {hat && <Pop key={hat.id} at={[0, H.r, 0]}><HatItem item={hat} s={s} /></Pop>}
              {acc && isFaceAccessory(acc.id) && <Pop key={acc.id}><FaceItem item={acc} s={s} /></Pop>}
            </group>
          </group>
        </group>
      </group>
      {/* Legend stage: golden glow on the floor */}
      {showBody && stage >= 4 && (
        <mesh geometry={circleGeo()} material={mat('#fde68a', { emissive: '#fbbf24', ei: 0.6, opacity: 0.35 })} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.004, 0]} scale={0.62 * scale} />
      )}
    </AnimCtx.Provider>
  );
};

export default MascotModel;
