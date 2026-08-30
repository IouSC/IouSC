import * as THREE from 'three';

export const TAU = Math.PI * 2;

/** Cone/cylinder anchored at its base with unit height, so `scale.y` == height. */
export function stem(rTop: number, rBottom: number, seg = 8): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(rTop, rBottom, 1, seg).translate(0, 0.5, 0);
}

/** Box anchored at its base with unit height. */
export function post(w: number, d: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, 1, d).translate(0, 0.5, 0);
}

/** Box centred on its own origin (for bars, rungs, teeth…). */
export function slab(w: number, h: number, d: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, h, d);
}

export function ball(r: number, w = 12, h = 8): THREE.BufferGeometry {
  return new THREE.SphereGeometry(r, w, h);
}

/** Cone anchored at its base, unit height. */
export function spire(r: number, seg = 8): THREE.BufferGeometry {
  return new THREE.ConeGeometry(r, 1, seg).translate(0, 0.5, 0);
}

/** Disc anchored at its base, unit height. */
export function disc(r: number, seg = 14): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(r, r, 1, seg).translate(0, 0.5, 0);
}
