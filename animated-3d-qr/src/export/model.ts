import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { USDZExporter } from 'three/examples/jsm/exporters/USDZExporter.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Flatten every InstancedMesh into ordinary merged meshes.
 *
 * Neither the USDZ exporter nor most AR viewers read GPU instancing, so the
 * sculpture is baked before it leaves the browser. Instances are grouped by
 * colour so per-instance tints survive as real materials.
 */
export function bakeInstances(source: THREE.Object3D): THREE.Group {
  const baked = new THREE.Group();
  baked.name = 'animated-3d-qr';
  const matrix = new THREE.Matrix4();
  const colour = new THREE.Color();

  source.traverse((object) => {
    if ((object as THREE.InstancedMesh).isInstancedMesh) {
      const mesh = object as THREE.InstancedMesh;
      const buckets = new Map<number, THREE.BufferGeometry[]>();
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        let key = -1;
        if (mesh.instanceColor) {
          mesh.getColorAt(i, colour);
          key = colour.getHex();
        }
        const geometry = mesh.geometry.clone().applyMatrix4(matrix);
        geometry.deleteAttribute('uv');
        const list = buckets.get(key) ?? [];
        list.push(geometry);
        buckets.set(key, list);
      }
      for (const [key, list] of buckets) {
        const merged = mergeGeometries(list, false);
        list.forEach((g) => g.dispose());
        if (!merged) continue;
        const base = mesh.material as THREE.MeshStandardMaterial;
        const material = base.clone();
        if (key >= 0) material.color = new THREE.Color(key);
        const out = new THREE.Mesh(merged, material);
        out.name = `${mesh.name || 'part'}-${key >= 0 ? key.toString(16) : 'base'}`;
        baked.add(out);
      }
    } else if ((object as THREE.Mesh).isMesh) {
      const mesh = object as THREE.Mesh;
      const clone = new THREE.Mesh(
        mesh.geometry.clone().applyMatrix4(mesh.matrixWorld),
        (mesh.material as THREE.Material).clone(),
      );
      clone.name = mesh.name || 'plate';
      baked.add(clone);
    }
  });
  return baked;
}

function disposeBaked(group: THREE.Group) {
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
  });
}

/** glTF binary — the portable 3D format for the web, Blender, Unity, etc. */
export async function exportGlb(source: THREE.Object3D): Promise<Blob> {
  const baked = bakeInstances(source);
  try {
    const exporter = new GLTFExporter();
    const result = (await exporter.parseAsync(baked, { binary: true })) as ArrayBuffer;
    return new Blob([result], { type: 'model/gltf-binary' });
  } finally {
    disposeBaked(baked);
  }
}

/**
 * USDZ — tapping this file on an iPhone opens it in AR Quick Look, so the code
 * can be placed on a real table and scanned off the screen of another phone.
 */
export async function exportUsdz(source: THREE.Object3D): Promise<Blob> {
  const baked = bakeInstances(source);
  try {
    const exporter = new USDZExporter();
    const scene = new THREE.Scene();
    scene.add(baked);
    const result = await exporter.parseAsync(scene);
    return new Blob([result as unknown as BlobPart], { type: 'model/vnd.usdz+zip' });
  } finally {
    disposeBaked(baked);
  }
}
