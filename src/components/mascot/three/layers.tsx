import React, { createContext, useContext, useLayoutEffect, useRef } from 'react';
import type * as THREE from 'three';

/*
 * Tags that let the Blender pipeline (tools/mascot-pipeline) split a mascot
 * into what is modelled once in Blender and what stays live in code:
 * - <Live>: mood-dependent bits (mouths, tongues) and animated parts (dragon
 *   wings). Never exported; always drawn by code.
 * - <Cond>: details that hide under clothing (belly patches, toes...). Exported
 *   as separate nodes (cond_<key>) that are switched on and off at runtime.
 * ExportCtx is true only on the export page: every Cond renders so it lands in
 * the file. Node names use "_" because three.js strips ":" from glTF names.
 */

export type CondKey = 'bare' | 'notop' | 'nofeet' | 'nohat';
export interface CondFlags { top?: boolean; bottom?: boolean; feet?: boolean; hat?: boolean }

export function condShown(k: string, c: CondFlags): boolean {
  switch (k) {
    case 'bare': return !c.top && !c.bottom;
    case 'notop': return !c.top;
    case 'nofeet': return !c.feet;
    case 'nohat': return !c.hat;
    default: return true;
  }
}

export const ExportCtx = createContext(false);

export const Cond: React.FC<{ k: CondKey; c: CondFlags; children?: React.ReactNode }> = ({ k, c, children }) => {
  const exporting = useContext(ExportCtx);
  if (!exporting && !condShown(k, c)) return null;
  return <group name={'cond_' + k} userData={{ cond: k }}>{children}</group>;
};

export const Live: React.FC<{ children?: React.ReactNode }> = ({ children }) => (
  <group name="live" userData={{ live: true }}>{children}</group>
);

function underLive(o: THREE.Object3D, stop: THREE.Object3D | null): boolean {
  for (let p: THREE.Object3D | null = o; p && p !== stop; p = p.parent) if (p.userData?.live) return true;
  return false;
}

/**
 * Renders its children but hides every mesh that is not inside a <Live>:
 * used next to a Blender part so only the code-driven bits still draw.
 */
export const LiveOnly: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const g = useRef<THREE.Group>(null);
  useLayoutEffect(() => {
    const root = g.current;
    root?.traverse(o => { if ((o as THREE.Mesh).isMesh) o.visible = underLive(o, root); });
  });
  return <group ref={g}>{children}</group>;
};
