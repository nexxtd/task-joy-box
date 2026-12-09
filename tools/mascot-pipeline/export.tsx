/*
 * Dev-only page for the Blender mascot pipeline (see README.md). Served by the
 * Vite dev server at /tools/mascot-pipeline/export.html.
 *   ?mode=export  window.__exportAll() returns every species' procedural parts
 *                 as base64 GLB (input for blender_build.py).
 *   ?mode=view    all species side by side for screenshots;
 *                 &glb=0 forces the procedural shapes, &stage=1-4, &mood=...,
 *                 &outfit=1 dresses them to check clothing still fits.
 */
import React, { useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { Canvas, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { MascotModel } from '@/components/mascot/three/MascotModel';
import { ExportCtx } from '@/components/mascot/three/layers';
import { loadMascotGlb } from '@/components/mascot/three/glb';
import { Lights } from '@/components/mascot/three/Scene';
import { MASCOT_SPECIES_IDS, DEFAULT_MASCOT, WEARABLES, type MascotConfig, type MascotMood, type MascotSpecies } from '../../shared/mascots';

const q = new URLSearchParams(location.search);
const mode = q.get('mode') || 'view';

declare global {
  interface Window { __ready?: boolean; __exportAll?: () => Promise<Record<string, string>> }
}

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Copies every part_* group (first of each name) with meshes baked into the part's frame. */
function collect(root: THREE.Object3D): THREE.Scene {
  root.updateMatrixWorld(true);
  const rootInv = root.matrixWorld.clone().invert();
  const out = new THREE.Scene();
  const seen = new Set<string>();
  root.traverse(o => {
    if (!o.name.startsWith('part_') || seen.has(o.name)) return;
    seen.add(o.name);
    const node = new THREE.Group();
    node.name = o.name;
    rootInv.clone().multiply(o.matrixWorld).decompose(node.position, node.quaternion, node.scale);
    const pInv = o.matrixWorld.clone().invert();
    const conds = new Map<string, THREE.Group>();
    let i = 0;
    o.traverse(m => {
      const mesh = m as THREE.Mesh;
      if (!mesh.isMesh) return;
      let live = false, cond: string | null = null, vis = true;
      for (let p: THREE.Object3D | null = m; p && p !== o; p = p.parent) {
        if (p.userData?.live) live = true;
        if (p.userData?.cond && !cond) cond = p.userData.cond;
        if (!p.visible) vis = false;
      }
      if (live || !vis) return;
      const g = mesh.geometry.clone();
      g.applyMatrix4(pInv.clone().multiply(mesh.matrixWorld));
      const mm = new THREE.Mesh(g, mesh.material);
      mm.name = 'm' + i++;
      let parent: THREE.Object3D = node;
      if (cond) {
        if (!conds.has(cond)) { const cg = new THREE.Group(); cg.name = 'cond_' + cond; node.add(cg); conds.set(cond, cg); }
        parent = conds.get(cond)!;
      }
      parent.add(mm);
    });
    out.add(node);
  });
  return out;
}

const Exporter: React.FC = () => {
  const [species, setSpecies] = React.useState<MascotSpecies>('red-panda');
  const root = useRef<THREE.Group>(null);
  const waiter = useRef<((g: THREE.Group) => void) | null>(null);
  useEffect(() => {
    window.__exportAll = async () => {
      const result: Record<string, string> = {};
      for (const id of MASCOT_SPECIES_IDS) {
        const g = await new Promise<THREE.Group>(res => { waiter.current = res; setSpecies(id); });
        const buf = await new GLTFExporter().parseAsync(collect(g), { binary: true }) as ArrayBuffer;
        result[id] = toBase64(buf);
      }
      return result;
    };
    window.__ready = true;
  }, []);
  useEffect(() => {
    const t = setTimeout(() => { if (waiter.current && root.current) { const w = waiter.current; waiter.current = null; w(root.current); } }, 100);
    return () => clearTimeout(t);
  });
  return (
    <Canvas camera={{ position: [0, 1, 5], fov: 30 }}>
      <ExportCtx.Provider value>
        <group ref={root} key={species}>
          <MascotModel config={{ ...DEFAULT_MASCOT, species }} stage={3} mood="happy" />
        </group>
      </ExportCtx.Provider>
    </Canvas>
  );
};

const OUTFIT: Partial<MascotConfig> = (() => {
  const first = (slot: string) => WEARABLES.find(w => w.slot === slot)?.id ?? null;
  return { hat: first('hat'), top: first('top'), bottom: first('bottom'), feet: first('feet') };
})();

const Camera: React.FC<{ cols: number; rows: number }> = ({ cols, rows }) => {
  const cam = useThree(s => s.camera);
  useEffect(() => { cam.position.set(0, rows * 1.1 + 0.6, rows * 4.2 + 2); cam.lookAt(0, (rows - 1) * 1.1 + 0.4, 0); }, [cam, cols, rows]);
  return null;
};

const Viewer: React.FC = () => {
  const glb = q.get('glb') !== '0';
  const stage = Number(q.get('stage') || 3);
  const mood = (q.get('mood') || 'happy') as MascotMood;
  const outfit = q.get('outfit') === '1';
  const only = q.get('species');
  const ids = only ? only.split(',') as MascotSpecies[] : MASCOT_SPECIES_IDS;
  const [ready, setReady] = React.useState(!glb);
  useEffect(() => { if (glb) void Promise.all(ids.map(id => loadMascotGlb(id))).then(() => setReady(true)); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (ready) setTimeout(() => { window.__ready = true; }, 400); }, [ready]);
  const cols = Math.min(ids.length, 4), rows = Math.ceil(ids.length / cols);
  if (!ready) return null;
  return (
    <Canvas flat camera={{ fov: 30 }} gl={{ preserveDrawingBuffer: true }}>
      <Camera cols={cols} rows={rows} />
      <Lights />
      <ExportCtx.Provider value={!glb}>
        {ids.map((id, i) => (
          <group key={id} position={[(i % cols - (cols - 1) / 2) * 1.9, (rows - 1 - Math.floor(i / cols)) * 2.2, 0]} rotation={[0, -0.35, 0]}>
            <MascotModel config={{ ...DEFAULT_MASCOT, ...(outfit ? OUTFIT : {}), species: id }} stage={stage} mood={mood} />
          </group>
        ))}
      </ExportCtx.Provider>
    </Canvas>
  );
};

createRoot(document.getElementById('root')!).render(mode === 'export' ? <Exporter /> : <Viewer />);
