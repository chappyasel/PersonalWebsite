"use client";

import { GOLF_UNIT_INDEX } from "../../data";
import type { PhotoArtifactId } from "../../sceneArtifacts";
import { useStacks } from "../../store";
import { proxied } from "../../theme";
import VisionRideSource from "../../visionRide/VisionRideSource";
import {
  activateVisionRide,
  preloadVisionRide,
} from "../../visionRide/visionRideEntry";
import { TJMedallionProp } from "../AuthoredProps";
import { CoordinationGlobe } from "../CoordinationGlobe";
import GlobeCloseUp from "../GlobeCloseUp";
import Grabbable from "../Grabbable";
import { ContactShade, FootPool } from "../GroundPool";
import HeldFacing from "../HeldFacing";
import LitImage from "../LitImage";
import ModelProp from "../ModelProp";
import RetrySuspense from "../RetrySuspense";
import { RoundedBox } from "../RoundedBox";
import SitChair from "../SitChair";
import { VisionProProp } from "../VisionProProp";
import {
  ABOUT_AIC_BASE_DEPTH,
  ABOUT_AIC_BASE_WIDTH,
  ABOUT_AIC_MARK_HEIGHT,
  ABOUT_AIC_MARK_SOURCE_DEPTH,
} from "../aboutAwardGeometry";
import {
  ABOUT_BOOT_LANDMARKS,
  aboutLandmarkNodeName,
} from "../aboutBootComposition";
import {
  ABOUT_AIC_SCALE,
  ABOUT_COORDINATION_GLOBE_SCALE,
  ABOUT_LAMP_ROOT_YAW,
  ABOUT_TJ_LIGHT_YAW,
  aboutLampHeadQuaternion,
} from "../aboutCoordinationLayout";
import {
  ABOUT_ROLES,
  ABOUT_ROLE_ICON_SIZE,
  ABOUT_ROLE_TOP_ROW,
  aboutRoleIconOffset,
} from "../aboutRoleIcons";
import {
  ABOUT_AIC_MARK_YAW,
  ABOUT_AIC_ROOT_YAW,
  ABOUT_LOWER_LANDMARK_Z,
  ABOUT_MODEL_POSES,
  ABOUT_PHOTO_POSES,
  ABOUT_DESK_PORTRAIT_IMAGE,
  ABOUT_STANDING_FRAME_IMAGE,
  ABOUT_TOP_LANDMARK_Z,
  aboutLeaningFrameSeat,
} from "../aboutScenePose";
import {
  ABOUT_GLOBE_MAP,
  ABOUT_GLOBE_SCREENSHOT_SPIN_Y,
  ABOUT_GLOBE_STAND_ATLAS,
} from "../aboutTravel";
import { proxiedBookCover } from "../bookCoverTexture";
import { EggLamp, SpinProp } from "../eggs";
import {
  beginGlobeDrag,
  globeApproach,
  globeSpin,
  tapGlobe,
} from "../globeCloseUpState";
import { GolfBallProp } from "../golf/GolfBallProp";
import { ABOUT_GOLF_BALLS } from "../golf/aboutGolfBalls";
import { getSceneInteraction } from "../interactionRegistry";
import { useOpenTarget } from "../links";
import { PortraitFrame, useMetalShimmer } from "../objects";
import { DeskFrame, FlatPrint, deskFrameHeight } from "../photos";
import { ShelfUnit } from "../primitives";
import { usePropApproachNear } from "../propApproachState";
import { propReactionIsEngaged } from "../reactionEngagement";
import { useScreenshotMode } from "../screenshotMode";
import { ABOUT_COUCH } from "../seated";
import { SHELF_GEOMETRY } from "../shelfGeometry";
import { useUnitFrame } from "../unitActivity";
import { useUnitLod } from "../useUnitLod";
import { useLoader } from "@react-three/fiber";
import React from "react";
import * as THREE from "three";
import { toCreasedNormals } from "three-stdlib";
import { SVGLoader } from "three/examples/jsm/loaders/SVGLoader.js";

import {
  fallbackCoverEdgeColor,
  readingBookMaterialColors,
} from "~/lib/books/coverEdgeColor";
import { useBookNotesActionLabel } from "~/lib/books/useBookNotesActionLabel";

import { ProjectIcon } from "./ProjectArtifacts";
import { ShelfSucculent } from "./ShelfSucculent";
import { StillMac } from "./UnitProjects";
import {
  ABOUT_READING_BOARD_THICKNESS,
  ABOUT_READING_BOOK,
  ABOUT_READING_COVER_IMAGE,
  type ReadingBookPose,
  readingBookAtAuthoredPose,
  readingStackPoses,
  recordAboutReadingMaterials,
} from "./aboutReadingStack";
import { featuredBookThickness } from "./featuredBookGeometry";
import { type UnitProps } from "./types";
import { REVIEWED_SHELF_LAYOUT } from "./unitShelfLayout";

export const PORTRAIT_SRC = "/images/about/profile.jpg";
const ABOUT_TOP_PHOTO_HOVER_ANGLE = Math.PI / 3;
const ABOUT_TOP_PHOTO_HOVER_LIFT = 0.025;
const ABOUT_ROLE_HOVER_ANGLE = -Math.PI / 6;
const ABOUT_ROLE_HOVER_LIFT = 0.03;
/** Screenshot mode's Macintosh, standing where the large portrait does. The
 * same depth the Projects shelf gives it: the front face lands inside the
 * plank's lip and the back hangs past the rear edge, out of a front camera's
 * sight. The yaw is between the portrait's slight turn and the Projects
 * machine's, since this one sits near the centre line. */
const SCREENSHOT_MAC_Z = -0.14;
const SCREENSHOT_MAC_YAW = -0.2;

function CollectiveLogo({
  palette,
  unitIndex,
}: Pick<UnitProps, "palette"> & { unitIndex: number }) {
  const svg = useLoader(SVGLoader, "/images/stacks/v8/ai-collective-mark.svg");
  const mark = React.useMemo(() => {
    const shapes = svg.paths.flatMap((path) => SVGLoader.createShapes(path));
    // Sixteen segments per curve: at four the open C's arcs read as a
    // polygon, with a visible facet every few degrees along the rim. No
    // bevel: the front and back are flat plates with a hard edge, which a
    // bevel rounded into a pillow once the rim was smoothed (2026-09-06).
    const geometry = new THREE.ExtrudeGeometry(shapes, {
      depth: ABOUT_AIC_MARK_SOURCE_DEPTH,
      bevelEnabled: false,
      curveSegments: 16,
    });
    // SVG coordinates are y-down. Normalize the original 844.38-high mark to
    // an 18 cm desk object and centre it without approximating its silhouette.
    // A negative Y scale used to do the SVG flip, but that reverses triangle
    // winding and leaves the extruded front face lit like a flat backface.
    // A proper 180-degree rotation has a positive determinant, so the front,
    // bevel and side normals all survive the conversion.
    const scale = ABOUT_AIC_MARK_HEIGHT / 844.38;
    geometry.scale(scale, scale, scale);
    geometry.rotateX(Math.PI);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    geometry.translate(
      -(box.min.x + box.max.x) / 2,
      -(box.min.y + box.max.y) / 2,
      -(box.min.z + box.max.z) / 2,
    );
    // ExtrudeGeometry is unindexed, so plain vertex normals are flat per
    // triangle and every segment along the curved rim shades as its own
    // facet. Creased normals smooth only across rim walls that meet under 30
    // degrees, which is every step of an arc and none of the arrow tips, and
    // the 90 degree edge between a face and the rim stays hard.
    const creased = toCreasedNormals(geometry, THREE.MathUtils.degToRad(30));
    geometry.dispose();
    return creased;
  }, [svg]);
  React.useEffect(() => () => mark.dispose(), [mark]);
  const shimmerMark = React.useMemo(() => {
    const geometry = mark.clone();
    const position = geometry.getAttribute("position") as THREE.BufferAttribute;
    const uv = new Float32Array(position.count * 2);
    for (let i = 0; i < position.count; i++) {
      // ExtrudeGeometry generated these UVs before the 844px SVG was scaled
      // into scene units, so the shared 0.34-unit shimmer period repeated
      // thousands of times and averaged into an invisible wash. DeskApple's
      // caps use local x/y scene units; remap this private overlay geometry to
      // that same contract so one broad band traverses the open C.
      uv[i * 2] = position.getX(i);
      uv[i * 2 + 1] = position.getY(i);
    }
    geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    return geometry;
  }, [mark]);
  React.useEffect(() => () => shimmerMark.dispose(), [shimmerMark]);
  const {
    band,
    mark: front,
    texture,
  } = useMetalShimmer({
    unitIndex,
    hoverKey: "grab:ai-collective-mark",
    idleRoughness: 0.2,
    idleEnv: 3.7,
  });
  return (
    <group>
      {/* Bead-blasted billet, matching DeskApple's material hierarchy. */}
      <RoundedBox
        castShadow
        args={[ABOUT_AIC_BASE_WIDTH, 0.024, ABOUT_AIC_BASE_DEPTH]}
        radius={0.005}
        smoothness={3}
        position={[0, 0.012, 0]}
      >
        <meshStandardMaterial
          color={palette.hub}
          metalness={0.76}
          roughness={0.54}
          envMapIntensity={1.3}
        />
      </RoundedBox>
      {/* The source SVG is extruded directly: the open C, both squared arrow
          tips and the inner negative space remain the brand's actual paths. */}
      <mesh
        castShadow
        geometry={mark}
        position={[0, 0.118, 0.004]}
        // Keep the face nearly square to the environment probe (like the
        // DeskApple) so the anodized front catches the broad light form,
        // while a small yaw still reveals the extruded copper-orange edge.
        rotation={[0, ABOUT_AIC_MARK_YAW, 0]}
      >
        <meshPhysicalMaterial
          ref={front}
          attach="material-0"
          color="#ff9b50"
          emissive="#4a1504"
          emissiveIntensity={0.16}
          metalness={0.82}
          roughness={0.18}
          envMapIntensity={3.7}
          clearcoat={0.62}
          clearcoatRoughness={0.12}
          reflectivity={1}
        />
        {/* The rim and the inner faces. Less metal than the front and a
            stronger self-glow: as a mirror-metal these faces reflected the
            dark side of the room and the inside of the C went near black. */}
        <meshPhysicalMaterial
          attach="material-1"
          color="#d4652a"
          emissive="#5a1c06"
          emissiveIntensity={0.3}
          metalness={0.5}
          roughness={0.42}
          envMapIntensity={2.2}
          clearcoat={0.35}
          clearcoatRoughness={0.18}
          reflectivity={1}
        />
      </mesh>
      {/* The exact same masked shimmer texture and motion curve as DeskApple,
          on the logo's own extruded geometry so its negative spaces stay
          transparent and no rectangular highlight leaks over the sky. */}
      <mesh
        geometry={shimmerMark}
        position={[0, 0.118, 0.005]}
        rotation={[0, ABOUT_AIC_MARK_YAW, 0]}
        scale={1.003}
      >
        <meshBasicMaterial
          ref={band}
          map={texture}
          color="#fff4e8"
          transparent
          opacity={0}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

function LoosePhoto({
  unitIndex,
  palette,
  id,
  layoutLabel,
  base,
  seat = 0,
  rotation = [0, 0, 0],
  facingRotation = [0, 0, 0],
  hingeOnHover = false,
  width,
  children,
}: {
  unitIndex: number;
  palette: UnitProps["palette"];
  layoutLabel: string;
  id: PhotoArtifactId;
  base: [number, number, number];
  seat?: number;
  rotation?: [number, number, number];
  facingRotation?: [number, number, number];
  hingeOnHover?: boolean;
  width: number;
  children: React.ReactNode;
}) {
  const hoverKey = `grab:photo:${id}`;
  return (
    <Grabbable
      unitIndex={unitIndex}
      hoverKey={hoverKey}
      layoutLabel={layoutLabel}
      base={base}
      shadeColor={palette.shadow}
      shadeWidth={Math.max(0.28, width * 1.18)}
      hoverTiltAngle={hingeOnHover ? ABOUT_TOP_PHOTO_HOVER_ANGLE : undefined}
      hoverLift={hingeOnHover ? ABOUT_TOP_PHOTO_HOVER_LIFT : undefined}
      stableHoverTarget={hingeOnHover}
      shape="box"
      massKg={0.48}
      artifact={id}
    >
      <HeldFacing
        hoverKey={hoverKey}
        position={[0, seat, 0]}
        rest={rotation}
        facingRotation={facingRotation}
      >
        {children}
      </HeldFacing>
    </Grabbable>
  );
}

function ReadingStack({
  books,
  bookColors,
  palette,
  dark,
  coverWidth,
  unitIndex,
  onOpenBook,
}: {
  books: UnitProps["data"]["readingBooks"];
  bookColors: UnitProps["data"]["readingBookColors"];
  palette: UnitProps["palette"];
  dark: boolean;
  coverWidth: UnitProps["coverWidth"];
  unitIndex: number;
  onOpenBook?: (id: string) => void;
}) {
  const bookNotesActionLabel = useBookNotesActionLabel();
  const thicknesses = React.useMemo(
    () =>
      books
        .slice(0, 3)
        .map(
          (book) =>
            1.1 * featuredBookThickness(book.pageCount, book.audioLengthMin),
        ),
    [books],
  );
  const poses = React.useMemo(
    () => readingStackPoses(thicknesses),
    [thicknesses],
  );
  const materials = React.useMemo(
    () =>
      books.slice(0, 3).map((book) => {
        const sampled = bookColors[book.id] ?? {
          edge: fallbackCoverEdgeColor(book.id),
          source: "fallback" as const,
        };
        return {
          id: book.id,
          edge: sampled.edge,
          source: sampled.source,
          ...readingBookMaterialColors(sampled.edge, palette.pages, dark),
        };
      }),
    [bookColors, books, dark, palette.pages],
  );
  React.useEffect(() => recordAboutReadingMaterials(materials), [materials]);
  return (
    <group>
      {books.slice(0, 3).map((book, i) => {
        const pose = poses[i]!;
        const material = materials[i]!;
        const thickness = thicknesses[i]!;
        return (
          <Grabbable
            key={book.id}
            unitIndex={unitIndex}
            hoverKey={`grab:reading:${book.id}`}
            base={[...pose.base]}
            shadeColor={palette.shadow}
            shadeWidth={0.36}
            shape="box"
            massKg={0.62}
            tiltOnHover={false}
            onTap={() => onOpenBook?.(book.id)}
            // Name the book before describing how its notes will open.
            portalLabel={book.title}
            portalDetail={book.author ? [book.author] : undefined}
            actionLabel={bookNotesActionLabel}
          >
            <ReadingBookHover
              hoverKey={`grab:reading:${book.id}`}
              index={i}
              authoredBase={pose.base}
              rest={pose.rotation}
              thickness={thickness}
            >
              <HeldReadingCover
                hoverKey={`grab:reading:${book.id}`}
                pose={pose}
                name={`stacks-reading-cover:${book.id}`}
              >
                <ReadingBookShell
                  cover={material.cover}
                  pages={material.pages}
                  thickness={thickness}
                />
                {book.coverUrl && (
                  <RetrySuspense>
                    <group
                      position={[
                        0,
                        thickness / 2 + ABOUT_READING_COVER_IMAGE.lift,
                        0,
                      ]}
                      rotation={[-Math.PI / 2, 0, 0]}
                    >
                      <LitImage
                        url={proxiedBookCover(book.coverUrl, coverWidth)}
                        width={ABOUT_READING_COVER_IMAGE.width}
                        height={ABOUT_READING_COVER_IMAGE.height}
                        roughness={0.64}
                        // Cover art, not a photograph: it keeps the grade's
                        // chroma.
                        gradeChroma
                      />
                    </group>
                  </RetrySuspense>
                )}
              </HeldReadingCover>
            </ReadingBookHover>
          </Grabbable>
        );
      })}
    </group>
  );
}

const READING_HOVER_OFFSETS = [
  [0, 0.12, 0],
  [0.12, 0.055, 0.14],
  [0.085, 0.032, 0.07],
] as const;

/** The first book lifts vertically to avoid the app icons in front.
 * The other books slide away from the fan without swinging through it. */
function ReadingBookHover({
  hoverKey,
  index,
  authoredBase,
  rest,
  thickness,
  children,
}: {
  hoverKey: string;
  index: number;
  authoredBase: readonly [number, number, number];
  rest: readonly [number, number, number];
  thickness: number;
  children: React.ReactNode;
}) {
  const group = React.useRef<THREE.Group>(null);
  const still = React.useMemo(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    [],
  );
  const offset = READING_HOVER_OFFSETS[index] ?? READING_HOVER_OFFSETS[1];

  useUnitFrame((_, rawDelta) => {
    const node = group.current;
    if (!node) return;
    const state = useStacks.getState();
    const carrier = getSceneInteraction(hoverKey)?.root;
    const active =
      propReactionIsEngaged(state, hoverKey) &&
      carrier !== undefined &&
      readingBookAtAuthoredPose(
        carrier.position,
        carrier.quaternion,
        authoredBase,
      );
    const amount = active && !still ? 1 : 0;
    const delta = Math.min(rawDelta, 1 / 30);
    node.position.x = THREE.MathUtils.damp(
      node.position.x,
      offset[0] * amount,
      12,
      delta,
    );
    node.position.y = THREE.MathUtils.damp(
      node.position.y,
      offset[1] * amount,
      12,
      delta,
    );
    node.position.z = THREE.MathUtils.damp(
      node.position.z,
      offset[2] * amount,
      12,
      delta,
    );
  });

  return (
    <>
      {/* Hover motion must not move the surface that owns hover. Otherwise a
          stationary cursor loses the translated jacket, sends it home, then
          catches it again in a loop. This invisible authored-pose volume stays
          put while the visible book moves and is excluded from physics. */}
      <mesh
        name="interaction-hit:reading-book"
        rotation={[rest[0], rest[1], rest[2]]}
        userData={{ physicsIgnore: true }}
      >
        <boxGeometry
          args={[
            ABOUT_READING_BOOK.width + 0.025,
            thickness + 0.025,
            ABOUT_READING_BOOK.depth + 0.025,
          ]}
        />
        <meshBasicMaterial
          transparent
          opacity={0}
          depthWrite={false}
          colorWrite={false}
        />
      </mesh>
      <group ref={group}>{children}</group>
    </>
  );
}

/** A book rather than a colored brick: cream page block, two jacket-matched
 * cloth boards, and a wrapped spine. The slight board overhang is what makes
 * the two horizontal books read as overlapping volumes in the reference. */
function ReadingBookShell({
  cover,
  pages,
  thickness,
}: {
  cover: string;
  pages: string;
  thickness: number;
}) {
  const pageThickness = thickness - ABOUT_READING_BOARD_THICKNESS * 2;
  const boardY = thickness / 2 - ABOUT_READING_BOARD_THICKNESS / 2;
  return (
    <group>
      <RoundedBox
        castShadow
        args={[
          ABOUT_READING_BOOK.width - 0.016,
          pageThickness,
          ABOUT_READING_BOOK.depth - 0.022,
        ]}
        radius={0.006}
        smoothness={3}
      >
        <meshStandardMaterial color={pages} roughness={0.9} />
      </RoundedBox>
      {[-boardY, boardY].map((y) => (
        <RoundedBox
          key={y}
          castShadow
          position={[0, y, 0]}
          args={[
            ABOUT_READING_BOOK.width,
            ABOUT_READING_BOARD_THICKNESS,
            ABOUT_READING_BOOK.depth,
          ]}
          radius={0.002}
          smoothness={2}
        >
          <meshStandardMaterial color={cover} roughness={0.72} />
        </RoundedBox>
      ))}
      <RoundedBox
        castShadow
        position={[-ABOUT_READING_BOOK.width / 2 + 0.006, 0, 0]}
        args={[0.012, thickness - 0.004, ABOUT_READING_BOOK.depth]}
        radius={0.003}
        smoothness={2}
      >
        <meshStandardMaterial color={cover} roughness={0.76} />
      </RoundedBox>
    </group>
  );
}

/** The stack's support angle is authored in its local geometry, while
 * Grabbable owns translation/physics. During a real carry this inner pose
 * presents the jacket toward +Z (the viewer), then eases exactly back to the
 * contact-derived rest rotation when released. */
function HeldReadingCover({
  hoverKey,
  pose,
  name,
  children,
}: {
  hoverKey: string;
  pose: ReadingBookPose;
  name: string;
  children: React.ReactNode;
}) {
  return (
    <HeldFacing
      hoverKey={hoverKey}
      name={name}
      rest={pose.rotation}
      facingRotation={[Math.PI / 2, 0, 0]}
    >
      {children}
    </HeldFacing>
  );
}

export default function UnitAbout({
  palette,
  dark,
  index,
  headOnCapture,
  coverWidth,
  data,
  onOpenBook,
}: UnitProps) {
  const textured = useUnitLod(index);
  // Screenshot mode restages the shelf for a social header: the Macintosh
  // running Life takes the large portrait's place (the profile picture
  // already sits beside a header on both networks), the reading stack shows
  // the first three featured books instead of the current reads, and the
  // couch goes. See screenshotMode.ts. A card that stands alone, like the OG
  // image, asks to keep the portrait (`screenshot-portrait=1`).
  const screenshot = useScreenshotMode();
  // The globe's close-up: the carrier goes tap-only while it is up, and a
  // tap on a chapter mark opens the chapter on aicollective.com.
  const globeNear = usePropApproachNear(globeApproach);
  const open = useOpenTarget();
  return (
    <group>
      <ShelfUnit
        palette={palette}
        toneSeed={index}
        lower={
          <group>
            <Grabbable
              unitIndex={index}
              hoverKey="action:about:vision-ride"
              base={[
                ABOUT_BOOT_LANDMARKS["vision-pro"].x,
                0,
                ABOUT_LOWER_LANDMARK_Z["vision-pro"],
              ]}
              shadeColor={palette.shadow}
              shadeWidth={0.44}
              shape="box"
              massKg={0.65}
              hittable={{
                radius: 0.22,
                contactHeight: 0.13,
                bayUnitIndex: GOLF_UNIT_INDEX,
              }}
              onTap={() => void activateVisionRide()}
              onHoverIntent={() => void preloadVisionRide()}
              actionLabel="Put on Apple Vision Pro"
              previewBeforeActivation
              portalLabel="Apple"
              portalDetail={["Former AI/ML, AR/VR Software Engineer"]}
            >
              <VisionRideSource>
                <group name={aboutLandmarkNodeName("vision-pro")}>
                  <VisionProProp dark={dark} />
                </group>
              </VisionRideSource>
            </Grabbable>
            {/* The Role Icons: where he works now, beside the product he
                worked on. Five Project Icon billets at half the Projects
                edge, stacked two, two, and one like the dice; each is a Portal
                to its organization and every tile is its own Movable Prop. */}
            <group name={aboutLandmarkNodeName("role-icons")}>
              {ABOUT_ROLES.map((role) => {
                const [dx, dy, dz] = aboutRoleIconOffset(role);
                return (
                  <ProjectIcon
                    key={role.id}
                    unitIndex={index}
                    palette={palette}
                    dark={dark}
                    hoverKey={`link:about:role:${role.id}`}
                    base={[
                      ABOUT_BOOT_LANDMARKS["role-icons"].x + dx,
                      dy,
                      ABOUT_LOWER_LANDMARK_Z["role-icons"] + dz,
                    ]}
                    artwork={role.artwork}
                    fallbackColor={role.fallbackColor}
                    textured={textured}
                    yaw={role.yaw}
                    href={role.href}
                    portalLabel={role.portalLabel}
                    portalDetail={role.portalDetail}
                    size={ABOUT_ROLE_ICON_SIZE}
                    massKg={0.08}
                    hoverTiltAngle={ABOUT_ROLE_HOVER_ANGLE}
                    // Only the apex has room to lift out of the stack.
                    hoverLift={
                      role.row === ABOUT_ROLE_TOP_ROW
                        ? ABOUT_ROLE_HOVER_LIFT
                        : 0
                    }
                  />
                );
              })}
            </group>
            <Grabbable
              unitIndex={index}
              hoverKey="grab:ai-collective-mark"
              metal
              base={[
                ABOUT_BOOT_LANDMARKS["ai-collective"].x,
                0,
                ABOUT_LOWER_LANDMARK_Z["ai-collective"],
              ]}
              shadeColor={palette.shadow}
              shadeWidth={0.26}
              shape="box"
              massKg={0.42}
              sceneImpulseReaction="knockdown"
              href="https://aicollective.com/"
              portalLabel="The AI Collective"
              portalDetail={["Founder & Chairman"]}
            >
              <RetrySuspense>
                <group
                  name={aboutLandmarkNodeName("ai-collective")}
                  rotation={[0, ABOUT_AIC_ROOT_YAW, 0]}
                  scale={ABOUT_AIC_SCALE}
                >
                  {/* The open C and its thin billet are visually honest but
                      leave very few raycast pixels at this oblique shelf
                      angle. This padded target belongs only to pointer
                      acquisition; physics continues to measure the visible
                      metal geometry. */}
                  <mesh
                    name="interaction-hit:ai-collective"
                    position={[0, 0.115, 0]}
                    userData={{ physicsIgnore: true }}
                  >
                    <boxGeometry args={[0.29, 0.26, 0.1]} />
                    <meshBasicMaterial
                      transparent
                      opacity={0}
                      depthWrite={false}
                      colorWrite={false}
                    />
                  </mesh>
                  <CollectiveLogo palette={palette} unitIndex={index} />
                </group>
              </RetrySuspense>
            </Grabbable>
            <CoordinationGlobe
              unitIndex={index}
              palette={palette}
              dark={dark}
              base={[
                ABOUT_BOOT_LANDMARKS["coordination-globe"].x,
                0,
                ABOUT_LOWER_LANDMARK_Z["coordination-globe"],
              ]}
              scale={ABOUT_COORDINATION_GLOBE_SCALE}
            />
            <group name={aboutLandmarkNodeName("reading-stack")}>
              <ReadingStack
                // The header shows what he keeps, not what he is reading
                // this month: the first three "Featured?" ticks, in the
                // collection's own order.
                books={
                  screenshot.enabled
                    ? data.featuredBooks.slice(0, 3)
                    : data.readingBooks
                }
                bookColors={
                  screenshot.enabled
                    ? data.featuredBookColors
                    : data.readingBookColors
                }
                palette={palette}
                dark={dark}
                coverWidth={coverWidth}
                unitIndex={index}
                onOpenBook={onOpenBook}
              />
            </group>
            <RetrySuspense>
              <TJMedallionProp
                unitIndex={index}
                palette={palette}
                dark={dark}
                base={[
                  ABOUT_BOOT_LANDMARKS["tj-medallion"].x,
                  0,
                  ABOUT_LOWER_LANDMARK_Z["tj-medallion"],
                ]}
                href="https://tjhsst.fcps.edu/"
                portalLabel="Thomas Jefferson High School for Science & Technology"
                portalDetail={[
                  "Class of 2017",
                  "Alumni Director, TJ Partnership Fund board",
                ]}
                name={aboutLandmarkNodeName("tj-medallion")}
                scale={ABOUT_BOOT_LANDMARKS["tj-medallion"].sceneScale}
                yaw={ABOUT_TJ_LIGHT_YAW}
              />
            </RetrySuspense>
            {/* The warm practical from the original desk composition. The
                model and its measured light rig share this one transform;
                fixed task lighting is architecture, not a throwable prop. */}
            <group
              position={[
                ABOUT_BOOT_LANDMARKS["desk-lamp"].x,
                0,
                ABOUT_LOWER_LANDMARK_Z["desk-lamp"],
              ]}
            >
              <group name={aboutLandmarkNodeName("desk-lamp")}>
                <EggLamp
                  unitIndex={index}
                  palette={palette}
                  dark={dark}
                  yaw={ABOUT_LAMP_ROOT_YAW}
                  scale={ABOUT_BOOT_LANDMARKS["desk-lamp"].sceneScale}
                  spillScale={0.3}
                  headQuaternion={aboutLampHeadQuaternion(headOnCapture)}
                  captureLightEmphasis={headOnCapture}
                />
              </group>
              <ContactShade
                color={palette.shadow}
                width={0.32}
                position={[0, 0.018, 0.02]}
              />
            </group>
          </group>
        }
      >
        <Grabbable
          unitIndex={index}
          hoverKey="egg:globe"
          base={[ABOUT_BOOT_LANDMARKS.globe.x, 0, ABOUT_TOP_LANDMARK_Z.globe]}
          shadeColor={palette.shadow}
          shadeWidth={0.4}
          shape="box"
          massKg={1.4}
          // The carrier and the SpinProp share this key, so the globe was
          // being handed the shared nod as well. A globe turns.
          signature="spin"
          portalLabel="Globe"
          // Only the way up needs a label: once the globe is near, the
          // interface has stepped aside. Outside presses put it back.
          actionLabel="Closer look"
          activateOnFirstTouch={globeNear}
          // Up close, a press on the globe is a turn, not a carry: the
          // carrier goes tap-only and the drag threshold hands the pointer
          // to beginGlobeDrag instead.
          draggable={!globeNear}
          onTap={() => tapGlobe(open, index)}
          onDragIntent={(_origin, event) => {
            if (globeApproach.near) beginGlobeDrag(event?.pointerId, event);
          }}
          // The globe leaves its carrier when it approaches; the label and
          // touch hit-test must follow the ball, not the empty shelf spot.
          liveBounds
        >
          <group name={aboutLandmarkNodeName("globe")}>
            <GlobeCloseUp unitIndex={index} hoverKey="egg:globe">
              <SpinProp
                unitIndex={index}
                hoverKey="egg:globe"
                idleRate={0.11}
                calmRate={0.045}
                handle={globeSpin}
                fixedAngle={
                  screenshot.enabled ? ABOUT_GLOBE_SCREENSHOT_SPIN_Y : undefined
                }
                trigger={false}
              >
                <RetrySuspense>
                  <ModelProp
                    url="/models/globe.glb"
                    dark={dark}
                    rotation={[...ABOUT_MODEL_POSES.globe.rotation]}
                    scale={ABOUT_BOOT_LANDMARKS.globe.sceneScale}
                    spinPart="sphere"
                    spinPartMap={ABOUT_GLOBE_MAP}
                    atlasOverride={
                      dark
                        ? ABOUT_GLOBE_STAND_ATLAS.dark
                        : ABOUT_GLOBE_STAND_ATLAS.light
                    }
                  />
                </RetrySuspense>
              </SpinProp>
            </GlobeCloseUp>
          </group>
        </Grabbable>

        {/* Set Dressing, opposite the succulent after the top plants swapped
            places. */}
        <Grabbable
          unitIndex={index}
          hoverKey="grab:plant:about-cactus"
          layoutLabel="About · Cactus"
          base={[ABOUT_BOOT_LANDMARKS.cactus.x, 0, ABOUT_TOP_LANDMARK_Z.cactus]}
          shadeColor={palette.shadow}
          shadeWidth={0.28}
          shape="box"
          colliderProfile="foliage-base"
          massKg={1.6}
        >
          <group name={aboutLandmarkNodeName("cactus")}>
            <group name="room-sway">
              <RetrySuspense>
                <ModelProp
                  url="/models/cactus.glb"
                  dark={dark}
                  variant="authored"
                  rotation={[...ABOUT_MODEL_POSES.cactus.rotation]}
                  scale={ABOUT_BOOT_LANDMARKS.cactus.sceneScale}
                />
              </RetrySuspense>
            </group>
          </group>
        </Grabbable>

        <LoosePhoto
          unitIndex={index}
          palette={palette}
          id="about-collective-group-v8"
          layoutLabel="About · Collective print"
          base={[
            ABOUT_BOOT_LANDMARKS["collective-frame"].x,
            0,
            ABOUT_TOP_LANDMARK_Z["collective-frame"],
          ]}
          // Owner placement via the scene layout editor, 2026-12-10.
          rotation={[0, -0.2932, 0]}
          facingRotation={[Math.PI / 2, 0, 0]}
          hingeOnHover
          width={0.3072}
        >
          <group name={aboutLandmarkNodeName("collective-frame")}>
            <FlatPrint
              src="/images/stacks/v8/about-collective-group.webp"
              palette={palette}
              textured={textured}
              width={0.3072}
              height={0.3072 * (640 / 1024)}
            />
          </group>
        </LoosePhoto>

        {screenshot.enabled && !screenshot.portrait ? (
          <StillMac
            unitIndex={index}
            palette={palette}
            dark={dark}
            hoverKey="grab:mac:about"
            layoutLabel="About · Screenshot Macintosh"
            base={[ABOUT_BOOT_LANDMARKS.portrait.x, 0, SCREENSHOT_MAC_Z]}
            rotation={[0, SCREENSHOT_MAC_YAW, 0]}
          />
        ) : (
          <LoosePhoto
            unitIndex={index}
            palette={palette}
            id="about-profile-palms-v8"
            layoutLabel="About · Large portrait"
            base={[
              ABOUT_BOOT_LANDMARKS.portrait.x,
              0,
              ABOUT_PHOTO_POSES.portrait.baseZ,
            ]}
            // Owner placement via the scene layout editor, 2026-08-22: a
            // slight turn toward the lamp side.
            rotation={[...ABOUT_PHOTO_POSES.portrait.rotation]}
            width={ABOUT_BOOT_LANDMARKS.portrait.profile.width}
          >
            <group
              name={aboutLandmarkNodeName("portrait")}
              scale={ABOUT_BOOT_LANDMARKS.portrait.sceneScale}
            >
              <PortraitFrame
                src="/images/stacks/v8/512/about-profile-palms.webp"
                detailSrc="/images/stacks/v8/about-profile-palms.webp"
                palette={palette}
                textured={textured}
              />
            </group>
          </LoosePhoto>
        )}

        <LoosePhoto
          unitIndex={index}
          palette={palette}
          id="portrait"
          layoutLabel="About · Desk portrait"
          base={[
            ABOUT_BOOT_LANDMARKS["desk-portrait"].x,
            0,
            ABOUT_PHOTO_POSES.deskPortrait.baseZ,
          ]}
          seat={deskFrameHeight(ABOUT_DESK_PORTRAIT_IMAGE.height) / 2}
          // The family frame's 2026-08-22 layout-editor pose, which this frame
          // took over on 2026-12-10.
          rotation={[...ABOUT_PHOTO_POSES.deskPortrait.rotation]}
          width={ABOUT_DESK_PORTRAIT_IMAGE.width}
        >
          <group name={aboutLandmarkNodeName("desk-portrait")}>
            <DeskFrame
              // Sharp enough for a visitor to pick the frame up and look closely.
              src={proxied(PORTRAIT_SRC, 640)}
              palette={palette}
              textured={textured}
              width={ABOUT_DESK_PORTRAIT_IMAGE.width}
              height={ABOUT_DESK_PORTRAIT_IMAGE.height}
            />
          </group>
        </LoosePhoto>

        <LoosePhoto
          unitIndex={index}
          palette={palette}
          id="about-speaking-candid-v8"
          layoutLabel="About · Speaking print"
          base={[REVIEWED_SHELF_LAYOUT.about.speakingPrintX, 0, 0.2163]}
          // Owner placement via the scene layout editor, 2026-12-10.
          rotation={[0, 0.1985, 0]}
          facingRotation={[Math.PI / 2, 0, 0]}
          hingeOnHover
          width={0.306}
        >
          <FlatPrint
            src="/images/stacks/v8/about-speaking-candid.webp"
            palette={palette}
            textured={textured}
            width={0.306}
            height={0.306 * (683 / 1024)}
          />
        </LoosePhoto>

        <Grabbable
          unitIndex={index}
          hoverKey="grab:plant:about-succulent"
          layoutLabel="About · Succulent"
          base={[
            ABOUT_BOOT_LANDMARKS.succulent.x,
            0,
            ABOUT_TOP_LANDMARK_Z.succulent,
          ]}
          shadeColor={palette.shadow}
          shadeWidth={0.28}
          shape="box"
          colliderProfile="foliage-base"
          massKg={1.2}
        >
          <group name={aboutLandmarkNodeName("succulent")}>
            <ShelfSucculent
              unitIndex={index}
              dark={dark}
              hoverKey="grab:plant:about-succulent"
            />
          </group>
        </Grabbable>

        <LoosePhoto
          unitIndex={index}
          palette={palette}
          id="about-delicate-arch-v8"
          layoutLabel="About · Arch print"
          base={[REVIEWED_SHELF_LAYOUT.about.archPrintX, 0, 0.2209]}
          // Owner placement via the scene layout editor, 2026-09-06.
          rotation={[0, 0.2202, 0]}
          facingRotation={[Math.PI / 2, 0, 0]}
          hingeOnHover
          width={0.24}
        >
          <FlatPrint
            src="/images/stacks/v8/about-delicate-arch.webp"
            palette={palette}
            textured={textured}
            width={0.24}
            height={0.24}
          />
        </LoosePhoto>

        {/* A frame can lean backward into a plant; it cannot balance on one
            lower corner sideways. The exact 30° x-tilt moves its top toward
            the rear of the shelf while the contact-derived seat keeps its
            complete bottom edge on the plank. */}
        <LoosePhoto
          unitIndex={index}
          palette={palette}
          id="about-family-v8"
          layoutLabel="About · Family frame"
          base={[
            ABOUT_BOOT_LANDMARKS["family-frame"].x,
            0,
            ABOUT_PHOTO_POSES.family.baseZ,
          ]}
          seat={aboutLeaningFrameSeat(
            deskFrameHeight(ABOUT_STANDING_FRAME_IMAGE.height),
          )}
          rotation={[...ABOUT_PHOTO_POSES.family.rotation]}
          width={ABOUT_STANDING_FRAME_IMAGE.width}
        >
          <group name={aboutLandmarkNodeName("family-frame")}>
            <DeskFrame
              src="/images/stacks/v8/about-family.webp"
              palette={palette}
              textured={textured}
              width={ABOUT_STANDING_FRAME_IMAGE.width}
              height={ABOUT_STANDING_FRAME_IMAGE.height}
            />
          </group>
        </LoosePhoto>

        <LoosePhoto
          unitIndex={index}
          palette={palette}
          id="about-profile-full-v8"
          layoutLabel="About · Beach print"
          base={[
            REVIEWED_SHELF_LAYOUT.about.profilePrintX,
            0,
            REVIEWED_SHELF_LAYOUT.about.profilePrintZ,
          ]}
          // Owner placement via the scene layout editor, 2026-12-10.
          rotation={[0, -0.256, 0]}
          facingRotation={[Math.PI / 2, 0, 0]}
          hingeOnHover
          width={REVIEWED_SHELF_LAYOUT.about.profilePrintWidth}
        >
          <FlatPrint
            src="/images/stacks/v8/about-profile-full.webp"
            palette={palette}
            textured={textured}
            width={REVIEWED_SHELF_LAYOUT.about.profilePrintWidth}
            height={REVIEWED_SHELF_LAYOUT.about.profilePrintWidth * (4 / 3)}
          />
        </LoosePhoto>

        <Grabbable
          unitIndex={index}
          hoverKey="grab:plant:about-large"
          base={[
            ABOUT_BOOT_LANDMARKS["large-plant"].x,
            0,
            ABOUT_TOP_LANDMARK_Z["large-plant"],
          ]}
          shadeColor={palette.shadow}
          shadeWidth={0.34}
          shape="box"
          colliderProfile="foliage-base"
          massKg={3.1}
        >
          <group name={aboutLandmarkNodeName("large-plant")}>
            <group name="room-sway">
              <RetrySuspense>
                <ModelProp
                  url="/models/potted-plant.glb"
                  plantWind={{
                    kind: "potted-plant",
                    unitIndex: index,
                    hoverKey: "grab:plant:about-large",
                  }}
                  dark={dark}
                  variant="authored"
                  rotation={[...ABOUT_MODEL_POSES["large-plant"].rotation]}
                  scale={ABOUT_BOOT_LANDMARKS["large-plant"].sceneScale}
                />
              </RetrySuspense>
            </group>
          </group>
        </Grabbable>
      </ShelfUnit>

      {ABOUT_GOLF_BALLS.map((ball) => (
        <GolfBallProp
          key={ball.id}
          unitIndex={index}
          palette={palette}
          dark={dark}
          id={ball.id}
          base={[...ball.base]}
          standsOn="floor"
          bayUnitIndex={GOLF_UNIT_INDEX}
          yaw={ball.yaw}
        />
      ))}

      <Grabbable
        unitIndex={index}
        hoverKey="grab:dumbbell:about"
        base={[...ABOUT_MODEL_POSES.dumbbell.base]}
        shadeColor={palette.shadow}
        shadeWidth={0.58}
        shape="box"
        massKg={10}
        standsOn="floor"
        to="weightlifting"
      >
        <RetrySuspense>
          <ModelProp
            url={ABOUT_MODEL_POSES.dumbbell.source}
            dark={dark}
            variant="authored"
            reflectsRoom
            rotation={[...ABOUT_MODEL_POSES.dumbbell.rotation]}
            scale={ABOUT_MODEL_POSES.dumbbell.scale}
          />
        </RetrySuspense>
      </Grabbable>

      {/* The couch and its shadow leave the frame in screenshot mode: the
          header is the shelf, not the room around it. */}
      {!screenshot.enabled && (
        <>
          <group
            position={[ABOUT_COUCH.x, SHELF_GEOMETRY.groundY, ABOUT_COUCH.z]}
            rotation={[0, ABOUT_COUCH.yaw, 0]}
          >
            <SitChair unitIndex={index}>
              <RetrySuspense>
                <ModelProp
                  url="/models/couch.glb"
                  dark={dark}
                  variant="tinted"
                  tints={{
                    Couch_Blue: dark ? "#394b61" : "#667d96",
                    Black: dark ? "#253447" : "#344a61",
                  }}
                  roughness={0.84}
                  scale={ABOUT_COUCH.scale}
                />
              </RetrySuspense>
            </SitChair>
          </group>
          <FootPool
            color={palette.shadow}
            size={[2.1, 1.6]}
            position={[ABOUT_COUCH.x, SHELF_GEOMETRY.groundY, ABOUT_COUCH.z]}
          />
        </>
      )}
    </group>
  );
}
