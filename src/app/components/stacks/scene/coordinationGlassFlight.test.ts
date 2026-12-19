// @vitest-environment jsdom
import * as THREE from "three";
import { afterEach, expect, it, vi } from "vitest";

import { liftGlass } from "./coordinationGlassFlight";

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

it("keeps both shelf surfaces through pickup and drains the window before going flat", () => {
  const sign = document.createElement("div");
  sign.className = "cr-sign";
  document.body.append(sign);
  vi.spyOn(sign, "getBoundingClientRect").mockReturnValue(
    new DOMRect(280, 300, 108, 108),
  );
  vi.stubGlobal("getComputedStyle", () => ({ scale: "1", transform: "none" }));
  vi.stubGlobal(
    "DOMMatrixReadOnly",
    class {
      a = 0;
      b = 1;
    },
  );
  const room = new THREE.Scene();
  const eye = new THREE.PerspectiveCamera(
    60,
    innerWidth / innerHeight,
    0.1,
    100,
  );
  eye.position.z = 5;
  eye.updateMatrixWorld();
  const make = (name: string, uniform: string, value: number) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(),
      new THREE.ShaderMaterial({
        uniforms: { [uniform]: { value } },
      }),
    );
    mesh.name = name;
    room.add(mesh);
    return mesh;
  };
  const lens = make("cr-lens", "uFlat", 0),
    sea = make("cr-window", "uHot", 0.93);
  const flight = liftGlass(room, eye)!;
  const frames: number[][] = [];
  const gl = {
    clearDepth: vi.fn(),
    render: (scene: THREE.Scene, view: THREE.Camera) => {
      const projection = view.projectionMatrix.elements;
      expect(projection[0] * innerWidth).toBeCloseTo(
        projection[5] * innerHeight,
      );
      expect(
        eye.projectionMatrix.elements[5] / eye.projectionMatrix.elements[0],
      ).toBeCloseTo(eye.aspect);
      const airborne = scene.getObjectByName("cr-lens") as THREE.Mesh;
      expect(airborne.geometry).toBe(lens.geometry);
      expect(airborne.material).toBe(lens.material);
      expect(scene.rotation.z).toBeCloseTo(-Math.PI / 2);
      frames.push([
        Number(lens.material.uniforms.uFlat!.value),
        Number(sea.material.uniforms.uHot!.value),
      ]);
    },
  } as unknown as THREE.WebGLRenderer;
  for (const t of [0, 1, 1.6, 2]) {
    if (t === 1) {
      vi.stubGlobal("innerWidth", 390);
      vi.stubGlobal("innerHeight", 844);
    }
    flight(gl, t);
    expect(sign.dataset.flat).toBeUndefined();
    expect(lens.material.uniforms.uFlat!.value).toBe(0);
    expect(sea.material.uniforms.uHot!.value).toBe(0.93);
  }
  expect(frames[0]).toEqual([0, 0.93]);
  expect(frames[1]![0]).toBeGreaterThan(0);
  expect(frames[1]![1]).toBeLessThan(0.93);
  expect(frames[2]![1]).toBe(0);
  expect(frames[3]).toEqual([1, 0]);
  flight(gl, 2.06);
  expect(sign.dataset.flat).toBe("true");
  expect(frames).toHaveLength(4);
  for (const mesh of [lens, sea]) {
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
});
