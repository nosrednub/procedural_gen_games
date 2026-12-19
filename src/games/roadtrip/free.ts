// Dropping a tile or a strip: free its geometry, keep the materials. Materials
// here are shared module-wide (one per kind of thing), and disposing them would
// make every later tile recompile its shaders.
import * as THREE from 'three';

export function freeGeometry(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry && !m.geometry.userData.shared) m.geometry.dispose();
    if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
  });
}
