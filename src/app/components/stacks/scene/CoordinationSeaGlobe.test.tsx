import { createRoot, extend } from "@react-three/fiber";
import { act } from "react";
import * as THREE from "three";
import { afterEach, expect, it, vi } from "vitest";

import { CoordinationSeaGlobe } from "./CoordinationSeaGlobe";
import { createCoordinationBurst } from "./coordinationNetwork";

vi.mock("./roomReflections", () => ({ useRoomReflection: () => null }));

afterEach(() => vi.unstubAllGlobals());

it("keeps its light out of the ambient occlusion pass's transparency mask", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  extend({
    CylinderGeometry: THREE.CylinderGeometry,
    Group: THREE.Group,
    Mesh: THREE.Mesh,
    MeshBasicMaterial: THREE.MeshBasicMaterial,
    MeshStandardMaterial: THREE.MeshStandardMaterial,
    PlaneGeometry: THREE.PlaneGeometry,
    SphereGeometry: THREE.SphereGeometry,
  });
  const canvas = { width: 800, height: 600 } as HTMLCanvasElement;
  const root = createRoot(canvas);
  await root.configure({
    frameloop: "never",
    size: { width: 800, height: 600, top: 0, left: 0 },
    gl: {
      render: vi.fn(),
      setPixelRatio: vi.fn(),
      setSize: vi.fn(),
      getPixelRatio: () => 2,
      domElement: canvas,
    } as unknown as THREE.WebGLRenderer,
  });
  let store!: ReturnType<typeof root.render>;
  await act(async () => {
    store = root.render(
      <CoordinationSeaGlobe
        dark={false}
        live={false}
        engaged={false}
        dragged={false}
        still
        burstSignal={{ current: createCoordinationBurst() }}
      />,
    );
    await Promise.resolve();
  });

  const lights: THREE.Object3D[] = [];
  store.getState().scene.traverse((object) => {
    const { material } = object as THREE.Mesh<
      THREE.BufferGeometry,
      THREE.Material
    >;
    if (material?.blending === THREE.AdditiveBlending) lights.push(object);
  });
  expect(lights).toHaveLength(1);
  expect(lights[0]!.userData.treatAsOpaque).toBe(true);

  await act(async () => root.unmount());
});
