import fs from "node:fs";
import { describe, expect, it } from "vitest";

import { shakerPose } from "./AuthoredProps";

type GltfMaterial = {
  name: string;
  alphaMode?: string;
  extensions?: Record<string, unknown>;
};

/** The JSON chunk is first in a GLB, after a 12-byte header and its own 8. */
function shakerMaterials() {
  const glb = fs.readFileSync(
    new URL("../../../../../public/models/shaker.glb", import.meta.url),
  );
  const json = JSON.parse(
    glb.toString("utf8", 20, 20 + glb.readUInt32LE(12)),
  ) as { materials: GltfMaterial[] };
  return json.materials;
}

describe("silent shaker egg", () => {
  it("shakes in a restrained window and returns exactly to rest", () => {
    expect(shakerPose(0)).toEqual({ yaw: 0, roll: -0 });
    expect(Math.abs(shakerPose(250).yaw)).toBeGreaterThan(0.01);
    expect(shakerPose(600)).toEqual({ yaw: 0, roll: 0 });
    expect(shakerPose(900)).toEqual({ yaw: 0, roll: 0 });
  });

  it("skips under reduced motion and replays deterministically", () => {
    expect(shakerPose(250, true)).toEqual({ yaw: 0, roll: 0 });
    expect(shakerPose(175)).toEqual(shakerPose(175));
  });
});

describe("shaker rendering", () => {
  it("uses alpha transparency without activating Three's transmission target", () => {
    const materials = shakerMaterials();
    const clear = materials.filter(({ alphaMode }) => alphaMode === "BLEND");
    expect(clear.map(({ name }) => name)).toEqual(["Cup"]);
    for (const { extensions } of materials)
      expect(extensions ?? {}).not.toHaveProperty("KHR_materials_transmission");
  });

  it("keeps every part the room tints by name", () => {
    const names = shakerMaterials().map(({ name }) => name);
    expect(names.sort()).toEqual(["Cup", "Lid", "LidDeep", "Ticks", "Whisk"]);
  });
});
