import { PhysicsSceneScope } from "../scene/PhysicsSceneProvider";
import { type ShelfHandle, prepareScenePhysics, warm } from "../scene/physics";
import { SHELF_SURFACE } from "../scene/shelfGeometry";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { IMPACT_MIN_SPEED, impactGain } from "./roomSounds";
import { type SoundCue, subscribeSoundCues } from "./soundCue";

type Impact = Extract<SoundCue, { type: "impact" }> & { frame: number };

async function run(height: number, velocity: [number, number, number]) {
  await warm();
  const unit = new THREE.Group();
  const shelf = new THREE.Group();
  shelf.position.y = SHELF_SURFACE.top;
  unit.add(shelf);
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2));
  mesh.position.y = 0.1;
  group.add(mesh);
  shelf.add(group);
  unit.updateWorldMatrix(true, true);
  const entry: ShelfHandle = {
    key: "grab:mug",
    unitIndex: 0,
    group,
    base: group.position.clone(),
    spin: 0.9,
    shape: "box",
    plane: "top",
    massKg: 0.4,
    phase: { current: "rest" },
    physicsEnabled: true,
  };
  const scope = new PhysicsSceneScope();
  scope.registerRoot({ id: "unit:0", kind: "unit", unitIndex: 0, root: unit });
  scope.registerHandle(entry);
  const prepared = prepareScenePhysics(scope, entry);
  if (prepared.status !== "ready") throw new Error(prepared.status);

  const impacts: Impact[] = [];
  let frame = 0;
  const stop = subscribeSoundCues((cue) => {
    if (cue.type === "impact") impacts.push({ ...cue, frame });
  });
  const step = (count: number) => {
    for (let index = 0; index < count; index += 1)
      prepared.world.tick(1 / 60, ++frame);
  };
  step(60);
  const atRest = impacts.length;
  prepared.world.grab(entry);
  prepared.world.moveHeld(
    entry,
    {
      position: new THREE.Vector3(0, height, 0),
      quaternion: new THREE.Quaternion(),
    },
    1 / 60,
  );
  const carried = impacts.length;
  prepared.world.release(entry, new THREE.Vector3(...velocity));
  step(240);
  stop();
  return { impacts, atRest, carried };
}

const heard = (impacts: Impact[]) =>
  impacts.filter((impact) => impact.speed >= IMPACT_MIN_SPEED);

describe("landing sounds from the real solver", () => {
  it("says nothing at rest or in the hand, then reports the landing", async () => {
    const { impacts, atRest, carried } = await run(0.3, [0, 0, 0]);
    expect(atRest).toBe(0);
    expect(carried).toBe(0);
    const landing = heard(impacts)[0]!;
    expect(landing).toMatchObject({ id: "grab:mug", ground: false });
    expect(landing.at.y).toBeCloseTo(SHELF_SURFACE.top, 1);
    // Free fall from 0.3 units is about 2.4 units a second.
    expect(landing.speed).toBeGreaterThan(1.5);
    expect(landing.speed).toBeLessThan(3);
  });

  it("hears nothing when an overlapping prop leaves the shelf", async () => {
    const { impacts } = await run(-0.02, [0, 1.5, 0]);
    const first = impacts[0]!;
    expect(first.speed).toBeLessThan(0);
    expect(impactGain(first.speed)).toBe(0);
  });

  it("goes quiet once the prop has settled", async () => {
    const { impacts } = await run(0.3, [0, 0, 0]);
    expect(heard(impacts).every((impact) => impact.frame < 180)).toBe(true);
  });

  it("is louder from higher up", async () => {
    const low = heard((await run(0.08, [0, 0, 0])).impacts)[0]!;
    const high = heard((await run(0.4, [0, 0, 0])).impacts)[0]!;
    expect(impactGain(high.speed)).toBeGreaterThan(impactGain(low.speed));
  });

  it("knows the meadow from the shelf", async () => {
    const { impacts } = await run(0.3, [0, 1, 4]);
    expect(heard(impacts).some((impact) => impact.ground)).toBe(true);
  });
});
