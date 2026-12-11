"use client";

// Chappy, this site's iPhone app, on the phone's glass.
//
// The phone lies face down on the Projects shelf, so the screen is nothing
// from the room; a carry turns it to the camera (HeldFacing in UnitProjects)
// and this is what it shows. The picture is fetched the first time anyone
// shows interest in the phone, not with the unit: a hundred kilobytes nobody who
// never touches the phone should pay for.
import { useStacks } from "../../store";
import {
  nearPropApproach,
  subscribePropApproaches,
} from "../propApproachState";
import { useThree } from "@react-three/fiber";
import React, { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { IPHONE_DISPLAY } from "./IPhone";
import {
  PHONE_SCREEN_ASPECT,
  PHONE_SCREEN_TEXTURE_WIDTH,
  paintPhoneScreen,
  phoneScreenLayout,
} from "./phoneScreenLayout";

/** Chappy's book shelf in the app's dark and light appearance, matched to
 * the room's night and day (Owner, 2026-12-10). */
const PHONE_SCREEN_IMAGE = {
  dark: "/images/stacks/v8/projects-phone-screen.webp",
  light: "/images/stacks/v8/projects-phone-screen-light.webp",
} as const;

/** The display inside the iPhone's bezel (IPhone.tsx), at the 393:852
 * proportion, 1.5 mm proud of the cover glass so it never fights it. */
const PHONE_DISPLAY_WIDTH = IPHONE_DISPLAY.width;
const PHONE_DISPLAY_CENTRE_Y = IPHONE_DISPLAY.centreY;
const PHONE_DISPLAY_Z = IPHONE_DISPLAY.z;

export default function PhoneScreen({
  hoverKey,
  dark,
}: {
  hoverKey: string;
  dark: boolean;
}) {
  const src = dark ? PHONE_SCREEN_IMAGE.dark : PHONE_SCREEN_IMAGE.light;
  const gl = useThree((state) => state.gl);
  const screen = useMemo(() => {
    const layout = phoneScreenLayout(PHONE_SCREEN_TEXTURE_WIDTH);
    const canvas = document.createElement("canvas");
    canvas.width = layout.width;
    canvas.height = layout.height;
    const ctx = canvas.getContext("2d")!;
    paintPhoneScreen(ctx, null, layout);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    // The held phone is seen at a slant more often than square on, and text
    // is the first thing a plain mip chain smears there.
    texture.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
    return { ctx, layout, texture };
  }, [gl]);
  /** Once anyone has shown interest, a change of scene swaps the picture
   * straight away; before that, nothing is fetched. */
  const wanted = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let loading = false;
    const load = () => {
      if (loading) return;
      loading = true;
      wanted.current = true;
      new THREE.ImageLoader().load(src, (image) => {
        if (cancelled) return;
        paintPhoneScreen(screen.ctx, image, screen.layout);
        screen.texture.needsUpdate = true;
      });
    };
    const interested = (state: {
      hovered: string | null;
      dragging: string | null;
      focusedInteraction: string | null;
    }) =>
      state.hovered === hoverKey ||
      state.dragging === hoverKey ||
      state.focusedInteraction === hoverKey;
    // A tap on a phone brings it up without a hover first.
    const up = () => nearPropApproach()?.id === hoverKey;
    if (wanted.current || interested(useStacks.getState()) || up()) load();
    const unsubscribe = useStacks.subscribe((state) => {
      if (interested(state)) load();
    });
    const unsubscribeApproach = subscribePropApproaches(() => {
      if (up()) load();
    });
    return () => {
      cancelled = true;
      unsubscribe();
      unsubscribeApproach();
    };
  }, [hoverKey, screen, src]);

  React.useEffect(() => () => screen.texture.dispose(), [screen]);

  return (
    // Faces −z, the way the glass does; a half turn about y keeps the picture
    // reading left to right for whoever the phone is turned toward. The quad
    // is paper-thin and must not become part of the phone's hull.
    <mesh
      position={[0, PHONE_DISPLAY_CENTRE_Y, PHONE_DISPLAY_Z]}
      rotation={[0, Math.PI, 0]}
      userData={{ physicsIgnore: true }}
    >
      <planeGeometry
        args={[PHONE_DISPLAY_WIDTH, PHONE_DISPLAY_WIDTH * PHONE_SCREEN_ASPECT]}
      />
      <meshStandardMaterial
        map={screen.texture}
        emissive="#ffffff"
        emissiveMap={screen.texture}
        emissiveIntensity={0.55}
        roughness={0.35}
        transparent
        alphaTest={0.5}
      />
    </mesh>
  );
}
