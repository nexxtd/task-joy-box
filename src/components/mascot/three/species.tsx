import React, { useContext, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { MascotMood, MascotSpecies } from '../../../../shared/mascots';
import { Ell, Cone, Cyl, Torus, RBox, Surf, Pair } from './parts';
import { useFrame } from '@react-three/fiber';
import { taperTubeGeo, capsuleGeo, sphereGeo, cylGeo, octaGeo, geo, mat, DEG, type V3 } from './geom';
import { AnimCtx } from './wearables';
import { Cond, Live } from './layers';

/*
 * The eleven characters. Two rigs (see MascotModel):
 * - 'biped' (owl, octopus): upright ellipsoid body, head on top, two arms
 *   (wings / tentacles) and two legs.
 * - 'quad' (everything else): a real four-legged animal. The body ellipsoid
 *   lies horizontally (rz = half length), the "arms" are the front legs and
 *   the "legs" the hind legs, a neck tube joins body and head, and the tail
 *   hangs off the rump. The body is turned a little (yaw) so the silhouette
 *   reads, while the head turns back toward the viewer.
 * A Spec describes the proportions (which double as the anchor points
 * clothing attaches to) and the per-animal details (ears, snouts, tails...).
 * Units: 1 = roughly the character's head diameter; y is up, the character
 * faces +z, feet at y = 0.
 */

export interface Ctx { s: Spec; stage: number; mood: MascotMood; top: boolean; bottom: boolean; feet: boolean; hat: boolean }

export interface Spec {
  /** Rig: upright biped (default) or four-legged animal. */
  form?: 'biped' | 'quad';
  fur: string;
  light: string;
  dark: string;
  body: { rx: number; ry: number; rz: number; y: number; z?: number };
  head: { r: number; y: number; z?: number; sx?: number; sy?: number };
  eyes: { yaw: number; pitch: number; size: number; style: 'dot' | 'big' | 'owl' | 'cat'; iris?: string };
  /** Generic smile on the head; null when the animal draws its own mouth. */
  mouth: { pitch: number; w: number } | null;
  /** Arms (quad: front legs, pivot at the shoulder, hanging to the ground). */
  arms: { x: number; y: number; z?: number; len: number; r: number; color: string; paw?: string; kind: 'paw' | 'wing' | 'tentacle' };
  /** Legs (quad: hind legs), standing on the ground. */
  legs: { x: number; z?: number; len: number; r: number; color: string } | null;
  /** Quad: tube from the body to the head (also the anchor for neck accessories). */
  neck?: { pts: V3[]; r0: number; r1: number; color?: string };
  /** Quad: body turn (radians) and the head's counter-turn toward the viewer. */
  yaw?: number;
  headYaw?: number;
  /** Where shoes go when the animal has no legs ([x, z]). */
  feet?: Array<[number, number]>;
  tailAt?: V3;
  /** Extra lift for hats on animals with tall ears. */
  hatLift?: number;
  /** Flying animals hover above the ground, tuck their legs and drift around. */
  fly?: { height: number; drift: number };
  Head?: React.FC<Ctx>;
  Body?: React.FC<Ctx>;
  Tail?: React.FC<Ctx>;
}

const INK = '#1d1a22';
const PINK = '#f4a3b0';

// ---------- shared features ----------

/** Mouth for the current mood (always drawn by code, never exported to Blender). */
export const Smile: React.FC<{ p?: V3; w: number; mood: MascotMood; c?: string }> = ({ p, w, mood, c = '#3a2224' }) => {
  if (mood === 'cheer') {
    return (
      <Live>
        <group position={p}>
          <Ell c="#5a1f25" s={[w * 1.05, w * 0.85, w * 0.45]} />
          <Ell c="#f47b8f" s={[w * 0.66, w * 0.42, w * 0.4]} p={[0, -w * 0.35, w * 0.18]} />
        </group>
      </Live>
    );
  }
  const k = mood === 'sleepy' ? 0.7 : 1;
  return <Live><Torus c={c} R={w * k} t={w * 0.24} arc={Math.PI} p={p} r={[0, 0, Math.PI]} /></Live>;
};

const ConeEar: React.FC<{ side: number; x: number; y: number; z?: number; tilt: number; rad: number; h: number; c: string; inner?: string; tip?: string }> = ({ side, x, y, z = 0, tilt, rad, h, c, inner, tip }) => (
  <group position={[side * x, y, z]} rotation={[-0.08, 0, -side * tilt]} scale={[1, 1, 0.6]}>
    <Cone c={c} rad={rad} h={h} />
    {inner && <Cone c={inner} rad={rad * 0.6} h={h * 0.7} p={[0, -h * 0.1, rad * 0.5]} />}
    {tip && <Cone c={tip} rad={rad * 0.44} h={h * 0.32} p={[0, h * 0.35, 0]} />}
  </group>
);

const RoundEar: React.FC<{ side: number; x: number; y: number; z?: number; tilt?: number; rad: number; c: string; inner?: string }> = ({ side, x, y, z = 0, tilt = 0, rad, c, inner }) => (
  <group position={[side * x, y, z]} rotation={[0, 0, -side * tilt]}>
    <Ell c={c} s={[rad, rad * 1.05, rad * 0.55]} />
    {inner && <Ell c={inner} s={[rad * 0.62, rad * 0.66, rad * 0.36]} p={[0, -rad * 0.05, rad * 0.26]} />}
  </group>
);

const Whiskers: React.FC<{ c: string; x: number; y?: number; z?: number; len?: number }> = ({ c, x, y = 0, z = 0, len = 0.2 }) => (
  <Pair>{side => [0.16, 0, -0.16].map((a, i) => (
    <Cyl key={i} c={c} rt={0.0055} h={len} seg={6} p={[side * (x + len * 0.45), y + (1 - i) * 0.022, z]} r={[0, 0, Math.PI / 2 + side * a]} />
  ))}</Pair>
);

/** Lighter belly patch on the front of the body (hidden under clothes). */
const Belly: React.FC<Ctx & { c: string; w?: number; h?: number; dy?: number }> = ({ s, c, w = 0.68, h = 0.72, dy = -0.08, ...f }) => {
  const b = s.body;
  return <Cond k="bare" c={f}><Ell c={c} s={[b.rx * w, b.ry * h, b.rz * 0.34]} p={[0, b.y + dy * b.ry, b.rz * 0.72]} /></Cond>;
};

/** Chest patch high on the body (hidden under tops). */
const Chest: React.FC<Ctx & { c: string }> = ({ s, c, ...f }) => {
  const b = s.body;
  return <Cond k="notop" c={f}><Ell c={c} s={[b.rx * 0.6, b.ry * 0.62, b.rz * 0.3]} p={[0, b.y + b.ry * 0.22, b.rz * 0.7]} /></Cond>;
};

const Tube: React.FC<{ id: string; pts: V3[]; r0: number; r1: number; c: string; tip?: string }> = ({ id, pts, r0, r1, c, tip }) => {
  const g = taperTubeGeo(id, pts, r0, r1);
  const end = pts[pts.length - 1];
  return (
    <>
      <mesh geometry={g} material={mat(c)} />
      <Ell c={tip || c} s={r1 * (tip ? 1.15 : 1)} p={end} />
    </>
  );
};

// ---------- quadruped helpers ----------

interface QuadOpts {
  /** Body half width / half height / half length, centre height and z. */
  w: number; h: number; l: number; y: number; z?: number;
  leg: { r: number; color: string; paw?: string; spread?: number };
  head: Spec['head'];
  neck: { r: number; base?: V3; mid?: V3; color?: string };
  tailY?: number; tailZ?: number;
}

/** Builds the four-legged rig: horizontal body, front/hind legs, neck, tail anchor. */
function quadRig(o: QuadOpts): Pick<Spec, 'form' | 'body' | 'head' | 'arms' | 'legs' | 'neck' | 'tailAt' | 'yaw' | 'headYaw'> {
  const z = o.z ?? 0;
  const hip = o.y - o.h * 0.2;
  const x = o.leg.spread ?? o.w * 0.55;
  const r = o.leg.r;
  const H = o.head;
  const base: V3 = o.neck.base ?? [0, o.y + o.h * 0.4, z + o.l * 0.62];
  const top: V3 = [0, H.y - H.r * (H.sy ?? 1) * 0.5, (H.z ?? 0) - H.r * 0.25];
  const mid: V3 = o.neck.mid ?? [0, (base[1] + top[1]) / 2, (base[2] + top[2]) / 2];
  return {
    form: 'quad',
    body: { rx: o.w, ry: o.h, rz: o.l, y: o.y, z },
    head: H,
    arms: { kind: 'paw', x, y: hip, z: z + o.l * 0.55, len: hip - r, r, color: o.leg.color, paw: o.leg.paw },
    legs: { x, z: z - o.l * 0.55, len: hip - 2 * r, r, color: o.leg.color },
    neck: { pts: [base, mid, top], r0: o.neck.r, r1: o.neck.r * 0.85, color: o.neck.color },
    tailAt: [0, o.tailY ?? o.y + o.h * 0.3, o.tailZ ?? z - o.l * 0.9],
    yaw: -0.5,
    headYaw: 0.26,
  };
}

/** Lighter underside of a horizontal body (hidden under clothes). */
const Under: React.FC<Ctx & { c: string; w?: number }> = ({ s, c, w = 0.7, ...f }) => {
  const b = s.body;
  return <Cond k="bare" c={f}><Ell c={c} s={[b.rx * w, b.ry * 0.5, b.rz * 0.82]} p={[0, b.y - b.ry * 0.52, b.z || 0]} /></Cond>;
};

/** Chest bib on the front of a horizontal body (hidden under tops). */
const Bib: React.FC<Ctx & { c: string }> = ({ s, c, ...f }) => {
  const b = s.body;
  return <Cond k="notop" c={f}><Ell c={c} s={[b.rx * 0.62, b.ry * 0.62, b.rz * 0.3]} p={[0, b.y - b.ry * 0.05, (b.z || 0) + b.rz * 0.76]} /></Cond>;
};

/** Point on the top of a horizontal body at fraction t of its half length (+1 = chest). */
function backPoint(s: Spec, t: number, x = 0): V3 {
  const b = s.body;
  const d = Math.max(0, 1 - t * t - (x / b.rx) ** 2);
  return [x, b.y + b.ry * Math.sqrt(d), (b.z || 0) + t * b.rz];
}

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/** Cylinder between two points (bones, claws). */
const Bone: React.FC<{ a: V3; b: V3; r: number; r2?: number; c: string }> = ({ a, b, r, r2, c }) => {
  const { pos, quat, len } = useMemo(() => {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
    const d = vb.clone().sub(va);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
    return { pos: va.add(vb).multiplyScalar(0.5).toArray() as V3, quat: q, len: d.length() };
  }, [a, b]);
  return <mesh geometry={cylGeo(r2 ?? r, r, 1, 8)} material={mat(c)} position={pos} quaternion={quat} scale={[1, len, 1]} />;
};

// ---------- the animals ----------

const RP = { fur: '#c8552b', dark: '#3a1f1a', light: '#fff4e6', ring: '#efbf8a' };
const redPanda: Spec = {
  fur: RP.fur, light: RP.light, dark: RP.dark,
  ...quadRig({ w: 0.3, h: 0.27, l: 0.44, y: 0.52, z: -0.08, leg: { r: 0.085, color: RP.dark }, head: { r: 0.44, y: 1.04, z: 0.36, sx: 1.06 }, neck: { r: 0.17 }, tailY: 0.6 }),
  eyes: { yaw: 24, pitch: 6, size: 0.062, style: 'dot' },
  mouth: null,
  Head: ({ mood }) => (
    <>
      <Pair>{side => <RoundEar side={side} x={0.3} y={0.32} z={-0.02} tilt={0.45} rad={0.135} c={RP.light} inner="#6b2a17" />}</Pair>
      <Surf r={0.44} pitch={-16} out={-0.06}>
        <Ell c={RP.light} s={[0.17, 0.12, 0.15]} />
        <Ell c={INK} s={[0.048, 0.034, 0.03]} p={[0, 0.06, 0.135]} m={{ rough: 0.3 }} />
        <Smile p={[0, -0.032, 0.14]} w={0.028} mood={mood} />
      </Surf>
      <Pair>{side => (
        <>
          <Surf r={0.44} yaw={side * 24} pitch={25} out={-0.012}><Ell c={RP.light} s={[0.07, 0.045, 0.03]} /></Surf>
          <Surf r={0.44} yaw={side * 42} pitch={-12} out={-0.035}><Ell c={RP.light} s={[0.11, 0.09, 0.06]} /></Surf>
          <Surf r={0.44} yaw={side * 31} pitch={-8} out={-0.006}><Ell c="#8a2f14" s={[0.03, 0.065, 0.02]} /></Surf>
        </>
      )}</Pair>
    </>
  ),
  // Red pandas have a dark belly and legs.
  Body: ctx => <Under {...ctx} c={RP.dark} w={0.75} />,
  Tail: () => {
    const balls = useMemo(() => {
      const curve = new THREE.CatmullRomCurve3([[0, 0, 0], [0.1, 0.06, -0.24], [0.16, 0.28, -0.44], [0.1, 0.58, -0.54], [0, 0.82, -0.48]].map(p => new THREE.Vector3(...(p as V3))));
      const radii = [0.13, 0.16, 0.18, 0.19, 0.19, 0.18, 0.16, 0.14, 0.11];
      return radii.map((r, i) => ({ p: curve.getPointAt(i / (radii.length - 1)).toArray() as V3, r, c: i % 2 ? RP.ring : RP.fur }));
    }, []);
    return <>{balls.map((b, i) => <Ell key={i} c={i === balls.length - 1 ? RP.dark : b.c} s={b.r} p={b.p} />)}</>;
  },
};

const OT = { fur: '#8a5a3b', light: '#ecd5b0', dark: '#4a2f20' };
const otter: Spec = {
  fur: OT.fur, light: OT.light, dark: OT.dark,
  // Long, low, sinuous body on short legs; thick neck; long tapering tail.
  ...quadRig({ w: 0.25, h: 0.23, l: 0.56, y: 0.4, z: -0.06, leg: { r: 0.075, color: OT.dark }, head: { r: 0.4, y: 0.8, z: 0.55, sx: 1.04 }, neck: { r: 0.19 } }),
  eyes: { yaw: 27, pitch: 12, size: 0.056, style: 'dot' },
  mouth: null,
  Head: ({ mood }) => (
    <>
      <Pair>{side => <RoundEar side={side} x={0.29} y={0.22} z={-0.06} rad={0.07} c={OT.dark} inner="#6b4a35" />}</Pair>
      <Surf r={0.4} pitch={-14} out={-0.07}>
        <Ell c={OT.light} s={[0.21, 0.14, 0.16]} />
        <Ell c="#2b1a12" s={[0.064, 0.042, 0.036]} p={[0, 0.07, 0.14]} m={{ rough: 0.3 }} />
        <Smile p={[0, -0.035, 0.15]} w={0.03} mood={mood} />
        <Whiskers c="#4a3324" x={0.13} y={0.0} z={0.1} len={0.17} />
      </Surf>
    </>
  ),
  Body: ctx => <><Under {...ctx} c={OT.light} /><Bib {...ctx} c={OT.light} /></>,
  Tail: () => <Tube id="otter-q" pts={[[0, 0, 0], [0, -0.1, -0.22], [0, -0.2, -0.45], [0.04, -0.27, -0.7], [0.1, -0.29, -0.9]]} r0={0.12} r1={0.03} c={OT.fur} />,
};

const OW = { fur: '#8b6340', light: '#f1e2c4', dark: '#5a3d24', beak: '#f59e0b' };
const owl: Spec = {
  fur: OW.fur, light: OW.light, dark: OW.dark,
  // A bird: one round egg-shaped blob (head sunk into the body), folded wings, talons.
  body: { rx: 0.42, ry: 0.47, rz: 0.38, y: 0.56 },
  head: { r: 0.44, y: 1.1, sx: 1.08 },
  eyes: { yaw: 23, pitch: 4, size: 0.075, style: 'owl', iris: '#f59e0b' },
  mouth: null,
  arms: { x: 0.39, y: 0.92, len: 0.38, r: 0.1, color: OW.fur, kind: 'wing' },
  legs: { x: 0.14, len: 0.02, r: 0.065, color: OW.beak },
  tailAt: [0, 0.26, -0.32],
  Head: () => (
    <>
      <Pair>{side => (
        <>
          <Surf r={0.44} yaw={side * 23} pitch={4} out={-0.035}><Ell c={OW.light} s={[0.16, 0.16, 0.07]} /></Surf>
          <group position={[side * 0.25, 0.4, -0.02]} rotation={[0, 0, -side * 0.45]}>
            <Cone c={OW.fur} rad={0.075} h={0.22} />
            <Cone c={OW.dark} rad={0.035} h={0.08} p={[0, 0.08, 0]} />
          </group>
        </>
      )}</Pair>
      {/* Facial disc rim */}
      <Surf r={0.44} pitch={2} out={-0.06}><Torus c={OW.dark} R={0.3} t={0.025} arc={Math.PI} r={[0, 0, Math.PI]} s={[1.05, 0.95, 0.6]} /></Surf>
      <Surf r={0.44} pitch={-8} out={0}>
        <Cone c={OW.beak} rad={0.045} h={0.11} p={[0, 0, 0.03]} r={[Math.PI - 0.35, 0, 0]} />
      </Surf>
    </>
  ),
  Body: ctx => {
    const b = ctx.s.body;
    const spots: V3[] = [];
    {
      [[0.42, [-0.11, 0.11]], [0.54, [-0.16, 0, 0.16]], [0.66, [-0.1, 0.1]], [0.3, [-0.06, 0.06]]].forEach(([y, xs]) => (xs as number[]).forEach(x => {
        const yy = y as number;
        const d = 1 - ((yy - b.y) / b.ry) ** 2 - (x / b.rx) ** 2;
        spots.push([x, yy, b.rz * Math.sqrt(Math.max(0, d)) + 0.025]);
      }));
    }
    return (
      <>
        <Belly {...ctx} c={OW.light} w={0.72} h={0.78} />
        <Cond k="bare" c={ctx}>{spots.map((p, i) => <Torus key={i} c={OW.dark} R={0.026} t={0.007} arc={Math.PI} p={p} r={[0, 0, Math.PI]} />)}</Cond>
        {ctx.s.legs && <Cond k="nofeet" c={ctx}><Pair>{side => [-25, 0, 25].map(a => (
          <Ell key={a} c={OW.beak} s={[0.024, 0.02, 0.06]} p={[side * 0.14 + Math.sin(a * DEG) * 0.05, 0.02, 0.1 + Math.cos(a * DEG) * 0.03]} r={[0, a * DEG, 0]} />
        ))}</Pair></Cond>}
      </>
    );
  },
  // Fan of tail feathers.
  Tail: () => (
    <>
      {[-0.35, 0, 0.35].map(a => (
        <group key={a} rotation={[-0.4, a, 0]}>
          <Ell c={a === 0 ? OW.dark : OW.fur} s={[0.07, 0.03, 0.2]} p={[0, 0, -0.14]} />
        </group>
      ))}
    </>
  ),
};

const AX = { skin: '#f7a8c8', light: '#fde2ee', gill: '#e8487c', frond: '#f37aa3' };
const axolotl: Spec = {
  fur: AX.skin, light: AX.light, dark: AX.gill,
  // Flat salamander: low wide body, splayed stubby legs, broad head with gill fronds, finned tail.
  ...quadRig({ w: 0.3, h: 0.19, l: 0.46, y: 0.3, z: -0.04, leg: { r: 0.07, color: AX.skin, spread: 0.25 }, head: { r: 0.42, y: 0.56, z: 0.5, sx: 1.2, sy: 0.85 }, neck: { r: 0.2 } }),
  eyes: { yaw: 40, pitch: 10, size: 0.052, style: 'dot' },
  mouth: { pitch: -16, w: 0.12 },
  Head: () => (
    <Pair>{side => [40, 12, -16].map(p => (
      <Surf key={p} r={0.42} yaw={side * 78} pitch={p} out={-0.03}>
        <group rotation={[-0.25, -side * 0.55, 0]}>
          <mesh geometry={capsuleGeo(0.042, 0.16)} material={mat(AX.gill)} position={[0, 0, 0.1]} rotation={[Math.PI / 2, 0, 0]} />
          {[0.06, 0.12, 0.18].map(z => <Pair key={z}>{s2 => <Ell c={AX.frond} s={[0.045, 0.022, 0.05]} p={[s2 * 0.045, 0, z]} r={[0, -s2 * 0.6, 0]} />}</Pair>)}
          <Ell c={AX.frond} s={0.05} p={[0, 0, 0.22]} />
        </group>
      </Surf>
    ))}</Pair>
  ),
  Body: ctx => {
    const b = ctx.s.body;
    return (
      <>
        <Under {...ctx} c={AX.light} w={0.8} />
        {/* Dorsal fin along the back */}
        <Cond k="notop" c={ctx}><Ell c={AX.light} s={[0.02, 0.07, b.rz * 0.75]} p={[0, b.y + b.ry * 0.95, (b.z || 0) - 0.06]} /></Cond>
        {/* Little toes */}
        <Cond k="nofeet" c={ctx}>{([[1, 1], [-1, 1], [1, -1], [-1, -1]] as const).map(([sx, sz]) => [-0.035, 0, 0.035].map(dx => (
          <Ell key={sx + ':' + sz + ':' + dx} c={AX.skin} s={[0.018, 0.016, 0.04]} p={[sx * 0.25 + dx, 0.015, (b.z || 0) + sz * b.rz * 0.55 + 0.07]} r={[0, dx * 6, 0]} />
        )))}</Cond>
      </>
    );
  },
  Tail: () => (
    <>
      <Tube id="axolotl-q" pts={[[0, 0, 0], [0, 0, -0.25], [0.04, 0.03, -0.5], [0.1, 0.08, -0.72]]} r0={0.13} r1={0.025} c={AX.skin} />
      <Ell c={AX.light} s={[0.018, 0.14, 0.38]} p={[0.04, 0.05, -0.44]} r={[0, 0.12, 0]} />
    </>
  ),
};

const CO = { fur: '#e3893d', white: '#fff8ee', nose: '#2b1d16' };
const corgi: Spec = {
  fur: CO.fur, light: CO.white, dark: '#7a3e12',
  // Long loaf of a dog on tiny legs, huge ears, fluffy white chest, stubby tail.
  ...quadRig({ w: 0.31, h: 0.27, l: 0.52, y: 0.42, z: -0.06, leg: { r: 0.09, color: CO.fur, paw: CO.white }, head: { r: 0.44, y: 0.92, z: 0.48 }, neck: { r: 0.2 } }),
  eyes: { yaw: 26, pitch: 10, size: 0.062, style: 'dot' },
  mouth: null,
  hatLift: 0.04,
  Head: ({ mood }) => (
    <>
      <Pair>{side => <ConeEar side={side} x={0.27} y={0.38} z={-0.03} tilt={0.42} rad={0.15} h={0.36} c={CO.fur} inner={PINK} />}</Pair>
      <Surf r={0.44} pitch={-18} out={-0.06}>
        <Ell c={CO.white} s={[0.19, 0.13, 0.21]} />
        <Ell c={CO.nose} s={[0.06, 0.045, 0.04]} p={[0, 0.06, 0.19]} m={{ rough: 0.3 }} />
        <Smile p={[0, -0.04, 0.19]} w={0.03} mood={mood} />
        {mood === 'cheer' && <Live><Ell c="#f47b8f" s={[0.04, 0.02, 0.05]} p={[0, -0.09, 0.17]} r={[0.4, 0, 0]} /></Live>}
      </Surf>
      <Surf r={0.44} pitch={22} out={-0.03}><Ell c={CO.white} s={[0.06, 0.2, 0.05]} /></Surf>
    </>
  ),
  Body: ctx => <><Under {...ctx} c={CO.white} /><Bib {...ctx} c={CO.white} /></>,
  Tail: () => <Ell c={CO.white} s={[0.13, 0.12, 0.11]} p={[0, -0.02, 0.02]} />,
};

const CA = { fur: '#a3a7b3', stripe: '#6b7080', white: '#f8fafc' };
const cat: Spec = {
  fur: CA.fur, light: CA.white, dark: CA.stripe,
  // Slender cat on long legs, tabby stripes over the back, tail held up in a question mark.
  ...quadRig({ w: 0.25, h: 0.24, l: 0.44, y: 0.56, z: -0.04, leg: { r: 0.07, color: CA.fur, paw: CA.white }, head: { r: 0.44, y: 1.06, z: 0.38, sx: 1.05 }, neck: { r: 0.15 } }),
  eyes: { yaw: 25, pitch: 5, size: 0.07, style: 'cat', iris: '#9acd32' },
  mouth: null,
  hatLift: 0.03,
  Head: ({ mood }) => (
    <>
      <Pair>{side => (
        <>
          <ConeEar side={side} x={0.25} y={0.36} tilt={0.32} rad={0.14} h={0.26} c={CA.fur} inner={PINK} />
          <Surf r={0.44} yaw={side * 10} pitch={-17} out={-0.035}><Ell c={CA.white} s={[0.09, 0.07, 0.075]} /></Surf>
        </>
      )}</Pair>
      <Surf r={0.44} pitch={-9} out={0.005}><Cone c={PINK} rad={0.03} h={0.032} r={[Math.PI, 0, 0]} /></Surf>
      <Surf r={0.44} pitch={-17} out={0.03}>
        {mood === 'cheer'
          ? <Smile w={0.026} mood={mood} p={[0, -0.01, 0]} />
          : <Live><Pair>{side => <Torus c="#4b4f5c" R={0.021} t={0.0055} arc={Math.PI} p={[side * 0.021, 0, 0]} r={[0, 0, Math.PI]} />}</Pair></Live>}
      </Surf>
      <Surf r={0.44} pitch={-15} out={0.02}><Whiskers c={CA.white} x={0.08} len={0.22} /></Surf>
      {[-11, 0, 11].map(a => <Surf key={a} r={0.44} yaw={a} pitch={33} out={-0.008}><Ell c={CA.stripe} s={[0.016, 0.07, 0.02]} /></Surf>)}
    </>
  ),
  Body: ctx => (
    <>
      <Bib {...ctx} c={CA.white} />
      <Cond k="bare" c={ctx}>{[0.45, 0.12, -0.2, -0.5].map(t => {
        const p = backPoint(ctx.s, t);
        return <Ell key={t} c={CA.stripe} s={[ctx.s.body.rx * 0.8, 0.035, 0.045]} p={[0, p[1] - 0.025, p[2]]} r={[t * 0.9, 0, 0]} />;
      })}</Cond>
    </>
  ),
  Tail: () => <Tube id="cat-q" pts={[[0, 0, 0], [0.04, 0.08, -0.16], [0.08, 0.32, -0.26], [0.06, 0.6, -0.26], [-0.04, 0.76, -0.14]]} r0={0.07} r1={0.055} c={CA.fur} tip={CA.stripe} />,
};

const CP = { fur: '#a8743f', snout: '#b8844e', dark: '#5c3b1e', limb: '#8f5f30', nose: '#3b2414' };
const capybara: Spec = {
  fur: CP.fur, light: CP.snout, dark: CP.dark,
  // Big barrel body, stumpy legs, thick neck, boxy head, no tail.
  ...quadRig({ w: 0.36, h: 0.33, l: 0.5, y: 0.56, z: -0.06, leg: { r: 0.09, color: CP.limb }, head: { r: 0.42, y: 0.98, z: 0.46 }, neck: { r: 0.25 } }),
  eyes: { yaw: 33, pitch: 18, size: 0.048, style: 'dot' },
  mouth: null,
  Head: ({ mood, hat }) => (
    <>
      <Pair>{side => <RoundEar side={side} x={0.29} y={0.3} z={-0.08} rad={0.065} c={CP.dark} />}</Pair>
      <RBox c={CP.snout} size={[0.42, 0.32, 0.38]} rad={0.12} p={[0, -0.1, 0.32]} />
      <RBox c={CP.nose} size={[0.22, 0.09, 0.05]} rad={0.025} p={[0, -0.01, 0.5]} />
      <Pair>{side => <Ell c="#1d120a" s={[0.022, 0.014, 0.01]} p={[side * 0.05, -0.012, 0.528]} />}</Pair>
      <Smile p={[0, -0.15, 0.512]} w={0.035} mood={mood} />
      <Cond k="nohat" c={{ hat }}>
        <group position={[0.04, 0.45, 0]}>
          <Ell c="#f9b233" s={0.095} />
          <Ell c="#4caf50" s={[0.05, 0.015, 0.03]} p={[0.03, 0.095, 0]} r={[0, 0, 0.5]} />
        </group>
      </Cond>
    </>
  ),
  Body: ctx => <Under {...ctx} c={CP.snout} w={0.8} />,
};

const OC = { skin: '#9b6cf0', light: '#c9b2ff' };
const OCT_ANGLES = [40, -40, 100, -100, 155, -155];
const octopus: Spec = {
  fur: OC.skin, light: OC.light, dark: '#6d45c9',
  body: { rx: 0.36, ry: 0.27, rz: 0.34, y: 0.36 },
  head: { r: 0.5, y: 0.92, sy: 1.12 },
  eyes: { yaw: 24, pitch: -8, size: 0.08, style: 'big' },
  mouth: { pitch: -26, w: 0.045 },
  arms: { x: 0.3, y: 0.46, len: 0.32, r: 0.085, color: OC.skin, kind: 'tentacle' },
  legs: null,
  feet: [[-0.32, 0.38], [0.32, 0.38]],
  Head: () => (
    <>
      {[[40, 35], [-30, 45], [10, 62], [-58, 15], [65, 8], [-12, 28]].map(([y, p]) => (
        <Surf key={y + ':' + p} r={0.5} yaw={y} pitch={p} out={-0.012}><Ell c={OC.light} s={[0.06, 0.06, 0.025]} /></Surf>
      ))}
    </>
  ),
  Body: () => (
    <>
      {OCT_ANGLES.map(a => (
        <group key={a} rotation={[0, a * DEG, 0]}>
          <Tube id="oct-leg" pts={[[0, 0.22, 0.1], [0, 0.12, 0.32], [0, 0.05, 0.5], [0, 0.06, 0.64], [0, 0.16, 0.7]]} r0={0.1} r1={0.03} c={OC.skin} />
          {[0.32, 0.46, 0.58].map(z => <Ell key={z} c={OC.light} s={[0.03, 0.012, 0.03]} p={[0, z < 0.4 ? 0.05 : 0, z]} />)}
        </group>
      ))}
    </>
  ),
};

const BV = { fur: '#7d4f2e', light: '#d9b48a', limb: '#5b3a24', tail: '#4a3020', nose: '#2a1a10' };
const beaver: Spec = {
  fur: BV.fur, light: BV.light, dark: BV.limb,
  // Chunky rodent, short dark legs, buck teeth, flat scaly paddle tail on the ground.
  ...quadRig({ w: 0.34, h: 0.31, l: 0.46, y: 0.5, z: -0.04, leg: { r: 0.09, color: BV.limb }, head: { r: 0.43, y: 0.95, z: 0.44, sx: 1.04 }, neck: { r: 0.21 }, tailY: 0.24, tailZ: -0.44 }),
  eyes: { yaw: 27, pitch: 11, size: 0.058, style: 'dot' },
  mouth: null,
  Head: ({ mood }) => (
    <>
      <Pair>{side => <RoundEar side={side} x={0.3} y={0.27} z={-0.05} rad={0.065} c={BV.limb} inner="#3e2a1c" />}</Pair>
      <Surf r={0.43} pitch={-15} out={-0.06}>
        <Ell c={BV.light} s={[0.19, 0.13, 0.15]} />
        <Ell c={BV.nose} s={[0.07, 0.045, 0.04]} p={[0, 0.065, 0.135]} m={{ rough: 0.3 }} />
        {mood === 'cheer' ? <Smile p={[0, -0.04, 0.135]} w={0.03} mood={mood} /> : <Live><Torus c="#3a2224" R={0.03} t={0.007} arc={Math.PI} p={[0, -0.045, 0.14]} r={[0, 0, Math.PI]} /></Live>}
        <Pair>{side => <RBox c="#fffdf5" size={[0.042, 0.075, 0.025]} rad={0.012} p={[side * 0.023, -0.1, 0.115]} />}</Pair>
        <Whiskers c="#3e2a1c" x={0.14} y={0.02} z={0.09} len={0.15} />
      </Surf>
    </>
  ),
  Body: ctx => <Under {...ctx} c={BV.light} />,
  Tail: () => (
    <group rotation={[-0.12, 0, 0]}>
      <RBox c={BV.tail} size={[0.34, 0.06, 0.52]} rad={0.03} p={[0, 0, -0.3]} />
      {[-0.16, -0.3, -0.44].map(z => <RBox key={z} c="#33200f" size={[0.345, 0.064, 0.012]} rad={0.004} p={[0, 0, z]} />)}
      <RBox c="#33200f" size={[0.012, 0.064, 0.48]} rad={0.004} p={[0, 0, -0.3]} />
    </group>
  ),
};

const FX = { fur: '#ec7a2e', white: '#fffaf2', dark: '#2f2420' };
const fox: Spec = {
  fur: FX.fur, light: FX.white, dark: FX.dark,
  // Lean fox on slim black "socks", pointed muzzle, big bushy white-tipped tail.
  ...quadRig({ w: 0.24, h: 0.24, l: 0.44, y: 0.6, z: -0.04, leg: { r: 0.065, color: FX.dark }, head: { r: 0.43, y: 1.1, z: 0.38, sx: 1.06 }, neck: { r: 0.15 } }),
  eyes: { yaw: 26, pitch: 10, size: 0.06, style: 'dot' },
  mouth: null,
  hatLift: 0.04,
  Head: ({ mood }) => (
    <>
      <Pair>{side => (
        <>
          <ConeEar side={side} x={0.26} y={0.37} z={-0.02} tilt={0.36} rad={0.14} h={0.34} c={FX.fur} inner={FX.white} tip={FX.dark} />
          <Surf r={0.43} yaw={side * 32} pitch={-16} out={-0.045}><Ell c={FX.white} s={[0.13, 0.1, 0.08]} /></Surf>
        </>
      )}</Pair>
      <Surf r={0.43} pitch={-16} out={-0.08}>
        <Ell c={FX.white} s={[0.14, 0.11, 0.27]} />
        <Ell c={FX.dark} s={[0.05, 0.04, 0.035]} p={[0, 0.04, 0.265]} m={{ rough: 0.3 }} />
        <Smile p={[0, -0.04, 0.22]} w={0.026} mood={mood} />
      </Surf>
    </>
  ),
  Body: ctx => <><Under {...ctx} c={FX.white} w={0.6} /><Bib {...ctx} c={FX.white} /></>,
  Tail: () => (
    <>
      <Ell c={FX.fur} s={[0.17, 0.17, 0.42]} p={[0, 0.06, -0.36]} r={[0.35, 0, 0]} />
      <Ell c={FX.fur} s={[0.2, 0.2, 0.26]} p={[0, 0.0, -0.46]} r={[0.3, 0, 0]} />
      <Ell c={FX.white} s={[0.15, 0.15, 0.17]} p={[0, -0.12, -0.72]} r={[0.35, 0, 0]} />
    </>
  ),
};

// ---------- dragon ----------

const DR = { scale: '#3fae6a', belly: '#f5d77a', dark: '#256e43', wing: '#7fd3a0', horn: '#fff1cf', spike: '#f59e0b' };
const DR_HEAD = 0.38;
const DR_NECK: V3[] = [[0, 0.76, 0.18], [0, 1.06, 0.32], [0, 1.25, 0.43]];
const DR_TAIL: V3[] = [[0, 0, 0], [0, -0.1, -0.25], [0.06, -0.26, -0.47], [0.2, -0.4, -0.62], [0.4, -0.46, -0.66]];

/** Bat-wing membrane (x outward, y up), scalloped between the finger tips. */
const wingGeo = () => geo('dragon-wing', () => {
  const sh = new THREE.Shape();
  sh.moveTo(0, 0.04);
  sh.lineTo(0.3, 0.42);
  sh.lineTo(0.78, 0.5);
  sh.quadraticCurveTo(0.6, 0.32, 0.72, 0.1);
  sh.quadraticCurveTo(0.52, 0.06, 0.46, -0.14);
  sh.quadraticCurveTo(0.24, -0.04, 0.02, -0.08);
  sh.closePath();
  return new THREE.ShapeGeometry(sh, 8);
});
const WING_TIPS: V3[] = [[0.78, 0.5, 0], [0.72, 0.1, 0], [0.46, -0.14, 0]];
const WRIST: V3 = [0.3, 0.42, 0];

/** One wing (right side; mirror for the left). Beats up and down in flight. */
const DragonWing: React.FC<{ side: 1 | -1; flying?: boolean }> = ({ side, flying }) => {
  const { animate } = useContext(AnimCtx);
  const fold = useRef<THREE.Group>(null);
  const flap = useRef<THREE.Group>(null);
  useFrame(state => {
    if (!animate) return;
    const t = state.clock.elapsedTime;
    if (flying) {
      // Big, slightly uneven downstrokes so it reads as real flight.
      const beat = Math.sin(t * 5.2);
      if (flap.current) flap.current.rotation.z = 0.32 + 0.62 * beat + 0.12 * Math.sin(t * 10.4);
      if (fold.current) fold.current.rotation.y = 0.12 - 0.18 * Math.max(0, -beat);
    } else if (fold.current) {
      fold.current.rotation.y = 0.35 + 0.18 * Math.sin(t * 2.4 + (side > 0 ? 0 : 0.3));
    }
  });
  return (
    <group scale={[side, 1, 1]}>
      <group position={[0.15, flying ? 0.86 : 0.9, flying ? 0.0 : 0.06]}>
        <group ref={flap} rotation={[0.15, 0, flying ? 0.5 : 0.42]} scale={flying ? 1.65 : 1.2}>
          <group ref={fold} rotation={[0, flying ? 0.12 : 0.35, 0]}>
            <mesh geometry={wingGeo()} material={mat(DR.wing, { side: 'double' })} position={[0, 0, -0.005]} />
            <Bone a={[0, 0, 0]} b={WRIST} r={0.03} r2={0.022} c={DR.dark} />
            {WING_TIPS.map((t, i) => <Bone key={i} a={WRIST} b={t} r={0.016} r2={0.008} c={DR.dark} />)}
            <Cone c={DR.horn} rad={0.022} h={0.07} p={[0.31, 0.47, 0]} r={[0, 0, -0.3]} />
          </group>
        </group>
      </group>
    </group>
  );
};

const dragon: Spec = {
  fur: DR.scale, light: DR.belly, dark: DR.dark,
  // A proper four-legged dragon: long neck, horned head with a snout, spiky
  // back ridge, bat wings and a long tail ending in a spade. It never stands
  // still: it hovers, beats its wings and loops around the stage.
  ...quadRig({ w: 0.32, h: 0.3, l: 0.55, y: 0.64, z: -0.14, leg: { r: 0.1, color: DR.scale, paw: DR.dark }, head: { r: DR_HEAD, y: 1.42, z: 0.5 }, neck: { r: 0.17 } }),
  neck: { pts: DR_NECK, r0: 0.17, r1: 0.14 },
  fly: { height: 0.3, drift: 0.34 },
  eyes: { yaw: 30, pitch: 16, size: 0.064, style: 'cat', iris: '#f5b301' },
  mouth: null,
  hatLift: 0.03,
  Head: ({ mood }) => (
    <>
      {/* Curved horns swept back */}
      <Pair>{side => (
        <group position={[side * 0.16, 0.24, -0.08]} rotation={[0, 0, -side * 0.3]}>
          <Tube id="dragon-horn" pts={[[0, 0, 0], [0, 0.1, -0.05], [0, 0.18, -0.17], [0, 0.2, -0.3]]} r0={0.055} r1={0.012} c={DR.horn} />
        </group>
      )}</Pair>
      {/* Ear frills */}
      <Pair>{side => (
        <group position={[side * 0.35, 0.06, -0.08]} rotation={[0.3, 0, -side * 1.2]} scale={[1, 1, 0.3]}>
          <Cone c={DR.wing} rad={0.08} h={0.2} />
        </group>
      )}</Pair>
      {/* Brow ridges */}
      <Pair>{side => <Surf r={DR_HEAD} yaw={side * 30} pitch={30} out={-0.03}><Ell c={DR.dark} s={[0.08, 0.025, 0.05]} r={[0, 0, side * 0.25]} /></Surf>}</Pair>
      {/* Spines down the back of the head */}
      {[40, 70].map(p => (
        <Surf key={p} r={DR_HEAD} yaw={180} pitch={p} out={-0.02}><Cone c={DR.spike} rad={0.035} h={0.1} r={[Math.PI / 2, 0, 0]} /></Surf>
      ))}
      {/* Long snout: upper jaw, lighter lower jaw, nostrils, fangs */}
      <Surf r={DR_HEAD} pitch={-14} out={-0.12}>
        <Ell c={DR.scale} s={[0.2, 0.15, 0.3]} />
        <Ell c={DR.belly} s={[0.17, 0.08, 0.25]} p={[0, -0.08, 0.01]} />
        <Pair>{side => (
          <>
            <Ell c={DR.dark} s={[0.035, 0.03, 0.03]} p={[side * 0.07, 0.09, 0.24]} />
            <Ell c="#123d24" s={[0.018, 0.012, 0.012]} p={[side * 0.07, 0.11, 0.265]} />
            <Cone c="#ffffff" rad={0.016} h={0.045} p={[side * 0.08, -0.07, 0.22]} r={[Math.PI, 0, 0]} />
          </>
        )}</Pair>
        <Smile p={[0, -0.06, 0.255]} w={0.04} mood={mood} />
      </Surf>
    </>
  ),
  Body: ctx => {
    const s = ctx.s;
    const b = s.body;
    const n = DR_NECK;
    // Throat plates along the front of the neck, spikes along its back.
    const along = (t: number, side: 1 | -1, k: number): V3 => {
      const i = t < 0.5 ? 0 : 1;
      const u = t < 0.5 ? t * 2 : (t - 0.5) * 2;
      const a = n[i], c = n[i + 1];
      const dy = c[1] - a[1], dz = c[2] - a[2];
      const L = Math.hypot(dy, dz);
      return [0, a[1] + dy * u + side * (-dz / L) * k, a[2] + dz * u + side * (dy / L) * k];
    };
    return (
      <>
        <Under {...ctx} c={DR.belly} w={0.66} />
        <Cond k="notop" c={ctx}>{[0.15, 0.4, 0.65, 0.88].map(t => <Ell key={t} c={DR.belly} s={[0.12, 0.045, 0.05]} p={along(t, 1, 0.125)} r={[-0.45, 0, 0]} />)}</Cond>
        {[0.2, 0.5, 0.8].map(t => <Cone key={t} c={DR.spike} rad={0.04} h={0.11} p={along(t, -1, 0.15)} r={[-0.9, 0, 0]} />)}
        <Cond k="notop" c={ctx}>{[0.62, 0.32, 0.02, -0.28, -0.58].map((t, i) => (
          <Cone key={t} c={DR.spike} rad={0.055 - i * 0.004} h={0.15 - i * 0.012} p={add(backPoint(s, t), [0, 0.05, 0])} r={[-0.35, 0, 0]} />
        ))}</Cond>
        {/* Claws (tucked away in flight) */}
        {!s.fly && <Cond k="nofeet" c={ctx}>{([[1, 1], [-1, 1], [1, -1], [-1, -1]] as const).map(([sx, sz]) => [-0.04, 0, 0.04].map(dx => (
          <Cone key={sx + ':' + sz + ':' + dx} c={DR.horn} rad={0.016} h={0.05} p={[sx * (s.arms.x) + dx, 0.025, (b.z || 0) + sz * b.rz * 0.55 + 0.1]} r={[Math.PI / 2, 0, 0]} />
        )))}</Cond>}
        {/* Wings flap and fold, so they stay live in code. */}
        <Live>
          <DragonWing side={1} flying={!!s.fly} />
          <DragonWing side={-1} flying={!!s.fly} />
        </Live>
      </>
    );
  },
  Tail: () => {
    const { spikes, tip, yaw } = useMemo(() => {
      const curve = new THREE.CatmullRomCurve3(DR_TAIL.map(p => new THREE.Vector3(...p)));
      const end = curve.getPointAt(1), tan = curve.getTangentAt(1);
      return {
        spikes: [0.15, 0.35, 0.55, 0.75].map(t => {
          const p = curve.getPointAt(t);
          const r = 0.15 + (0.035 - 0.15) * t;
          return { p: [p.x, p.y + r * 0.85, p.z] as V3, k: 1 - t * 0.6 };
        }),
        tip: end.clone().addScaledVector(tan, 0.1).toArray() as V3,
        yaw: Math.atan2(tan.x, tan.z),
      };
    }, []);
    return (
      <>
        <Tube id="dragon-q" pts={DR_TAIL} r0={0.15} r1={0.035} c={DR.scale} />
        {spikes.map((sp, i) => <Cone key={i} c={DR.spike} rad={0.045 * sp.k} h={0.12 * sp.k} p={sp.p} r={[-0.4, 0, 0]} />)}
        <mesh geometry={octaGeo()} material={mat(DR.spike)} position={tip} rotation={[0, yaw, 0]} scale={[0.12, 0.03, 0.15]} />
      </>
    );
  },
};

export const SPECS: Record<MascotSpecies, Spec> = {
  'red-panda': redPanda, otter, owl, axolotl, corgi, cat, capybara, octopus, beaver, fox, dragon,
};

export function specFor(id: string | null | undefined): Spec {
  return SPECS[(id || 'red-panda') as MascotSpecies] || redPanda;
}

/** Eye (facing +z at the origin) in the given style and mood. */
export const Eye: React.FC<{ s: Spec; mood: MascotMood; sparkle?: boolean }> = ({ s, mood, sparkle }) => {
  const z = s.eyes.size;
  if (mood === 'cheer') return <Torus c={INK} R={z * 0.85} t={z * 0.26} arc={Math.PI} p={[0, -z * 0.3, 0]} />;
  const sy = mood === 'sleepy' ? 0.22 : mood === 'focus' ? 0.72 : 1;
  const hl = <Ell c="#ffffff" s={z * (sparkle ? 0.36 : 0.3)} p={[z * 0.32, z * 0.42 * sy, z * 0.5]} m={{ rough: 0.2 }} />;
  const hl2 = sparkle ? <Ell c="#ffffff" s={z * 0.14} p={[-z * 0.3, -z * 0.35 * sy, z * 0.5]} m={{ rough: 0.2 }} /> : null;
  if (s.eyes.style === 'big' || s.eyes.style === 'owl') {
    return (
      <group scale={[1, sy, 1]}>
        <Ell c={s.eyes.style === 'owl' ? s.eyes.iris || '#f59e0b' : '#ffffff'} s={[z * 1.45, z * 1.5, z * 0.6]} m={{ rough: 0.3 }} />
        <Ell c={INK} s={[z * 0.82, z * 0.9, z * 0.5]} p={[0, 0, z * 0.32]} m={{ rough: 0.25 }} />
        <group position={[0, 0, z * 0.15]}>{hl}{hl2}</group>
      </group>
    );
  }
  if (s.eyes.style === 'cat') {
    return (
      <group scale={[1, sy, 1]}>
        <Ell c={s.eyes.iris || '#9acd32'} s={[z * 1.05, z * 1.2, z * 0.55]} m={{ rough: 0.3 }} />
        <Ell c={INK} s={[z * 0.3, z * 0.95, z * 0.32]} p={[0, 0, z * 0.32]} />
        {hl}{hl2}
      </group>
    );
  }
  return (
    <group scale={[1, sy, 1]}>
      <Ell c={INK} s={[z, z * 1.18, z * 0.55]} m={{ rough: 0.25 }} />
      {hl}{hl2}
    </group>
  );
};

export { sphereGeo };
