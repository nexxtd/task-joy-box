import * as THREE from 'three';

/*
 * Shared geometry/material caches for the procedural mascots. Every mesh uses
 * unit primitives scaled per instance, so a whole mascot costs a handful of
 * geometries and materials no matter how many are drawn (live canvas and the
 * snapshot renderer share them).
 */

export type V3 = [number, number, number];
export const DEG = Math.PI / 180;

const geoCache = new Map<string, THREE.BufferGeometry>();
export function geo<T extends THREE.BufferGeometry>(key: string, make: () => T): T {
  let g = geoCache.get(key) as T | undefined;
  if (!g) { g = make(); geoCache.set(key, g); }
  return g;
}

export const sphereGeo = () => geo('sphere', () => new THREE.SphereGeometry(1, 32, 24));
export const capsuleGeo = (r: number, len: number) => geo('cap:' + r + ':' + len, () => new THREE.CapsuleGeometry(r, len, 8, 16));
export const coneGeo = (r: number, h: number, seg = 24) => geo('cone:' + r + ':' + h + ':' + seg, () => new THREE.ConeGeometry(r, h, seg));
export const cylGeo = (rt: number, rb: number, h: number, seg = 28, open = false, ts = 0, tl = Math.PI * 2) =>
  geo('cyl:' + [rt, rb, h, seg, open, ts, tl].join(':'), () => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open, ts, tl));
export const torusGeo = (R: number, t: number, arc = Math.PI * 2, seg = 40) =>
  geo('torus:' + [R, t, arc, seg].join(':'), () => new THREE.TorusGeometry(R, t, 14, seg, arc));
/** Spherical cap of radius r from the top pole down to polar angle `theta`. */
export const capGeo = (r: number, theta: number) =>
  geo('scap:' + r + ':' + theta, () => new THREE.SphereGeometry(r, 32, 16, 0, Math.PI * 2, 0, theta));
export const octaGeo = () => geo('octa', () => new THREE.OctahedronGeometry(1, 0));
export const circleGeo = () => geo('circle', () => new THREE.CircleGeometry(1, 40));

/**
 * A band of a unit ellipsoid's surface between two heights (-1..1), pushed out
 * by `pad`: clothing that hugs the body (scaled like the body ellipsoid).
 */
export const bandGeo = (from: number, to: number, pad: number) =>
  geo('band:' + [from, to, pad].join(':'), () => {
    const a0 = Math.asin(Math.max(-1, Math.min(1, from)));
    const a1 = Math.asin(Math.max(-1, Math.min(1, to)));
    const pts: THREE.Vector2[] = [];
    const n = 18;
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      pts.push(new THREE.Vector2(Math.max(0.0001, Math.cos(a) * (1 + pad)), Math.sin(a) * (1 + pad)));
    }
    return new THREE.LatheGeometry(pts, 40);
  });

/** Tube along a smooth curve whose radius tapers from r0 to r1 (tails, tentacles). */
export const taperTubeGeo = (key: string, pts: V3[], r0: number, r1: number, seg = 28) =>
  geo('tube:' + key + ':' + r0 + ':' + r1, () => {
    const curve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)));
    const radial = 14;
    const g = new THREE.TubeGeometry(curve, seg, 1, radial, false);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const c = new THREE.Vector3();
    const v = new THREE.Vector3();
    for (let i = 0; i <= seg; i++) {
      const t = i / seg;
      curve.getPointAt(t, c);
      const r = r0 + (r1 - r0) * t;
      for (let j = 0; j <= radial; j++) {
        const k = i * (radial + 1) + j;
        v.fromBufferAttribute(pos, k).sub(c).multiplyScalar(r).add(c);
        pos.setXYZ(k, v.x, v.y, v.z);
      }
    }
    pos.needsUpdate = true;
    g.computeVertexNormals();
    return g;
  });

export interface MatOpts { rough?: number; metal?: number; emissive?: string; ei?: number; side?: 'double' | 'back'; opacity?: number; flat?: boolean }
const matCache = new Map<string, THREE.Material>();
export function mat(color: string, o: MatOpts = {}): THREE.MeshStandardMaterial {
  const key = color + '|' + JSON.stringify(o);
  let m = matCache.get(key) as THREE.MeshStandardMaterial | undefined;
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      roughness: o.rough ?? 0.62,
      metalness: o.metal ?? 0,
      emissive: o.emissive ? new THREE.Color(o.emissive) : undefined,
      emissiveIntensity: o.ei ?? (o.emissive ? 0.6 : 0),
      side: o.side === 'double' ? THREE.DoubleSide : o.side === 'back' ? THREE.BackSide : THREE.FrontSide,
      transparent: o.opacity !== undefined && o.opacity < 1,
      opacity: o.opacity ?? 1,
      flatShading: !!o.flat,
    });
    matCache.set(key, m);
  }
  return m;
}

let shadowTex: THREE.Texture | null = null;
/** Soft radial blob used as a cheap ground shadow (snapshots, small views). */
export function shadowTexture(): THREE.Texture {
  if (shadowTex) return shadowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(0,0,0,0.42)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.18)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  shadowTex = new THREE.CanvasTexture(c);
  return shadowTex;
}
