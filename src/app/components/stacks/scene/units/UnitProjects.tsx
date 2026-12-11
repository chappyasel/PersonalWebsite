"use client";

// Projects — framed app screenshots; reference books + the trophy below
// (the homework-app acquisition earns it).
import { type PhotoArtifactId } from "../../sceneArtifacts";
import { useStacks } from "../../store";
import Grabbable from "../Grabbable";
import { ContactShade } from "../GroundPool";
import HeldFacing from "../HeldFacing";
import MacApproach from "../MacApproach";
import ModelProp from "../ModelProp";
import PropApproach from "../PropApproach";
import {
  ABOUT_APPLE_BASE_WIDTH,
  ABOUT_APPLE_MARK_HEIGHT,
} from "../aboutAwardGeometry";
import {
  ABOUT_APPLE_LIGHT_YAW,
  ABOUT_LOWER_AWARD_SCALE,
} from "../aboutCoordinationLayout";
import { appleApproach, appleTurn } from "../appleApproachState";
import { APPLE_OUTLINE } from "../appleOutline";
import { EggLamp } from "../eggs";
import { homeworkApproach, homeworkTurn } from "../homeworkApproachState";
import { macApproach } from "../macApproachState";
import {
  MAC_BOOT_SECONDS,
  MAC_RASTER_ASPECT,
  MAC_SCREEN_HEIGHT,
  MAC_SCREEN_STEP_SECONDS,
  MAC_SCREEN_WIDTH,
  MAC_STILL_GENERATIONS,
  type MacScreenPhase,
  createIconicRuleStill,
  createMacAutomaton,
  macAutomatonRule,
  macBootHoldSeconds,
  nextMacScreenPhase,
  paintHappyMac,
  paintMacAutomaton,
  paintMacBoot,
  stepMacAutomaton,
} from "../macScreen";
import { DeskApple, reducedMotion } from "../objects";
import { phoneApproach, phoneTurn } from "../phoneApproachState";
import { DeskFrame, deskFrameHeight } from "../photos";
import { type PixelLook, nextPixelLook } from "../pixelArt";
import { ShelfUnit } from "../primitives";
import { beginPropTurn, usePropApproachNear } from "../propApproachState";
import { propReactionIsEngaged } from "../reactionEngagement";
import { SHELF_GEOMETRY } from "../shelfGeometry";
import { useUnitFrame } from "../unitActivity";
import { useUnitLod } from "../useUnitLod";
import {
  weightliftingApproach,
  weightliftingTurn,
} from "../weightliftingApproachState";
import React, { useMemo, useRef } from "react";
import * as THREE from "three";

import PhoneScreen from "./PhoneScreen";
import { DicePyramid, ProjectIcon } from "./ProjectArtifacts";
import {
  PROJECTS_LAMP_HEAD_QUATERNION,
  PROJECTS_LAMP_ROOT_SCALE,
  PROJECTS_LAMP_ROOT_YAW,
} from "./projectsShelfLighting";
import { type UnitProps } from "./types";
import {
  PROJECT_APPLE_MARK_POSE,
  PROJECT_APPLE_PHOTO_POSE,
  PROJECT_PHOTO_DIMENSIONS,
  PROJECT_SMALL_PLANT_POSE,
  REVIEWED_SHELF_LAYOUT,
} from "./unitShelfLayout";

// tiny-treats' themed atlas deliberately retains one cool blue foliage role.
// The Yucca uses that role on half of its leaf clusters, where it reads as a
// second species rather than lighting variation. Keep this correction private
// to the Yucca instance: ModelProp clones the texture and material for the
// override, so the shared atlas and every other plant remain immutable.
const YUCCA_ATLAS_LIGHT = {
  colorSwaps: [{ from: "#4c6d90", to: "#648b4c", tolerance: 6 }] as const,
} as const;
const YUCCA_ATLAS_DARK = {
  colorSwaps: [{ from: "#334d68", to: "#4e713d", tolerance: 6 }] as const,
} as const;

/** Light travelling across polished brass, and nothing else.
 *
 * The trophy is the one prop in the world carrying a metal exception
 * (atlasOverride metalness 0.35 clones it its own material, so writing to
 * that material touches nothing else — every other atlas prop shares one).
 * So its answer to the pointer is the one a cup can give with dignity: the
 * reflection brightens and tightens for a beat and eases back. A trophy
 * that bounced or spun would be a toy.
 *
 * The materials are re-read on every animating frame rather than cached:
 * ModelProp rebuilds its clone on a theme flip (and on any re-render, since
 * `atlasOverride` is an inline object in the memo's deps), which would leave
 * a cached list pointing at freed materials. The traverse costs nothing —
 * it runs only while the damp is in flight, over a prop of two meshes. */
function Glint({
  hoverKey,
  children,
}: {
  hoverKey: string;
  children: React.ReactNode;
}) {
  const group = useRef<THREE.Group>(null);
  const level = useRef(0);
  useUnitFrame((_, delta) => {
    const g = group.current;
    if (!g) return;
    const target = propReactionIsEngaged(useStacks.getState(), hoverKey)
      ? 1
      : 0;
    if (Math.abs(level.current - target) < 1e-3) {
      if (level.current === target) return; // settled
      level.current = target;
    } else {
      level.current = THREE.MathUtils.damp(level.current, target, 5, delta);
    }
    const v = level.current;
    g.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const mat = (o as THREE.Mesh<THREE.BufferGeometry, THREE.Material>)
        .material;
      if (!(mat instanceof THREE.MeshStandardMaterial)) return;
      // Never write to the atlas material every other prop is sharing —
      // atlasOverride clones it for this prop, and only that clone is ours.
      if (mat.userData.shared === true) return;
      // 1 → 3.6 and 0.35 → 0.13. These are the owner-approved numbers and
      // this is the SECOND time the file has arrived back at them.
      //
      // NO EMISSIVE, and the reason is worth keeping. A round of "i can't
      // really tell there's glint" was answered here by adding emissive at
      // 0.55/0.44/0.20 — light the prop makes itself, which owes nothing to
      // what the environment probe happens to put behind it. It rendered the
      // trophy as a flat cream cut-out ("wtf is this lmao", with a
      // screenshot). Two separate mistakes, both of them predictable:
      //
      //  1. AMOUNT. Additive light COMPOUNDS in this scene's linear HDR
      //     pipeline — the v4 bloom work landed on ×0.45 where ×1.3 had been
      //     assumed — so 0.55 of added radiance is not a highlight, it is a
      //     white clip after ACES.
      //  2. CHANNEL. Emissive is added per-fragment regardless of the normal,
      //     so it does not brighten a form, it ERASES one. Every bit of
      //     shading that made the cup read as a solid went with it. Whatever
      //     a glint is, it is not uniform.
      //
      // The legibility this was reaching for now comes from the nod instead:
      // `signature="glint"` is classified as a SURFACE reaction, so the prop
      // keeps its band and moves. That is the honest fix — the complaint was
      // that the trophy did nothing, and reflectance was never the channel
      // that was going to say otherwise against a green meadow.
      mat.envMapIntensity = 1 + 2.6 * v;
      mat.roughness = 0.35 - 0.22 * v;
    });
  });
  return <group ref={group}>{children}</group>;
}

/** Pixel Happy Mac boot mark, then the automaton.
 *
 * The GLB's tiny face geometry is hidden by the blue screen tint below; this
 * nearest-filtered texture replaces it with a legible glyph and reads as a
 * live phosphor display rather than paint. The face is the boot screen: it
 * tracks the pointer and blinks for five to ten seconds at Projects (drawn
 * per arrival), or until the pointer rests on the machine, then the tube
 * "switches off" and the screen boots into the cellular automaton the old
 * flat homepage ran as its background (scene/macScreen.ts). Leaving the
 * shelf and coming back replays the boot; the automaton itself never
 * restarts, it only goes on behind the face.
 *
 * One 192 × 128 canvas serves both distances. Mipmapped minification averages
 * it to a soft blue flicker from the shelf, which is what a CRT across a room
 * looks like; the nearest magnifier keeps the cells square once the machine is
 * brought to the camera. The emissive term eases down on the way in, since a
 * screen filling a third of the viewport needs less help to read as lit. */
const MAC_SCREEN_EMISSIVE_FAR = 0.5;
const MAC_SCREEN_EMISSIVE_NEAR = 0.32;
/** Backward lean of the screen face, atan(0.1365). The near pose pitches the
 * machine forward by this so the raster meets the camera square. */
const MAC_SCREEN_TILT = 0.1357;
const MAC_RASTER_WIDTH = 0.0346;
const MAC_RASTER_CENTRE_Y = 0.04755;
/** Glass height at the centre line, 0.0226 − 0.1365 · (0.04755 − 0.0338),
 * plus 2 mm of clearance over the model's face islands. */
const MAC_RASTER_CENTRE_Z = 0.0227;

function MacScreen({
  unitIndex,
  hoverKey,
  frozen = false,
}: {
  unitIndex: number;
  hoverKey: string;
  /** No face, no boot, no clock: the screen shows the iconic still (rule
   * 22 from one seed, tip at the top, macScreen.ts) from its first frame and
   * never repaints. For screenshot mode, where one recognisable picture
   * beats a texture that happens to be the automaton. */
  frozen?: boolean;
}) {
  const screen = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = MAC_SCREEN_WIDTH;
    canvas.height = MAC_SCREEN_HEIGHT;
    const ctx = canvas.getContext("2d")!;
    if (frozen) paintMacAutomaton(ctx, createIconicRuleStill());
    else paintHappyMac(ctx, 0, 0, false);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    return { ctx, texture };
  }, [frozen]);
  const automaton = useMemo(
    () => createMacAutomaton(macAutomatonRule(Math.random())),
    [],
  );
  const material = useRef<THREE.MeshStandardMaterial>(null);
  const still = useMemo(() => reducedMotion(), []);
  const phase = useRef<MacScreenPhase>("face");
  const painted = useRef<MacScreenPhase>("face");
  const arrived = useRef(false);
  const activeSeconds = useRef(0);
  const holdSeconds = useRef(macBootHoldSeconds(Math.random()));
  const bootSeconds = useRef(0);
  const tick = useRef(0);
  const nextBlink = useRef(4.7);
  const blinkUntil = useRef(-1);
  const last = useRef({ x: 0, y: 0, blink: false });
  useUnitFrame((state, delta) => {
    // The still was painted with the texture; nothing here may touch it.
    if (frozen) return;
    const stacks = useStacks.getState();
    if (stacks.activeUnit !== unitIndex) {
      arrived.current = false;
      return;
    }
    if (!arrived.current) {
      // Arriving at the shelf boots the machine again: the face is what
      // reads from across the room, and its hold is drawn afresh each time.
      arrived.current = true;
      phase.current = "face";
      activeSeconds.current = 0;
      holdSeconds.current = macBootHoldSeconds(Math.random());
      bootSeconds.current = 0;
    }
    activeSeconds.current += delta;
    if (phase.current === "booting") bootSeconds.current += delta;
    if (material.current)
      material.current.emissiveIntensity = THREE.MathUtils.lerp(
        MAC_SCREEN_EMISSIVE_FAR,
        MAC_SCREEN_EMISSIVE_NEAR,
        macApproach.progress.current,
      );
    phase.current = nextMacScreenPhase(phase.current, {
      activeSeconds: activeSeconds.current,
      holdSeconds: holdSeconds.current,
      hovered: stacks.hovered === hoverKey,
      near: macApproach.near,
      // Reduced motion skips the boot: one frame of face, one of Life.
      bootSeconds: still ? Number.POSITIVE_INFINITY : bootSeconds.current,
    });
    const switched = painted.current !== phase.current;
    painted.current = phase.current;

    if (phase.current === "face") {
      if (still) {
        if (!switched) return;
        paintHappyMac(screen.ctx, 0, 0, false);
        screen.texture.needsUpdate = true;
        return;
      }
      const now = state.clock.elapsedTime;
      if (now >= nextBlink.current) {
        blinkUntil.current = now + 0.13;
        // Deterministic but not metronomic: 4.7s, 6.1s, 5.4s...
        nextBlink.current = now + 4.7 + ((Math.floor(now) * 17) % 15) / 10;
      }
      const blink = now < blinkUntil.current;
      const x = Math.round(THREE.MathUtils.clamp(state.pointer.x * 2, -1, 1));
      const y = Math.round(THREE.MathUtils.clamp(-state.pointer.y * 2, -1, 1));
      if (
        !switched &&
        last.current.x === x &&
        last.current.y === y &&
        last.current.blink === blink
      )
        return;
      last.current = { x, y, blink };
      paintHappyMac(screen.ctx, x, y, blink);
      screen.texture.needsUpdate = true;
      return;
    }

    if (still) {
      // Reduced motion: one frame, well into the run, and no clock.
      if (phase.current !== "life" || !switched) return;
      for (let i = 0; i < MAC_STILL_GENERATIONS; i++)
        stepMacAutomaton(automaton);
      paintMacAutomaton(screen.ctx, automaton);
      screen.texture.needsUpdate = true;
      return;
    }
    // Six generations a second whatever the frame rate, under the boot as
    // much as after it, so Life fades up already moving. After a stall the
    // run takes at most three steps and drops the rest rather than sprinting.
    tick.current = switched ? MAC_SCREEN_STEP_SECONDS : tick.current + delta;
    let generations = 0;
    while (tick.current >= MAC_SCREEN_STEP_SECONDS && generations < 3) {
      stepMacAutomaton(automaton);
      tick.current -= MAC_SCREEN_STEP_SECONDS;
      generations++;
    }
    if (tick.current >= MAC_SCREEN_STEP_SECONDS) tick.current = 0;
    if (phase.current === "booting") {
      // Every frame: the collapse and the fade are continuous.
      paintMacBoot(
        screen.ctx,
        automaton,
        bootSeconds.current / MAC_BOOT_SECONDS,
        last.current.x,
        last.current.y,
      );
      screen.texture.needsUpdate = true;
      return;
    }
    if (generations === 0) return;
    paintMacAutomaton(screen.ctx, automaton);
    screen.texture.needsUpdate = true;
  });
  React.useEffect(() => () => screen.texture.dispose(), [screen]);
  // Placed against the model, decoded vertex by vertex (meshopt + int16):
  // the bezel rim's inner edge is x ±0.0196, y 0.0318…0.0633, so the opening
  // is 0.0392 × 0.0315 centred at y 0.04755, and the whole face leans back:
  // the glass runs from z 0.0226 at its foot (y 0.0338) to 0.0189 at its top
  // (y 0.0609), a slope of −0.1365, with the model's own Happy Mac geometry
  // 1.5 mm in front of it. The raster lies 2 mm off the glass on that same
  // incline, inset from the rim by an even 0.0024, and sized to the opening
  // rather than to the hexagonal glass it used to centre on (that put it
  // small and high, with more room above than below).
  return (
    <mesh
      position={[0, MAC_RASTER_CENTRE_Y, MAC_RASTER_CENTRE_Z]}
      rotation={[-MAC_SCREEN_TILT, 0, 0]}
    >
      <planeGeometry
        args={[MAC_RASTER_WIDTH, MAC_RASTER_WIDTH / MAC_RASTER_ASPECT]}
      />
      <meshStandardMaterial
        ref={material}
        map={screen.texture}
        roughness={0.42}
        // White, so the emissive map carries the automaton's own colours;
        // the boot face used to sit under a blue tint, and looked it.
        emissive="#ffffff"
        emissiveIntensity={MAC_SCREEN_EMISSIVE_FAR}
        emissiveMap={screen.texture}
      />
    </mesh>
  );
}

const PROJECT_COUCH_W = 0.372;
const PROJECT_COUCH_H = PROJECT_COUCH_W * (819 / 1024);
const PROJECT_WWDC_H = PROJECT_PHOTO_DIMENSIONS.apple.height;
const PROJECT_WWDC_W = PROJECT_PHOTO_DIMENSIONS.apple.width;
const PROJECT_FACEBOOK_W = PROJECT_PHOTO_DIMENSIONS.facebook.width;
const PROJECT_FACEBOOK_H = PROJECT_PHOTO_DIMENSIONS.facebook.height;

function ProjectPhoto({
  unitIndex,
  palette,
  id,
  base,
  seat,
  rotation,
  width,
  children,
}: {
  unitIndex: number;
  palette: UnitProps["palette"];
  id: PhotoArtifactId;
  base: [number, number, number];
  seat: number;
  rotation: [number, number, number];
  width: number;
  children: React.ReactNode;
}) {
  const hoverKey = `grab:photo:${id}`;
  return (
    <Grabbable
      unitIndex={unitIndex}
      hoverKey={hoverKey}
      base={base}
      shadeColor={palette.shadow}
      shadeWidth={Math.max(0.3, width * 1.16)}
      shape="box"
      massKg={0.48}
      artifact={id}
    >
      <HeldFacing hoverKey={hoverKey} position={[0, seat, 0]} rest={rotation}>
        {children}
      </HeldFacing>
    </Grabbable>
  );
}

/**
 * One circuit board, one pixel-art look. A tap toggles the store's look and
 * records the board's world position so the Effect can wipe outward from it.
 * The Portal Label names the mode in both states ("8-bit mode" / "Photo mode"),
 * because the two boards look like clutter until the label says otherwise.
 */
function PixelBoard({
  unitIndex,
  palette,
  look,
  hoverKey,
  title,
  base,
  shadeWidth,
  massKg,
  children,
}: {
  unitIndex: number;
  palette: UnitProps["palette"];
  look: Exclude<PixelLook, "off">;
  hoverKey: string;
  title: string;
  base: [number, number, number];
  shadeWidth: number;
  massKg: number;
  children: React.ReactNode;
}) {
  const active = useStacks((state) => state.pixelLook === look);
  const anchor = useRef<THREE.Group>(null);
  const onTap = () => {
    const state = useStacks.getState();
    const origin = new THREE.Vector3();
    anchor.current?.getWorldPosition(origin);
    state.setPixelLook(nextPixelLook(state.pixelLook, look), [
      origin.x,
      origin.y,
      origin.z,
    ]);
  };
  return (
    <Grabbable
      unitIndex={unitIndex}
      hoverKey={hoverKey}
      base={base}
      shadeColor={palette.shadow}
      shadeWidth={shadeWidth}
      shape="box"
      massKg={massKg}
      portalLabel={title}
      actionLabel={active ? "Photo mode" : PIXEL_LOOK_ACTION_LABELS[look]}
      onTap={onTap}
    >
      <group ref={anchor}>
        <React.Suspense fallback={null}>{children}</React.Suspense>
      </group>
    </Grabbable>
  );
}

/** The Arduino's ATmega is an 8-bit part, so its look is "8-bit"; the
 * expansion card takes the next step up. Neither is a claim about colour
 * depth, they are the names the two looks go by. */
const PIXEL_LOOK_ACTION_LABELS: Record<Exclude<PixelLook, "off">, string> = {
  levels: "8-bit mode",
  palette: "16-bit mode",
};

/** The Apple mark's extents for the near framing (PropApproach): the billet
 * plus the mark standing on it, at the shelf's scale. */
const PROJECT_APPLE_NEAR_SCALE =
  ABOUT_LOWER_AWARD_SCALE * PROJECT_APPLE_MARK_POSE.scaleRatio;
const PROJECT_APPLE_NEAR_HEIGHT =
  (0.017 + ABOUT_APPLE_MARK_HEIGHT) * PROJECT_APPLE_NEAR_SCALE;
const PROJECT_APPLE_NEAR_WIDTH =
  ABOUT_APPLE_BASE_WIDTH * PROJECT_APPLE_NEAR_SCALE;

/** The phone's shelf pose, face down, with its screen carried on local +z:
 * the old pose Rx(−π/2)·Rz(0.28) times the inner Ry(π) taken back out. */
const PHONE_REST_ROTATION: [number, number, number] = [
  Math.PI / 2,
  0,
  Math.PI - 0.28,
];
/** World extents of the phone (glass x ±0.35, y 0.024…1.484 in the model,
 * plus the bezel) at the prop's 0.28 scale, for framing it near. */
const PHONE_NEAR_HEIGHT = 1.51 * 0.28;
const PHONE_NEAR_WIDTH = 0.74 * 0.28;

export default function UnitProjects({ palette, dark, index }: UnitProps) {
  const textured = useUnitLod(index);
  const appleNear = usePropApproachNear(appleApproach);
  const phoneNear = usePropApproachNear(phoneApproach);
  return (
    <group>
      <ShelfUnit
        palette={palette}
        toneSeed={index}
        lower={
          <group>
            {/* The generic book pile that once crowded the Mac is gone. The
                remaining personal photographs, trophy and Mac keep their
                measured separation and leave an intentional patch of wood. */}
            {/* Metal exception: the shared atlas material is metalness 0, so
              the trophy read as terracotta (audit §3-Projects). */}
            {/* A hollow metal trophy is a natural handheld object, not shelf
              furniture. It has no navigation destination: a drag picks it up
              and its restrained hover glint carries the visual interest. */}
            <Grabbable
              unitIndex={index}
              hoverKey="grab:trophy"
              base={[REVIEWED_SHELF_LAYOUT.projects.trophyX, 0, -0.02]}
              shadeColor={palette.shadow}
              shadeWidth={0.28}
              shape="box"
              massKg={1.8}
              // A SURFACE signature: the glint is character on top of the
              // band, not instead of it. Standing the nod down here was tried
              // and rejected on 2026-08-20 — "i can't really tell there's
              // glint. I also want the nod" — because a prop whose whole
              // reaction is reflectance has nothing to say in silhouette.
              signature="glint"
            >
              <Glint hoverKey="grab:trophy">
                <React.Suspense fallback={null}>
                  <ModelProp
                    url="/models/trophy.glb"
                    dark={dark}
                    atlasOverride={{ metalness: 0.35, roughness: 0.35 }}
                    rotation={[0, 0.3, 0]}
                    scale={1.55}
                  />
                </React.Suspense>
              </Glint>
            </Grabbable>
            {/* Two personal project moments replace the three legacy prints.
              Each frame aperture is derived from the raw v8 image ratio, so
              neither photograph is cropped into the old generic landscape or
              square treatment. */}
            <ProjectPhoto
              unitIndex={index}
              palette={palette}
              id="projects-coding-couch-v8"
              base={[-1.08, 0, 0.06]}
              seat={deskFrameHeight(PROJECT_COUCH_H) / 2}
              rotation={[-0.08, 0.2, 0]}
              width={PROJECT_COUCH_W}
            >
              <DeskFrame
                src="/images/stacks/v8/projects-coding-couch.webp"
                palette={palette}
                textured={textured}
                width={PROJECT_COUCH_W}
                height={PROJECT_COUCH_H}
              />
            </ProjectPhoto>
            <Grabbable
              unitIndex={index}
              hoverKey="grab:phone:projects"
              base={[REVIEWED_SHELF_LAYOUT.projects.phoneX, 0, 0.13]}
              shadeColor={palette.shadow}
              shadeWidth={0.28}
              shape="box"
              massKg={0.19}
              portalLabel="Chappy"
              portalDetail={["This site as an iPhone app"]}
              // A tap brings the phone up face first, like the Apple mark;
              // the App Store is the button under it. A drag still carries it.
              actionLabel="Closer look"
              onTap={() =>
                phoneApproach.near
                  ? phoneApproach.dismiss()
                  : phoneApproach.approach()
              }
              activateOnFirstTouch
              draggable={!phoneNear}
              onDragIntent={() => {
                if (phoneApproach.near) beginPropTurn(phoneTurn);
                else phoneApproach.dismiss();
              }}
              liveBounds
            >
              {/* Face down at rest, so the glass is nothing from the room. The
                  model's screen is its −z side; the inner half turn about y
                  puts it on +z, the front both HeldFacing (a carry) and
                  PropApproach (a tap) square to the camera. The rest pose is
                  the old shelf pose with that half turn taken back out, so the
                  phone lies exactly where it did. What it shows is on
                  PhoneScreen. */}
              <HeldFacing
                hoverKey="grab:phone:projects"
                rest={PHONE_REST_ROTATION}
                position={[0, REVIEWED_SHELF_LAYOUT.projects.phoneSeat, 0]}
              >
                <PropApproach
                  controller={phoneApproach}
                  unitIndex={index}
                  height={PHONE_NEAR_HEIGHT}
                  width={PHONE_NEAR_WIDTH}
                  keepPressesOnProp
                  turn={phoneTurn}
                >
                  <group rotation={[0, Math.PI, 0]}>
                    <React.Suspense fallback={null}>
                      <ModelProp
                        url="/models/phone.glb"
                        dark={dark}
                        variant="tinted"
                        scale={0.28}
                      />
                    </React.Suspense>
                    <group scale={0.28}>
                      <PhoneScreen hoverKey="grab:phone:projects" />
                    </group>
                  </group>
                </PropApproach>
              </HeldFacing>
            </Grabbable>
            {/* The pixel-art switches (scene/pixelArt.ts): two circuit
                boards between the phone and the Mac. The Arduino lies flat at
                the lip and redraws the room in eight levels a channel; the
                green card stands behind it, nearer the Mac, and redraws it in
                the 32-colour palette. Tapping the lit board turns the finish
                off again. Both are ordinary movable props otherwise. */}
            <PixelBoard
              unitIndex={index}
              palette={palette}
              look="levels"
              hoverKey="egg:pixel:arduino"
              title="Arduino Uno"
              base={[
                REVIEWED_SHELF_LAYOUT.projects.arduinoX,
                0,
                REVIEWED_SHELF_LAYOUT.projects.arduinoZ,
              ]}
              shadeWidth={0.26}
              massKg={0.03}
            >
              <ModelProp
                url="/models/arduino.glb"
                dark={dark}
                variant="tinted"
                rotation={[0, 0.3, 0]}
                scale={0.19}
              />
            </PixelBoard>
            <PixelBoard
              unitIndex={index}
              palette={palette}
              look="palette"
              hoverKey="egg:pixel:card"
              title="Circuit board"
              base={[
                REVIEWED_SHELF_LAYOUT.projects.cardX,
                0,
                REVIEWED_SHELF_LAYOUT.projects.cardZ,
              ]}
              shadeWidth={0.3}
              massKg={0.05}
            >
              {/* Upright in its own frame, gold fingers down. A hair of
                  backward lean so the face catches the lamp. */}
              <ModelProp
                url="/models/circuit-board.glb"
                dark={dark}
                variant="tinted"
                rotation={[-0.12, -0.22, 0]}
                scale={0.065}
              />
            </PixelBoard>
            <ProjectPhoto
              unitIndex={index}
              palette={palette}
              id="projects-facebook-v8"
              base={[REVIEWED_SHELF_LAYOUT.projects.facebookPhotoX, 0, 0.11]}
              seat={deskFrameHeight(PROJECT_FACEBOOK_H) / 2}
              rotation={[-0.06, -0.13, 0]}
              width={PROJECT_FACEBOOK_W}
            >
              <DeskFrame
                src="/images/stacks/v8/projects-facebook.webp"
                palette={palette}
                textured={textured}
                width={PROJECT_FACEBOOK_W}
                height={PROJECT_FACEBOOK_H}
              />
            </ProjectPhoto>
            {/* The Mac. Its long placement note lives with CompactMac below. */}
            <CompactMac unitIndex={index} palette={palette} dark={dark} />
          </group>
        }
      >
        {/* The upper shelf is a row of project objects rather than framed UI.
          The visible practical on the left supplies the warm reflection that
          moves across the two polished icon faces and the Apple mark. */}
        <group position={[REVIEWED_SHELF_LAYOUT.projects.topLampX, 0, -0.08]}>
          <EggLamp
            unitIndex={index}
            palette={palette}
            dark={dark}
            yaw={PROJECTS_LAMP_ROOT_YAW}
            scale={PROJECTS_LAMP_ROOT_SCALE}
            spillScale={0.58}
            headQuaternion={PROJECTS_LAMP_HEAD_QUATERNION}
          />
          <ContactShade
            color={palette.shadow}
            width={0.32}
            position={[0, 0.018, 0.02]}
          />
        </group>
        <ProjectIcon
          unitIndex={index}
          palette={palette}
          dark={dark}
          hoverKey="action:projects:weightlifting"
          base={[REVIEWED_SHELF_LAYOUT.projects.topWeightliftingIconX, 0, 0.02]}
          artwork="/images/stacks/v8/512/projects-weightlifting-icon.webp"
          fallbackColor="#6961d8"
          textured={textured}
          yaw={0.07}
          portalLabel="Weightlifting App"
          // Up to the camera on a tap, like the Homework tile; the App Store
          // link it used to open directly now sits under its caption.
          approach={weightliftingApproach}
          turn={weightliftingTurn}
        />
        <DicePyramid unitIndex={index} palette={palette} dark={dark} />
        <ProjectIcon
          unitIndex={index}
          palette={palette}
          dark={dark}
          hoverKey="action:projects:homework"
          base={[REVIEWED_SHELF_LAYOUT.projects.topHomeworkIconX, 0, 0.02]}
          artwork="/images/stacks/v8/512/projects-homework-icon.webp"
          fallbackColor="#ffffff"
          textured={textured}
          yaw={-0.07}
          portalLabel="Homework App"
          // A tap brings the tile up to the camera, the way the Mac and the
          // globe come up; its caption (objects.md) rides along in the DOM.
          approach={homeworkApproach}
          turn={homeworkTurn}
        />
        <ProjectPhoto
          unitIndex={index}
          palette={palette}
          id="projects-wwdc-v8"
          base={[
            REVIEWED_SHELF_LAYOUT.projects.topApplePhotoX,
            0,
            PROJECT_APPLE_PHOTO_POSE.baseZ,
          ]}
          seat={deskFrameHeight(PROJECT_WWDC_H) / 2}
          rotation={[...PROJECT_APPLE_PHOTO_POSE.rotation]}
          width={PROJECT_WWDC_W}
        >
          <DeskFrame
            src="/images/stacks/v8/projects-wwdc.webp"
            palette={palette}
            textured={textured}
            width={PROJECT_WWDC_W}
            height={PROJECT_WWDC_H}
          />
        </ProjectPhoto>
        <Grabbable
          unitIndex={index}
          hoverKey="shimmer:apple"
          metal
          base={[
            REVIEWED_SHELF_LAYOUT.projects.topAppleMarkX,
            0,
            PROJECT_APPLE_MARK_POSE.baseZ,
          ]}
          shadeColor={palette.shadow}
          shadeWidth={0.26}
          shape="box"
          massKg={0.35}
          portalLabel="Apple"
          portalDetail={["Former AR/VR Software Engineer"]}
          // A tap brings the mark up to the camera like the tiles beside it;
          // apple.com, which the tap used to open, is the button under it.
          actionLabel="Closer look"
          onTap={() =>
            appleApproach.near
              ? appleApproach.dismiss()
              : appleApproach.approach()
          }
          activateOnFirstTouch
          draggable={!appleNear}
          onDragIntent={() => {
            if (appleApproach.near) beginPropTurn(appleTurn);
            else appleApproach.dismiss();
          }}
          liveBounds
        >
          <PropApproach
            controller={appleApproach}
            unitIndex={index}
            height={PROJECT_APPLE_NEAR_HEIGHT}
            width={PROJECT_APPLE_NEAR_WIDTH}
            // The authored yaw lives here so the near pose can square the
            // mark to the camera.
            restRotation={[
              0,
              ABOUT_APPLE_LIGHT_YAW + PROJECT_APPLE_MARK_POSE.rotationY,
              0,
            ]}
            keepPressesOnProp
            turn={appleTurn}
          >
            <group scale={PROJECT_APPLE_NEAR_SCALE}>
              <DeskApple palette={palette} unitIndex={index} />
            </group>
          </PropApproach>
        </Grabbable>
        <Grabbable
          unitIndex={index}
          hoverKey="grab:plant:projects-small"
          base={[
            REVIEWED_SHELF_LAYOUT.projects.topPlantX,
            0,
            PROJECT_SMALL_PLANT_POSE.baseZ,
          ]}
          shadeColor={palette.shadow}
          shadeWidth={0.42}
          shape="box"
          colliderProfile="foliage-base"
          massKg={1.4}
        >
          <group name="room-sway">
            <React.Suspense fallback={null}>
              <ModelProp
                url="/models/potted-plant.glb"
                plantWind={{
                  kind: "potted-plant",
                  unitIndex: index,
                  hoverKey: "grab:plant:projects-small",
                }}
                dark={dark}
                rotation={[0, 0.45, 0]}
                scale={0.78}
              />
            </React.Suspense>
          </group>
        </Grabbable>
      </ShelfUnit>
      {/* Owner-picked Yucca Plant (Isa Lousberg, CC0), grounded exactly at
          the halfway seam after Projects. It fills the otherwise empty floor
          transition without stealing shelf space from the Mac/gallery. */}
      <Grabbable
        unitIndex={index}
        hoverKey="grab:plant:projects-yucca"
        base={[2.12, SHELF_GEOMETRY.groundY, -0.12]}
        shadeColor={palette.shadow}
        shadeWidth={0.72}
        shape="box"
        colliderProfile="foliage-base"
        massKg={5.6}
        standsOn="floor"
      >
        <React.Suspense fallback={null}>
          <ModelProp
            url="/models/yucca-plant.glb"
            plantWind={{
              kind: "yucca-plant",
              unitIndex: index,
              hoverKey: "grab:plant:projects-yucca",
            }}
            dark={dark}
            variant="recolor"
            atlasOverride={dark ? YUCCA_ATLAS_DARK : YUCCA_ATLAS_LIGHT}
            rotation={[0, -0.32, 0]}
            scale={0.76}
          />
        </React.Suspense>
      </Grabbable>
    </group>
  );
}

/** The Mac, and the way to bring it up close.
 *
 * It used to be the portal to GitHub. That link lives in the placard below
 * now, and a tap does what a tap on a small screen should: the machine lifts
 * off the shelf and comes up to the camera (MacApproach) so the automaton on
 * its screen is legible. A second tap, Escape, a drag, or moving on puts it
 * back. The tap fires on the first touch, in place of the Focus Lean, so a
 * phone does not dolly onto the shelf and then approach.
 *
 * It is a compact Macintosh rather than a modern laptop, and that is the
 * whole reason it works: at the ~25px this subtends on screen a MacBook is a
 * grey wedge, while the beige box with the recessed screen, the floppy slot
 * and the chin is unmistakable from across the room. The screen reads as
 * switched on. Two things it needs. The face must point at the camera, and
 * the screen materials must stay OUT of the tint or it goes dark.
 * On the yaw: the model audit reported "front faces −Z, needs rotation-y =
 * π", which shipped an anonymous beige box. The audit's rasterizer keeps the
 * SMALLER depth (`d < zbuf[i]`) with d = z at yaw 0, so its camera sits at
 * −Z looking toward +Z — the opposite side from this scene's camera. Every
 * yaw it reports is therefore π out. The front already faces the viewer at
 * 0; the 0.34 only turns it off-square, and it now sits on the approach
 * group rather than the model so the near pose can square the screen.
 * Scale 7.0, not the 5.0 the model report suggested. That number came off a
 * shelf conversion averaged over props that are THEMSELVES undersized
 * (globe, desk lamp, sansevieria). The books settle it, on eight axes across
 * three primitives: packRow's spines are w 0.055…0.13, h 0.4…0.6, depth 0.3;
 * a BookPile book is 0.46 × 0.06 × 0.32; a BookRowMesh cover is 0.36 × 0.52
 * × 0.048. Against a real hardcover every one of those clusters at ~2.0
 * units/metre, and that is the shelf scale. (The BOOKCASE is a separate
 * matter — ground to top plank is 1.115 units, about 0.96 u/m, so the
 * furniture is at roughly half the scale of the things standing on it. Two
 * scales for two different things.) At 5.0 a compact Macintosh stood 0.6×
 * the width of the hardcovers beside it when the real machine is 1.5× wider
 * than one. The neighboring clutter moved away to open the window.
 * 7.0 → 9.2. 7.0 put the machine 0.196 × 0.245 × 0.192 m against a
 * Macintosh 128K's real 0.246 × 0.345 × 0.277, i.e. 1.4 units per metre on a
 * shelf whose books are at 2.0 — it was in the everything-else-slightly-small
 * family, not the book family. At 9.2 it stands 0.644 tall inside the
 * expanded 0.8075 headroom. It also, counter-intuitively, gains screen: the
 * placard eats world x past +0.427 on a 1280 window, and growing about a
 * fixed centre moves the machine's LEFT edge from 0.391 to 0.313, so three
 * times as much of it arrives. z stays at −0.14. The yawed depth is 0.648
 * against a 0.6-deep plank, so it cannot be centred: −0.14 puts the front
 * face at 0.184, inside the front lip, and lets the back hang past the rear
 * edge where a camera in front of the shelf cannot see it. */
const MAC_SCALE = 9.2;
const MAC_YAW = -0.34;
/** World extents at MAC_SCALE, off the 7.0 measurements above scaled up:
 * the approach frames the machine by these. */
const MAC_HEIGHT = 0.644;
const MAC_WIDTH = 0.515;
/** sRGB of the bezel recess material's linear (0.046, 0.040, 0.038). */
const MAC_GLASS_TINT = "#3d3937";
/** The recessed casing is the case colour scaled down in linear light, so
 * light and dark palettes both keep one hue across the whole machine. */
const MAC_CASE_SHADE = 0.72;
const macCaseShadeCache = new Map<string, string>();
function macCaseShade(paper: string): string {
  const cached = macCaseShadeCache.get(paper);
  if (cached) return cached;
  const shaded = `#${new THREE.Color(paper).multiplyScalar(MAC_CASE_SHADE).getHexString()}`;
  macCaseShadeCache.set(paper, shaded);
  return shaded;
}

function CompactMac({
  unitIndex,
  palette,
  dark,
}: {
  unitIndex: number;
  palette: UnitProps["palette"];
  dark: UnitProps["dark"];
}) {
  return (
    <Grabbable
      unitIndex={unitIndex}
      hoverKey="action:projects:mac"
      base={[REVIEWED_SHELF_LAYOUT.projects.macX, 0, -0.14]}
      shadeColor={palette.shadow}
      shadeWidth={0.55}
      shape="box"
      massKg={7.5}
      tiltWhileHeld={false}
      // No shared nod: a 7.5 kg box rocking toward the pointer read as a
      // jump. The Portal Label and the cursor carry the hover; the screen
      // booting on hover is its own answer.
      tiltOnHover={false}
      portalLabel="Macintosh"
      // Only the way up needs a label: once the machine is near, the whole
      // interface has stepped aside and any press puts it back, so the
      // label goes with the rest (StacksHome's data-prop-focus rules).
      actionLabel="Closer look"
      onTap={() => macApproach.approach()}
      activateOnFirstTouch
      onDragIntent={() => macApproach.dismiss()}
      // The machine leaves its carrier when it approaches; the label and
      // touch hit-test must follow the machine, not the empty shelf spot.
      liveBounds
    >
      <MacApproach
        unitIndex={unitIndex}
        height={MAC_HEIGHT}
        width={MAC_WIDTH}
        restRotation={[0, MAC_YAW, 0]}
        facePitch={MAC_SCREEN_TILT}
      >
        <MacBody palette={palette} dark={dark} />
        {/* The redrawn screen, in the model's own frame: same scale as the
            ModelProp beside it, so the quad sits on the screen at every size
            the machine is ever drawn at. Inside the approach group, so it
            comes to the camera with the box. */}
        <group scale={MAC_SCALE}>
          <MacScreen unitIndex={unitIndex} hoverKey="action:projects:mac" />
          <MacAppleMark />
        </group>
      </MacApproach>
    </Grabbable>
  );
}

/** The casing alone, tinted for the palette. Shared by the Projects machine
 * and its screenshot-mode stand-in on the About shelf. */
function MacBody({
  palette,
  dark,
}: {
  palette: UnitProps["palette"];
  dark: UnitProps["dark"];
}) {
  return (
    <React.Suspense fallback={null}>
      <ModelProp
        url="/models/mac.glb"
        dark={dark}
        variant="tinted"
        tints={{
          M_plastic_bone: palette.paper,
          // The same platinum, a step darker where the casing steps
          // back (the base and the recessed band beside the drive). It
          // used to take the palette's metal, which is a brown, and a
          // Classic was never two colours.
          M_plastic_bone_shad: macCaseShade(palette.paper),
          // The GLB's screen is a six-vertex hexagon (a low-poly stand-in
          // for the curved tube) and its own Happy Mac face is geometry
          // standing half a millimetre in front of it. All three go to
          // the bezel recess's own dark (M_lam_darkgrey, linear 0.046),
          // so the glass disappears into the recess and MacScreen's
          // rectangular raster is the only lit thing. Left blue, the
          // hexagon read as a diamond behind the raster.
          M_screen_blue: MAC_GLASS_TINT,
          M_screen_whitetext: MAC_GLASS_TINT,
          M_lam_black: MAC_GLASS_TINT,
        }}
        scale={MAC_SCALE}
      />
    </React.Suspense>
  );
}

/** The same machine for screenshot mode's About shelf, where it stands in
 * for the large portrait. No approach: the flight to the camera is one
 * singleton for the whole room, and a second flyer would lift the hidden
 * Projects machine with it. So it is a plain weighted prop, and its screen
 * holds the iconic still (rule 22, tip at the top) rather than running the
 * live rule-and-band, because a header is one picture. */
export function StillMac({
  unitIndex,
  palette,
  dark,
  hoverKey,
  layoutLabel,
  base,
  rotation = [0, MAC_YAW, 0],
}: {
  unitIndex: number;
  palette: UnitProps["palette"];
  dark: UnitProps["dark"];
  hoverKey: string;
  layoutLabel?: string;
  base: [number, number, number];
  rotation?: [number, number, number];
}) {
  return (
    <Grabbable
      unitIndex={unitIndex}
      hoverKey={hoverKey}
      layoutLabel={layoutLabel}
      base={base}
      shadeColor={palette.shadow}
      shadeWidth={0.55}
      shape="box"
      massKg={7.5}
      tiltWhileHeld={false}
      tiltOnHover={false}
    >
      <group rotation={rotation}>
        <MacBody palette={palette} dark={dark} />
        <group scale={MAC_SCALE}>
          <MacScreen unitIndex={unitIndex} hoverKey={hoverKey} frozen />
          <MacAppleMark />
        </group>
      </group>
    </Grabbable>
  );
}

/** The small Apple on the bezel below the screen: the six-stripe badge the
 * real machine wore (lower left on the 128K; the owner asked for bottom
 * centre), drawn at half strength so it reads as a moulded mark under the
 * bone rather than a sticker on it. Placed on the front face between the
 * recess rim (y 0.0306, z 0.0247) and the floppy band (y 0.0224, z 0.0263),
 * which leans back by atan(0.195), and lifted 0.3 mm off it. The stripes
 * are a 1 × 6 texture mapped by the shape's own y, so the leaf sits in the
 * green as it should. */
const MAC_APPLE_HEIGHT = 0.0054;
const MAC_APPLE_Y = 0.0265;
const MAC_APPLE_Z = 0.0258;
const MAC_APPLE_TILT = 0.193;
const MAC_APPLE_OPACITY = 0.6;
/** 1977 rainbow, top to bottom. */
const MAC_APPLE_STRIPES = [
  "#61bb46",
  "#fdb827",
  "#f5821f",
  "#e03a3e",
  "#963d97",
  "#009ddc",
] as const;

function MacAppleMark() {
  const { geometry, texture } = useMemo(() => {
    const h = MAC_APPLE_HEIGHT;
    const shapes = APPLE_OUTLINE.map(({ start, curves }) => {
      const shape = new THREE.Shape();
      shape.moveTo(start[0] * h, start[1] * h);
      for (const c of curves)
        shape.bezierCurveTo(
          c[0] * h,
          c[1] * h,
          c[2] * h,
          c[3] * h,
          c[4] * h,
          c[5] * h,
        );
      return shape;
    });
    // ShapeGeometry writes the shape's own x, y as uv, so a 1 / h repeat on
    // v lands the six stripes on the unit-height outline before the mesh is
    // re-centred on its measured box.
    const geometry = new THREE.ShapeGeometry(shapes, 8);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    geometry.translate(
      -(box.min.x + box.max.x) / 2,
      -(box.min.y + box.max.y) / 2,
      0,
    );
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = MAC_APPLE_STRIPES.length;
    const ctx = canvas.getContext("2d")!;
    MAC_APPLE_STRIPES.forEach((stripe, i) => {
      ctx.fillStyle = stripe;
      // CanvasTexture flips Y on upload, so the canvas's top row is v = 1:
      // the first stripe, green, goes in row 0 to land under the leaf.
      ctx.fillRect(0, i, 1, 1);
    });
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.repeat.set(1, 1 / h);
    return { geometry, texture };
  }, []);
  React.useEffect(
    () => () => {
      geometry.dispose();
      texture.dispose();
    },
    [geometry, texture],
  );
  return (
    <mesh
      geometry={geometry}
      position={[0, MAC_APPLE_Y, MAC_APPLE_Z]}
      rotation={[-MAC_APPLE_TILT, 0, 0]}
    >
      <meshStandardMaterial
        map={texture}
        transparent
        opacity={MAC_APPLE_OPACITY}
        roughness={0.62}
        depthWrite={false}
      />
    </mesh>
  );
}
