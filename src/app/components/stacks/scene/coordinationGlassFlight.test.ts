// @vitest-environment jsdom
import * as THREE from "three";
import { afterEach, expect, it, vi } from "vitest";

import { liftGlass } from "./coordinationGlassFlight";

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

it("lifts the open glass alone and carries the glint into its turn before going flat", () => {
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
  const lens = new THREE.Mesh(
    new THREE.PlaneGeometry(),
    new THREE.ShaderMaterial({
      uniforms: {
        uFlat: { value: 0 },
        uSweep: { value: 0.25 },
        uHot: { value: 0.93 },
      },
    }),
  );
  lens.name = "cr-lens";
  // The crossing hides the shelf's mark before the flight borrows it.
  lens.visible = false;
  room.add(lens);
  const { uFlat, uSweep, uHot } = lens.material.uniforms;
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
      expect(airborne.visible).toBe(true);
      expect(airborne.geometry).toBe(lens.geometry);
      expect(airborne.material).toBe(lens.material);
      expect(scene.rotation.z).toBeCloseTo(-Math.PI / 2);
      expect(scene.children).toEqual([airborne]);
      frames.push([
        Number(uFlat!.value),
        Number(uSweep!.value),
        Number(uHot!.value),
      ]);
    },
  } as unknown as THREE.WebGLRenderer;
  for (const t of [0, 1, 1.6, 2]) {
    if (t === 1) {
      vi.stubGlobal("innerWidth", 390);
      vi.stubGlobal("innerHeight", 844);
    }
    // The shelf can stop receiving hover events once the canvas is covered.
    uSweep!.value = 0;
    uHot!.value = 0;
    flight(gl, t);
    expect(sign.dataset.flat).toBeUndefined();
    expect([uFlat!.value, uSweep!.value, uHot!.value]).toEqual([0, 0, 0]);
  }
  expect(frames[0]).toEqual([0, 0.25, 0.93]);
  expect(frames[1]![0]).toBeGreaterThan(0);
  expect(frames[1]![1]).toBeGreaterThan(0.25);
  expect(frames[1]![1]).toBeLessThan(1);
  expect(frames[1]![2]).toBeLessThan(0.93);
  expect(frames[2]![2]).toBe(0);
  expect(frames[3]).toEqual([1, 1, 0]);
  flight(gl, 2.06);
  expect(sign.dataset.flat).toBe("true");
  expect(frames).toHaveLength(4);
  lens.geometry.dispose();
  lens.material.dispose();
});
