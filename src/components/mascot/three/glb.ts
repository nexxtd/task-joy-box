import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/*
 * Blender-made mascot bodies (public/mascots/<species>.glb, built by
 * tools/mascot-pipeline). Each file holds one node per rig part (part_body,
 * part_head, part_tail, part_armL, part_armR, part_leg) whose children are in
 * the part's local frame, plus cond_<key> nodes for details that hide under
 * clothing. While a file loads, or if it is missing, MascotModel falls back to
 * the procedural shapes, so nothing ever renders empty.
 */

export const MASCOT_GLB_VERSION = 1;

export interface MascotGlb { parts: Map<string, THREE.Object3D> }

type Entry = { glb: MascotGlb | null; promise: Promise<MascotGlb | null>; done: boolean };
const cache = new Map<string, Entry>();
const listeners = new Set<() => void>();

let vcMat: THREE.MeshStandardMaterial | null = null;
function vertexColorMaterial() {
  if (!vcMat) vcMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0 });
  return vcMat;
}

function prepare(scene: THREE.Object3D): MascotGlb {
  const parts = new Map<string, THREE.Object3D>();
  scene.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) {
      if (mesh.geometry.attributes.color) mesh.material = vertexColorMaterial();
      else {
        const m = mesh.material as THREE.MeshStandardMaterial;
        // Baked-colour surfaces get the procedural mascots' matte finish; glossy
        // pieces (noses) keep the roughness they were exported with.
        if (m?.map) { m.roughness = 0.62; m.metalness = 0; }
      }
    }
    if (o.name.startsWith('part_') && !parts.has(o.name)) parts.set(o.name, o);
  });
  return { parts };
}

export function loadMascotGlb(species: string): Promise<MascotGlb | null> {
  const hit = cache.get(species);
  if (hit) return hit.promise;
  const entry: Entry = { glb: null, done: false, promise: Promise.resolve(null) };
  entry.promise = new GLTFLoader()
    .loadAsync('/mascots/' + species + '.glb?v=' + MASCOT_GLB_VERSION)
    .then(g => prepare(g.scene))
    .catch(() => null)
    .then(glb => {
      entry.glb = glb;
      entry.done = true;
      listeners.forEach(l => l());
      return glb;
    });
  cache.set(species, entry);
  return entry.promise;
}

/** The species' Blender model once loaded (null while loading or when missing). */
export function useMascotGlb(species: string, enabled = true): MascotGlb | null {
  const [, bump] = useState(0);
  const entry = enabled ? cache.get(species) : undefined;
  useEffect(() => {
    if (!enabled) return;
    const l = () => bump(n => n + 1);
    listeners.add(l);
    void loadMascotGlb(species);
    return () => { listeners.delete(l); };
  }, [species, enabled]);
  return entry?.done ? entry.glb : null;
}

/** A fresh copy of one part (geometry and materials shared), its own transform reset. */
export function clonePart(glb: MascotGlb, name: string): THREE.Object3D | null {
  const src = glb.parts.get(name);
  if (!src) return null;
  const c = src.clone(true);
  c.position.set(0, 0, 0);
  c.rotation.set(0, 0, 0);
  c.scale.set(1, 1, 1);
  return c;
}
