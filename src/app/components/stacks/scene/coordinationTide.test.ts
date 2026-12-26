import {
  BoxGeometry,
  FrontSide,
  Group,
  Mesh,
  PerspectiveCamera,
  Scene,
  type ShaderMaterial,
  SphereGeometry,
  Texture,
  Vector2,
} from "three";
import { describe, expect, it } from "vitest";

import { GLOBE_NAME } from "./coordinationBreak";
import {
  SEA_CROSSING_MS,
  SeaPlayback,
  TIDE_MS_PER_SECOND,
  tideHour,
} from "./coordinationHandoff";
import { type Plunge, globePose, makeShelf, waterline } from "./coordinationTide";

describe("the shelf's last floating object", () => {
  it.each([
    [1080, 680, 0.5],
    [390, 844, 0.5],
    [720, 375, 0.84],
  ] as const)(
    "takes the globe from its own shelf position to CR at %i by %i",
    (w, h, horizon) => {
      const at = (t: number) =>
        globePose(t, new Vector2(0.36, 0.2), 0.08, w, h, horizon);
      expect(at(0)).toMatchObject({ x: 0.36, y: 0.2, scale: 1 });
      expect(at(1.95).y).toBeGreaterThan(at(1.6).y);
      const end = at(SEA_CROSSING_MS / TIDE_MS_PER_SECOND);
      const firstSeaFrame = at(2.95);
      const surface = horizon + 0.4 * (1 - horizon);
      for (const t of [1.9, 2.1, 2.4, 2.95, 3.6, 4.2]) {
        expect(at(t).x).toBeCloseTo(0.36, 6);
        expect(at(t).scale).toBeCloseTo(1, 6);
      }
      expect(Math.abs(firstSeaFrame.y - end.y) * h).toBeLessThan(2);
      expect(end.y + 0.46 * 0.08).toBeCloseTo(surface);
      expect(waterline(2.2, horizon)).toBeCloseTo(surface, 6);
      expect(waterline(4, horizon)).toBeCloseTo(surface, 6);
    },
  );

  it("keeps an edge landing visible on a narrow screen", () => {
    const end = globePose(4, new Vector2(-0.03, 0.2), 0.08, 390, 844, 0.5);
    expect(end.x * 390).toBeCloseTo(1.25 * 0.08 * 844);
    expect(end.scale).toBe(1);
  });

  it("lifts a low globe only after release without first snapping to the water", () => {
    const at = (t: number) =>
      globePose(t, new Vector2(0.28, 0.7), 0.08, 1080, 680, 0.5);
    for (const t of [0, 0.94, 1.54])
      expect(at(t)).toEqual({ x: 0.28, y: 0.7, scale: 1, turn: 0 });
    expect(at(1.541).y).toBeCloseTo(0.7, 5);
    expect(at(1.8).y).toBeLessThan(0.7);
  });

  it("starts its bounce exactly where the moving water meets the falling globe", () => {
    const hit = 1.9;
    const radius = 0.08;
    const at = (y: number, t: number) =>
      globePose(t, new Vector2(0.38, y), radius, 1080, 680, 0.5);
    const contact = waterline(hit, 0.5) - radius * at(0, hit).scale * 0.46;
    const start = contact - 1.55 * (hit - 1.54) ** 2;
    expect(at(start, hit - 0.0001).y).toBeLessThan(contact);
    expect(at(start, hit).y).toBeCloseTo(contact, 6);
    expect(at(start, hit + 0.0001).y).toBeGreaterThan(contact);
  });

  it("keeps the floating mesh over a late sea without holding up the link", () => {
    const clock = new SeaPlayback();
    clock.globe = "305-66";
    for (let ms = 0; ms < 7600; ms += 50) clock.step(ms);
    expect(clock.step(7600)).toBe(3.8);
    expect(clock.afloat).toBe(0);
    clock.seaReady();
    expect(clock.afloat).toBe(0);
    for (let ms = 7650; ms <= 8000; ms += 50) clock.step(ms);
    clock.seaReady();
    expect(clock.afloat).toBe(0.5);
    for (let ms = 8050; ms < SEA_CROSSING_MS; ms += 50) clock.step(ms);
    expect(clock.step(SEA_CROSSING_MS)).toBe(4.2);
    expect(clock.afloat).toBe(1);
  });

  it("keeps the epoch of the click through a change of day", () => {
    const click = Date.UTC(2026, 11, 19, 23, 59, 58) - performance.timeOrigin;
    expect(tideHour(click)).toBe(23);
    expect(tideHour(click + SEA_CROSSING_MS)).toBe(0);
  });
});

it.each([100, 500])(
  "finishes the wave within nine seconds at a steady %i ms per frame",
  (gap) => {
    const clock = new SeaPlayback();
    for (let ms = 0; ms <= 9000; ms += gap) clock.step(ms);
    expect(clock.elapsedMs).toBe(SEA_CROSSING_MS);
  },
);

it("fits the same captured globe to each screen after a rotation", () => {
  const room = new Scene();
  const camera = new PerspectiveCamera(90, 0.5, 0.1, 100);
  camera.position.z = 5;
  camera.updateMatrixWorld();
  const group = new Group();
  group.name = "stacks-about-landmark:globe";
  const sphere = new Mesh(new BoxGeometry(2, 2, 2));
  sphere.name = "stacks-spin";
  sphere.position.x = -2;
  group.add(sphere);
  room.add(group);
  room.updateMatrixWorld();
  const props = makeShelf(room, camera, new Texture());
  const uniforms = (
    props.shelf.children[0] as Mesh<BoxGeometry, ShaderMaterial>
  ).material.uniforms;
  try {
    expect(props.globe).toBe("100-100");
    const floating = props.shelf.children[0] as Mesh;
    expect(floating.material).toMatchObject({
      side: FrontSide,
      transparent: true,
      depthWrite: false,
      premultipliedAlpha: true,
    });
    props.update(1, 800, 400, 0.5);
    expect(uniforms.widthScale!.value).toBeCloseTo(1);
    props.update(3, 400, 800, 0.5);
    expect((uniforms.drift!.value as Vector2).x).toBeCloseTo(0.225 - 0.1);
    props.update(3, 800, 400, 0.5);
    expect((uniforms.drift!.value as Vector2).x).toBeCloseTo(0);
    expect(uniforms.widthScale!.value).toBeCloseTo(0.25);
  } finally {
    props.dispose();
  }
});

it("drops both rows, the portrait, and both globes with their support", () => {
  const room = new Scene();
  const camera = new PerspectiveCamera(90, 1, 0.1, 100);
  camera.position.z = 5;
  camera.updateMatrixWorld();
  const add = (name: string, y: number, z = 0) => {
    const group = new Group();
    group.name =
      name === "wood" ? "shelf-structure:0" : "stacks-about-landmark:" + name;
    const mesh = new Mesh(new BoxGeometry(0.4, 0.4, 0.1));
    if (name === "globe") mesh.name = "stacks-spin";
    mesh.position.set(0, y, z);
    group.add(mesh);
    room.add(group);
    return mesh.geometry;
  };
  const sea = add("coordination-globe", 0);
  // Exaggerate the depth difference. Even a board six times closer to
  // the camera must not slow the globe down at the handoff.
  const board = add("wood", 0, 5 - 5 / 6);
  const globe = add("globe", 2);
  const items = [
    sea,
    add("portrait", 2),
    add("reading-stack", -1),
    globe,
    add("family-frame", 2, -0.25),
    add("desk-lamp", -0.9, 0.25),
  ];
  room.updateMatrixWorld();
  const props = makeShelf(room, camera, new Texture());
  const fall = (geometry: BoxGeometry) => {
    const piece = props.shelf.children.find(
      (child) => child instanceof Mesh && child.geometry === geometry,
    ) as Mesh<BoxGeometry, ShaderMaterial>;
    const drift = piece.material.uniforms.drift!.value as Vector2;
    // Undo the perspective division used to place the mesh in the shader.
    const depth = 5 - piece.matrix.elements[14];
    return 2 * depth * drift.y;
  };
  try {
    expect(props.globe).toBe("500-20");
    let last = 0;
    for (const t of [1.05, 1.35, 1.54, 1.59, 1.64, 1.69]) {
      props.update(t, 1000, 1000, 0.5);
      const distance = fall(board);
      for (const item of items) expect(fall(item)).toBeCloseTo(distance, 6);
      if (t > 1.54) expect(distance).toBeGreaterThan(last);
      last = distance;
    }
    props.update(1.74, 1000, 1000, 0.5);
    expect(fall(board)).toBeCloseTo(4 * 1.55 * 0.1 ** 2 * 10, 6);

    props.update(2.95, 720, 300, 0.84);
    const globeY = (0.3 + fall(globe) / 10) * 300;
    const targetY = waterline(2.95, 0.84) * 300 - 0.46 * 6;
    expect(Math.abs(globeY - targetY)).toBeLessThan(2);
  } finally {
    props.dispose();
  }
});

it("leaves the broken globe out of the falling shelf and keeps its stand", () => {
  const room = new Scene();
  const camera = new PerspectiveCamera(90, 2, 0.1, 100);
  camera.position.z = 5;
  camera.updateMatrixWorld();
  const group = new Group();
  group.name = "stacks-about-landmark:coordination-globe";
  const stand = new Mesh(new BoxGeometry(0.4, 0.2, 0.4));
  const glass = new Group();
  glass.name = GLOBE_NAME;
  const ball = new Mesh(new SphereGeometry(0.25));
  glass.add(ball);
  // The crossing has hidden it by now (CoordinationCrossingPass).
  glass.visible = false;
  group.add(stand, glass);
  room.add(group);
  room.updateMatrixWorld();
  const props = makeShelf(room, camera, new Texture());
  try {
    const shapes = props.shelf.children.map((o) => (o as Mesh).geometry);
    expect(shapes).toContain(stand.geometry);
    expect(shapes).not.toContain(ball.geometry);
  } finally {
    props.dispose();
  }
});

it("carries the fall through the surface and hands off below the waves", () => {
  const clock = new SeaPlayback();
  clock.seaReady(true);
  const at = (t: number) => {
    clock.elapsedMs = 2000 * t;
    const origin = new Vector2(
      0.3,
      waterline(2, 0.5) - 0.08 * 0.46 - 1.55 * (2 - 1.54) ** 2,
    );
    return globePose(t, origin, 0.08, 1080, 680, 0.5, clock).y;
  };
  const before = at(1.999);
  expect(clock.diveAt).toBeNull();
  const contact = at(2);
  const after = at(2.001);
  expect((after - contact) / 0.001).toBeCloseTo((contact - before) / 0.001, 1);
  expect(clock.diveAt).toBeCloseTo(2);
  expect(at(2.216) - 0.08).toBeGreaterThan(waterline(2.216, 0.5));
  expect(clock.surfacing).toBeCloseTo(0.22);
  at(2.98);
  expect(clock.surfacing).toBeCloseTo(1);
  expect(clock.afloat).toBeLessThan(0.01);
});

it("never replays the plunge after a late load or with an older sea", () => {
  for (const late of [true, false]) {
    const clock = new SeaPlayback();
    clock.elapsedMs = late ? 5100 : 100;
    clock.seaReady(late);
    clock.contact(2);
    expect(clock.diveAt).toBeNull();
    expect(clock.surfacing).toBe(0);
    clock.elapsedMs = 7200;
    expect(clock.surfacing).toBe(1);
  }
});

it("measures the globe before spinning its boxes into world space", () => {
  const room = new Scene();
  const camera = new PerspectiveCamera(90, 1, 0.1, 100);
  camera.position.z = 5;
  camera.updateMatrixWorld();
  const globe = new Group(),
    axle = new Group();
  globe.name = "stacks-about-landmark:globe";
  axle.name = "stacks-spin";
  axle.rotation.z = Math.PI / 4;
  const shape = new BoxGeometry(2, 2, 2);
  axle.add(new Mesh(shape));
  globe.add(axle);
  room.add(globe);
  room.updateMatrixWorld();
  const props = makeShelf(room, camera, new Texture());
  try {
    expect(props.globe).toBe("500-100");
  } finally {
    props.dispose();
    shape.dispose();
  }
});

it("knows CR's sea is fully in after a stall it slept through", () => {
  const clock = new SeaPlayback();
  clock.step(0);
  expect(clock.live).toBe(0);
  clock.seaReady(false, 100);
  clock.step(450);
  expect(clock.live).toBe(0.5);
  clock.seaReady(false, 460);
  clock.step(1450);
  expect(clock.live).toBe(1);
});

it("keeps the local rebound when the map arrives after the sea", () => {
  const clock = new SeaPlayback();
  clock.seaReady(false);
  clock.elapsedMs = 4400;
  clock.seaReady(true);
  clock.contact(2);
  clock.contact(2.3);
  expect(clock.diveAt).toBeNull();
  expect(clock.surfacing).toBe(0);
});

it.each([
  ["smoothly", 1 / 60],
  ["in slow frames while the water still rises", 0.13],
  ["in one long frame", 1.4],
])("says when a thing goes into the water and closes over, %s", (_, step) => {
  const room = new Scene();
  const camera = new PerspectiveCamera(90, 1, 0.1, 100);
  camera.position.z = 5;
  camera.updateMatrixWorld();
  const book = new Group();
  book.name = "stacks-about-landmark:book";
  book.add(new Mesh(new BoxGeometry(1, 0.6, 0.2)));
  room.add(book);
  room.updateMatrixWorld(true);
  for (const start of [1.3, 1.33, 1.36, 1.39, 1.42, 1.45, 1.48, 1.5]) {
    const events: Plunge[] = [];
    const props = makeShelf(room, camera, new Texture(), undefined, (event) =>
      events.push({ ...event }),
    );
    try {
      for (let t = start; t < 3; t += step) props.update(t, 1000, 1000, 0.5);
      expect(events.filter((e) => e.touch === "in")).toHaveLength(1);
      expect(events.filter((e) => e.touch === "under")).toHaveLength(1);
      expect(events[0]!.touch).toBe("in");
      expect(events.at(-1)!.touch).toBe("under");
      expect(events[0]!.moved).toBeGreaterThan(0);
      for (const e of events) {
        expect(e.half).toBeCloseTo(0.05, 2);
        expect(e.line).toBeGreaterThan(0.69);
      }
    } finally {
      props.dispose();
    }
  }
});
