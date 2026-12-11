"use client";

// The Projects phone: an iPhone 18 Pro in its light blue, built to Apple's
// own dimensional drawing (developer.apple.com/accessories, "iPhone 18 Pro
// Dimensional Drawings", 2026-09-09). Owner, 2026-12-10: "make it look like an
// actual iPhone", then "the iPhone 18 Pro in sky blue", then "go find like an
// actual CAD": he worked at Apple, so the shape has to be the real one.
//
// Every number below is millimetres from that drawing, converted once by MM.
// Its back view is the reference: x from the left edge seen from the back, y
// down from the top. In the scene the phone keeps the old phone.glb's frame
// before its 0.28 scale: x centred, y from 0 (bottom) to IPHONE_HEIGHT, the
// screen on −z, the front face at z −0.088, the back at z ≈ 0.
//
// What the drawing fixes:
// - Plan: 71.85 × 150.01, corners a continuous curve that leaves each edge
//   19.43 from the corner and passes 3.80 in at the diagonal (detail A).
// - Edge profile, all sides (detail B): a tight round into the 69.45 cover
//   glass at the front, a wider one (3.79 in) into the flat back.
// - The aluminium plateau: the top 48.9 of the back, edge to edge, 2.78 proud
//   of the back, its lower corners R12. The frame runs up its top and sides as
//   a convex rail; its lower edge climbs out of the glass back through a
//   concave cove (section S-S, Apple's product photos). On it the camera glass, and the
//   lenses 2.11 proud of that (Ø16.58 at 14.37/14.37, 14.37/33.61 and
//   32.49/23.99), flash and LiDAR Ø6.90 and the mic Ø1.15 at x 58.03.
// - Below the plateau the glass back, the logo 16.32 × 20.04 centred 91.20
//   down.
// - Buttons, all 0.45 proud and centred in the thickness: Action (6.90 long,
//   centre 34.28 down), volume up and down (11.20, at 48.43 and 62.63) on the
//   left as you face the screen; the side button (17.70, at 55.53) and Camera
//   Control (17.10, at 98.40, flush sapphire) on the right.
// - Display active area 66.57 × 144.73, 2.64 in from the housing all round.
import { APPLE_OUTLINE } from "../appleOutline";
import React, { useMemo } from "react";
import * as THREE from "three";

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

/** Detail A, all four corners: [in from the side, down from the top]. */
const CORNER_CURVE: [number, number][] = [
  [0, 19.43],
  [0.04, 13.9],
  [0.92, 8.46],
  [3.8, 3.8],
  [8.46, 0.92],
  [13.9, 0.04],
  [19.43, 0],
];

/** Detail B: [inset from the outline, height above mid-thickness], front
 * (+) to back (−). The cover glass takes over at the 1.20 inset. */
const BODY_PROFILE: [number, number][] = [
  [1.2, 4.29],
  [0.9, 4.24],
  [0.45, 3.72],
  [0.15, 2.99],
  [0.01, 1.5],
  [0, 0],
  [0.01, -1.44],
  [0.17, -2.86],
  [0.5, -3.55],
  [0.97, -4.01],
  [1.6, -4.27],
  [2.35, -4.35],
  [3.79, -4.38],
];
const GLASS_PROFILE: [number, number][] = [
  [1.2, 4.29],
  [1.9, 4.36],
  [2.61, 4.38],
];
const BACK = -4.38;
const PLATEAU_RISE = 2.78;
const PLATEAU_TOP = BACK - PLATEAU_RISE;
const PLATEAU_BOTTOM = 48.9;
/** Along the top and sides the plateau is the frame itself, running on past
 * the back: a convex rail rounding over onto the plateau's face. */
const PLATEAU_RAIL: [number, number][] = [
  [0.8, -3.7],
  [0.5, -4.6],
  [0.62, -5.6],
  [1.15, -6.45],
  [1.95, -6.98],
  [2.85, -7.14],
  [3.8, PLATEAU_TOP],
];
/** Along its lower edge the plateau rises out of the glass back through a
 * cove, concave like a fillet, not a rounded shoulder (section S-S; Owner,
 * 2026-12-10: "inward extruding, not outward"): it leaves the back flat at
 * 48.9 mm and climbs ever steeper to a small round onto the face. Same knot
 * count and end as the rail, so the two blend round the R12 corners. */
const PLATEAU_COVE: [number, number][] = [
  // A hair under the back, in line with it, so the spline leaves the back
  // tangent to it rather than through a crease.
  [0.5, BACK + 0.05],
  [0.75, BACK],
  [1.75, -4.46],
  [2.6, -4.9],
  [3.15, -5.7],
  [3.5, -6.6],
  [3.8, PLATEAU_TOP],
];
const LENS_RISE = 2.11;
const LENSES: [number, number][] = [
  [14.37, 14.37],
  [14.37, 33.61],
  [32.49, 23.99],
];

/** Drawing (back view, mm) to scene: x mirrored about the centre, y up. */
const sx = (x: number) => (W_MM / 2 - x) * -MM;
const sy = (y: number) => (H_MM - y) * MM;
/** Height above mid-thickness (mm, front +) to scene z. */
const sz = (z: number) => IPHONE_FRONT_Z + (D_MM / 2 - z) * MM;

type Corner = { kind: "curve" } | { kind: "arc"; r: number };

/** A plan outline in drawing millimetres, counter-clockwise seen from the
 * back (+z), as dense points. Each corner is the Apple curve or an arc. */
function outline(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  top: Corner,
  bottom: Corner,
) {
  const pts: THREE.Vector2[] = [];
  const corner = (
    cx: number,
    cy: number,
    dirX: number,
    dirY: number,
    kind: Corner,
    order: 1 | -1,
  ) => {
    // (dirX, dirY): which way the corner points, in drawing x and drawing y.
    let local: [number, number][];
    if (kind.kind === "curve") local = CORNER_CURVE;
    else {
      local = [];
      // From the side edge round to the top edge, as CORNER_CURVE runs.
      for (let i = 10; i >= 0; i--) {
        const a = (i / 10) * (Math.PI / 2);
        local.push([
          kind.r - kind.r * Math.sin(a),
          kind.r - kind.r * Math.cos(a),
        ]);
      }
    }
    const seq = order === 1 ? local : [...local].reverse();
    const spline = new THREE.SplineCurve(
      seq.map(
        ([inX, inY]) => new THREE.Vector2(cx - dirX * inX, cy - dirY * inY),
      ),
    );
    for (const p of spline.getPoints(kind.kind === "curve" ? 28 : 12))
      pts.push(p);
  };
  // Drawing y grows downward, so "top" is y0. Walk: top-right, top-left,
  // bottom-left, bottom-right in drawing terms, which is counter-clockwise
  // once y flips.
  corner(x1, y0, 1, -1, top, 1);
  corner(x0, y0, -1, -1, top, -1);
  corner(x0, y1, -1, 1, bottom, 1);
  corner(x1, y1, 1, 1, bottom, -1);
  // Drop points that repeat at the corner joins.
  return pts.filter((p, i) => i === 0 || p.distanceTo(pts[i - 1]!) > 1e-6);
}

/** Turns every triangle of a flat cap to face +z (toward = 1) or −z. */
function orient(g: THREE.BufferGeometry, toward: 1 | -1) {
  g.computeVertexNormals();
  if (Math.sign(g.getAttribute("normal").getZ(0)) !== toward) {
    const idx = g.getIndex()!.array as Uint16Array | Uint32Array;
    for (let i = 0; i < idx.length; i += 3) {
      const t = idx[i + 1]!;
      idx[i + 1] = idx[i + 2]!;
      idx[i + 2] = t;
    }
    g.computeVertexNormals();
  }
  return g;
}

/** Sweeps a profile round a plan outline: a smooth band of quads, with flat
 * caps at either end where asked. Outline and profile are drawing mm. */
function sweep(
  plan: THREE.Vector2[],
  profileKnots: [number, number][],
  /** The flat cap at the profile's last knot, facing the back (+z, 1) or
   * the front (−z, −1). */
  cap: 1 | -1,
  /** The band faces out when the profile runs front to back; a profile that
   * runs inward toward the front (the cover glass) turns it over. */
  flip = false,
  /** A second profile with as many knots, blended in by the outward normal
   * (scene axes) where `weight` says, 0 to 1. */
  alt?: { knots: [number, number][]; weight: (n: THREE.Vector2) => number },
) {
  const sample = (knots: [number, number][]) =>
    new THREE.SplineCurve(
      knots.map(([i, z]) => new THREE.Vector2(i, z)),
    ).getPoints(knots.length * 3);
  const profile = sample(profileKnots);
  const other = alt ? sample(alt.knots) : null;
  const n = plan.length;
  const normals = plan.map((p, i) => {
    const a = plan[(i - 1 + n) % n]!;
    const b = plan[(i + 1) % n]!;
    // Outward for a counter-clockwise outline in drawing axes (y down) is
    // the left-hand perpendicular of the tangent once y is flipped.
    const t = new THREE.Vector2(b.x - a.x, -(b.y - a.y)).normalize();
    return new THREE.Vector2(t.y, -t.x);
  });
  const at = (i: number, inset: number) => {
    const p = plan[i]!;
    const nx = normals[i]!.x;
    const ny = -normals[i]!.y;
    return new THREE.Vector2(p.x - nx * inset, p.y - ny * inset);
  };
  const ring = (inset: number) => plan.map((_, i) => at(i, inset));
  const weights = normals.map((v) => (alt ? alt.weight(v) : 0));
  const positions: number[] = [];
  const index: number[] = [];
  profile.forEach((v, j) => {
    for (let i = 0; i < n; i++) {
      const w = weights[i]!;
      const o = other ? other[j]! : v;
      const inset = v.x + (o.x - v.x) * w;
      const z = v.y + (o.y - v.y) * w;
      const p = at(i, inset);
      positions.push(sx(p.x), sy(p.y), sz(z));
    }
  });
  for (let j = 0; j < profile.length - 1; j++)
    for (let i = 0; i < n; i++) {
      const a = j * n + i;
      const b = j * n + ((i + 1) % n);
      const c = (j + 1) * n + ((i + 1) % n);
      const d = (j + 1) * n + i;
      if (flip) index.push(a, d, b, b, d, c);
      else index.push(a, b, d, b, c, d);
    }
  const band = new THREE.BufferGeometry();
  band.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  band.setIndex(index);
  band.computeVertexNormals();
  const v = profile[profile.length - 1]!;
  const pts = ring(v.x).map((p) => new THREE.Vector2(sx(p.x), sy(p.y)));
  const end = new THREE.BufferGeometry();
  end.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      pts.flatMap((p) => [p.x, p.y, sz(v.y)]),
      3,
    ),
  );
  end.setIndex(THREE.ShapeUtils.triangulateShape(pts, []).flat());
  return [band, orient(end, cap)];
}

/** A flat rounded rectangle in drawing mm at height z (front +). */
function flat(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  top: Corner,
  bottom: Corner,
  z: number,
) {
  const pts = outline(x0, y0, x1, y1, top, bottom).map(
    (p) => new THREE.Vector2(sx(p.x), sy(p.y)),
  );
  const tris = THREE.ShapeUtils.triangulateShape(pts, []);
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      pts.flatMap((p) => [p.x, p.y, sz(z)]),
      3,
    ),
  );
  g.setIndex(tris.flat());
  return orient(g, 1);
}

/** A capsule button seen side on: length along y, width across the frame
 * thickness, standing `proud` off the side. */
function button(length: number, width: number, proud: number) {
  const r = width / 2;
  const s = new THREE.Shape();
  s.absarc(0, length / 2 - r, r, 0, Math.PI, false);
  s.absarc(0, -length / 2 + r, r, Math.PI, Math.PI * 2, false);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: proud + 0.6,
    bevelEnabled: true,
    bevelThickness: 0.15,
    bevelSize: 0.15,
    bevelSegments: 2,
    curveSegments: 10,
  });
  g.scale(MM, MM, MM);
  // Extruded along +z; turn it to stand along +x, its outer face `proud`
  // past x = 0 and its root sunk 0.9 into the frame.
  g.rotateY(Math.PI / 2);
  g.translate(-(0.6 + 0.15) * MM, 0, 0);
  return g;
}

function appleLogo(height: number) {
  const shapes = APPLE_OUTLINE.map(({ start, curves }) => {
    const shape = new THREE.Shape();
    shape.moveTo(start[0], start[1]);
    for (const c of curves)
      shape.bezierCurveTo(c[0], c[1], c[2], c[3], c[4], c[5]);
    return shape;
  });
  const geo = new THREE.ShapeGeometry(shapes, 16);
  geo.computeBoundingBox();
  const box = geo.boundingBox!;
  geo.translate(-(box.min.x + box.max.x) / 2, -(box.min.y + box.max.y) / 2, 0);
  const k = height / (box.max.y - box.min.y);
  geo.scale(k, k, 1);
  return geo;
}

const curve: Corner = { kind: "curve" };

/** Every surface of the phone, built once per mount. Exported for the
 * geometry test, which holds it to the drawing. */
export function buildIPhoneGeometry() {
  const plan = outline(0, 0, W_MM, H_MM, curve, curve);
  // The cove leaves the back 0.75 inside the outline, so the outline runs
  // 0.75 past the drawn 48.9 for the lower edge to land on it.
  const plateauPlan = outline(0, 0, W_MM, PLATEAU_BOTTOM + 0.75, curve, {
    kind: "arc",
    r: 12,
  });
  return {
    body: sweep(plan, BODY_PROFILE, 1),
    glass: sweep(plan, GLASS_PROFILE, -1, true),
    // The cove takes over where the outline faces down the phone: the lower
    // edge, blending through the R12 corners into the rail up the sides.
    plateau: sweep(plateauPlan, PLATEAU_RAIL, 1, false, {
      knots: PLATEAU_COVE,
      weight: (v) => Math.max(0, -v.y) ** 2,
    }),
    cameraGlass: flat(
      5,
      5,
      W_MM - 4.95,
      43.1,
      { kind: "arc", r: 10 },
      { kind: "arc", r: 10 },
      PLATEAU_TOP - 0.03,
    ),
    panel: flat(
      3.85,
      PLATEAU_BOTTOM + 0.6,
      W_MM - 3.85,
      H_MM - 3.85,
      { kind: "arc", r: 7.6 },
      { kind: "arc", r: 10 },
      BACK - 0.03,
    ),
    logo: appleLogo(20.04 * MM),
    action: button(6.9, 2.66, 0.45),
    volume: button(11.2, 2.66, 0.45),
    side: button(17.7, 2.66, 0.45),
    cameraControl: button(17.1, 3.03, 0.05),
  };
}

export default function IPhone() {
  const geometry = useMemo(buildIPhoneGeometry, []);
  const mid = sz(0);
  const half = IPHONE_WIDTH / 2;

  return (
    <group>
      {/* Anodised aluminium. Mostly diffuse: at metalness 0.7 a colour only
          reflects, and the room's environment is mostly black, so a metallic
          frame went black in daylight (Silver read beige by day and gold
          under the night lamps). */}
      {geometry.body.map((g, i) => (
        <mesh key={`body${i}`} geometry={g} castShadow receiveShadow>
          <meshStandardMaterial
            color="#a6c6e6"
            metalness={0.3}
            roughness={0.5}
            envMapIntensity={2}
          />
        </mesh>
      ))}
      {/* The cover glass over the front; PhoneScreen draws the display on it. */}
      {geometry.glass.map((g, i) => (
        <mesh key={`glass${i}`} geometry={g}>
          <meshStandardMaterial color="#050607" roughness={0.16} />
        </mesh>
      ))}
      {geometry.plateau.map((g, i) => (
        <mesh key={`plateau${i}`} geometry={g} castShadow>
          <meshStandardMaterial
            color="#a6c6e6"
            metalness={0.3}
            roughness={0.5}
            envMapIntensity={2}
          />
        </mesh>
      ))}

      {/* The glass back below the plateau, a shade deeper than the frame,
          and the camera glass on the plateau, glossier. */}
      <mesh geometry={geometry.panel}>
        <meshStandardMaterial color="#92b4d8" metalness={0.1} roughness={0.6} />
      </mesh>
      <mesh geometry={geometry.cameraGlass}>
        <meshStandardMaterial color="#8fb1d4" metalness={0.2} roughness={0.3} />
      </mesh>
      <mesh
        geometry={geometry.logo}
        position={[sx(36.03), sy(91.2), sz(BACK - 0.06)]}
      >
        <meshStandardMaterial
          color="#cfe1f2"
          metalness={0.3}
          roughness={0.4}
          envMapIntensity={2.2}
        />
      </mesh>

      {LENSES.map(([x, y]) => (
        <group
          key={`${x},${y}`}
          position={[sx(x), sy(y), sz(PLATEAU_TOP)]}
          rotation={[Math.PI / 2, 0, 0]}
        >
          {/* Ring Ø16.58, 2.11 proud; the glass Ø11.7 inside it; the blue of
              the coating deep in the lens. */}
          <mesh position={[0, (LENS_RISE * MM) / 2, 0]}>
            <cylinderGeometry
              args={[7.95 * MM, 8.29 * MM, LENS_RISE * MM, 40]}
            />
            <meshStandardMaterial
              color="#8eaccc"
              metalness={0.5}
              roughness={0.35}
              envMapIntensity={2}
            />
          </mesh>
          <mesh position={[0, LENS_RISE * MM + 0.0001, 0]}>
            <cylinderGeometry args={[6.9 * MM, 6.9 * MM, 0.0002, 40]} />
            <meshStandardMaterial color="#2a3442" roughness={0.3} />
          </mesh>
          <mesh position={[0, LENS_RISE * MM + 0.0003, 0]}>
            <cylinderGeometry args={[5.85 * MM, 5.85 * MM, 0.0002, 40]} />
            <meshStandardMaterial color="#07080a" roughness={0.1} />
          </mesh>
          <mesh position={[0, LENS_RISE * MM + 0.0005, 0]}>
            <cylinderGeometry args={[2.6 * MM, 2.6 * MM, 0.0002, 28]} />
            <meshStandardMaterial
              color="#16233d"
              roughness={0.1}
              emissive="#0c1830"
              emissiveIntensity={0.6}
            />
          </mesh>
        </group>
      ))}
      {/* Flash, mic and LiDAR at x 58.03, flush with the camera glass. */}
      {(
        [
          [13.82, 3.45, "#efe6d2", 0.5],
          [23.99, 0.575, "#0b0c0e", 0.4],
          [34.16, 3.45, "#14161a", 0.2],
        ] as const
      ).map(([y, r, color, roughness]) => (
        <mesh
          key={y}
          position={[sx(58.03), sy(y), sz(PLATEAU_TOP - 0.08)]}
          rotation={[Math.PI / 2, 0, 0]}
        >
          <cylinderGeometry args={[r * MM, r * MM, 0.1 * MM, 28]} />
          <meshStandardMaterial color={color} roughness={roughness} />
        </mesh>
      ))}

      {/* Action and volume on +x (the left as you face the screen); the side
          button and Camera Control on −x. */}
      {(
        [
          ["action", 1, 34.28],
          ["volume", 1, 48.43],
          ["volume", 1, 62.63],
          ["side", -1, 55.53],
        ] as const
      ).map(([kind, side, y]) => (
        <mesh
          key={`${kind},${y}`}
          geometry={geometry[kind]}
          position={[side * half, sy(y), mid]}
          rotation={[0, side === 1 ? 0 : Math.PI, 0]}
        >
          <meshStandardMaterial
            color="#a1c0e0"
            metalness={0.3}
            roughness={0.4}
            envMapIntensity={2}
          />
        </mesh>
      ))}
      <mesh
        geometry={geometry.cameraControl}
        position={[-half, sy(98.4), mid]}
        rotation={[0, Math.PI, 0]}
      >
        <meshStandardMaterial color="#6f8196" roughness={0.22} />
      </mesh>
    </group>
  );
}
