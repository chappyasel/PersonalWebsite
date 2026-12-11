"use client";

// The Projects phone, drawn as an iPhone 18 Pro in Sky Blue rather than the
// generic low-poly handset it used to be (Owner, 2026-12-10: "make it look
// like an actual iPhone", then "the iPhone 18 Pro in sky blue"). The 18 Pro
// keeps the 17 Pro's body; its narrower Dynamic Island is in
// phoneScreenLayout. Built from shapes, in the units the old phone.glb used
// before its 0.28 scale: x centred, y from 0 to 1.504, the screen on −z.
//
// Proportions follow the real phone (71.9 × 150 × 8.75 mm): the body is 0.72
// wide and 0.088 deep, about half the old model's depth. Its front face sits
// where the old model's did (z −0.088), so the shelf seat, the face-down rest
// and PhoneScreen's glass all keep their places and the back sits at z 0.
// On the back, the aluminium camera plateau runs edge to edge across the top
// with three lenses in a triangle, the flash and LiDAR beside them; below it,
// the glass panel carries the Apple logo. Buttons: Action and volume on the
// left as you face the screen (+x here, since the screen faces −z), the side
// button and Camera Control on the right.
import { APPLE_OUTLINE } from "../appleOutline";
import React, { useMemo } from "react";
import * as THREE from "three";

export const IPHONE_WIDTH = 0.72;
export const IPHONE_HEIGHT = 1.504;
export const IPHONE_DEPTH = 0.088;
/** The front face, where the old model's glass was. */
export const IPHONE_FRONT_Z = -0.088;
const CORNER = 0.118;
const EDGE = 0.014;

/** The visible display inside the bezel, for PhoneScreen. */
export const IPHONE_DISPLAY = {
  width: IPHONE_WIDTH - 2 * 0.028,
  centreY: IPHONE_HEIGHT / 2,
  /** 1.5 mm proud of the cover glass, as the old panel was. */
  z: IPHONE_FRONT_Z - 0.0025,
};

const PLATEAU_BOTTOM = 1.06;
const PLATEAU_DEPTH = 0.026;
const LENSES: [number, number][] = [
  [-0.205, 1.372],
  [-0.205, 1.168],
  [-0.035, 1.27],
];

function roundedRect(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  top: number,
  bottom = top,
) {
  const s = new THREE.Shape();
  s.moveTo(x0 + bottom, y0);
  s.lineTo(x1 - bottom, y0);
  s.quadraticCurveTo(x1, y0, x1, y0 + bottom);
  s.lineTo(x1, y1 - top);
  s.quadraticCurveTo(x1, y1, x1 - top, y1);
  s.lineTo(x0 + top, y1);
  s.quadraticCurveTo(x0, y1, x0, y1 - top);
  s.lineTo(x0, y0 + bottom);
  s.quadraticCurveTo(x0, y0, x0 + bottom, y0);
  return s;
}

/** A rounded slab whose outer bounds, bevel included, are exactly the box
 * given: ExtrudeGeometry grows the shape by the bevel on every side. */
function slab(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  depth: number,
  top: number,
  bottom: number,
  bevel: number,
) {
  const geo = new THREE.ExtrudeGeometry(
    roundedRect(
      x0 + bevel,
      y0 + bevel,
      x1 - bevel,
      y1 - bevel,
      Math.max(0.001, top - bevel),
      Math.max(0.001, bottom - bevel),
    ),
    {
      depth: depth - 2 * bevel,
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 4,
      curveSegments: 18,
    },
  );
  geo.translate(0, 0, bevel);
  return geo;
}

function appleLogo(height: number) {
  const shapes = APPLE_OUTLINE.map(({ start, curves }) => {
    const shape = new THREE.Shape();
    shape.moveTo(start[0] * height, start[1] * height);
    for (const c of curves)
      shape.bezierCurveTo(
        c[0] * height,
        c[1] * height,
        c[2] * height,
        c[3] * height,
        c[4] * height,
        c[5] * height,
      );
    return shape;
  });
  const geo = new THREE.ShapeGeometry(shapes, 16);
  geo.computeBoundingBox();
  const box = geo.boundingBox!;
  geo.translate(-(box.min.x + box.max.x) / 2, -(box.min.y + box.max.y) / 2, 0);
  return geo;
}

export default function IPhone() {
  const geometry = useMemo(() => {
    const w = IPHONE_WIDTH / 2;
    return {
      body: slab(-w, 0, w, IPHONE_HEIGHT, IPHONE_DEPTH, CORNER, CORNER, EDGE),
      cover: new THREE.ShapeGeometry(
        roundedRect(
          -w + 0.008,
          0.008,
          w - 0.008,
          IPHONE_HEIGHT - 0.008,
          CORNER - 0.008,
        ),
        18,
      ),
      plateau: slab(
        -w + 0.004,
        PLATEAU_BOTTOM,
        w - 0.004,
        IPHONE_HEIGHT - 0.004,
        PLATEAU_DEPTH,
        CORNER - 0.004,
        0.07,
        0.009,
      ),
      panel: new THREE.ShapeGeometry(
        roundedRect(-w + 0.05, 0.05, w - 0.05, PLATEAU_BOTTOM - 0.05, 0.07),
        12,
      ),
      logo: appleLogo(0.15),
    };
  }, []);
  const back = IPHONE_FRONT_Z + IPHONE_DEPTH;
  const plateauTop = back + PLATEAU_DEPTH;
  const midZ = IPHONE_FRONT_Z + IPHONE_DEPTH / 2;

  return (
    <group>
      {/* Anodised aluminium, Sky Blue. Mostly diffuse: at metalness 0.7 a
          colour only reflects, and the room's environment is mostly black,
          so a metallic frame went black in daylight (Silver read beige by
          day and gold under the night lamps). */}
      <mesh
        geometry={geometry.body}
        position={[0, 0, IPHONE_FRONT_Z]}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial
          color="#a6c6e6"
          metalness={0.3}
          roughness={0.5}
          envMapIntensity={2}
        />
      </mesh>
      {/* Cover glass, black, a hair in front of the face. PhoneScreen draws
          the display on top of it. */}
      <mesh
        geometry={geometry.cover}
        position={[0, 0, IPHONE_FRONT_Z - 0.001]}
        rotation={[0, Math.PI, 0]}
      >
        <meshStandardMaterial color="#050607" roughness={0.18} />
      </mesh>

      {/* Back glass below the plateau, matte and a shade deeper than the
          frame, as the 18 Pro's is. */}
      <mesh geometry={geometry.panel} position={[0, 0, back + 0.0008]}>
        <meshStandardMaterial
          color="#92b4d8"
          metalness={0.1}
          roughness={0.62}
        />
      </mesh>
      <mesh geometry={geometry.logo} position={[0, 0.6, back + 0.0016]}>
        <meshStandardMaterial
          color="#cfe1f2"
          metalness={0.3}
          roughness={0.4}
          envMapIntensity={2.2}
        />
      </mesh>

      {/* The camera plateau, the body's own aluminium. */}
      <mesh geometry={geometry.plateau} position={[0, 0, back]} castShadow>
        <meshStandardMaterial
          color="#a6c6e6"
          metalness={0.3}
          roughness={0.5}
          envMapIntensity={2}
        />
      </mesh>
      {LENSES.map(([x, y]) => (
        <group
          key={`${x},${y}`}
          position={[x, y, plateauTop]}
          rotation={[Math.PI / 2, 0, 0]}
        >
          {/* Ring, glass, and the blue of the coating deep in the lens. */}
          <mesh position={[0, 0.011, 0]}>
            <cylinderGeometry args={[0.079, 0.081, 0.022, 32]} />
            <meshStandardMaterial
              color="#5f6e80"
              metalness={0.5}
              roughness={0.4}
              envMapIntensity={2}
            />
          </mesh>
          <mesh position={[0, 0.0225, 0]}>
            <cylinderGeometry args={[0.062, 0.062, 0.002, 32]} />
            <meshStandardMaterial color="#07080a" roughness={0.12} />
          </mesh>
          <mesh position={[0, 0.0237, 0]}>
            <cylinderGeometry args={[0.028, 0.028, 0.0006, 24]} />
            <meshStandardMaterial
              color="#16233d"
              roughness={0.1}
              emissive="#0c1830"
              emissiveIntensity={0.6}
            />
          </mesh>
        </group>
      ))}
      {/* Flash, microphone and LiDAR in a column at the plateau's far end. */}
      {(
        [
          [0.215, 1.37, 0.032, "#efe6d2", 0.5],
          [0.215, 1.27, 0.009, "#0b0c0e", 0.4],
          [0.215, 1.168, 0.03, "#0b0c0e", 0.2],
        ] as const
      ).map(([x, y, r, color, roughness]) => (
        <mesh
          key={y}
          position={[x, y, plateauTop + 0.0015]}
          rotation={[Math.PI / 2, 0, 0]}
        >
          <cylinderGeometry args={[r, r, 0.003, 24]} />
          <meshStandardMaterial color={color} roughness={roughness} />
        </mesh>
      ))}

      {/* Buttons, proud of the frame by 0.008. */}
      {(
        [
          [1, 1.2, 0.07],
          [1, 1.07, 0.12],
          [1, 0.925, 0.12],
          [-1, 1.04, 0.19],
        ] as const
      ).map(([side, y, length]) => (
        <mesh
          key={`${side},${y}`}
          position={[side * (IPHONE_WIDTH / 2 + 0.003), y, midZ]}
        >
          <boxGeometry args={[0.014, length, 0.034]} />
          <meshStandardMaterial
            color="#a1c0e0"
            metalness={0.3}
            roughness={0.4}
            envMapIntensity={2}
          />
        </mesh>
      ))}
      {/* Camera Control: sapphire, flush, darker. */}
      <mesh position={[-(IPHONE_WIDTH / 2 + 0.001), 0.6, midZ]}>
        <boxGeometry args={[0.008, 0.11, 0.03]} />
        <meshStandardMaterial color="#5b5f64" roughness={0.25} />
      </mesh>
    </group>
  );
}
