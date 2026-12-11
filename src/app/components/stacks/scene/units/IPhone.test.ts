// The shipped iPhone model against Apple's iPhone 18 Pro dimensional drawing
// (2026-09-09): overall size, the camera's height off the back, and the
// placement that puts the screen where PhoneScreen draws it.
import { readFileSync } from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";

import {
  IPHONE_FRONT_Z,
  IPHONE_HEIGHT,
  IPHONE_MODEL_SCALE,
  glacierColour,
  iphoneModelPlacement,
  prepareIPhoneMaterial,
} from "./IPhone";

/** The GLB without its textures: node has no image decoder, and only the
 * geometry and materials matter here. */
function geometryOnlyGlb() {
  const buf = readFileSync(
    path.join(process.cwd(), "public/models/iphone-18-pro.glb"),
  );
  const jsonLength = buf.readUInt32LE(12);
  type TextureSlots = Partial<Record<string, unknown>>;
  const json = JSON.parse(
    buf.subarray(20, 20 + jsonLength).toString("utf8"),
  ) as {
    images?: unknown;
    textures?: unknown;
    samplers?: unknown;
    materials?: (TextureSlots & { pbrMetallicRoughness?: TextureSlots })[];
  };
  const bin = buf.subarray(20 + jsonLength);
  delete json.images;
  delete json.textures;
  delete json.samplers;
  for (const material of json.materials ?? []) {
    const pbr = material.pbrMetallicRoughness ?? {};
    delete pbr.baseColorTexture;
    delete pbr.metallicRoughnessTexture;
    delete material.normalTexture;
    delete material.occlusionTexture;
    delete material.emissiveTexture;
  }
  let jsonChunk = Buffer.from(JSON.stringify(json), "utf8");
  jsonChunk = Buffer.concat([
    jsonChunk,
    Buffer.alloc((4 - (jsonChunk.length % 4)) % 4, 0x20),
  ]);
  const head = Buffer.alloc(20);
  head.write("glTF", 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(20 + jsonChunk.length + bin.length, 8);
  head.writeUInt32LE(jsonChunk.length, 12);
  head.write("JSON", 16);
  const out = Buffer.concat([head, jsonChunk, bin]);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}

async function loadModel() {
  await MeshoptDecoder.ready;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.parseAsync(geometryOnlyGlb(), "");
  return gltf.scene;
}

/** Bounds of the meshes using matching materials, in world space. */
function boundsOf(scene: THREE.Object3D, test: (name: string) => boolean) {
  const box = new THREE.Box3();
  scene.updateMatrixWorld(true);
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const material = object.material as THREE.Material;
    if (test(material.name)) box.expandByObject(object);
  });
  return box;
}

describe("the Projects iPhone model", () => {
  it("is the drawing's 150.01 tall and 71.85 wide plus its 0.45 buttons", async () => {
    const box = new THREE.Box3().setFromObject(await loadModel());
    const mm = box.getSize(new THREE.Vector3()).multiplyScalar(1000);
    expect(mm.y).toBeCloseTo(150.01, 0);
    expect(mm.x).toBeGreaterThan(71.85);
    expect(mm.x).toBeLessThan(71.85 + 2 * 0.45 + 0.3);
  });

  it("stands its camera 4.89 mm (2.78 plateau + 2.11 lenses) off an 8.75 mm body", async () => {
    const scene = await loadModel();
    const all = new THREE.Box3().setFromObject(scene);
    const panel = boundsOf(scene, (name) => name === "COLOUR_Blue_Backpanel");
    // The front glass is +z; the glass back panel lies on the body's back.
    const body = (all.max.z - panel.min.z) * 1000;
    const camera = (panel.min.z - all.min.z) * 1000;
    expect(body).toBeGreaterThan(8.5);
    expect(body).toBeLessThan(9.0);
    expect(camera).toBeGreaterThan(4.4);
    expect(camera).toBeLessThan(5.2);
  });

  it("places the screen on IPHONE_FRONT_Z facing −z, bottom on y 0", async () => {
    const scene = await loadModel();
    const placement = iphoneModelPlacement(
      new THREE.Box3().setFromObject(scene),
    );
    const inner = new THREE.Group();
    inner.position.set(...placement.offset);
    inner.add(scene);
    const outer = new THREE.Group();
    outer.position.set(...placement.position);
    outer.rotation.y = placement.rotationY;
    outer.scale.setScalar(placement.scale);
    outer.add(inner);
    outer.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(outer);
    expect(box.min.z).toBeCloseTo(IPHONE_FRONT_Z, 4);
    expect(box.min.y).toBeCloseTo(0, 4);
    expect(box.max.y).toBeCloseTo(IPHONE_HEIGHT, 2);
    expect((box.min.x + box.max.x) / 2).toBeCloseTo(0, 4);
    // The camera is on the back, which now faces +z.
    const lens = boundsOf(outer, (name) => name.startsWith("BASE_Cam_Lens"));
    expect(lens.max.z).toBeGreaterThan(box.max.z - 0.01);
    expect(IPHONE_MODEL_SCALE).toBeCloseTo(0.72 / 0.07185, 6);
  });

  it("keeps the aluminium partly diffuse and drops faint glass", () => {
    const metal = new THREE.MeshStandardMaterial({
      metalness: 1,
      roughness: 0.1,
    });
    expect(prepareIPhoneMaterial(metal)).toBe(true);
    expect(metal.metalness).toBe(0.35);
    expect(metal.roughness).toBe(0.35);
    const faint = new THREE.MeshStandardMaterial({
      transparent: true,
      opacity: 0.2,
    });
    expect(prepareIPhoneMaterial(faint)).toBe(false);
    const back = new THREE.MeshStandardMaterial({
      transparent: true,
      opacity: 0.8,
    });
    expect(prepareIPhoneMaterial(back)).toBe(true);
    expect(back.transparent).toBe(false);
    expect(back.opacity).toBe(1);
  });

  it("recolours every blue part but the screen, and nothing else", async () => {
    const names = new Set<string>();
    (await loadModel()).traverse((object) => {
      if (object instanceof THREE.Mesh)
        names.add((object.material as THREE.Material).name);
    });
    const blue = [...names].filter((name) => name.startsWith("COLOUR_Blue_"));
    expect(blue.length).toBeGreaterThan(4);
    for (const name of blue) {
      const colour = glacierColour(name);
      if (name === "COLOUR_Blue_Screen") expect(colour).toBeNull();
      else expect(colour).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(glacierColour("BASE_Cam_Lens01")).toBeNull();
  });
});
