"use client";

import { useStacks } from "../store";
import type { Palette } from "../theme";
import { useLoader } from "@react-three/fiber";
import * as React from "react";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import Grabbable from "./Grabbable";
import ModelProp from "./ModelProp";
import { useMetalShimmer } from "./objects";
import { propReactionIsEngaged } from "./reactionEngagement";
import { TJ_MEDALLION_FACES, TJ_MEDALLION_SOLIDS } from "./tjMedallionGeometry";
import { useUnitFrame } from "./unitActivity";

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function shakerPose(elapsedMs: number, reduced = false) {
  if (reduced || elapsedMs < 0 || elapsedMs >= 600) return { yaw: 0, roll: 0 };
  const t = elapsedMs / 600;
  const envelope = Math.sin(Math.PI * t) ** 2;
  const shake = Math.sin(t * Math.PI * 6) * envelope;
  return { yaw: shake * 0.16, roll: -shake * 0.075 };
}

const SHAKER_FINISH = {
  Cup: { roughness: 0.24 },
  Lid: { roughness: 0.58 },
  LidDeep: { roughness: 0.55 },
  Whisk: { metalness: 0.92, roughness: 0.2 },
  Ticks: { roughness: 0.5 },
};

/** Non-branded 20 oz shaker (scripts/blender/props.py). The cup is clear by
 * alpha alone, set in the GLB. Non-zero transmission makes Three allocate and
 * resolve a full-viewport multisampled target, and Safari has presented that
 * target as a black tile for one frame on this shelf. */
function ShakerBody({
  dark,
  cupColor,
  lidColor,
}: {
  dark: boolean;
  cupColor?: string;
  lidColor?: string;
}) {
  return (
    <group position={[0, 0.002, 0]}>
      <React.Suspense fallback={null}>
        <ModelProp
          url="/models/shaker.glb"
          dark={dark}
          variant="tinted"
          tints={{
            Cup: cupColor ?? (dark ? "#7f8b8d" : "#b7c0bf"),
            Lid: lidColor ?? "#343a3c",
            LidDeep: lidColor ?? "#2c3234",
            Ticks: dark ? "#d6dcda" : "#66706f",
          }}
          materialProperties={SHAKER_FINISH}
        />
      </React.Suspense>
    </group>
  );
}

const TJ_MEDALLION_HOVER = "grab:tj-medallion:about";

/** Shape lives in tjMedallionGeometry.js, which the boot-silhouette generator
 * reads too. Only the finishes are the scene's own. */
const TJ_MEDALLION_FINISH = {
  barrel: {
    light: "#8a765b",
    dark: "#655746",
    metalness: 0.72,
    roughness: 0.42,
  },
  strut: { light: "#a7977d", dark: "#817563", metalness: 0.82, roughness: 0.3 },
  rim: { light: "#b9ad98", dark: "#7d7468", metalness: 0.76, roughness: 0.3 },
} as const;

const TJ_MEDALLION_ARTWORK_FACE = TJ_MEDALLION_FACES.find(
  (face) => face.id === "artwork-face",
)!;
const TJ_MEDALLION_SHIMMER_FACE = TJ_MEDALLION_FACES.find(
  (face) => face.id === "shimmer-face",
)!;

function TJMedallionBody({
  dark,
  unitIndex,
}: {
  dark: boolean;
  unitIndex: number;
}) {
  const artwork = useLoader(
    THREE.TextureLoader,
    "/images/stacks/tj-medallion.jpg",
  );
  artwork.colorSpace = THREE.SRGBColorSpace;
  const shimmerFace = useMemo(() => {
    const geometry = new THREE.CircleGeometry(
      TJ_MEDALLION_SHIMMER_FACE.radius,
      TJ_MEDALLION_SHIMMER_FACE.segments,
    );
    const position = geometry.getAttribute("position") as THREE.BufferAttribute;
    const uv = geometry.getAttribute("uv") as THREE.BufferAttribute;
    for (let index = 0; index < position.count; index++) {
      uv.setXY(index, position.getX(index), position.getY(index));
    }
    uv.needsUpdate = true;
    return geometry;
  }, []);
  useEffect(() => () => shimmerFace.dispose(), [shimmerFace]);
  const { band, mark, texture } = useMetalShimmer({
    unitIndex,
    hoverKey: TJ_MEDALLION_HOVER,
    idleRoughness: 0.4,
    idleEnv: 2.6,
  });
  return (
    <group>
      {TJ_MEDALLION_SOLIDS.map((solid) => {
        const finish = TJ_MEDALLION_FINISH[solid.finish];
        return (
          <mesh
            key={solid.id}
            position={solid.position}
            rotation={solid.rotation}
          >
            {solid.shape === "cylinder" ? (
              <cylinderGeometry
                args={[
                  solid.args[0]!,
                  solid.args[1]!,
                  solid.args[2]!,
                  solid.args[3]!,
                ]}
              />
            ) : (
              <boxGeometry
                args={[solid.args[0]!, solid.args[1]!, solid.args[2]!]}
              />
            )}
            <meshStandardMaterial
              color={dark ? finish.dark : finish.light}
              metalness={finish.metalness}
              roughness={finish.roughness}
            />
          </mesh>
        );
      })}
      <mesh position={TJ_MEDALLION_ARTWORK_FACE.position}>
        <circleGeometry
          args={[
            TJ_MEDALLION_ARTWORK_FACE.radius,
            TJ_MEDALLION_ARTWORK_FACE.segments,
          ]}
        />
        <meshPhysicalMaterial
          ref={mark}
          map={artwork}
          roughness={0.4}
          metalness={0.12}
          envMapIntensity={2.6}
          clearcoat={0.55}
          clearcoatRoughness={0.2}
        />
      </mesh>
      <mesh
        geometry={shimmerFace}
        position={TJ_MEDALLION_SHIMMER_FACE.position}
      >
        <meshBasicMaterial
          ref={band}
          map={texture}
          color="#fff7e8"
          transparent
          opacity={0}
          visible={false}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

export function TJMedallionProp({
  unitIndex,
  palette,
  dark,
  base,
  href,
  portalLabel = "TJHSST",
  portalDetail,
  name,
  scale,
  yaw = -0.16,
}: {
  unitIndex: number;
  palette: Palette;
  dark: boolean;
  base: [number, number, number];
  href: string;
  /** Portal Label copy. About passes what the medallion stands for. */
  portalLabel?: string;
  /** Lines under the Portal Label title; see Grabbable. */
  portalDetail?: string | readonly string[];
  name?: string;
  scale: number;
  /** Face yaw; About uses this to catch its nearby desk practical. */
  yaw?: number;
}) {
  return (
    <Grabbable
      unitIndex={unitIndex}
      hoverKey={TJ_MEDALLION_HOVER}
      metal
      base={base}
      shadeColor={palette.shadow}
      shadeWidth={0.34}
      shape="box"
      massKg={0.45}
      sceneImpulseReaction="knockdown"
      href={href}
      portalLabel={portalLabel}
      portalDetail={portalDetail}
      external
    >
      <group name={name} rotation={[0, yaw, 0]} scale={scale}>
        <TJMedallionBody dark={dark} unitIndex={unitIndex} />
      </group>
    </Grabbable>
  );
}

export function ShakerProp({
  unitIndex,
  palette,
  dark,
  base,
  id = "training",
  cupColor,
  lidColor,
  interactiveEgg = true,
}: {
  unitIndex: number;
  palette: Palette;
  dark: boolean;
  base: [number, number, number];
  id?: string;
  cupColor?: string;
  lidColor?: string;
  interactiveEgg?: boolean;
}) {
  const motion = useRef<THREE.Group>(null);
  const startedAt = useRef<number | null>(null);
  /** Damped 0..1 hover engagement driving the held slosh. */
  const slosh = useRef(0);
  const hoverKey = `grab:shaker:${id}`;
  useUnitFrame((state, delta) => {
    const group = motion.current;
    if (!group) return;
    const start = startedAt.current;
    if (start !== null) {
      // The click's hard shake owns the group outright while it runs. Adding
      // the slosh under it would read as a wobble on a wobble, and the two
      // write the same two euler channels.
      const elapsed = performance.now() - start;
      if (elapsed >= 600) {
        group.rotation.set(0, 0, 0);
        startedAt.current = null;
        slosh.current = 0;
        return;
      }
      const pose = shakerPose(elapsed);
      group.rotation.y = pose.yaw;
      group.rotation.z = pose.roll;
      return;
    }
    // SIGNATURE REACTION (ADR 0020): a shaker answers with what is inside it
    // moving. The 600 ms click shake was the only thing this prop did and it
    // is a BURST, so under Touch Focus — which has no timeout — the shaker
    // went still while still selected. This is the slow version of the same
    // motion, held for as long as you point at it.
    //
    // Deliberately not `shakerPose`: that curve is a hand shaking a bottle,
    // and running it slowly just looks like the same gesture in treacle. Two
    // slow sinusoids a fifth apart read as liquid finding its level.
    if (prefersReducedMotion()) return;
    const target = propReactionIsEngaged(useStacks.getState(), hoverKey)
      ? 1
      : 0;
    if (Math.abs(slosh.current - target) < 1e-3) {
      if (slosh.current === target && target === 0) {
        if (group.rotation.z !== 0 || group.rotation.y !== 0)
          group.rotation.set(0, 0, 0);
        return; // settled at the authored pose, and writing nothing
      }
      slosh.current = target;
    } else {
      slosh.current = THREE.MathUtils.damp(slosh.current, target, 5, delta);
    }
    const t = state.clock.elapsedTime;
    const v = slosh.current;
    // 0.045 rad is 2.6 degrees at the peak of the roll. A shaker is 0.22 wide
    // and stands on a plank; anything past about 4 degrees starts to look
    // like it is tipping over rather than sloshing.
    group.rotation.z = Math.sin(t * 3.1) * 0.045 * v;
    group.rotation.y = Math.sin(t * 2.05 + 0.9) * 0.03 * v;
  });
  return (
    <Grabbable
      unitIndex={unitIndex}
      hoverKey={hoverKey}
      base={base}
      shadeColor={palette.shadow}
      shadeWidth={0.22}
      shape="box"
      massKg={0.25}
      // A shaker's answer is what is inside it moving. The click already
      // owned the hard shake; this is the slow one it makes when you nudge it.
      signature="slosh"
      egg={interactiveEgg ? { reducedMotion: "skip" } : undefined}
      onTap={
        interactiveEgg
          ? () => {
              useStacks.getState().noteVisionRideShaker(hoverKey);
              if (prefersReducedMotion()) return;
              startedAt.current = performance.now();
            }
          : undefined
      }
    >
      <group ref={motion} name="stacks-shaker-motion">
        <ShakerBody dark={dark} cupColor={cupColor} lidColor={lidColor} />
      </group>
    </Grabbable>
  );
}
