"use client";

import { isWorldRevealed } from "../boot/worldBootSession";
import { type ThreeEvent, useThree } from "@react-three/fiber";
import { type RefObject, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { GLOBE_NAME, WATER_NAME } from "./coordinationBreak";
import { glassGeometry } from "./coordinationGlassGeometry";
import { GlassHover } from "./coordinationGlassMotion";
import { GLASS_DIAMETER, glassProjection } from "./coordinationHandoff";
import {
  type CoordinationBurst,
  stepCoordinationBurst,
} from "./coordinationNetwork";
import { GlobeSea, levelWith } from "./coordinationSea";
import {
  SEA_FIELD,
  SEA_GLOBE_BASE_BOTTOM_RADIUS,
  SEA_GLOBE_BASE_HEIGHT,
  SEA_GLOBE_BASE_TOP_RADIUS,
  SEA_GLOBE_CENTER_Y,
  SEA_GLOBE_RADIUS,
  SEA_LEVEL,
  SEA_MARK_SCALE,
  SEA_MARK_Y,
  SEA_RADIUS,
} from "./coordinationSeaGeometry";
import {
  BALL_FRAGMENT,
  BALL_VERTEX,
  MARK_FRAGMENT,
  MARK_VERTEX,
  SEA_CLOUDS,
  SEA_FRAGMENT,
  SEA_VERTEX,
  SPILL_FRAGMENT,
  SPILL_VERTEX,
} from "./coordinationSeaShaders";
import { useRoomReflection } from "./roomReflections";
import { useUnitFrame } from "./unitActivity";

const noHit = () => null;
const STILL = new THREE.Vector3();
const IGNORED = { physicsIgnore: true };
// The ambient occlusion pass clears its shading behind anything see-through, by
// alpha. This card's alpha is 1 out to its edge, so it left a pale disc on the
// shelf. `treatAsOpaque` keeps it out of that mask.
const LIGHT_ONLY = { ...IGNORED, treatAsOpaque: true };
/** The drawn ball reaches a hair past the glass, so its edge can be smoothed. */
const BALL_REACH = 1.012;
const MARK_YAW = 0.2;

// Height, depth, size and start of each cloud. They cross left to right, all
// behind the mark: a white cloud in front of a white ring hides it.
const CLOUDS = [
  { y: 0.03, z: -0.05, size: 0.031, start: 0.2 },
  { y: 0.052, z: -0.034, size: 0.021, start: 0.5 },
  { y: 0.021, z: -0.062, size: 0.026, start: 0.78 },
  { y: 0.043, z: -0.058, size: 0.017, start: 0.95 },
] as const satisfies { length: typeof SEA_CLOUDS };

function placeClouds(clouds: THREE.Vector4[], drift: number) {
  CLOUDS.forEach(({ y, z, size, start }, i) => {
    const along = (start + drift) % 1;
    const reach = Math.sqrt(SEA_RADIUS ** 2 - y * y - z * z) * 0.92;
    clouds[i]!.set(
      reach * (2 * along - 1),
      y,
      z,
      size * Math.sin(Math.PI * along) ** 0.45,
    );
  });
}

function makeGlobe() {
  const sea = new GlobeSea();
  const water = new THREE.Data3DTexture(
    sea.field,
    SEA_FIELD,
    SEA_FIELD,
    SEA_FIELD,
  );
  water.format = THREE.RGFormat;
  water.minFilter = water.magFilter = THREE.LinearFilter;
  water.unpackAlignment = 1;
  water.needsUpdate = true;
  const clouds = Array.from({ length: SEA_CLOUDS }, () => new THREE.Vector4());
  placeClouds(clouds, 0);
  const night = { value: 0 };
  const hot = { value: 0 };
  const center = { value: new THREE.Vector3() };
  const radius = { value: SEA_GLOBE_RADIUS };
  const seaUniforms = {
    uTime: { value: 0 },
    uSwell: { value: 1 },
    uWater: { value: water },
    uMark: {
      value: new THREE.Vector4(Math.sin(MARK_YAW), 0, Math.cos(MARK_YAW), 0),
    },
    uClouds: { value: clouds },
    uNight: night,
  };
  const half = (front: boolean) =>
    new THREE.ShaderMaterial({
      uniforms: { ...seaUniforms, uFront: { value: front ? 1 : 0 } },
      vertexShader: SEA_VERTEX,
      fragmentShader: SEA_FRAGMENT,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
  const markUniforms = {
    uFlat: { value: 0 },
    uHot: { value: 0 },
    uSweep: { value: 0 },
    uNight: night,
  };
  const ballUniforms = {
    uRoom: { value: null as THREE.FramebufferTexture | null },
    uPatch: { value: new THREE.Vector3() },
    uMiddle: { value: new THREE.Vector2() },
    uPixels: { value: 100 },
    uDisplay: { value: 0 },
    uCenter: center,
    uRadius: radius,
    uNight: night,
    uHot: hot,
  };
  const materials = {
    behind: half(false),
    before: half(true),
    // In the transparent queue so it lands between the two halves of the sea.
    mark: new THREE.ShaderMaterial({
      uniforms: markUniforms,
      vertexShader: MARK_VERTEX,
      fragmentShader: MARK_FRAGMENT,
      transparent: true,
      depthWrite: true,
      toneMapped: false,
    }),
    ball: new THREE.ShaderMaterial({
      uniforms: ballUniforms,
      vertexShader: BALL_VERTEX,
      fragmentShader: BALL_FRAGMENT,
      transparent: true,
      // The glass composites the room itself. Leave its own depth, so the lens
      // focuses on it and not on the meadow through it.
      depthWrite: true,
      toneMapped: false,
    }),
    spill: new THREE.ShaderMaterial({
      uniforms: {
        uCenter: center,
        uRadius: radius,
        uNight: night,
        uHot: hot,
      },
      vertexShader: SPILL_VERTEX,
      fragmentShader: SPILL_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  };
  // The crossing borrows this mesh by name and flattens it into the CR strokes
  // (coordinationGlassFlight.ts), so it keeps that file's uniforms and scale.
  const markGeometry = glassGeometry().scale(1, 1, 2);
  const mark = new THREE.Mesh(markGeometry, materials.mark);
  mark.name = "cr-lens";
  mark.raycast = noHit;
  mark.renderOrder = 12;
  mark.scale.setScalar(GLASS_DIAMETER / 536);
  return {
    mark,
    sea,
    water,
    clouds,
    seaUniforms,
    night,
    hot,
    center,
    radius,
    markUniforms,
    ballUniforms,
    materials,
    dispose() {
      markGeometry.dispose();
      water.dispose();
      for (const material of Object.values(materials)) material.dispose();
      ballUniforms.uRoom.value?.dispose();
      ballUniforms.uRoom.value = null;
    },
  };
}
type Globe = ReturnType<typeof makeGlobe>;

// Copy just the pixels behind the ball. The transparent queue runs after the
// opaque room. Avoid the extra scene render and MSAA transmission target of
// MeshPhysicalMaterial (which also turns black on some phones).
function copyRoom(uniforms: Globe["ballUniforms"]) {
  const viewport = new THREE.Vector2();
  const origin = new THREE.Vector2();
  const middle = new THREE.Vector3();
  return (
    renderer: THREE.WebGLRenderer,
    _scene: THREE.Scene,
    camera: THREE.Camera,
  ) => {
    const patch = uniforms.uPatch.value;
    patch.z = 0;
    const target = renderer.getRenderTarget();
    if (target) viewport.set(target.width, target.height);
    else renderer.getDrawingBufferSize(viewport);
    const { x: w, y: h } = viewport;
    middle.copy(uniforms.uCenter.value).applyMatrix4(camera.matrixWorldInverse);
    const reach = uniforms.uRadius.value;
    if (middle.z > -reach * 1.05) return;
    const pixels =
      (reach / Math.sqrt(middle.lengthSq() - reach * reach)) *
      camera.projectionMatrix.elements[5] *
      h *
      0.5;
    middle.applyMatrix4(camera.projectionMatrix);
    const x = (middle.x + 1) * w * 0.5;
    const y = (middle.y + 1) * h * 0.5;
    uniforms.uPixels.value = pixels;
    uniforms.uMiddle.value.set(x, y);
    if (
      target?.samples ||
      (target && target.texture.format !== THREE.RGBAFormat)
    )
      return;
    // Only allocate on first sight or a size bucket change.
    const side = Math.min(
      w,
      h,
      THREE.MathUtils.clamp(Math.ceil((2.15 * pixels) / 128) * 128, 128, 1024),
    );
    if (side <= 0 || 2 * pixels > side) return;
    let texture = uniforms.uRoom.value;
    const type = target?.texture.type ?? THREE.UnsignedByteType;
    if (texture?.image.width !== side || texture.type !== type) {
      texture?.dispose();
      texture = new THREE.FramebufferTexture(side, side);
      texture.type = type;
      texture.minFilter = texture.magFilter = THREE.LinearFilter;
      uniforms.uRoom.value = texture;
    }
    origin.set(
      THREE.MathUtils.clamp(Math.round(x - side / 2), 0, w - side),
      THREE.MathUtils.clamp(Math.round(y - side / 2), 0, h - side),
    );
    renderer.copyFramebufferToTexture(texture, origin);
    patch.set(origin.x, origin.y, side);
    uniforms.uDisplay.value = target ? 0 : 1;
  };
}

// Project on activation, even when only the rim remains on screen. The
// most recent render can be a prewarm or an offscreen postprocessing pass.
function useMarkOrigin(object: RefObject<THREE.Group | null>) {
  const get = useThree((state) => state.get);
  useEffect(() => {
    const project = () => {
      const group = object.current;
      if (!group) return null;
      const { camera, gl } = get();
      const rect = gl.domElement.getBoundingClientRect();
      const center = group.getWorldPosition(new THREE.Vector3());
      const radius =
        (GLASS_DIAMETER * group.matrixWorld.getMaxScaleOnAxis()) / 2;
      const right = new THREE.Vector3()
        .setFromMatrixColumn(camera.matrixWorld, 0)
        .multiplyScalar(radius)
        .add(center)
        .project(camera);
      center.project(camera);
      if (center.z < -1 || center.z > 1 || !rect.width || !rect.height)
        return null;
      return {
        x: rect.left + ((center.x + 1) * rect.width) / 2,
        y: rect.top + ((1 - center.y) * rect.height) / 2,
        diameter: Math.abs(right.x - center.x) * rect.width,
      };
    };
    glassProjection.current = project;
    return () => {
      if (glassProjection.current === project) glassProjection.current = null;
    };
  }, [get, object]);
}

type Parts = Readonly<{
  /** The globe's own frame: it tips when the globe is carried. */
  body: RefObject<THREE.Group | null>;
  /** The water's frame: it stays level. */
  level: RefObject<THREE.Group | null>;
  buoy: RefObject<THREE.Group | null>;
}>;

/** Where the pointer last brushed the water and which way it went, in the
 * water's own frame. */
type Touch = { at: THREE.Vector3; way: THREE.Vector3; fresh: boolean };

/** Back to how it is drawn with no motion, so switching off never freezes a
 * wave or a glint, and switching on again starts from what was showing. */
function settle(
  globe: Globe,
  level: THREE.Group | null,
  buoy: THREE.Group | null,
) {
  if (globe.sea.update(0, STILL, true)) globe.water.needsUpdate = true;
  placeClouds(globe.clouds, 0);
  globe.seaUniforms.uTime.value = 0;
  globe.seaUniforms.uSwell.value = 1;
  globe.seaUniforms.uMark.value.set(
    Math.sin(MARK_YAW),
    0,
    Math.cos(MARK_YAW),
    0,
  );
  globe.hot.value = 0;
  globe.markUniforms.uHot.value = 0;
  globe.markUniforms.uSweep.value = 0;
  level?.quaternion.identity();
  buoy?.position.set(0, SEA_MARK_Y, 0);
  buoy?.rotation.set(0, MARK_YAW, 0);
}

type MotionProps = Readonly<{
  globe: Globe;
  parts: Parts;
  touch: RefObject<Touch>;
  engaged: boolean;
  dragged: boolean;
  still: boolean;
  burstSignal: RefObject<CoordinationBurst>;
}>;

function SeaMotion({
  globe,
  parts,
  touch,
  engaged,
  dragged,
  still,
  burstSignal,
}: MotionProps) {
  const { sea } = globe;
  const hover = useMemo(() => new GlassHover(), []);
  const state = useMemo(
    () => ({
      time: 0,
      drift: 0,
      seen: false,
      revision: 0,
      last: new THREE.Vector3(),
      at: new THREE.Vector3(),
      raw: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      before: new THREE.Vector3(),
      acceleration: new THREE.Vector3(),
      local: new THREE.Vector3(),
      up: new THREE.Vector3(),
      turn: new THREE.Quaternion(),
      // The mark rides the surface on its own springs, a little behind it.
      y: SEA_MARK_Y,
      vy: 0,
      pitch: 0,
      vPitch: 0,
      roll: 0,
      vRoll: 0,
    }),
    [],
  );
  useEffect(() => {
    const level = parts.level.current;
    const buoy = parts.buoy.current;
    return () => settle(globe, level, buoy);
  }, [globe, parts]);
  useUnitFrame((_state, delta) => {
    const body = parts.body.current;
    const level = parts.level.current;
    const buoy = parts.buoy.current;
    if (!body || !level || !buoy || delta <= 0) return;
    const dt = Math.min(0.05, delta);
    hover.update(engaged && !dragged, still, dt);
    if (!still && isWorldRevealed()) state.time += dt;
    const t = state.time;

    body.updateWorldMatrix(true, false);
    state.at.setFromMatrixPosition(body.matrixWorld);
    state.raw.subVectors(state.at, state.last).divideScalar(delta);
    // A prop put back on its mark is moved, not thrown.
    if (!state.seen || state.at.distanceTo(state.last) > 0.35) {
      state.raw.setScalar(0);
      state.velocity.setScalar(0);
      state.seen = true;
    }
    state.last.copy(state.at);
    state.before.copy(state.velocity);
    state.velocity.lerp(state.raw, 1 - Math.exp(-28 * dt));
    state.acceleration
      .subVectors(state.velocity, state.before)
      .divideScalar(dt)
      .clampLength(0, 26);
    // The water's frame stays upright whichever way the globe turns.
    body.getWorldQuaternion(state.turn).invert();
    state.up.set(0, 1, 0).applyQuaternion(state.turn);
    levelWith(level.quaternion, state.up, dt);
    level.updateWorldMatrix(false, false);
    level.getWorldQuaternion(state.turn).invert();
    state.local
      .copy(state.acceleration)
      .applyQuaternion(state.turn)
      .divideScalar(level.matrixWorld.getMaxScaleOnAxis());

    const pulse = still ? 0 : stepCoordinationBurst(burstSignal.current, dt);
    if (burstSignal.current.revision !== state.revision) {
      state.revision = burstSignal.current.revision;
      if (burstSignal.current.age !== null && !still) {
        sea.push(0, SEA_LEVEL, 0, 0.03, 0, -0.9, 0);
        state.vy += 0.09;
      }
    }
    const finger = touch.current;
    if (finger.fresh && !still)
      sea.push(...finger.at.toArray(), 0.022, ...finger.way.toArray());
    finger.fresh = false;

    if (sea.update(dt, state.local, still)) globe.water.needsUpdate = true;

    const wind = 1 + 0.75 * hover.amount;
    if (!still) {
      // Sampled either side of the mark, the water gives its height and lean.
      const on = (x: number, z: number) =>
        THREE.MathUtils.clamp(sea.heightAt(x, z) - SEA_LEVEL, -0.05, 0.05);
      const [left, right] = [on(-0.034, 0), on(0.034, 0)];
      const [far, near] = [on(0, -0.026), on(0, 0.026)];
      const surface = (left + right + far + near + on(0, 0)) / 5;
      const bob = 0.0016 * Math.sin(t * 1.5) + 0.001 * Math.sin(t * 2.3 + 1);
      state.vy +=
        ((SEA_MARK_Y + surface * 0.8 + bob * wind - state.y) * 150 -
          state.vy * 7) *
        dt;
      state.y = THREE.MathUtils.clamp(state.y + state.vy * dt, -0.018, 0.034);
      const roll = Math.atan2(right - left, 0.068) + 0.03 * Math.sin(t * 1.1);
      const pitch = Math.atan2(far - near, 0.052) + 0.02 * Math.sin(t * 1.7);
      state.vRoll += ((roll - state.roll) * 90 - state.vRoll * 6) * dt;
      state.vPitch += ((pitch - state.pitch) * 90 - state.vPitch * 6) * dt;
      state.roll = THREE.MathUtils.clamp(
        state.roll + state.vRoll * dt,
        -0.6,
        0.6,
      );
      state.pitch = THREE.MathUtils.clamp(
        state.pitch + state.vPitch * dt,
        -0.5,
        0.5,
      );
      // About a minute to cross, and a few seconds under a hovering pointer.
      state.drift += dt * (0.016 + 0.05 * hover.amount);
      placeClouds(globe.clouds, state.drift);
    }
    buoy.position.y = state.y;
    buoy.rotation.set(state.pitch, MARK_YAW + hover.yaw, state.roll);
    buoy.updateMatrix();
    const plane = globe.seaUniforms.uMark.value;
    const e = buoy.matrix.elements;
    state.up.set(e[8], e[9], e[10]).normalize();
    plane.set(state.up.x, state.up.y, state.up.z, state.up.dot(buoy.position));
    globe.seaUniforms.uTime.value = t;
    globe.seaUniforms.uSwell.value = wind;
    globe.hot.value = Math.min(1.6, hover.amount * 0.7 + pulse);
    globe.markUniforms.uHot.value = hover.amount;
    globe.markUniforms.uSweep.value = hover.sweep;
  });
  return null;
}

/** A glass globe on a walnut stand, with a small sea in it and the CR mark
 * afloat. Clicking it opens the big sea, which the mark rises out into.
 *
 * With `live` off (the effect's switch, or a shelf away) it still draws, with
 * no animation, frame callback or framebuffer copy. */
export function CoordinationSeaGlobe({
  dark,
  live,
  ...motion
}: {
  dark: boolean;
  live: boolean;
  engaged: boolean;
  dragged: boolean;
  still: boolean;
  burstSignal: RefObject<CoordinationBurst>;
}) {
  const globe = useMemo(makeGlobe, []);
  useEffect(() => () => globe.dispose(), [globe]);
  useEffect(() => {
    globe.night.value = dark ? 1 : 0;
  }, [dark, globe]);
  // What the crossing needs to pour the water out (coordinationBreak.ts).
  const cargo = useMemo(
    () => ({ ...IGNORED, sea: globe.sea, night: globe.night }),
    [globe],
  );
  const reflection = useRoomReflection(dark);
  const body = useRef<THREE.Group>(null);
  const level = useRef<THREE.Group>(null);
  const buoy = useRef<THREE.Group>(null);
  const touch = useRef<Touch>({
    at: new THREE.Vector3(),
    way: new THREE.Vector3(),
    fresh: false,
  });
  const parts = useMemo(() => ({ body, level, buoy }), []);
  useMarkOrigin(buoy);

  // Follow the ball in every pass, at whatever scale its shelf gives it.
  const { drawSpill, drawBall } = useMemo(() => {
    const copy = copyRoom(globe.ballUniforms);
    const follow = () => {
      const world = body.current?.matrixWorld;
      if (!world) return;
      globe.center.value.setFromMatrixPosition(world);
      globe.radius.value = SEA_GLOBE_RADIUS * world.getMaxScaleOnAxis();
    };
    const drawBall: THREE.Mesh["onBeforeRender"] = (gl, scene, camera) => {
      follow();
      if (live) copy(gl, scene, camera);
      else globe.ballUniforms.uPatch.value.z = 0;
    };
    return { drawSpill: follow, drawBall };
  }, [globe, live]);

  // A pointer brushing the globe drags the water under it along.
  const last = useMemo(
    () => ({ at: new THREE.Vector3(), now: new THREE.Vector3(), time: 0 }),
    [],
  );
  const stir = (event: ThreeEvent<PointerEvent>) => {
    if (!level.current || !live) return;
    const time = event.nativeEvent.timeStamp;
    const gap = (time - last.time) / 1000;
    if (gap <= 0) return;
    level.current.worldToLocal(last.now.copy(event.point));
    const { at, way } = touch.current;
    // Coming back after a while is a touch, not a sweep.
    if (gap < 0.12 && last.now.y < SEA_LEVEL + 0.04) {
      way
        .subVectors(last.now, last.at)
        .multiplyScalar(0.35 / Math.max(gap, 0.008))
        .clampLength(0, 0.5);
      at.copy(last.now).multiplyScalar(0.82);
      touch.current.fresh = true;
    }
    last.at.copy(last.now);
    last.time = time;
  };

  return (
    <>
      <mesh castShadow position={[0, SEA_GLOBE_BASE_HEIGHT / 2, 0]}>
        <cylinderGeometry
          args={[
            SEA_GLOBE_BASE_TOP_RADIUS,
            SEA_GLOBE_BASE_BOTTOM_RADIUS,
            SEA_GLOBE_BASE_HEIGHT,
            64,
          ]}
        />
        <meshStandardMaterial color="#3a2212" roughness={0.5} />
      </mesh>
      <mesh position={[0, SEA_GLOBE_BASE_HEIGHT + 0.0005, 0]} raycast={noHit}>
        <cylinderGeometry args={[0.0635, 0.0665, 0.006, 64]} />
        <meshStandardMaterial
          color="#b98d49"
          metalness={0.85}
          roughness={0.3}
          envMap={reflection}
        />
      </mesh>
      <group ref={body} name={GLOBE_NAME} position={[0, SEA_GLOBE_CENTER_Y, 0]}>
        <mesh
          material={globe.materials.spill}
          onBeforeRender={drawSpill}
          renderOrder={10}
          raycast={noHit}
          userData={LIGHT_ONLY}
        >
          <planeGeometry args={[2, 2]} />
        </mesh>
        <group ref={level} name={WATER_NAME} userData={cargo}>
          <mesh
            material={globe.materials.behind}
            renderOrder={11}
            raycast={noHit}
            userData={IGNORED}
          >
            <sphereGeometry args={[SEA_RADIUS, 48, 32]} />
          </mesh>
          <group
            ref={buoy}
            position={[0, SEA_MARK_Y, 0]}
            rotation={[0, MARK_YAW, 0]}
            scale={SEA_MARK_SCALE}
            userData={IGNORED}
          >
            <primitive object={globe.mark} userData={IGNORED} />
          </group>
          <mesh
            material={globe.materials.before}
            renderOrder={13}
            raycast={noHit}
            userData={IGNORED}
          >
            <sphereGeometry args={[SEA_RADIUS, 48, 32]} />
          </mesh>
        </group>
        <mesh
          onBeforeRender={drawBall}
          material={globe.materials.ball}
          renderOrder={14}
          raycast={noHit}
        >
          <sphereGeometry args={[SEA_GLOBE_RADIUS * BALL_REACH, 64, 48]} />
        </mesh>
        <mesh
          name="interaction-hit:coordination-globe"
          userData={IGNORED}
          onPointerMove={stir}
        >
          <sphereGeometry args={[SEA_GLOBE_RADIUS * 1.04, 20, 14]} />
          <meshBasicMaterial
            transparent
            opacity={0}
            depthWrite={false}
            colorWrite={false}
          />
        </mesh>
      </group>
      {live ? (
        <SeaMotion globe={globe} parts={parts} touch={touch} {...motion} />
      ) : null}
    </>
  );
}
