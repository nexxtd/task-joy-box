import React from 'react';
import { RoundedBox } from '@react-three/drei';
import { sphereGeo, coneGeo, cylGeo, torusGeo, mat, DEG, type MatOpts, type V3 } from './geom';

/* Tiny JSX helpers for building mascots out of primitives. */

type Rot = V3 | [number, number, number, string];

export const Ell: React.FC<{ c: string; p?: V3; s?: V3 | number; r?: Rot; m?: MatOpts }> = ({ c, p, s = 1, r, m }) => (
  <mesh geometry={sphereGeo()} material={mat(c, m)} position={p} scale={s} rotation={r as never} />
);

export const Cone: React.FC<{ c: string; rad: number; h: number; p?: V3; r?: Rot; s?: V3 | number; m?: MatOpts }> = ({ c, rad, h, p, r, s, m }) => (
  <mesh geometry={coneGeo(rad, h)} material={mat(c, m)} position={p} rotation={r as never} scale={s} />
);

export const Cyl: React.FC<{ c: string; rt: number; rb?: number; h: number; p?: V3; r?: Rot; s?: V3 | number; m?: MatOpts; open?: boolean; seg?: number }> = ({ c, rt, rb, h, p, r, s, m, open, seg }) => (
  <mesh geometry={cylGeo(rt, rb ?? rt, h, seg ?? 28, !!open)} material={mat(c, open ? { side: 'double', ...m } : m)} position={p} rotation={r as never} scale={s} />
);

export const Torus: React.FC<{ c: string; R: number; t: number; arc?: number; p?: V3; r?: Rot; s?: V3 | number; m?: MatOpts }> = ({ c, R, t, arc, p, r, s, m }) => (
  <mesh geometry={torusGeo(R, t, arc)} material={mat(c, m)} position={p} rotation={r as never} scale={s} />
);

export const RBox: React.FC<{ c: string; size: V3; rad?: number; p?: V3; r?: Rot; m?: MatOpts }> = ({ c, size, rad = 0.03, p, r, m }) => (
  <RoundedBox args={size} radius={Math.min(rad, Math.min(...size) / 2 - 0.0001)} smoothness={3} position={p} rotation={r as never} material={mat(c, m)} />
);

/**
 * Places children on the surface of a sphere of radius `r` at a yaw/pitch
 * (degrees; yaw 0 = front, positive pitch = up). Local +z points outward.
 */
export const Surf: React.FC<{ r: number; yaw?: number; pitch?: number; roll?: number; out?: number; children?: React.ReactNode }> = ({ r, yaw = 0, pitch = 0, roll = 0, out = 0, children }) => (
  <group rotation={[-pitch * DEG, yaw * DEG, 0, 'YXZ'] as never}>
    <group position={[0, 0, r + out]} rotation={[0, 0, roll * DEG]}>{children}</group>
  </group>
);

/** Renders a left (-1) and right (+1) copy. */
export const Pair: React.FC<{ children: (side: 1 | -1) => React.ReactNode }> = ({ children }) => (
  <>{([-1, 1] as const).map(side => <React.Fragment key={side}>{children(side)}</React.Fragment>)}</>
);

/** Radius of an ellipsoid's horizontal slice at height y (0 outside). */
export function sliceR(radius: number, ry: number, cy: number, y: number): number {
  const d = (y - cy) / ry;
  return Math.abs(d) >= 1 ? 0 : radius * Math.sqrt(1 - d * d);
}
