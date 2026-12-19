"use client";

import { isWorldRevealed } from "../boot/worldBootSession";
import { useThree } from "@react-three/fiber";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";

import { glassGeometry } from "./coordinationGlassGeometry";
import {
  CARD_VERTEX,
  GLASS_FRAGMENT,
  GLASS_VERTEX,
  POOL_FRAGMENT,
  SEA_FRAGMENT,
} from "./coordinationGlassShaders";
import { COORDINATION_CORE_CENTER_Y } from "./coordinationGlobeGeometry";
import {
  GLASS_DIAMETER,
  glassProjection,
  seaImage,
} from "./coordinationHandoff";
import {
  type CoordinationBurst,
  stepCoordinationBurst,
} from "./coordinationNetwork";
import { sceneUnitLightUserData } from "./sceneGpuPrewarm";
import { useUnitRealLights } from "./scenePerformance";
import { useUnitFrame } from "./unitActivity";

const noHit = () => null;

// Copy just the pixels behind the object. The transparent queue runs after
// the opaque room. Avoid the extra scene render and MSAA transmission target
// of MeshPhysicalMaterial (which also turns black on some phones).
function makeLens() {
  const viewport = new THREE.Vector2(),
    origin = new THREE.Vector2();
  const center = new THREE.Vector3(),
    right = new THREE.Vector3();
  const uniforms = {
    uRoom: { value: null as THREE.FramebufferTexture | null },
    uTime: { value: 0 },
    uHot: { value: 0 },
    uPulse: { value: 0 },
    uFlat: { value: 0 },
    uPatch: { value: new THREE.Vector3() },
    uSize: { value: 0 },
    uDisplay: { value: 0 },
  };
  const geometry = glassGeometry();
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: GLASS_VERTEX,
    fragmentShader: GLASS_FRAGMENT,
    transparent: true,
    // The lens composites the room itself. Leave its own depth for
    // optical focus instead of focusing through it onto the far meadow.
    depthWrite: true,
    toneMapped: false,
  });
  const lens = new THREE.Mesh(geometry, material);
  lens.name = "cr-lens";
  lens.raycast = noHit;
  lens.renderOrder = 12;
  lens.onBeforeRender = function (this: THREE.Mesh, renderer, _scene, camera) {
    const target = renderer.getRenderTarget();
    if (target) viewport.set(target.width, target.height);
    else renderer.getDrawingBufferSize(viewport);
    const { x: w, y: h } = viewport;
    center.setFromMatrixPosition(this.matrixWorld);
    const radius = 268 * this.matrixWorld.getMaxScaleOnAxis();
    right
      .setFromMatrixColumn(camera.matrixWorld, 0)
      .multiplyScalar(radius)
      .add(center)
      .project(camera);
    center.project(camera);
    const size = Math.abs(right.x - center.x) * w;
    const x = (center.x + 1) * w * 0.5,
      y = (center.y + 1) * h * 0.5;
    const patch = uniforms.uPatch.value;
    patch.z = 0;
    if (
      target?.samples ||
      (target && target.texture.format !== THREE.RGBAFormat)
    )
      return;
    // Only allocate on first sight or a size bucket change.
    const side = Math.min(
      w,
      h,
      Math.max(128, Math.min(768, Math.ceil((1.3 * size) / 128) * 128)),
    );
    if (side <= 0 || size > side) return;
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
      Math.max(0, Math.min(w - side, Math.round(x - side / 2))),
      Math.max(0, Math.min(h - side, Math.round(y - side / 2))),
    );
    renderer.copyFramebufferToTexture(texture, origin);
    patch.set(origin.x, origin.y, side);
    uniforms.uSize.value = size;
    uniforms.uDisplay.value = target ? 0 : 1;
  };
  return {
    lens,
    uniforms,
    dispose() {
      geometry.dispose();
      material.dispose();
      uniforms.uRoom.value?.dispose();
      uniforms.uRoom.value = null;
    },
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

// The effect switch leaves the link in place, with no animation, light,
// frame callbacks, textures or framebuffer copies.
export function StillCoordinationMark() {
  const object = useRef<THREE.Group>(null);
  useMarkOrigin(object);
  const geometry = useMemo(() => {
    const shape = glassGeometry();
    const roles = shape.getAttribute("role");
    const colors = new Float32Array(roles.count * 3);
    const inks = [
      new THREE.Color("#94a4b7"),
      new THREE.Color("#eff6ff"),
      new THREE.Color("#ff9e47"),
    ];
    for (let i = 0; i < roles.count; i++)
      inks[roles.getX(i)]!.toArray(colors, i * 3);
    shape.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    return shape;
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <group ref={object} position={[0, COORDINATION_CORE_CENTER_Y, 0]}>
      <mesh geometry={geometry} scale={GLASS_DIAMETER / 536} raycast={noHit}>
        <meshBasicMaterial vertexColors toneMapped={false} />
      </mesh>
    </group>
  );
}

export function CoordinationGlass({
  unitIndex,
  engaged,
  still,
  dragged,
  dark,
  burstSignal,
}: {
  unitIndex: number;
  engaged: boolean;
  still: boolean;
  dragged: boolean;
  dark: boolean;
  burstSignal: RefObject<CoordinationBurst>;
}) {
  const [image, setImage] = useState(() => seaImage(new Date().getHours()));
  const glass = useMemo(makeLens, []);
  useEffect(() => () => glass.dispose(), [glass]);
  useEffect(() => {
    let timer = 0;
    const sync = () => {
      window.clearTimeout(timer);
      const now = new Date();
      setImage(seaImage(now.getHours()));
      const boundary = new Date(now);
      boundary.setHours(
        now.getHours() < 6 ? 6 : now.getHours() < 18 ? 18 : 30,
        0,
        0,
        0,
      );
      timer = window.setTimeout(sync, boundary.getTime() - now.getTime());
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  const realLights = useUnitRealLights(unitIndex);
  const light = useRef<THREE.PointLight>(null);
  const object = useRef<THREE.Group>(null);
  useMarkOrigin(object);
  const preview = useRef<THREE.ShaderMaterial>(null);
  const pool = useRef<THREE.ShaderMaterial>(null);
  const poolMesh = useRef<THREE.Mesh>(null);
  const hot = useRef(0),
    time = useRef(0);
  const previewUniforms = useMemo(
    () => ({
      uSea: { value: null as THREE.Texture | null },
      uHot: { value: 0 },
    }),
    [],
  );
  const poolUniforms = useMemo(
    () => ({ uTime: { value: 0 }, uHot: { value: 0 }, uAge: { value: -1 } }),
    [],
  );
  useEffect(() => {
    const texture = new THREE.TextureLoader().load(image);
    texture.colorSpace = THREE.SRGBColorSpace;
    if (preview.current) preview.current.uniforms.uSea!.value = texture;
    return () => {
      texture.dispose();
    };
  }, [image]);

  useUnitFrame((_state, delta) => {
    if (!object.current) return;
    const dt = Math.min(0.08, delta);
    const active = engaged && !dragged ? 1 : 0;
    hot.current = still
      ? active
      : THREE.MathUtils.damp(hot.current, active, 10, dt);
    if (!still && isWorldRevealed()) time.current += dt;
    const t = time.current,
      amount = hot.current;
    const pulse = still ? 0 : stepCoordinationBurst(burstSignal.current, dt);
    const drift = Math.sin(t * 1.366);
    object.current.position.y =
      COORDINATION_CORE_CENTER_Y +
      0.005 * drift * (1 - amount) +
      0.017 * amount +
      0.007 * pulse;
    object.current.scale.setScalar(1 + 0.065 * amount + 0.026 * pulse);
    glass.uniforms.uTime.value = t;
    glass.uniforms.uHot.value = amount;
    glass.uniforms.uPulse.value = pulse;
    if (preview.current) {
      preview.current.visible = amount > 0.002;
      preview.current.uniforms.uHot!.value = amount;
    }
    if (poolMesh.current) poolMesh.current.visible = !dragged;
    if (pool.current) {
      pool.current.uniforms.uTime!.value = t;
      pool.current.uniforms.uHot!.value = amount;
      pool.current.uniforms.uAge!.value = burstSignal.current.age ?? -1;
    }
    if (light.current)
      light.current.intensity =
        (dark ? 0.17 : 0.24) * (0.83 + 0.17 * drift + 0.5 * amount + pulse);
  });
  return (
    <>
      <group ref={object} position={[0, COORDINATION_CORE_CENTER_Y, 0]}>
        <mesh
          name="cr-window"
          position={[0, 0, -0.009]}
          renderOrder={11}
          raycast={noHit}
          userData={{ physicsIgnore: true }}
        >
          <planeGeometry args={[0.209, 0.209]} />
          <shaderMaterial
            ref={preview}
            vertexShader={CARD_VERTEX}
            fragmentShader={SEA_FRAGMENT}
            uniforms={previewUniforms}
            transparent
            depthWrite
            toneMapped={false}
          />
        </mesh>
        <primitive object={glass.lens} scale={GLASS_DIAMETER / 536} />
        <pointLight
          ref={light}
          visible={realLights}
          userData={sceneUnitLightUserData(unitIndex)}
          color="#ffae61"
          position={[0.048, 0.044, 0]}
          intensity={0}
          distance={0.65}
          decay={2}
        />
      </group>
      <mesh
        ref={poolMesh}
        position={[0, 0.002, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={10}
        raycast={noHit}
        userData={{ physicsIgnore: true }}
      >
        <planeGeometry args={[0.74, 0.385]} />
        <shaderMaterial
          ref={pool}
          uniforms={poolUniforms}
          vertexShader={CARD_VERTEX}
          fragmentShader={POOL_FRAGMENT}
          transparent
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
    </>
  );
}
