import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { USDZExporter } from 'three/examples/jsm/exporters/USDZExporter.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Flatten every InstancedMesh into ordinary merged meshes.
 *
 * Neither the USDZ exporter nor most AR viewers read GPU instancing, so the
 * sculpture is baked before it leaves the browser. Instances are grouped by
 * colour so per-instance tints survive as real materials.
 */
export function bakeInstances(
  source: THREE.Object3D,
  options: { flattenVertexColors?: boolean; weld?: boolean } = {},
): THREE.Group {
  const baked = new THREE.Group();
  baked.name = 'qr3d';
  const matrix = new THREE.Matrix4();
  const colour = new THREE.Color();
  source.updateMatrixWorld(true);

  /** The colour a material has in the studio, whatever view is on screen. */
  const studioColour = (material: THREE.MeshStandardMaterial) =>
    ((material.userData.baseColor as THREE.Color | undefined) ?? material.color).clone();

  source.traverse((object) => {
    if ((object as THREE.InstancedMesh).isInstancedMesh) {
      const mesh = object as THREE.InstancedMesh;
      if (mesh.userData.noExport) return;
      // Parts may name a lighter stand-in for files: a canopy that costs
      // nothing on screen is a hundred megabytes baked into a model.
      const template = (mesh.userData.exportGeometry as THREE.BufferGeometry | undefined) ?? mesh.geometry;
      const buckets = new Map<number, THREE.BufferGeometry[]>();
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        // Petals and snow are parked at zero size whenever the scene is still.
        if (Math.abs(matrix.determinant()) < 1e-9) continue;
        let key = -1;
        if (mesh.instanceColor) {
          mesh.getColorAt(i, colour);
          key = colour.getHex();
        }
        const geometry = template.clone().applyMatrix4(matrix);
        geometry.deleteAttribute('uv');
        const list = buckets.get(key) ?? [];
        list.push(geometry);
        buckets.set(key, list);
      }
      for (const [key, list] of buckets) {
        let merged = mergeGeometries(list, false);
        list.forEach((g) => g.dispose());
        if (!merged) continue;
        if (options.weld) {
          // Sharing vertices roughly halves a text format like USD, at the
          // cost of the faceted look.
          merged.deleteAttribute('normal');
          const welded = mergeVertices(merged, 1e-3);
          merged.dispose();
          welded.computeVertexNormals();
          merged = welded;
        }
        const base = mesh.material as THREE.MeshStandardMaterial;
        const material = base.clone();
        material.color = studioColour(base);
        if (key >= 0) material.color.multiply(new THREE.Color(key));
        material.emissive?.setScalar(0);
        const out = new THREE.Mesh(merged, material);
        out.name = `${mesh.name || 'part'}-${key >= 0 ? key.toString(16) : 'base'}`;
        baked.add(out);
      }
    } else if ((object as THREE.Mesh).isMesh) {
      const mesh = object as THREE.Mesh;
      const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
      const material = (mesh.material as THREE.MeshStandardMaterial).clone();
      if (material.color) material.color = studioColour(mesh.material as THREE.MeshStandardMaterial);
      material.emissive?.setScalar(0);
      const tint = geometry.getAttribute('color');
      if (options.flattenVertexColors && material.vertexColors && tint) {
        // USDZ carries no per-vertex colour, so hand it the average instead of
        // letting carved bark and turf arrive plain white.
        let r = 0;
        let g = 0;
        let b = 0;
        for (let i = 0; i < tint.count; i++) {
          r += tint.getX(i);
          g += tint.getY(i);
          b += tint.getZ(i);
        }
        material.color.setRGB(r / tint.count, g / tint.count, b / tint.count);
        material.vertexColors = false;
        geometry.deleteAttribute('color');
      }
      const clone = new THREE.Mesh(geometry, material);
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
  const baked = bakeInstances(source, { flattenVertexColors: true, weld: true });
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
