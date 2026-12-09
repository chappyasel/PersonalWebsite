import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { padInstanceBounds } from "./meadowBounds";

describe("meadow instance bounds", () => {
  it("covers every instance while survival draws only some of them", () => {
    const mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.1, 0.1, 0.1),
      new THREE.MeshBasicMaterial(),
      2,
    );
    mesh.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 0, 0));
    mesh.setMatrixAt(1, new THREE.Matrix4().makeTranslation(10, 0, 0));
    mesh.count = 1;

    padInstanceBounds(mesh);

    expect(mesh.count).toBe(1);
    expect(mesh.boundingBox!.containsPoint(new THREE.Vector3(10, 0, 0))).toBe(
      true,
    );
    expect(
      mesh.boundingSphere!.containsPoint(new THREE.Vector3(10, 0, 0)),
    ).toBe(true);
  });
});
