import * as THREE from 'three';
import type { AnimKind } from '../themes/types';

const KIND_CODE: Record<AnimKind, number> = {
  none: 0,
  sway: 1,
  bob: 2,
  spin: 3,
  pulse: 4,
  orbit: 5,
};

export interface AnimatedPart {
  mesh: THREE.InstancedMesh;
  count: number;
  pos: Float32Array;
  quat: Float32Array;
  scl: Float32Array;
  kind: Uint8Array;
  amp: Float32Array;
  speed: Float32Array;
  phase: Float32Array;
  /** (x, y, z) pivot per instance — 3 floats each. */
  pivot: Float32Array;
  delay: Float32Array;
  hasMotion: boolean;
}

export function encodeKind(kind: AnimKind): number {
  return KIND_CODE[kind];
}

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _spin = new THREE.Quaternion();
const _base = new THREE.Quaternion();
const _mat = new THREE.Matrix4();

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

/**
 * Drives every instance matrix in the sculpture.
 *
 * `motion` scales all amplitudes: 1 is the full animation, 0 is the neutral
 * pose used for scanning and for the flat top-down exports.
 */
export class Animator {
  private parts: AnimatedPart[] = [];
  private lastMotion = -1;
  private lastIntro = -1;

  add(part: AnimatedPart) {
    this.parts.push(part);
  }

  get instanceCount(): number {
    return this.parts.reduce((n, p) => n + p.count, 0);
  }

  /**
   * `force` skips the "nothing changed" shortcut — offline renders use it so a
   * captured frame never depends on what the live loop happened to draw last.
   */
  update(time: number, motion: number, intro: number, force = false) {
    const still = motion <= 0.0001;
    // Nothing moves and nothing grows: the matrices are already correct.
    if (!force && still && intro >= 1 && this.lastMotion <= 0.0001 && this.lastIntro >= 1) return;
    this.lastMotion = motion;
    this.lastIntro = intro;

    for (const part of this.parts) {
      const { count, pos, quat, scl, kind, amp, speed, phase, pivot, delay, mesh } = part;
      for (let i = 0; i < count; i++) {
        const i3 = i * 3;
        const i4 = i * 4;
        _pos.set(pos[i3], pos[i3 + 1], pos[i3 + 2]);
        _base.set(quat[i4], quat[i4 + 1], quat[i4 + 2], quat[i4 + 3]);
        _quat.copy(_base);
        _scale.set(scl[i3], scl[i3 + 1], scl[i3 + 2]);

        const k = kind[i];
        if (!still && k !== 0) {
          const a = amp[i] * motion;
          const t = time * speed[i] + phase[i];
          const pivotY = pivot[i3 + 1];
          if (k === 1) {
            // sway: tip the whole instance around its own footing
            const angle = a * Math.sin(t);
            _axis.set(Math.cos(phase[i]), 0, Math.sin(phase[i])).normalize();
            _spin.setFromAxisAngle(_axis, angle);
            _quat.copy(_spin).multiply(_base);
            _pos.x -= pivot[i3];
            _pos.y -= pivotY;
            _pos.z -= pivot[i3 + 2];
            _pos.applyQuaternion(_spin);
            _pos.x += pivot[i3];
            _pos.y += pivotY;
            _pos.z += pivot[i3 + 2];
          } else if (k === 2) {
            _pos.y += a * Math.sin(t);
          } else if (k === 3) {
            _spin.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, Math.sign(amp[i] || 1) * t);
            _quat.copy(_spin).multiply(_base);
          } else if (k === 5) {
            // Turn around the module's own vertical axis, carrying the
            // instance's position with it (helices, electron shells…).
            const angle = Math.sign(amp[i] || 1) * t;
            _spin.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, angle);
            _quat.copy(_spin).multiply(_base);
            _pos.x -= pivot[i3];
            _pos.z -= pivot[i3 + 2];
            _pos.applyQuaternion(_spin);
            _pos.x += pivot[i3];
            _pos.z += pivot[i3 + 2];
          } else if (k === 4) {
            const f = 1 + a * Math.sin(t);
            _scale.multiplyScalar(f);
            _pos.y = pivotY + (_pos.y - pivotY) * f;
          }
        }

        if (intro < 1) {
          const d = delay[i];
          const g = easeOut(Math.max(0, Math.min(1, (intro - d) / Math.max(0.0001, 1 - d))));
          _scale.multiplyScalar(g);
          _pos.y = pivot[i3 + 1] + (_pos.y - pivot[i3 + 1]) * g;
        }

        _mat.compose(_pos, _quat, _scale);
        mesh.setMatrixAt(i, _mat);
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }
}
