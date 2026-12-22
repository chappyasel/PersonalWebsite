import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SCENE = path.join(process.cwd(), "src/app/components/stacks/scene");
const read = (file: string) => fs.readFileSync(path.join(SCENE, file), "utf8");

describe("room reflections", () => {
  it("draws its picture at the room environment's size", () => {
    // three keys shader programs on this size, so a mismatch compiles a second
    // program for every metal prop.
    const room = /resolution=\{(\d+)\}/.exec(read("SceneEnvironment.tsx"));
    const own = /const SIZE = (\d+);/.exec(read("roomReflections.ts"));
    expect(room).not.toBeNull();
    expect(own?.[1]).toBe(room![1]);
  });

  it("keeps the trophy gold under the pointer", () => {
    // The cup mirrors the grass, and a rise of 2.6 turned it lime green.
    const rise = /mat\.envMapIntensity = 1 \+ ([\d.]+) \* v;/.exec(
      read("units/UnitProjects.tsx"),
    );
    expect(rise).not.toBeNull();
    expect(Number(rise![1])).toBeLessThanOrEqual(0.5);
  });
});
