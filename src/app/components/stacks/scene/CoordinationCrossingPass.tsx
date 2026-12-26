"use client";

import { useFrame } from "@react-three/fiber";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";
import * as THREE from "three";

import { blinkerPlate } from "./coordinationBlinkerPlate";
import { blinkerSpot, isShown } from "./coordinationBlinkerSpot";
import { GLOBE_NAME, type WholeGlobe } from "./coordinationBreak";
import {
  COORDINATION_BLINKER_NAME,
  COORDINATION_DUST_NAME,
  CROSSING_BLOCK_ID,
  CROSSING_TOKENS,
  type CrossingRun,
  blinkerPhase,
  coordinationCrossing,
  crossingBlinker,
  crossingBlinkerSpot,
  crossingGrid,
} from "./coordinationCrossing";
import { createCrossingDust } from "./coordinationCrossingDust";
import {
  COORDINATION_CROSSING_FRAGMENT,
  COORDINATION_CROSSING_VERTEX,
} from "./coordinationCrossingShader";
import { CROSSING_WIRE_IGNORE } from "./coordinationCrossingWire";
import { BLINKER_EM } from "./coordinationDust";
import { createTide, keepWhole } from "./coordinationTide";

/** With the dust orb switched off there is no blinker to pick up, so a small
 * one sets out from the click. */
const NO_ORB_EM = 8;

/** Runs after the composer, which renders at priority 1. */
const CROSSING_RENDER_PRIORITY = 2;

const isRoomRoot = (object: THREE.Object3D) =>
  object.name.startsWith("room-unit:") ||
  object.name === "stacks-monstera-anchor";

/** A glow is a card that only looks like light because of its texture and blend.
 * Under an override material it is a solid sheet flat against its lamp. */
const isGlow = (material: THREE.Material) =>
  material.blending !== THREE.NormalBlending ||
  (material.transparent && !material.depthWrite);

/** Sprites and points have no surface for an override material to wire. */
function staysOutOfWire(object: THREE.Object3D) {
  if (
    object.userData[CROSSING_WIRE_IGNORE] ||
    (object as THREE.Sprite).isSprite ||
    (object as THREE.Points).isPoints
  )
    return true;
  const mesh = object as THREE.Mesh;
  if (!mesh.isMesh) return false;
  const materials = Array.isArray(mesh.material)
    ? mesh.material
    : [mesh.material];
  return materials.every(
    (material) =>
      !material.visible ||
      !material.colorWrite ||
      material.opacity === 0 ||
      isGlow(material),
  );
}

/** Everything the wire pass leaves out: the environment around the room units,
 * and whatever inside them an override material would paint wrongly, like
 * invisible hit areas and glows. Lights stay put so the mask pass cannot change
 * light state. */
export function collectWirePassExclusions(scene: THREE.Object3D) {
  const excluded: THREE.Object3D[] = [];
  const holdsRoom = (object: THREE.Object3D): boolean => {
    if (isRoomRoot(object)) {
      object.traverse((child) => {
        if (staysOutOfWire(child)) excluded.push(child);
      });
      return true;
    }
    const children = object.children.map((child) => ({
      child,
      room: holdsRoom(child),
    }));
    if (!children.some(({ room }) => room)) return false;
    for (const { child, room } of children) {
      if (!room && !(child as THREE.Light).isLight) excluded.push(child);
    }
    return true;
  };
  holdsRoom(scene);
  return excluded;
}

/** World space to the page's CSS pixels. */
const projector =
  (camera: THREE.Camera, width: number, height: number) =>
  (world: THREE.Vector3) => {
    const ndc = world.clone().project(camera);
    return { x: ((ndc.x + 1) / 2) * width, y: ((1 - ndc.y) / 2) * height };
  };

const unitColor = ([r, g, b]: readonly [number, number, number]) =>
  new THREE.Vector3(r / 255, g / 255, b / 255);

function createCrossingPass(run: CrossingRun) {
  const tokens = CROSSING_TOKENS[run.theme];
  const uniforms = {
    uRoom: { value: null as THREE.Texture | null },
    uWire: { value: null as THREE.Texture | null },
    uBuffer: { value: new THREE.Vector2(1, 1) },
    uOrb: { value: new THREE.Vector2(run.origin.x, run.origin.y) },
    uDpr: { value: 1 },
    uTime: { value: 0 },
    uReach: { value: 1 },
    uDark: { value: run.theme === "dark" ? 1 : 0 },
    uGround: { value: unitColor(tokens.ground) },
    uDot: { value: unitColor(tokens.dot) },
    uTone: { value: unitColor(tokens.tone) },
    uAccent: { value: unitColor(tokens.accent) },
    uBlockMin: { value: new THREE.Vector2() },
    uBlockMax: { value: new THREE.Vector2() },
    uEm: { value: 72 },
    uBlock: { value: 0 },
    uBloom: { value: 0 },
    uFlare: { value: 0 },
    uGridScale: { value: 1 },
    uGridFade: { value: 1 },
  };
  const compositeMaterial = new THREE.ShaderMaterial({
    vertexShader: COORDINATION_CROSSING_VERTEX,
    fragmentShader: COORDINATION_CROSSING_FRAGMENT,
    uniforms,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const triangle = new THREE.BufferGeometry();
  triangle.setAttribute(
    "position",
    new THREE.BufferAttribute(
      new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]),
      3,
    ),
  );
  const compositeMesh = new THREE.Mesh(triangle, compositeMaterial);
  compositeMesh.frustumCulled = false;
  const compositeScene = new THREE.Scene();
  compositeScene.add(compositeMesh);
  const compositeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  // Filled props write depth and green, so the lines drawn after them hide
  // behind the fronts of solid objects.
  const fillMaterial = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0, 1, 0),
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
    toneMapped: false,
    fog: false,
  });
  const lineMaterial = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1, 1, 0),
    wireframe: true,
    depthWrite: false,
    toneMapped: false,
    fog: false,
  });

  const buffer = new THREE.Vector2();
  const clearColor = new THREE.Color();
  const startPhase = blinkerPhase(run.startedAt);
  let orbBlinker: THREE.Object3D | null = null;
  let dust: ReturnType<typeof createCrossingDust> | null = null;
  let lastTime: number | null = null;
  let roomTexture: THREE.FramebufferTexture | null = null;
  let wireTarget: THREE.WebGLRenderTarget | null = null;
  let exclusions: THREE.Object3D[] | null = null;

  const fit = (width: number, height: number) => {
    if (
      roomTexture?.image.width === width &&
      roomTexture.image.height === height
    )
      return;
    roomTexture?.dispose();
    wireTarget?.dispose();
    roomTexture = new THREE.FramebufferTexture(width, height);
    roomTexture.minFilter = THREE.LinearFilter;
    roomTexture.magFilter = THREE.LinearFilter;
    wireTarget = new THREE.WebGLRenderTarget(width, height, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      generateMipmaps: false,
    });
    uniforms.uRoom.value = roomTexture;
    uniforms.uWire.value = wireTarget.texture;
  };

  /** Once, on the first frame: find what the orb is showing and take it over. */
  const takeOverOrb = (
    scene: THREE.Scene,
    camera: THREE.Camera,
    width: number,
    height: number,
  ) => {
    const blinker = scene.getObjectByName(COORDINATION_BLINKER_NAME);
    if (!blinker || !isShown(blinker)) return;
    orbBlinker = blinker;
    const source = scene.getObjectByName(COORDINATION_DUST_NAME);
    if (!(source as THREE.Points | undefined)?.isPoints || !isShown(source))
      return;
    dust = createCrossingDust({
      source: source as THREE.Points<THREE.BufferGeometry>,
      orb: blinkerSpot(blinker, camera, width, height),
      theme: run.theme,
      viewport: { width, height },
      toScreen: projector(camera, width, height),
    });
    compositeScene.add(dust.points);
  };

  const renderWire = (
    gl: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
  ) => {
    exclusions ??= collectWirePassExclusions(scene);
    const hidden = exclusions.filter((object) => object.visible);
    const background = scene.background;
    const shadowUpdate = gl.shadowMap.autoUpdate;
    const autoClear = gl.autoClear;
    const clearAlpha = gl.getClearAlpha();
    gl.getClearColor(clearColor);
    for (const object of hidden) object.visible = false;
    scene.background = null;
    gl.shadowMap.autoUpdate = false;
    gl.autoClear = false;
    try {
      gl.setRenderTarget(wireTarget);
      gl.setClearColor(0x000000, 0);
      gl.clear(true, true, false);
      scene.overrideMaterial = fillMaterial;
      gl.render(scene, camera);
      scene.overrideMaterial = lineMaterial;
      gl.render(scene, camera);
      scene.overrideMaterial = null;
      gl.setRenderTarget(null);
      gl.render(compositeScene, compositeCamera);
    } finally {
      scene.overrideMaterial = null;
      scene.background = background;
      gl.setClearColor(clearColor, clearAlpha);
      for (const object of hidden) object.visible = true;
      gl.setRenderTarget(null);
      gl.autoClear = autoClear;
      gl.shadowMap.autoUpdate = shadowUpdate;
    }
  };

  return {
    draw(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
      gl.setRenderTarget(null);
      gl.getDrawingBufferSize(buffer);
      fit(buffer.x, buffer.y);
      if (!roomTexture) return;
      gl.copyFramebufferToTexture(roomTexture);

      const canvasWidth = gl.domElement.clientWidth || buffer.x;
      const dpr = buffer.x / canvasWidth;
      const width = buffer.x / dpr;
      const height = buffer.y / dpr;
      uniforms.uBuffer.value.copy(buffer);
      uniforms.uDpr.value = dpr;
      const time = performance.now() - run.startedAt;
      uniforms.uTime.value = time;
      if (lastTime === null) takeOverOrb(scene, camera, width, height);
      dust?.update(time, (time - (lastTime ?? time)) / 1000, dpr);
      lastTime = time;

      const blinker = crossingBlinker(time, startPhase);
      uniforms.uBlock.value = blinker.block;
      uniforms.uBloom.value = blinker.bloom;
      uniforms.uFlare.value = blinker.flare;
      const grid = crossingGrid(time);
      uniforms.uGridScale.value = grid.scale;
      uniforms.uGridFade.value = grid.fade;
      const from = orbBlinker
        ? blinkerSpot(orbBlinker, camera, width, height)
        : { ...run.origin, em: NO_ORB_EM };
      // The hold frame's own block, so the shader's lands exactly on it.
      const block = document
        .getElementById(CROSSING_BLOCK_ID)
        ?.getBoundingClientRect();
      const spot = crossingBlinkerSpot(
        time,
        from,
        block
          ? {
              x: (block.left + block.right) / 2,
              y: (block.top + block.bottom) / 2,
              em: block.width / BLINKER_EM.width,
            }
          : from,
      );
      blinkerPlate.place(spot, blinker.block);
      const halfWidth = (spot.em * BLINKER_EM.width) / 2;
      const halfHeight = (spot.em * BLINKER_EM.height) / 2;
      uniforms.uBlockMin.value.set(spot.x - halfWidth, spot.y - halfHeight);
      uniforms.uBlockMax.value.set(spot.x + halfWidth, spot.y + halfHeight);
      uniforms.uEm.value = spot.em;
      uniforms.uReach.value = Math.hypot(
        Math.max(run.origin.x, width - run.origin.x),
        Math.max(run.origin.y, height - run.origin.y),
      );
      renderWire(gl, scene, camera);
    },
    dispose() {
      dust?.dispose();
      roomTexture?.dispose();
      wireTarget?.dispose();
      triangle.dispose();
      compositeMaterial.dispose();
      fillMaterial.dispose();
      lineMaterial.dispose();
    },
  };
}

function ActiveCrossingPass({ run }: { run: CrossingRun }) {
  const pass = useRef<ReturnType<typeof createCrossingPass> | null>(null);
  useEffect(() => {
    const created = createCrossingPass(run);
    pass.current = created;
    return () => {
      pass.current = null;
      created.dispose();
    };
  }, [run]);
  useFrame((state) => {
    // Mounting this subscriber takes rendering away from r3f. With the
    // composer gone, as on phones, this pass has to draw the room itself.
    if (state.internal.priority <= 1)
      state.gl.render(state.scene, state.camera);
    pass.current?.draw(state.gl, state.scene, state.camera);
  }, CROSSING_RENDER_PRIORITY);
  return null;
}

/** Shows the globe the tide hid. */
function giveBack(globe: { current: THREE.Object3D | null }) {
  if (globe.current) globe.current.visible = true;
  globe.current = null;
}

function ActiveTide({ run }: { run: CrossingRun }) {
  const pass = useRef<ReturnType<typeof createTide> | null>(null);
  const globe = useRef<THREE.Object3D | null>(null);
  const whole = useRef<WholeGlobe | null>(null);
  const host = useRef<HTMLElement | null>(null);
  const clock = run.playback;
  const motion = useMemo(
    () => window.matchMedia("(prefers-reduced-motion: reduce)"),
    [],
  );
  useLayoutEffect(() => {
    host.current = document.getElementById("cr-underlay");
    return () => {
      giveBack(globe);
      if (host.current) {
        delete host.current.dataset.drawing;
        delete host.current.dataset.captured;
      }
      if (pass.current) pass.current.dispose();
      else whole.current?.picture.dispose();
      pass.current = whole.current = null;
    };
  }, [run]);
  // The glass breaks in front of the room that was behind it, so the tide needs
  // two pictures: one with the globe, and one a frame later without it.
  useFrame(({ scene }) => {
    if (globe.current || !whole.current) return;
    if (motion.matches || clock?.fallback) return;
    const object = scene.getObjectByName(GLOBE_NAME);
    if (object?.visible) {
      object.visible = false;
      globe.current = object;
    }
  }, 0);
  useFrame(({ gl, scene, camera, internal }) => {
    const lost = gl.getContext().isContextLost();
    // Once capture stops the composer, this subscriber owns the room too.
    // Keep it visible while the fallback poster is still translucent.
    const drawRoom = internal.priority <= 1 && !lost;
    if (drawRoom && (!pass.current || clock?.fallback))
      gl.render(scene, camera);
    if (!host.current || !clock || clock.fallback || !run.glass) return;
    if (motion.matches || lost) {
      delete host.current.dataset.drawing;
      clock.fallback = true;
      giveBack(globe);
      return;
    }
    try {
      if (!whole.current) {
        whole.current = keepWhole(gl, scene, camera);
        return;
      }
      pass.current ??= createTide(
        gl,
        scene,
        camera,
        run.glass,
        clock,
        whole.current,
      );
      clock.globe = pass.current.globe;
      const time = clock.step(performance.now());
      pass.current.draw(time, clock.afloat);
      if (!host.current.dataset.drawing) {
        host.current.dataset.captured = "true";
        host.current.dataset.drawing = "true";
        coordinationCrossing.capture(run);
      }
    } catch {
      // The poster continues from this frame on the same clock.
      delete host.current.dataset.drawing;
      clock.fallback = true;
      giveBack(globe);
      if (drawRoom && !gl.getContext().isContextLost())
        gl.render(scene, camera);
    }
  }, CROSSING_RENDER_PRIORITY);
  return null;
}

/** Mounts its frame subscriber only during a crossing, so the off path has no
 * render targets, texture samples, or per-frame work. */
export function CoordinationCrossingPass() {
  const run = useSyncExternalStore(
    coordinationCrossing.subscribe,
    () => coordinationCrossing.getSnapshot().run,
    () => null,
  );
  if (run?.glass) return <ActiveTide key={run.id} run={run} />;
  return run ? <ActiveCrossingPass key={run.id} run={run} /> : null;
}
