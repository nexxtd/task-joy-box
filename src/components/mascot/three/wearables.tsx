import React, { createContext, useContext, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import type * as THREE from 'three';
import type { WearableItem } from '../../../../shared/mascots';
import { Ell, Cone, Cyl, Torus, RBox, Surf, Pair, sliceR } from './parts';
import { bandGeo, capGeo, cylGeo, octaGeo, circleGeo, mat } from './geom';
import type { Spec } from './species';

/*
 * 3D wardrobe. Every item is built for "any" animal from the Spec anchors:
 * hats sit on the head sphere (unit = head radius), tops/bottoms are shells of
 * the body ellipsoid, sleeves and trouser legs ride inside the arm/leg groups,
 * shoes sit on each foot, accessories use the neck/chest/face anchors.
 */

export const AnimCtx = createContext<{ animate: boolean; pop: boolean }>({ animate: false, pop: false });

const PI = Math.PI;
const easeOutBack = (p: number) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2); };

/** Scales its children in with a little overshoot when they first appear (equip animation). */
export const Pop: React.FC<{ at?: [number, number, number]; children: React.ReactNode }> = ({ at = [0, 0, 0], children }) => {
  const { pop } = useContext(AnimCtx);
  const ref = useRef<THREE.Group>(null);
  const start = useRef<number | null>(null);
  useFrame(state => {
    if (!pop || !ref.current || start.current === -1) return;
    const t = state.clock.elapsedTime;
    if (start.current === null) start.current = t;
    const p = Math.min(1, (t - start.current) / 0.45);
    ref.current.scale.setScalar(Math.max(0.001, easeOutBack(p)));
    if (p >= 1) start.current = -1;
    else state.invalidate(); // finish the pop even while idle frames are paused (frameloop="demand")
  });
  return (
    <group position={at}>
      <group ref={ref} scale={pop ? 0.001 : 1}>
        <group position={[-at[0], -at[1], -at[2]]}>{children}</group>
      </group>
    </group>
  );
};

// ---------- anchors ----------

export const isQuad = (s: Spec) => s.form === 'quad' && !!s.neck;

/**
 * Clothing frame. Bipeds wear clothes on the upright body ellipsoid as is.
 * Quadrupeds get a virtual upright body whose "up" is the animal's chest
 * (forward) axis and whose "front" is its belly, rendered inside a group
 * rotated onto the horizontal body: tops become dog-coat style sweaters over
 * the shoulders, bottoms cover the hindquarters, capes and backpacks ride on
 * the back.
 */
export function clothesSpec(s: Spec): Spec {
  if (!isQuad(s)) return s;
  const b = s.body;
  return { ...s, body: { rx: b.rx, ry: b.rz, rz: b.ry, y: 0 } };
}

export const ClothesFrame: React.FC<{ s: Spec; children: React.ReactNode }> = ({ s, children }) =>
  isQuad(s)
    ? <group position={[0, s.body.y, s.body.z || 0]} rotation={[PI / 2, 0, 0]}>{children}</group>
    : <>{children}</>;

/** Quadruped neck anchor: a point along the neck tube and its forward tilt. */
export function neckAnchor(s: Spec) {
  const n = s.neck!;
  const a = n.pts[0], c = n.pts[n.pts.length - 1];
  const t = 0.5;
  const p: [number, number, number] = [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t, a[2] + (c[2] - a[2]) * t];
  const tilt = Math.atan2(c[2] - a[2], c[1] - a[1]);
  return { p, tilt, R: n.r0 + (n.r1 - n.r0) * t };
}

/** Neck frame: identity for bipeds; for quadrupeds local +y runs up the neck and +z is the throat. */
export const NeckFrame: React.FC<{ s: Spec; children: React.ReactNode }> = ({ s, children }) => {
  if (!isQuad(s)) return <>{children}</>;
  const a = neckAnchor(s);
  return <group position={a.p} rotation={[a.tilt, 0, 0]}>{children}</group>;
};

/** Neck ring (use inside a NeckFrame). */
export function neckOf(s: Spec) {
  if (isQuad(s)) {
    const R = neckAnchor(s).R + 0.01;
    return { y: 0, R, fz: R };
  }
  const b = s.body, h = s.head;
  const sy = h.sy ?? 1, sx = h.sx ?? 1;
  const y = Math.max(h.y - h.r * sy + 0.04, b.y + b.ry * 0.72);
  const bodyR = sliceR(b.rx, b.ry, b.y, y);
  const headR = sliceR(h.r * sx, h.r * sy, h.y, y);
  const R = Math.max(bodyR, headR);
  const fz = Math.max(sliceR(b.rz, b.ry, b.y, y), sliceR(h.r, h.r * sy, h.y, y) + (h.z || 0));
  return { y, R, fz };
}

/** Front surface z of the body at height y (and sideways offset x). */
export function frontZ(s: Spec, y: number, x = 0) {
  const b = s.body;
  const d = 1 - ((y - b.y) / b.ry) ** 2 - (x / b.rx) ** 2;
  return d <= 0 ? 0 : b.rz * Math.sqrt(d);
}

const Band: React.FC<{ s: Spec; from: number; to: number; c: string; pad?: number; flat?: boolean }> = ({ s, from, to, c, pad = 0.04, flat }) => (
  <mesh geometry={bandGeo(from, to, pad)} material={mat(c, { side: 'double', flat })} position={[0, s.body.y, 0]} scale={[s.body.rx, s.body.ry, s.body.rz]} />
);

/** Flat ring hugging the body ellipsoid at fraction f (-1..1). */
const BodyRing: React.FC<{ s: Spec; f: number; c: string; t?: number; pad?: number }> = ({ s, f, c, t = 0.022, pad = 0.05 }) => {
  const b = s.body;
  const k = Math.sqrt(Math.max(0, 1 - f * f)) * (1 + pad);
  return <Torus c={c} R={b.rx * k} t={t} p={[0, b.y + f * b.ry, 0]} r={[PI / 2, 0, 0]} s={[1, b.rz / b.rx, 1]} />;
};

// ---------- hats (head frame, unit = head radius) ----------

export const HatItem: React.FC<{ item: WearableItem; s: Spec }> = ({ item, s }) => {
  const c = item.color, a = item.accent || item.color;
  let body: React.ReactNode = null;
  let tilt: [number, number, number] = [0, 0, 0];
  switch (item.id) {
    case 'beanie':
      tilt = [-0.05, 0, 0.08];
      body = (
        <>
          <mesh geometry={capGeo(1.07, PI * 0.38)} material={mat(c, { rough: 0.9 })} />
          {[0.62, 0.84].map(y => <Torus key={y} c={c} R={Math.sqrt(1.07 ** 2 - y * y) + 0.012} t={0.03} p={[0, y, 0]} r={[PI / 2, 0, 0]} m={{ rough: 0.9 }} />)}
          <Torus c={a} R={0.99} t={0.13} p={[0, 0.42, 0]} r={[PI / 2, 0, 0]} m={{ rough: 0.9 }} />
          <Ell c={a} s={0.21} p={[0, 1.2, 0]} m={{ rough: 1 }} />
        </>
      );
      break;
    case 'cap':
      tilt = [-0.04, 0, 0];
      body = (
        <>
          <mesh geometry={capGeo(1.04, PI * 0.44)} material={mat(c)} />
          <mesh geometry={cylGeo(0.9, 0.9, 0.05, 28, false, -PI / 2, PI)} material={mat(a)} position={[0, 0.22, 0.38]} rotation={[0.16, 0, 0]} />
          <Ell c={a} s={0.08} p={[0, 1.04, 0]} />
          <Surf r={1.04} pitch={42}><Ell c="#ffffff" s={[0.17, 0.17, 0.03]} /></Surf>
        </>
      );
      break;
    case 'gradcap':
      body = (
        <>
          <mesh geometry={capGeo(1.03, PI * 0.4)} material={mat(c)} />
          <RBox c={c} size={[1.7, 0.1, 1.7]} rad={0.03} p={[0, 1.08, 0]} r={[0, PI / 4, 0]} />
          <Ell c={a} s={0.07} p={[0, 1.15, 0]} />
          <Cyl c={a} rt={0.018} h={1.24} p={[0.62, 1.15, 0]} r={[0, 0, PI / 2]} seg={8} />
          <Cyl c={a} rt={0.02} h={0.36} p={[1.24, 0.97, 0]} seg={8} />
          <Ell c={a} s={[0.07, 0.13, 0.07]} p={[1.24, 0.74, 0]} />
        </>
      );
      break;
    case 'tophat':
      tilt = [-0.06, 0, -0.12];
      body = (
        <>
          <Cyl c={c} rt={1.0} h={0.09} p={[0, 0.62, 0]} />
          <Cyl c={c} rt={0.64} rb={0.6} h={0.9} p={[0, 1.1, 0]} />
          <Cyl c={a} rt={0.63} h={0.16} p={[0, 0.75, 0]} />
        </>
      );
      break;
    case 'wizard':
      tilt = [-0.1, 0, -0.08];
      body = (
        <>
          <Cyl c={c} rt={1.12} h={0.09} p={[0, 0.52, 0]} />
          <Cone c={c} rad={0.8} h={1.5} p={[0, 1.27, 0]} />
          <Torus c={a} R={0.77} t={0.05} p={[0, 0.58, 0]} r={[PI / 2, 0, 0]} />
          {([[0.4, 0.95, 0.4, 0.11], [-0.2, 1.35, 0.29, 0.08], [0.06, 1.7, 0.16, 0.06]] as const).map(([x, y, z, k], i) => (
            <mesh key={i} geometry={octaGeo()} material={mat(a, { emissive: a, ei: 0.4 })} position={[x, y, z]} scale={k} />
          ))}
        </>
      );
      break;
    case 'crown': {
      const gold = { rough: 0.35, metal: 0.25, emissive: '#b45309', ei: 0.12 };
      body = (
        <>
          <Cyl c={c} rt={0.74} rb={0.7} h={0.34} p={[0, 0.75, 0]} open m={gold} />
          {[0, 72, 144, 216, 288].map(d => {
            const t = (d * PI) / 180;
            return (
              <group key={d}>
                <Cone c={c} rad={0.1} h={0.24} p={[Math.sin(t) * 0.73, 1.03, Math.cos(t) * 0.73]} m={gold} />
                <Ell c={c} s={0.05} p={[Math.sin(t) * 0.73, 1.17, Math.cos(t) * 0.73]} m={gold} />
              </group>
            );
          })}
          {[0, 72, -72].map(d => {
            const t = (d * PI) / 180;
            return <Ell key={d} c={a} s={[0.08, 0.08, 0.04]} p={[Math.sin(t) * 0.745, 0.75, Math.cos(t) * 0.745]} r={[0, t, 0]} m={{ rough: 0.2 }} />;
          })}
        </>
      );
      break;
    }
    default:
      return null;
  }
  const r = s.head.r;
  return (
    <group position={[0, (s.hatLift || 0) + (s.head.sy && s.head.sy < 1 ? 0 : 0), 0]} scale={r} rotation={tilt}>
      {body}
    </group>
  );
};

// ---------- face accessories (head frame, real units) ----------

export const FaceItem: React.FC<{ item: WearableItem; s: Spec }> = ({ item, s }) => {
  const c = item.color, a = item.accent || item.color;
  const r = s.head.r;
  if (item.id === 'glasses') {
    const R = Math.max(0.085, s.eyes.size * 1.9);
    const out = 0.03;
    const half = (r + out) * Math.sin((s.eyes.yaw * PI) / 180) * Math.cos((s.eyes.pitch * PI) / 180);
    const bridge = Math.max(0.03, 2 * (half - R));
    return (
      <>
        <Pair>{side => (
          <Surf r={r} yaw={side * s.eyes.yaw} pitch={s.eyes.pitch} out={out}>
            <Torus c={c} R={R} t={0.014} />
            <mesh geometry={circleGeo()} material={mat('#dbeafe', { opacity: 0.28, rough: 0.1 })} scale={R} />
            <Cyl c={c} rt={0.01} h={r * 0.55} p={[side * R, 0, -r * 0.27]} r={[PI / 2, 0, 0]} seg={8} />
          </Surf>
        )}</Pair>
        <Surf r={r} pitch={s.eyes.pitch} out={out + 0.01}><Cyl c={c} rt={0.011} h={bridge} r={[0, 0, PI / 2]} seg={8} /></Surf>
      </>
    );
  }
  if (item.id === 'headphones') {
    return (
      <>
        <Torus c={c} R={r * 1.07} t={0.035} arc={PI} p={[0, 0.02, 0]} />
        <Pair>{side => (
          <group position={[side * r * 1.0, 0, 0]} rotation={[0, 0, PI / 2]}>
            <Cyl c={c} rt={0.14} h={0.12} />
            <Cyl c={a} rt={0.09} h={0.13} />
          </group>
        )}</Pair>
      </>
    );
  }
  return null;
};

// ---------- tops (body frame) ----------

const LONG_SLEEVES = new Set(['hoodie', 'sweater', 'blazer', 'tux']);

export const TopItem: React.FC<{ item: WearableItem; s: Spec; accessory?: string | null }> = ({ item, s, accessory }) => {
  const c = item.color, a = item.accent || item.color;
  const quad = isQuad(s);
  const cs = clothesSpec(s);
  const b = cs.body;
  const n = neckOf(s);
  const collarF = 0.8;
  const body = (node: React.ReactNode) => <ClothesFrame s={s}>{node}</ClothesFrame>;
  switch (item.id) {
    case 'tee':
      return body(<><Band s={cs} from={-0.25} to={0.8} c={c} /><BodyRing s={cs} f={collarF} c={a} t={0.02} /></>);
    case 'stripes': {
      const cuts = [-0.25, -0.1, 0.05, 0.2, 0.35, 0.5, 0.65, 0.8];
      return body(<>{cuts.slice(0, -1).map((f, i) => <Band key={f} s={cs} from={f} to={cuts[i + 1]} c={i % 2 ? a : c} />)}<BodyRing s={cs} f={collarF} c={a} t={0.02} /></>);
    }
    case 'hoodie': {
      const py = b.y - 0.12 * b.ry;
      const sy = n.y - 0.12;
      return (
        <>
          {body(
            <>
              <Band s={cs} from={-0.4} to={0.84} c={c} />
              <BodyRing s={cs} f={-0.4} c={a} t={0.03} pad={0.04} />
              <RBox c={a} size={[b.rx * 0.95, b.ry * 0.34, 0.05]} rad={0.02} p={[0, py, frontZ(cs, py) + 0.005]} />
            </>,
          )}
          <NeckFrame s={s}>
            <Torus c={c} R={n.R * 1.05} t={0.09} p={[0, n.y - 0.02, -0.02]} r={[PI / 2 + 0.4, 0, 0]} s={[1, n.fz / Math.max(0.01, n.R), 1]} />
            <Pair>{side => <Cyl c={a} rt={0.012} h={0.16} p={[side * 0.06, sy, (quad ? n.fz : frontZ(s, sy, 0.06)) + 0.03]} seg={8} />}</Pair>
          </NeckFrame>
        </>
      );
    }
    case 'sweater':
      return body(
        <>
          <Band s={cs} from={-0.3} to={0.8} c={c} flat={false} />
          <Band s={cs} from={-0.38} to={-0.24} c={a} pad={0.065} />
          <Band s={cs} from={0.22} to={0.38} c={a} pad={0.05} />
          <BodyRing s={cs} f={collarF} c={a} t={0.035} />
        </>,
      );
    case 'blazer': {
      const y = b.y + 0.3 * b.ry;
      return body(
        <>
          <Band s={cs} from={-0.4} to={0.82} c={c} />
          <Ell c={a} s={[b.rx * 0.28, b.ry * 0.36, b.rz * 0.2]} p={[0, y, frontZ(cs, y) - b.rz * 0.12]} />
          {[0, -0.22].map(f => <Ell key={f} c="#d4af37" s={0.022} p={[0, b.y + f * b.ry, frontZ(cs, b.y + f * b.ry) + 0.012]} m={{ rough: 0.3 }} />)}
          <RBox c={a} size={[0.07, 0.035, 0.02]} rad={0.008} p={[-b.rx * 0.45, b.y + 0.25 * b.ry, frontZ(cs, b.y + 0.25 * b.ry, -b.rx * 0.45) + 0.01]} />
        </>,
      );
    }
    case 'cape': {
      const top = b.y + 0.7 * b.ry;
      // Bipeds: down to the ground. Quadrupeds: over the back, past the rump.
      const bottom = quad ? b.y - 1.05 * b.ry : 0.06;
      const h = top - bottom;
      const geo = cylGeo(b.rx * 0.85, b.rx * 1.5, h, 28, true, PI / 2, PI);
      return (
        <>
          {body(
            <>
              <group position={[0, (top + bottom) / 2, -0.03]} scale={[1, 1, b.rz / b.rx]}>
                <mesh geometry={geo} material={mat(c)} />
                <mesh geometry={geo} material={mat(a, { side: 'back' })} />
              </group>
              <BodyRing s={cs} f={0.7} c={c} t={0.035} pad={0.12} />
            </>,
          )}
          {!quad && <Pair>{side => <Ell c={a} s={0.04} p={[side * n.R * 0.55, n.y - 0.03, n.fz * 0.9]} m={{ rough: 0.3 }} />}</Pair>}
        </>
      );
    }
    case 'tux': {
      const y = b.y + 0.25 * b.ry;
      return (
        <>
          {body(
            <>
              <Band s={cs} from={-0.4} to={0.82} c={c} />
              <Ell c={a} s={[b.rx * 0.3, b.ry * 0.5, b.rz * 0.2]} p={[0, y, frontZ(cs, y) - b.rz * 0.12]} />
              {[0.1, -0.05].map(f => <Ell key={f} c="#111827" s={0.016} p={[0, b.y + f * b.ry, frontZ(cs, b.y + f * b.ry) + 0.03]} />)}
            </>,
          )}
          {accessory !== 'bowtie' && <Bowtie s={s} c="#111827" a="#1f2937" />}
        </>
      );
    }
    default:
      return null;
  }
};

/** Sleeve for paw arms (arm frame: pivot at the shoulder, arm hanging along -y). */
export const SleeveItem: React.FC<{ item: WearableItem; s: Spec }> = ({ item, s }) => {
  if (s.arms.kind !== 'paw' || item.id === 'cape') return null;
  const { r, len } = s.arms;
  const c = item.id === 'stripes' ? item.accent || item.color : item.color;
  if (LONG_SLEEVES.has(item.id)) {
    const cuff = item.id === 'sweater' || item.id === 'hoodie' ? item.accent || c : c;
    return (
      <>
        <Cyl c={c} rt={r * 1.38} rb={r * 1.3} h={len * 0.95} p={[0, -len * 0.42, 0]} />
        <Cyl c={cuff} rt={r * 1.36} h={len * 0.14} p={[0, -len * 0.88, 0]} />
      </>
    );
  }
  return <Cyl c={c} rt={r * 1.42} rb={r * 1.36} h={len * 0.45} p={[0, -len * 0.18, 0]} />;
};

// ---------- bottoms ----------

export const BottomItem: React.FC<{ item: WearableItem; s: Spec }> = props => (
  <ClothesFrame s={props.s}><BottomShell item={props.item} s={clothesSpec(props.s)} quad={isQuad(props.s)} /></ClothesFrame>
);

const BottomShell: React.FC<{ item: WearableItem; s: Spec; quad: boolean }> = ({ item, s, quad }) => {
  const c = item.color, a = item.accent || item.color;
  const b = s.body;
  if (item.id === 'skirt') {
    const hipY = b.y - 0.12 * b.ry;
    const hem = quad ? b.y - b.ry * 0.95 : Math.max(0.16, b.y - b.ry * 0.95);
    const h = Math.max(0.08, hipY - hem);
    return (
      <>
        <Band s={s} from={-1} to={-0.12} c={c} pad={0.03} />
        <group position={[0, (hipY + hem) / 2, 0]} scale={[1, 1, b.rz / b.rx]}>
          <mesh geometry={cylGeo(b.rx * 1.06, b.rx * 1.45, h, 14, true)} material={mat(c, { side: 'double', flat: true })} />
        </group>
        <BodyRing s={s} f={-0.12} c={a} t={0.028} pad={0.07} />
      </>
    );
  }
  return (
    <>
      <Band s={s} from={-1} to={-0.12} c={c} pad={0.05} />
      <BodyRing s={s} f={-0.12} c={a} t={0.025} pad={0.07} />
      {item.id === 'jeans' && <Ell c="#d4af37" s={0.018} p={[0, b.y - 0.2 * b.ry, frontZ(s, b.y - 0.2 * b.ry) + 0.03]} />}
    </>
  );
};

/** Trouser leg (leg frame: origin at the foot, leg along +y). */
export const PantsLeg: React.FC<{ item: WearableItem; s: Spec; side: number }> = ({ item, s, side }) => {
  const L = s.legs;
  if (!L || item.id === 'skirt') return null;
  const c = item.color, a = item.accent || item.color;
  const top = L.len + 2 * L.r + 0.06;
  const full = item.id !== 'shorts';
  const bottom = full ? L.r * 0.85 : top - (top - L.r) * 0.5;
  const h = top - bottom;
  return (
    <>
      <Cyl c={c} rt={L.r * 1.3} rb={L.r * 1.24} h={h} p={[0, (top + bottom) / 2, 0]} />
      {(item.id === 'jeans' || item.id === 'shorts') && <Cyl c={a} rt={L.r * 1.3} h={Math.min(0.035, h * 0.25)} p={[0, bottom + 0.015, 0]} />}
      {item.id === 'cargo' && <RBox c={a} size={[0.035, Math.min(0.09, h * 0.7), 0.09]} rad={0.012} p={[side * L.r * 1.28, (top + bottom) / 2, 0]} />}
    </>
  );
};

// ---------- shoes (foot frame: origin on the ground under the foot) ----------

const Flame: React.FC<{ c: string; k: number }> = ({ c, k }) => {
  const { animate } = useContext(AnimCtx);
  const ref = useRef<THREE.Group>(null);
  useFrame(state => {
    if (!animate || !ref.current) return;
    ref.current.scale.y = 0.8 + 0.35 * Math.abs(Math.sin(state.clock.elapsedTime * 22));
  });
  return (
    <group ref={ref} position={[0, 0.0, 0]}>
      <Cone c={c} rad={0.07 * k} h={0.18 * k} p={[0, -0.09 * k, 0]} r={[PI, 0, 0]} m={{ emissive: c, ei: 1.2 }} />
    </group>
  );
};

export const ShoeItem: React.FC<{ item: WearableItem; s: Spec; side: number }> = ({ item, s, side }) => {
  const c = item.color, a = item.accent || item.color;
  const k = (s.legs?.r ?? 0.1) / 0.1;
  switch (item.id) {
    case 'sneakers':
      return (
        <group scale={k}>
          <Ell c={c} s={[0.12, 0.085, 0.17]} p={[0, 0.075, 0.04]} />
          <Ell c="#e5e7eb" s={[0.126, 0.03, 0.176]} p={[0, 0.025, 0.04]} />
          <Ell c={a} s={[0.02, 0.04, 0.09]} p={[side * 0.108, 0.08, 0.03]} />
          {[0.08, 0.12].map(z => <Ell key={z} c={a} s={[0.05, 0.012, 0.018]} p={[0, 0.145, z]} />)}
        </group>
      );
    case 'boots':
    case 'rockets': {
      const metal = item.id === 'rockets' ? { rough: 0.3, metal: 0.3 } : undefined;
      return (
        <group scale={k}>
          <Cyl c={c} rt={0.12} rb={0.125} h={0.2} p={[0, 0.15, 0]} m={metal} />
          <Ell c={c} s={[0.125, 0.09, 0.17]} p={[0, 0.07, 0.05]} m={metal} />
          <Ell c={item.id === 'rockets' ? '#475569' : a} s={[0.13, 0.028, 0.18]} p={[0, 0.022, 0.04]} />
          <Torus c={a} R={0.12} t={0.025} p={[0, 0.25, 0]} r={[PI / 2, 0, 0]} m={metal} />
          {item.id === 'rockets' && <Flame c={a} k={1} />}
        </group>
      );
    }
    case 'slippers':
      return (
        <group scale={k}>
          <Ell c={c} s={[0.13, 0.095, 0.18]} p={[0, 0.08, 0.04]} m={{ rough: 1 }} />
          <Pair>{s2 => (
            <>
              <Ell c={a} s={[0.03, 0.08, 0.02]} p={[s2 * 0.045, 0.19, 0.12]} r={[-0.3, 0, -s2 * 0.25]} m={{ rough: 1 }} />
              <Ell c="#1d1a22" s={0.013} p={[s2 * 0.035, 0.13, 0.2]} />
            </>
          )}</Pair>
          <Ell c="#f4a3b0" s={0.016} p={[0, 0.11, 0.215]} />
        </group>
      );
    default:
      return null;
  }
};

// ---------- neck / chest / back accessories (body frame) ----------

export const Bowtie: React.FC<{ s: Spec; c: string; a: string }> = ({ s, c, a }) => {
  const n = neckOf(s);
  return (
    <NeckFrame s={s}>
      <group position={[0, n.y - 0.03, n.fz + 0.02]}>
        <Pair>{side => <Cone c={c} rad={0.07} h={0.12} p={[side * 0.065, 0, 0]} r={[0, 0, side * PI / 2]} s={[1, 1, 0.55]} />}</Pair>
        <Ell c={a} s={[0.035, 0.035, 0.03]} />
      </group>
    </NeckFrame>
  );
};

const Spinner: React.FC<{ speed: number; children: React.ReactNode }> = ({ speed, children }) => {
  const { animate } = useContext(AnimCtx);
  const ref = useRef<THREE.Group>(null);
  useFrame((_, dt) => { if (animate && ref.current) ref.current.rotation.y += dt * speed; });
  return <group ref={ref}>{children}</group>;
};

export const BodyAccessory: React.FC<{ item: WearableItem; s: Spec }> = ({ item, s }) => {
  const c = item.color, a = item.accent || item.color;
  const quad = isQuad(s);
  const n = neckOf(s);
  switch (item.id) {
    case 'bowtie':
      return <Bowtie s={s} c={c} a={a} />;
    case 'scarf': {
      const R = n.R + 0.035;
      return (
        <NeckFrame s={s}>
          <Torus c={c} R={R} t={0.075} p={[0, n.y, 0]} r={[PI / 2, 0, 0]} s={[1, Math.max(0.6, (n.fz + 0.035) / R), 1]} m={{ rough: 0.95 }} />
          <group position={[R * 0.45, n.y - (quad ? 0.12 : 0.2), n.fz + 0.06]} rotation={[quad ? -0.5 : 0.15, 0, 0.12]}>
            <RBox c={c} size={[0.13, 0.34, 0.05]} rad={0.02} m={{ rough: 0.95 }} />
            {[-0.06, -0.12].map(y => <RBox key={y} c={a} size={[0.135, 0.03, 0.055]} rad={0.01} p={[0, y, 0]} />)}
          </group>
        </NeckFrame>
      );
    }
    case 'medal': {
      if (quad) {
        // Hangs from a collar ribbon under the chin.
        return (
          <NeckFrame s={s}>
            <Torus c={a} R={n.R + 0.012} t={0.018} p={[0, n.y - 0.04, 0]} r={[PI / 2, 0, 0]} />
            <group position={[0, n.y - 0.1, n.fz + 0.05]} rotation={[PI / 2 - 0.5, 0, 0]}>
              <Cyl c={c} rt={0.085} h={0.03} m={{ rough: 0.3, metal: 0.25, emissive: '#b45309', ei: 0.15 }} />
              <mesh geometry={octaGeo()} material={mat(a)} position={[0, 0.02, 0]} scale={[0.04, 0.012, 0.04]} />
            </group>
          </NeckFrame>
        );
      }
      const y = n.y - 0.26;
      const z = Math.max(frontZ(s, y), 0.1) + 0.03;
      return (
        <>
          <Pair>{side => <RBox c={a} size={[0.035, 0.24, 0.012]} rad={0.005} p={[side * 0.055, n.y - 0.13, (n.fz + z) / 2 + 0.01]} r={[-0.25, 0, side * 0.32]} />}</Pair>
          <group position={[0, y, z]} rotation={[PI / 2 - 0.2, 0, 0]}>
            <Cyl c={c} rt={0.085} h={0.03} m={{ rough: 0.3, metal: 0.25, emissive: '#b45309', ei: 0.15 }} />
            <mesh geometry={octaGeo()} material={mat(a)} position={[0, 0.02, 0]} scale={[0.04, 0.012, 0.04]} />
          </group>
        </>
      );
    }
    case 'backpack': {
      const cs = clothesSpec(s);
      const b = cs.body;
      if (quad) {
        // Saddle pack on the back with a girth strap.
        return (
          <ClothesFrame s={s}>
            <RBox c={c} size={[b.rx * 1.1, b.ry * 0.62, 0.18]} rad={0.07} p={[0, -b.ry * 0.05, -b.rz - 0.04]} />
            <RBox c={a} size={[b.rx * 0.78, b.ry * 0.3, 0.07]} rad={0.03} p={[0, -b.ry * 0.05, -b.rz - 0.15]} />
            <BodyRing s={cs} f={0.2} c={a} t={0.03} pad={0.06} />
            <BodyRing s={cs} f={-0.3} c={a} t={0.03} pad={0.06} />
          </ClothesFrame>
        );
      }
      const sy = b.ry * Math.sqrt(1 - (0.15 / b.rx) ** 2) + 0.012;
      const sz = b.rz * Math.sqrt(1 - (0.15 / b.rx) ** 2) + 0.012;
      return (
        <>
          <RBox c={c} size={[b.rx * 1.15, b.ry * 1.1, 0.2]} rad={0.07} p={[0, b.y + 0.05, -b.rz - 0.06]} />
          <RBox c={a} size={[b.rx * 0.8, b.ry * 0.42, 0.08]} rad={0.035} p={[0, b.y - 0.08, -b.rz - 0.17]} />
          <Pair>{side => <Torus c={a} R={sy} t={0.034} p={[side * 0.15, b.y, 0]} r={[0, PI / 2, 0]} s={[sz / sy, 1, 1]} />}</Pair>
        </>
      );
    }
    case 'aura': {
      const b = s.body;
      return (
        <group position={[0, b.y + 0.3, b.z || 0]}>
          <Torus c={c} R={0.72} t={0.012} r={[PI / 2 + 0.3, 0, 0.2]} m={{ emissive: c, ei: 1 }} />
          <Torus c={a} R={0.62} t={0.01} r={[PI / 2 - 0.25, 0, -0.3]} m={{ emissive: a, ei: 1 }} />
          <Spinner speed={0.6}>
            {Array.from({ length: 8 }).map((_, i) => {
              const t = (i / 8) * PI * 2;
              return <mesh key={i} geometry={octaGeo()} material={mat(i % 2 ? a : c, { emissive: i % 2 ? a : c, ei: 0.9 })} position={[Math.cos(t) * 0.8, ((i % 3) - 1) * 0.35, Math.sin(t) * 0.8]} scale={0.045} />;
            })}
          </Spinner>
        </group>
      );
    }
    default:
      return null;
  }
};

export const isFaceAccessory = (id: string | null | undefined) => id === 'glasses' || id === 'headphones';
