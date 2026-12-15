import * as THREE from 'three';
import type { AnimKind } from '../themes/types';

const KIND_CODE: Record<AnimKind, number> = {
  none: 0,
  sway: 1,
  bob: 2,
  spin: 3,
  pulse: 4,
  orbit: 5,
  wind: 6,
  fall: 7,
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
  /** Parts made of falling things are hidden whenever the scene is still. */
  hasFall: boolean;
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
const UP = new THREE.Vector3(0, 1, 0);

/** How much of the intro timeline one instance takes to pop into place. */
const POP = 0.22;

/** Overshoots slightly, so things arrive with a little spring. */
function pop(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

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
        if (k === 7) {
          // fall: a looping descent with a lazy sideways drift and a tumble.
          // Falling things would litter the code, so they only exist while
          // the scene is in motion.
          if (still) {
            _scale.setScalar(0);
          } else {
            const range = amp[i];
            const cycle = (time * speed[i]) / range + phase[i];
            const u = cycle - Math.floor(cycle);
            const seed = phase[i] * 97.13;
            _pos.y = pivot[i3 + 1] - u * range;
            _pos.x += Math.sin(time * 0.7 + seed) * 0.9 + u * 1.6;
            _pos.z += Math.cos(time * 0.55 + seed * 1.7) * 0.9;
            _axis.set(Math.sin(seed), 0.4, Math.cos(seed)).normalize();
            _spin.setFromAxisAngle(_axis, time * 2.1 + seed);
            _quat.copy(_spin).multiply(_base);
            // ease in at the top, out at the ground, and with the motion level
            const fade = Math.min(1, u * 8) * Math.min(1, (1 - u) * 10);
            _scale.multiplyScalar(fade * Math.min(1, motion * 1.5));
          }
        } else if (!still && k !== 0) {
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
            _spin.setFromAxisAngle(UP, Math.sign(amp[i] || 1) * t);
            _quat.copy(_spin).multiply(_base);
          } else if (k === 5) {
            // Turn around the module's own vertical axis, carrying the
            // instance's position with it (helices, electron shells…).
            const angle = Math.sign(amp[i] || 1) * t;
            _spin.setFromAxisAngle(UP, angle);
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
          } else if (k === 6) {
            // wind: the swell is vertical on purpose — seen from straight
            // above it moves nothing, so the code survives even mid-gust.
            const swell = Math.sin(t) + 0.35 * Math.sin(t * 2.3 + 1.7);
            _pos.y += a * swell;
            _axis.set(0.8, 0, 0.6);
            _spin.setFromAxisAngle(_axis, a * 0.9 * Math.sin(t + 1.1));
            _quat.copy(_spin).multiply(_base);
          }
        }

        if (intro < 1) {
          const g = pop((intro - delay[i]) / POP);
          _scale.multiplyScalar(g);
          _pos.y = pivot[i3 + 1] + (_pos.y - pivot[i3 + 1]) * g;
        }

        _mat.compose(_pos, _quat, _scale);
        mesh.setMatrixAt(i, _mat);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
