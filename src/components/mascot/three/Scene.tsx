import React, { useMemo } from 'react';
import * as THREE from 'three';
import { shadowTexture } from './geom';

/** Soft studio lighting shared by the live canvas and the snapshot renderer. */
export const Lights: React.FC = () => (
  <>
    <hemisphereLight args={['#ffffff', '#e9dccb', 1.5]} />
    <ambientLight intensity={0.35} />
    <directionalLight position={[2.5, 4, 3.5]} intensity={2.0} />
    <directionalLight position={[-3, 2.2, -2.5]} intensity={0.9} color="#cfe0ff" />
  </>
);

const plane = new THREE.PlaneGeometry(1, 1);
/** Cheap blurred blob under the feet (used where ContactShadows would be overkill). */
export const BlobShadow: React.FC<{ scale?: number }> = ({ scale = 1 }) => {
  const m = useMemo(() => new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }), []);
  return <mesh geometry={plane} material={m} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]} scale={[1.5 * scale, 1.1 * scale, 1]} />;
};

/** Camera framing for the full figure (fits the biggest stage plus a hat). */
export const FIGURE_TARGET: [number, number, number] = [0, 1.02, 0];
export const FIGURE_DIST = 5.1;
export const FIGURE_FOV = 30;
export function figureCamera(azimuthDeg = 0, elevationDeg = 8): [number, number, number] {
  const az = (azimuthDeg * Math.PI) / 180, el = (elevationDeg * Math.PI) / 180;
  return [
    FIGURE_TARGET[0] + FIGURE_DIST * Math.sin(az) * Math.cos(el),
    FIGURE_TARGET[1] + FIGURE_DIST * Math.sin(el),
    FIGURE_TARGET[2] + FIGURE_DIST * Math.cos(az) * Math.cos(el),
  ];
}
