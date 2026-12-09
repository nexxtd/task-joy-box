import React, { useLayoutEffect, useRef } from 'react';
import * as THREE from 'three';
import { createRoot, extend, useThree, type ReconcilerRoot } from '@react-three/fiber';
import { MascotModel, stageScale } from './MascotModel';
import { Lights, BlobShadow, FIGURE_TARGET, FIGURE_FOV, figureCamera } from './Scene';
import type { SnapRequest } from '../mascotRender';
import { loadMascotGlb } from './glb';

/*
 * One shared offscreen WebGL renderer turns mascots into PNG snapshots for
 * every small place (dashboard widget, Deep Focus, notifications, wardrobe
 * tiles, evolution track). Browsers allow only a handful of live WebGL
 * contexts, so only the big mascot stage gets a live canvas.
 */

// <Canvas> registers the THREE catalogue itself; a bare createRoot needs it too.
extend(THREE as unknown as Record<string, new (...args: unknown[]) => unknown>);

class SnapBoundary extends React.Component<{ fail: (e: unknown) => void; children: React.ReactNode }, { err: boolean }> {
  state = { err: false };
  static getDerivedStateFromError() { return { err: true }; }
  componentDidCatch(e: unknown) { this.props.fail(e); }
  render() { return this.state.err ? null : this.props.children; }
}

let root: ReconcilerRoot<HTMLCanvasElement> | null = null;
let jobId = 0;
let busy = false;
const queue: Array<{ o: SnapRequest; res: (u: string) => void; rej: (e: unknown) => void }> = [];

function ensureRoot() {
  if (root) return root;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  root = createRoot(canvas);
  root.configure({
    gl: { antialias: true, alpha: true, preserveDrawingBuffer: true, powerPreference: 'low-power' },
    frameloop: 'never',
    flat: true,
    dpr: 1,
    size: { width: 256, height: 256, top: 0, left: 0 },
  });
  return root;
}

const SnapScene: React.FC<{ o: SnapRequest; done: (url: string) => void; fail: (e: unknown) => void }> = ({ o, done, fail }) => {
  const group = useRef<THREE.Group>(null);
  const get = useThree(s => s.get);
  useLayoutEffect(() => {
    try {
      const { gl, scene } = get();
      const px = Math.max(32, Math.min(640, Math.round(o.px)));
      gl.setPixelRatio(1);
      gl.setSize(px, px, false);
      scene.updateMatrixWorld(true);
      const cam = new THREE.PerspectiveCamera(FIGURE_FOV, 1, 0.05, 60);
      if (o.fit === 'auto' && group.current) {
        const box = new THREE.Box3().setFromObject(group.current);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        const half = (Math.max(size.x, size.y) / 2) * (o.only ? 1.22 : 1.12);
        const dist = half / Math.tan((FIGURE_FOV / 2) * (Math.PI / 180)) + size.z / 2;
        const el = (o.only ? 14 : 8) * (Math.PI / 180);
        cam.position.set(center.x, center.y + Math.sin(el) * dist, center.z + Math.cos(el) * dist);
        cam.lookAt(center);
      } else {
        cam.position.set(...figureCamera(0));
        cam.lookAt(...FIGURE_TARGET);
      }
      gl.setClearColor(0x000000, 0);
      gl.render(scene, cam);
      // toBlob encodes off the main thread (toDataURL blocked it for every tile).
      const canvas = gl.domElement;
      if (typeof canvas.toBlob === 'function') {
        canvas.toBlob(b => { if (b) done(URL.createObjectURL(b)); else done(canvas.toDataURL('image/png')); }, 'image/png');
      } else {
        done(canvas.toDataURL('image/png'));
      }
    } catch (e) {
      fail(e);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <Lights />
      <group ref={group} rotation={[0, o.angle ?? -0.32, 0]}>
        <MascotModel config={o.config} stage={o.stage} mood={o.mood} showBody={!o.only} />
      </group>
      {!o.only && <BlobShadow scale={stageScale(o.stage)} />}
    </>
  );
};

function renderOne(o: SnapRequest): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = ensureRoot();
    const timer = window.setTimeout(() => reject(new Error('Mascot snapshot timed out')), 6000);
    const fail = (e: unknown) => { window.clearTimeout(timer); reject(e); };
    r.render(
      <SnapBoundary key={++jobId} fail={fail}>
        <SnapScene o={o} done={url => { window.clearTimeout(timer); resolve(url); }} fail={fail} />
      </SnapBoundary>,
    );
  });
}

/** Wait for an idle moment between renders so scrolling and clicks stay smooth. */
function idle(fn: () => void) {
  const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  if (ric) ric(fn, { timeout: 120 }); else window.setTimeout(fn, 16);
}

async function pump() {
  if (busy) return;
  const job = queue.shift();
  if (!job) return;
  busy = true;
  try { await loadMascotGlb(job.o.config.species || 'red-panda'); job.res(await renderOne(job.o)); } catch (e) { job.rej(e); } finally { busy = false; idle(() => { void pump(); }); }
}

export function renderMascotSnapshot(o: SnapRequest): Promise<string> {
  return new Promise((res, rej) => { queue.push({ o, res, rej }); void pump(); });
}
