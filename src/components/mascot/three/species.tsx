import React, { useMemo } from 'react';
import * as THREE from 'three';
import type { MascotMood, MascotSpecies } from '../../../../shared/mascots';
import { Ell, Cone, Cyl, Torus, RBox, Surf, Pair } from './parts';
import { taperTubeGeo, capsuleGeo, sphereGeo, mat, DEG, type V3 } from './geom';

/*
 * The eleven characters. Every animal uses the same rig (see MascotModel): an
 * ellipsoid body, a sphere head, two arms and two legs. A Spec describes the
 * proportions (which double as the anchor points clothing attaches to) and
 * the per-animal details (ears, snouts, tails...). Units: 1 = roughly the
 * character's head diameter; y is up, the character faces +z, feet at y = 0.
 */

export interface Ctx { s: Spec; stage: number; mood: MascotMood; top: boolean; bottom: boolean; feet: boolean; hat: boolean }

export interface Spec {
  fur: string;
  light: string;
  dark: string;
  body: { rx: number; ry: number; rz: number; y: number };
  head: { r: number; y: number; z?: number; sx?: number; sy?: number };
  eyes: { yaw: number; pitch: number; size: number; style: 'dot' | 'big' | 'owl' | 'cat'; iris?: string };
  /** Generic smile on the head; null when the animal draws its own mouth. */
  mouth: { pitch: number; w: number } | null;
  arms: { x: number; y: number; len: number; r: number; color: string; paw?: string; kind: 'paw' | 'wing' | 'tentacle' };
  legs: { x: number; len: number; r: number; color: string } | null;
  /** Where shoes go when the animal has no legs ([x, z]). */
  feet?: Array<[number, number]>;
  tailAt?: V3;
  /** Extra lift for hats on animals with tall ears. */
  hatLift?: number;
  Head?: React.FC<Ctx>;
  Body?: React.FC<Ctx>;
  Tail?: React.FC<Ctx>;
}

const INK = '#1d1a22';
const PINK = '#f4a3b0';

// ---------- shared features ----------

export const Smile: React.FC<{ p?: V3; w: number; mood: MascotMood; c?: string }> = ({ p, w, mood, c = '#3a2224' }) => {
  if (mood === 'cheer') {
    return (
      <group position={p}>
        <Ell c="#5a1f25" s={[w * 1.05, w * 0.85, w * 0.45]} />
        <Ell c="#f47b8f" s={[w * 0.66, w * 0.42, w * 0.4]} p={[0, -w * 0.35, w * 0.18]} />
      </group>
    );
  }
  const k = mood === 'sleepy' ? 0.7 : 1;
  return <Torus c={c} R={w * k} t={w * 0.24} arc={Math.PI} p={p} r={[0, 0, Math.PI]} />;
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
const Belly: React.FC<Ctx & { c: string; w?: number; h?: number; dy?: number }> = ({ s, c, w = 0.68, h = 0.72, dy = -0.08, top, bottom }) => {
  if (top || bottom) return null;
  const b = s.body;
  return <Ell c={c} s={[b.rx * w, b.ry * h, b.rz * 0.34]} p={[0, b.y + dy * b.ry, b.rz * 0.72]} />;
};

/** Chest patch high on the body (hidden under tops). */
const Chest: React.FC<Ctx & { c: string }> = ({ s, c, top }) => {
  if (top) return null;
  const b = s.body;
  return <Ell c={c} s={[b.rx * 0.6, b.ry * 0.62, b.rz * 0.3]} p={[0, b.y + b.ry * 0.22, b.rz * 0.7]} />;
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

// ---------- the animals ----------

const RP = { fur: '#c8552b', dark: '#3a1f1a', light: '#fff4e6', ring: '#efbf8a' };
const redPanda: Spec = {
  fur: RP.fur, light: RP.light, dark: RP.dark,
  body: { rx: 0.36, ry: 0.38, rz: 0.32, y: 0.6 },
  head: { r: 0.44, y: 1.28, sx: 1.06 },
  eyes: { yaw: 24, pitch: 6, size: 0.062, style: 'dot' },
  mouth: null,
  arms: { x: 0.3, y: 0.86, len: 0.26, r: 0.085, color: RP.dark, kind: 'paw' },
  legs: { x: 0.16, len: 0.14, r: 0.1, color: RP.dark },
  tailAt: [0, 0.34, -0.24],
  Head: ({ mood }) => (
    <>
      <Pair>{side => <RoundEar side={side} x={0.3} y={0.32} z={-0.02} tilt={0.45} rad={0.135} c={RP.light} inner="#6b2a17" />}</Pair>
      <Surf r={0.44} pitch={-16} out={-0.06}>
        <Ell c={RP.light} s={[0.17, 0.12, 0.13]} />
        <Ell c={INK} s={[0.048, 0.034, 0.03]} p={[0, 0.06, 0.115]} m={{ rough: 0.3 }} />
        <Smile p={[0, -0.032, 0.122]} w={0.028} mood={mood} />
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
  body: { rx: 0.34, ry: 0.42, rz: 0.3, y: 0.62 },
  head: { r: 0.42, y: 1.28, sx: 1.04 },
  eyes: { yaw: 27, pitch: 10, size: 0.058, style: 'dot' },
  mouth: null,
  arms: { x: 0.28, y: 0.86, len: 0.26, r: 0.08, color: OT.dark, kind: 'paw' },
  legs: { x: 0.15, len: 0.14, r: 0.095, color: OT.dark },
  tailAt: [0, 0.3, -0.22],
  Head: ({ mood }) => (
    <>
      <Pair>{side => <RoundEar side={side} x={0.3} y={0.24} z={-0.04} rad={0.075} c={OT.dark} inner="#6b4a35" />}</Pair>
      <Surf r={0.42} pitch={-14} out={-0.07}>
        <Ell c={OT.light} s={[0.22, 0.15, 0.15]} />
        <Ell c="#2b1a12" s={[0.066, 0.042, 0.036]} p={[0, 0.07, 0.125]} m={{ rough: 0.3 }} />
        <Smile p={[0, -0.035, 0.14]} w={0.03} mood={mood} />
        <Whiskers c="#4a3324" x={0.13} y={0.0} z={0.09} len={0.17} />
      </Surf>
    </>
  ),
  Body: ctx => <Belly {...ctx} c={OT.light} />,
  Tail: () => <Tube id="otter" pts={[[0, 0, 0], [0, -0.12, -0.22], [0, -0.2, -0.48], [0, -0.18, -0.74], [0, -0.08, -0.92]]} r0={0.11} r1={0.035} c={OT.fur} />,
};

const OW = { fur: '#8b6340', light: '#f1e2c4', dark: '#5a3d24', beak: '#f59e0b' };
const owl: Spec = {
  fur: OW.fur, light: OW.light, dark: OW.dark,
  body: { rx: 0.4, ry: 0.42, rz: 0.36, y: 0.6 },
  head: { r: 0.44, y: 1.24, sx: 1.08 },
  eyes: { yaw: 23, pitch: 4, size: 0.075, style: 'owl', iris: '#f59e0b' },
  mouth: null,
  arms: { x: 0.37, y: 0.88, len: 0.3, r: 0.09, color: OW.fur, kind: 'wing' },
  legs: { x: 0.14, len: 0.02, r: 0.065, color: OW.beak },
  tailAt: [0, 0.3, -0.3],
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
      <Surf r={0.44} pitch={-8} out={0}>
        <Cone c={OW.beak} rad={0.045} h={0.11} p={[0, 0, 0.03]} r={[Math.PI - 0.35, 0, 0]} />
      </Surf>
    </>
  ),
  Body: ctx => {
    const b = ctx.s.body;
    const spots: V3[] = [];
    if (!ctx.top && !ctx.bottom) {
      [[0.5, [-0.11, 0.11]], [0.6, [-0.16, 0, 0.16]], [0.7, [-0.1, 0.1]]].forEach(([y, xs]) => (xs as number[]).forEach(x => {
        const yy = y as number;
        const d = 1 - ((yy - b.y) / b.ry) ** 2 - (x / b.rx) ** 2;
        spots.push([x, yy, b.rz * Math.sqrt(Math.max(0, d)) + 0.025]);
      }));
    }
    return (
      <>
        <Belly {...ctx} c={OW.light} w={0.72} h={0.78} />
        {spots.map((p, i) => <Ell key={i} c={OW.dark} s={[0.03, 0.018, 0.012]} p={p} />)}
        {!ctx.feet && ctx.s.legs && <Pair>{side => [-25, 0, 25].map(a => (
          <Ell key={a} c={OW.beak} s={[0.024, 0.02, 0.06]} p={[side * 0.14 + Math.sin(a * DEG) * 0.05, 0.02, 0.05 + Math.cos(a * DEG) * 0.03]} r={[0, a * DEG, 0]} />
        ))}</Pair>}
      </>
    );
  },
  Tail: () => <Ell c={OW.dark} s={[0.16, 0.05, 0.17]} p={[0, 0, -0.05]} r={[0.6, 0, 0]} />,
};

const AX = { skin: '#f7a8c8', light: '#fde2ee', gill: '#e8487c', frond: '#f37aa3' };
const axolotl: Spec = {
  fur: AX.skin, light: AX.light, dark: AX.gill,
  body: { rx: 0.34, ry: 0.36, rz: 0.3, y: 0.56 },
  head: { r: 0.42, y: 1.2, sx: 1.2, sy: 0.92 },
  eyes: { yaw: 38, pitch: 8, size: 0.052, style: 'dot' },
  mouth: { pitch: -14, w: 0.1 },
  arms: { x: 0.29, y: 0.78, len: 0.16, r: 0.08, color: AX.skin, kind: 'paw' },
  legs: { x: 0.15, len: 0.07, r: 0.09, color: AX.skin },
  tailAt: [0, 0.3, -0.2],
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
  Body: ctx => (
    <>
      <Belly {...ctx} c={AX.light} />
      {!ctx.top && <Ell c={AX.light} s={[0.025, 0.16, 0.26]} p={[0, 0.72, -0.22]} />}
    </>
  ),
  Tail: () => (
    <>
      <Tube id="axolotl" pts={[[0, 0, 0], [0, 0, -0.25], [0, 0.05, -0.5], [0, 0.14, -0.72]]} r0={0.12} r1={0.025} c={AX.skin} />
      <Ell c={AX.light} s={[0.018, 0.15, 0.36]} p={[0, 0.08, -0.45]} />
    </>
  ),
};

const CO = { fur: '#e3893d', white: '#fff8ee', nose: '#2b1d16' };
const corgi: Spec = {
  fur: CO.fur, light: CO.white, dark: '#7a3e12',
  body: { rx: 0.37, ry: 0.36, rz: 0.33, y: 0.5 },
  head: { r: 0.44, y: 1.14 },
  eyes: { yaw: 26, pitch: 8, size: 0.062, style: 'dot' },
  mouth: null,
  arms: { x: 0.31, y: 0.74, len: 0.2, r: 0.085, color: CO.fur, paw: CO.white, kind: 'paw' },
  legs: { x: 0.17, len: 0.04, r: 0.1, color: CO.white },
  tailAt: [0, 0.36, -0.3],
  hatLift: 0.04,
  Head: ({ mood }) => (
    <>
      <Pair>{side => <ConeEar side={side} x={0.27} y={0.38} z={-0.03} tilt={0.42} rad={0.14} h={0.32} c={CO.fur} inner={PINK} />}</Pair>
      <Surf r={0.44} pitch={-18} out={-0.06}>
        <Ell c={CO.white} s={[0.18, 0.13, 0.17]} />
        <Ell c={CO.nose} s={[0.06, 0.045, 0.04]} p={[0, 0.06, 0.15]} m={{ rough: 0.3 }} />
        <Smile p={[0, -0.04, 0.155]} w={0.03} mood={mood} />
      </Surf>
      <Surf r={0.44} pitch={22} out={-0.03}><Ell c={CO.white} s={[0.06, 0.2, 0.05]} /></Surf>
    </>
  ),
  Body: ctx => <Chest {...ctx} c={CO.white} />,
  Tail: () => <Ell c={CO.fur} s={[0.1, 0.09, 0.1]} />,
};

const CA = { fur: '#a3a7b3', stripe: '#6b7080', white: '#f8fafc' };
const cat: Spec = {
  fur: CA.fur, light: CA.white, dark: CA.stripe,
  body: { rx: 0.35, ry: 0.38, rz: 0.31, y: 0.6 },
  head: { r: 0.44, y: 1.28, sx: 1.05 },
  eyes: { yaw: 25, pitch: 5, size: 0.07, style: 'cat', iris: '#9acd32' },
  mouth: null,
  arms: { x: 0.3, y: 0.86, len: 0.26, r: 0.08, color: CA.fur, paw: CA.white, kind: 'paw' },
  legs: { x: 0.16, len: 0.14, r: 0.095, color: CA.fur },
  tailAt: [0, 0.34, -0.27],
  hatLift: 0.03,
  Head: ({ mood }) => (
    <>
      <Pair>{side => (
        <>
          <ConeEar side={side} x={0.25} y={0.36} tilt={0.32} rad={0.14} h={0.24} c={CA.fur} inner={PINK} />
          <Surf r={0.44} yaw={side * 10} pitch={-17} out={-0.035}><Ell c={CA.white} s={[0.09, 0.07, 0.075]} /></Surf>
        </>
      )}</Pair>
      <Surf r={0.44} pitch={-9} out={0.005}><Cone c={PINK} rad={0.03} h={0.032} r={[Math.PI, 0, 0]} /></Surf>
      <Surf r={0.44} pitch={-17} out={0.03}>
        {mood === 'cheer'
          ? <Smile w={0.026} mood={mood} p={[0, -0.01, 0]} />
          : <Pair>{side => <Torus c="#4b4f5c" R={0.021} t={0.0055} arc={Math.PI} p={[side * 0.021, 0, 0]} r={[0, 0, Math.PI]} />}</Pair>}
      </Surf>
      <Surf r={0.44} pitch={-15} out={0.02}><Whiskers c={CA.white} x={0.08} len={0.2} /></Surf>
      {[-11, 0, 11].map(a => <Surf key={a} r={0.44} yaw={a} pitch={33} out={-0.008}><Ell c={CA.stripe} s={[0.016, 0.07, 0.02]} /></Surf>)}
    </>
  ),
  Body: ctx => <Chest {...ctx} c={CA.white} />,
  Tail: () => <Tube id="cat" pts={[[0, 0, 0], [0.08, 0.06, -0.2], [0.14, 0.3, -0.36], [0.12, 0.6, -0.4], [0.04, 0.82, -0.32]]} r0={0.07} r1={0.055} c={CA.fur} tip={CA.stripe} />,
};

const CP = { fur: '#a8743f', snout: '#b8844e', dark: '#5c3b1e', limb: '#8f5f30', nose: '#3b2414' };
const capybara: Spec = {
  fur: CP.fur, light: CP.snout, dark: CP.dark,
  body: { rx: 0.39, ry: 0.38, rz: 0.34, y: 0.58 },
  head: { r: 0.42, y: 1.26 },
  eyes: { yaw: 33, pitch: 18, size: 0.048, style: 'dot' },
  mouth: null,
  arms: { x: 0.32, y: 0.84, len: 0.24, r: 0.085, color: CP.limb, kind: 'paw' },
  legs: { x: 0.17, len: 0.12, r: 0.1, color: CP.limb },
  Head: ({ mood, hat }) => (
    <>
      <Pair>{side => <RoundEar side={side} x={0.29} y={0.3} z={-0.08} rad={0.065} c={CP.dark} />}</Pair>
      <RBox c={CP.snout} size={[0.4, 0.3, 0.3]} rad={0.1} p={[0, -0.1, 0.3]} />
      <RBox c={CP.nose} size={[0.22, 0.09, 0.05]} rad={0.025} p={[0, -0.01, 0.44]} />
      <Pair>{side => <Ell c="#1d120a" s={[0.022, 0.014, 0.01]} p={[side * 0.05, -0.012, 0.468]} />}</Pair>
      <Smile p={[0, -0.15, 0.452]} w={0.035} mood={mood} />
      {!hat && (
        <group position={[0.04, 0.45, 0]}>
          <Ell c="#f9b233" s={0.095} />
          <Ell c="#4caf50" s={[0.05, 0.015, 0.03]} p={[0.03, 0.095, 0]} r={[0, 0, 0.5]} />
        </group>
      )}
    </>
  ),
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
        </group>
      ))}
    </>
  ),
};

const BV = { fur: '#7d4f2e', light: '#d9b48a', limb: '#5b3a24', tail: '#4a3020', nose: '#2a1a10' };
const beaver: Spec = {
  fur: BV.fur, light: BV.light, dark: BV.limb,
  body: { rx: 0.38, ry: 0.4, rz: 0.33, y: 0.6 },
  head: { r: 0.43, y: 1.28, sx: 1.04 },
  eyes: { yaw: 27, pitch: 9, size: 0.058, style: 'dot' },
  mouth: null,
  arms: { x: 0.31, y: 0.86, len: 0.25, r: 0.085, color: BV.limb, kind: 'paw' },
  legs: { x: 0.17, len: 0.12, r: 0.1, color: BV.limb },
  tailAt: [0, 0.12, -0.28],
  Head: ({ mood }) => (
    <>
      <Pair>{side => <RoundEar side={side} x={0.3} y={0.27} z={-0.05} rad={0.065} c={BV.limb} inner="#3e2a1c" />}</Pair>
      <Surf r={0.43} pitch={-15} out={-0.06}>
        <Ell c={BV.light} s={[0.19, 0.13, 0.14]} />
        <Ell c={BV.nose} s={[0.07, 0.045, 0.04]} p={[0, 0.065, 0.12]} m={{ rough: 0.3 }} />
        {mood === 'cheer' ? <Smile p={[0, -0.04, 0.125]} w={0.03} mood={mood} /> : <Torus c="#3a2224" R={0.03} t={0.007} arc={Math.PI} p={[0, -0.045, 0.13]} r={[0, 0, Math.PI]} />}
        <Pair>{side => <RBox c="#fffdf5" size={[0.042, 0.07, 0.025]} rad={0.012} p={[side * 0.023, -0.1, 0.105]} />}</Pair>
        <Whiskers c="#3e2a1c" x={0.14} y={0.02} z={0.08} len={0.15} />
      </Surf>
    </>
  ),
  Body: ctx => <Belly {...ctx} c={BV.light} />,
  Tail: () => (
    <group rotation={[0.18, 0, 0]}>
      <RBox c={BV.tail} size={[0.34, 0.06, 0.5]} rad={0.03} p={[0, 0, -0.28]} />
      {[-0.14, -0.28, -0.42].map(z => <RBox key={z} c="#33200f" size={[0.345, 0.064, 0.012]} rad={0.004} p={[0, 0, z]} />)}
      <RBox c="#33200f" size={[0.012, 0.064, 0.46]} rad={0.004} p={[0, 0, -0.28]} />
    </group>
  ),
};

const FX = { fur: '#ec7a2e', white: '#fffaf2', dark: '#2f2420' };
const fox: Spec = {
  fur: FX.fur, light: FX.white, dark: FX.dark,
  body: { rx: 0.34, ry: 0.38, rz: 0.31, y: 0.6 },
  head: { r: 0.43, y: 1.28, sx: 1.06 },
  eyes: { yaw: 26, pitch: 8, size: 0.06, style: 'dot' },
  mouth: null,
  arms: { x: 0.29, y: 0.86, len: 0.26, r: 0.08, color: FX.fur, paw: FX.dark, kind: 'paw' },
  legs: { x: 0.15, len: 0.14, r: 0.09, color: FX.dark },
  tailAt: [0, 0.32, -0.24],
  hatLift: 0.04,
  Head: ({ mood }) => (
    <>
      <Pair>{side => (
        <>
          <ConeEar side={side} x={0.26} y={0.37} z={-0.02} tilt={0.36} rad={0.13} h={0.3} c={FX.fur} inner={FX.white} tip={FX.dark} />
          <Surf r={0.43} yaw={side * 32} pitch={-16} out={-0.045}><Ell c={FX.white} s={[0.13, 0.1, 0.08]} /></Surf>
        </>
      )}</Pair>
      <Surf r={0.43} pitch={-16} out={-0.07}>
        <Ell c={FX.white} s={[0.15, 0.12, 0.2]} />
        <Ell c={FX.dark} s={[0.05, 0.04, 0.035]} p={[0, 0.04, 0.195]} m={{ rough: 0.3 }} />
        <Smile p={[0, -0.045, 0.17]} w={0.026} mood={mood} />
      </Surf>
    </>
  ),
  Body: ctx => <Chest {...ctx} c={FX.white} />,
  Tail: () => (
    <>
      <Ell c={FX.fur} s={[0.19, 0.19, 0.42]} p={[0.06, 0.18, -0.36]} r={[0.6, 0, 0]} />
      <Ell c={FX.white} s={[0.15, 0.15, 0.17]} p={[0.06, 0.37, -0.64]} r={[0.6, 0, 0]} />
    </>
  ),
};

const DR = { scale: '#3fae6a', belly: '#f5d77a', dark: '#256e43', wing: '#7fd3a0', horn: '#fff1cf', spike: '#f59e0b' };
const dragon: Spec = {
  fur: DR.scale, light: DR.belly, dark: DR.dark,
  body: { rx: 0.37, ry: 0.39, rz: 0.33, y: 0.6 },
  head: { r: 0.44, y: 1.28, sx: 1.04 },
  eyes: { yaw: 25, pitch: 8, size: 0.066, style: 'cat', iris: '#f5b301' },
  mouth: null,
  arms: { x: 0.31, y: 0.86, len: 0.25, r: 0.085, color: DR.scale, paw: DR.dark, kind: 'paw' },
  legs: { x: 0.17, len: 0.13, r: 0.1, color: DR.dark },
  tailAt: [0, 0.3, -0.26],
  hatLift: 0.06,
  Head: ({ mood }) => (
    <>
      {/* Horns swept back, small ear fins */}
      <Pair>{side => (
        <>
          <group position={[side * 0.19, 0.34, -0.1]} rotation={[-0.55, 0, -side * 0.28]}>
            <Cone c={DR.horn} rad={0.055} h={0.22} />
          </group>
          <group position={[side * 0.41, 0.06, -0.06]} rotation={[0, 0, -side * 1.15]} scale={[1, 1, 0.35]}>
            <Cone c={DR.wing} rad={0.07} h={0.16} />
          </group>
        </>
      )}</Pair>
      {/* Spines down the back of the head */}
      {[30, 58, 86].map(p => (
        <Surf key={p} r={0.44} yaw={180} pitch={p} out={-0.02}><Cone c={DR.spike} rad={0.04} h={0.11} r={[Math.PI / 2, 0, 0]} /></Surf>
      ))}
      {/* Snout with nostrils */}
      <Surf r={0.44} pitch={-17} out={-0.07}>
        <Ell c={DR.belly} s={[0.18, 0.12, 0.19]} />
        <Pair>{side => <Ell c={DR.dark} s={[0.018, 0.012, 0.01]} p={[side * 0.055, 0.045, 0.18]} />}</Pair>
        <Smile p={[0, -0.04, 0.17]} w={0.03} mood={mood} />
      </Surf>
    </>
  ),
  Body: ctx => {
    const b = ctx.s.body;
    return (
      <>
        <Belly {...ctx} c={DR.belly} w={0.62} />
        {/* Little wings on the back */}
        <Pair>{side => (
          <group position={[side * 0.2, b.y + b.ry * 0.45, -b.rz * 0.75]} rotation={[0.15, side * 0.75, side * 0.5]}>
            <Ell c={DR.wing} s={[0.27, 0.19, 0.025]} p={[side * 0.18, 0.06, 0]} />
            <Ell c={DR.dark} s={[0.025, 0.2, 0.03]} p={[side * 0.05, 0.08, 0.01]} r={[0, 0, side * 0.5]} />
          </group>
        )}</Pair>
        {/* Spikes down the spine */}
        {[0.42, 0.18, -0.08].map(dy => (
          <Cone key={dy} c={DR.spike} rad={0.045} h={0.12} p={[0, b.y + dy, -b.rz * 0.98]} r={[-Math.PI / 2, 0, 0]} />
        ))}
      </>
    );
  },
  Tail: () => (
    <>
      <Tube id="dragon" pts={[[0, 0, 0], [0.05, -0.1, -0.2], [0.14, -0.15, -0.4], [0.26, -0.08, -0.56]]} r0={0.11} r1={0.045} c={DR.scale} />
      <group position={[0.27, -0.07, -0.6]} rotation={[-Math.PI / 2, 0, 0]} scale={[1, 1, 0.4]}>
        <Cone c={DR.spike} rad={0.09} h={0.16} />
      </group>
    </>
  ),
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
