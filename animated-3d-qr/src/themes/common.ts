import * as THREE from 'three';

export const TAU = Math.PI * 2;

const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();

/**
 * Euler angles that point a base-anchored, Y-up part along a direction —
 * how a branch is aimed from one skeleton node at the next.
 */
export function aim(dx: number, dy: number, dz: number): [number, number, number] {
  _dir.set(dx, dy, dz);
  if (_dir.lengthSq() < 1e-12) return [0, 0, 0];
  _quat.setFromUnitVectors(_up, _dir.normalize());
  _euler.setFromQuaternion(_quat);
  return [_euler.x, _euler.y, _euler.z];
}

/** Unit-radius, unit-height cylinder anchored at its base — scaled per branch. */
export function limb(seg = 6): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(1, 1, 1, seg, 1, true).translate(0, 0.5, 0);
}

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
