import type * as THREE from "three";

/** Wind/poke lean happens in the vertex shader, after Three has computed the
 * instance bounds. 0.5 exceeds the grass's 0.28-radian maximum throw and the
 * flowers' two-pixel floor/wind displacement. */
export function padInstanceBounds(mesh: THREE.InstancedMesh) {
  // Three measures only the first `mesh.count` instances. Survival draws 40%
  // of them, so bounds taken then would cull the rest once recovery fills the
  // field back in: measure the whole buffer, then restore the draw count.
  const drawn = mesh.count;
  mesh.count = mesh.instanceMatrix.count;
  mesh.computeBoundingBox();
  mesh.computeBoundingSphere();
  mesh.count = drawn;
  mesh.boundingBox?.expandByScalar(0.5);
  if (mesh.boundingSphere) mesh.boundingSphere.radius += 0.5;
}
