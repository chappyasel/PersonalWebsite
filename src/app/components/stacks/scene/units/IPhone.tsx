"use client";

// The Projects phone: an iPhone 18 Pro in Glacier, Apple's light blue.
// Owner, 2026-12-10: "make it look like an actual iPhone", then "the iPhone 18
// Pro in sky blue"; he worked at Apple, so the shape has to be the real one.
// Two hand-built versions read Apple's dimensional drawing and still got the
// back wrong (the glass back is an inset panel ringed by aluminium, not a
// field running up to the plateau), so the model is now a finished one:
// "Apple iPhone 18 Pro Glacier 2026" by UnknownOrigin on Sketchfab (Free
// Standard licence, public/models/LICENSES.json), built to the drawing's
// numbers: 71.85 × 150.01 × 8.75 mm, the camera standing 4.89 proud.
// scripts/generate/iphone-model.mjs turns its download into
// public/models/iphone-18-pro.glb; IPhone.test.ts holds it to the drawing.
//
// In the scene the phone keeps the old phone.glb's frame before its 0.28
// scale: x centred, y from 0 (bottom) to IPHONE_HEIGHT, the screen on −z, the
// front face at z −0.088, the back toward +z. PhoneScreen draws the display
// over the model's own black screen.
import { useGLTF } from "@react-three/drei";
import { useMemo } from "react";
import * as THREE from "three";

export const IPHONE_MODEL_URL = "/models/iphone-18-pro.glb";

const W_MM = 71.85;
const H_MM = 150.01;
const D_MM = 8.75;
/** Scene units per millimetre: the old model's 0.72 width is the real 71.85. */
const MM = 0.72 / W_MM;

export const IPHONE_WIDTH = W_MM * MM;
export const IPHONE_HEIGHT = H_MM * MM;
export const IPHONE_DEPTH = D_MM * MM;
/** The front face, where the old model's glass was. */
export const IPHONE_FRONT_Z = -0.088;

/** The display's active area (66.57 × 144.73), for PhoneScreen. */
export const IPHONE_DISPLAY = {
  width: 66.57 * MM,
  centreY: IPHONE_HEIGHT / 2,
  /** A quarter millimetre proud of the cover glass, so it never fights it. */
  z: IPHONE_FRONT_Z - 0.0025,
};

/** The model is in metres: one of its units is 1000 of the drawing's mm. */
export const IPHONE_MODEL_SCALE = 1000 * MM;

/** Where the loaded model sits in the phone's frame: centred in x, its
 * bottom on y 0, its front glass on IPHONE_FRONT_Z with the screen facing −z.
 * The source faces its screen to +z, so it turns half about y. */
export function iphoneModelPlacement(bounds: THREE.Box3) {
  const centreX = (bounds.min.x + bounds.max.x) / 2;
  return {
    /** Inside the turn and the scale, in the model's own metres. */
    offset: [-centreX, -bounds.min.y, -bounds.max.z] as const,
    rotationY: Math.PI,
    scale: IPHONE_MODEL_SCALE,
    position: [0, 0, IPHONE_FRONT_Z] as const,
  };
}

/** Material fixes for the room. Its lights are few and its environment mostly
 * dark, so a fully metallic anodised part reflects nothing and goes black
 * (Silver read gold under the night lamps): the aluminium keeps some diffuse
 * colour. Faint glass layers over the lenses and flash, and the clear cover
 * glass PhoneScreen replaces, are dropped rather than blended, since every
 * transparent surface costs the room's AO pass a second render. Returns
 * whether the mesh stays visible. */
export function prepareIPhoneMaterial(material: THREE.Material) {
  if (!(material instanceof THREE.MeshStandardMaterial)) return true;
  if (material.transparent || material.opacity < 1) {
    if (material.opacity < 0.5) return false;
    material.transparent = false;
    material.opacity = 1;
    material.depthWrite = true;
  }
  // 0.3 and 0.5 are the hand-built phone's: the aluminium (frame and
  // plateau are one mesh) held its blue under the night lamps there, where
  // a glossier finish caught them and the plateau read grey-white.
  if (material.metalness > 0.4) {
    material.metalness = 0.3;
    material.roughness = Math.max(material.roughness, 0.5);
  }
  material.envMapIntensity = 2;
  return true;
}

/** The source's Glacier is true to the phone under a studio light, but the
 * room's grade pulls it to grey by day and lavender at night (its renders on
 * the #226 preview). These are the shades the hand-built phone used, which
 * held their blue in both scenes: the aluminium, the glass back a shade
 * deeper, the logo paler. */
const GLACIER_IN_THE_ROOM: Record<string, string> = {
  COLOUR_Blue_Backpanel: "#92b4d8",
  COLOUR_Blue_Apple: "#cfe1f2",
  COLOUR_Blue_Antenna: "#8eaccc",
};
const GLACIER_ALUMINIUM = "#a6c6e6";

/** Recolours the source's blue parts (its materials named COLOUR_Blue_*)
 * for the room; the black glass, lenses and screen keep their own colour. */
export function glacierColour(name: string) {
  if (!name.startsWith("COLOUR_Blue_") || name === "COLOUR_Blue_Screen")
    return null;
  return GLACIER_IN_THE_ROOM[name] ?? GLACIER_ALUMINIUM;
}

useGLTF.preload(IPHONE_MODEL_URL, false);

export default function IPhone() {
  const { scene } = useGLTF(IPHONE_MODEL_URL, false);
  const { clone, placement } = useMemo(() => {
    const copy = scene.clone(true);
    copy.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const mesh = object as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
      mesh.material = mesh.material.clone();
      mesh.visible = prepareIPhoneMaterial(mesh.material);
      const colour = glacierColour(mesh.material.name);
      if (colour && mesh.material instanceof THREE.MeshStandardMaterial)
        mesh.material.color.set(colour);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    });
    return {
      clone: copy,
      placement: iphoneModelPlacement(new THREE.Box3().setFromObject(copy)),
    };
  }, [scene]);

  return (
    <group
      position={placement.position}
      rotation={[0, placement.rotationY, 0]}
      scale={placement.scale}
    >
      <primitive object={clone} position={placement.offset} />
    </group>
  );
}
