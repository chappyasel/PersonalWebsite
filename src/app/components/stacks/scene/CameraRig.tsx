"use client";

// Drives the camera from the drei scroll offset, publishes per-frame progress
// to the transient ref, flips activeUnit only on unit-boundary crosses, and
// registers the scroll element with the store for the DOM bridges.
import { isNativeShell } from "../boot/nativeShell";
import {
  NO_SIDE_INSETS,
  readSideInsets,
  sideInsetShift,
  watchSideInsets,
} from "../boot/sideInsets";
import { worldBoot } from "../boot/worldBootSession";
import {
  GOLF_STOP_POSITION,
  UNIT_COUNT,
  golfFocusedForScenePosition,
  initialScenePositionFromLocation,
} from "../data";
import {
  handoffCamera,
  illustrationOwnsCamera,
} from "../illustration/handoffCamera";
import { dimensionTravel } from "../input/dimensionTravel";
import { isEditableShortcutTarget } from "../input/editableShortcutTarget";
import { browserStorage } from "../mobile/liveness";
import { presentationProfileForViewport } from "../mobile/presentation";
import {
  applyRoomEdgeCameraRotation,
  roomEdgeMotion,
} from "../mobile/roomEdgeMotion";
import {
  INERT_HOVER,
  panelCoverageRef,
  progressRef,
  railRightPxRef,
  touchWorldRef,
  useStacks,
} from "../store";
import { useScroll } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import * as THREE from "three";

import { desktopMotionPreference } from "~/lib/desktopMotionPreference";
import { deviceTilt, installDeviceTilt } from "~/lib/ios/deviceTilt";
import { overlayBackgroundMotion } from "~/lib/overlays/backgroundMotion";

import {
  cameraDepthDiagnosticsController,
  cameraDepthEffectEnabled,
} from "./cameraDepthDiagnostics";
import {
  SELECTION_CAMERA_PITCH_DEGREES,
  cameraTravelState,
  cameraTravelTransition,
  clampCameraZoom,
  interactionFocusXOffset,
  interactionFocusYOffset,
  interactionZoomTarget,
  isGolfControlInteraction,
  selectionCameraPitchController,
} from "./cameraZoom";
import {
  freeRoamDiagnosticsController,
  readFreeRoamPose,
  writeFreeRoamPose,
} from "./freeRoamDiagnostics";
import {
  FREE_ROAM_LOOK_BUTTON,
  FREE_ROAM_MOVEMENT_CODES,
  dampFreeRoamLook,
  freeRoamLookAfterPointer,
  freeRoamStepSeconds,
  freeRoamTranslation,
  shouldWriteFreeRoamPose,
} from "./freeRoamMotion";
import { globeCursor } from "./globeCloseUpState";
import { GOLF_CUP_WORLD_CENTER } from "./golf/golfCourse";
import { golfSuspense, golfSuspenseFovScale } from "./golf/golfSuspense";
import {
  advanceGolfMode,
  createGolfModeState,
  golfMode,
  golfModeWeight,
} from "./golfMode";
import { golfModeConsoleController } from "./golfModeConsole";
import {
  golfGreenCoverage,
  golfModeCoverage,
  golfStopViewPose,
  golfVisibilityRelevantForScenePosition,
} from "./golfVisibility";
import { golfYawRig } from "./golfYawPivot";
import { homeTapMotion, homeTapPullback } from "./homeTapMotion";
import {
  cursorForInteraction,
  getSceneInteraction,
} from "./interactionRegistry";
import { MEADOW_SHELF_CEILING_Y } from "./meadowField";
import {
  advancePointerArrival,
  pointerArrivalWeight,
  pointerFromRest,
} from "./pointerArrival";
import { pointerCameraModeController } from "./pointerCameraMode";
import {
  DEVICE_TILT_PITCH_DEGREES,
  DEVICE_TILT_YAW_DEGREES,
  POINTER_CAMERA_ORBIT_DOWN_DEGREES,
  POINTER_CAMERA_ORBIT_UP_DEGREES,
  aimForHeadTurn,
  bottomEdgePivot,
  eyeXZForYawAroundTarget,
  eyeYForTiltAroundTarget,
  pointerCameraTiltController,
  pointerCameraTiltDegrees,
  pointerCameraYawDegrees,
  turnViewAboutPivot,
} from "./pointerCameraTilt";
import { nearPropApproach } from "./propApproachState";
import {
  type SceneArtifactCameraLockState,
  sceneArtifactCameraLockFrame,
} from "./sceneArtifactCameraLock";
import { createCameraDelta } from "./sceneClock";
import { sceneLayoutEditorController } from "./sceneLayoutEditor";
import {
  screenshotModeController,
  screenshotTiltRadians,
} from "./screenshotMode";
import { SEAT_POSE, isSeated, leaveSeat, setSeatAmount } from "./seated";
import { advanceGolfFocusPull, golfFocusPullWeight } from "./shelfDepthOfField";
import { skyPointerTurn } from "./skyDepthLayers";
import {
  CAMERA_LOOK_X_MAX_LAG,
  RAIL_RIGHT_PX_FALLBACK,
  STACKS_DESKTOP_MIN_WIDTH,
  cameraCompositionForViewport,
  cameraDepthOffsetsForViewport,
  cameraForAspect,
  cameraXForScrollOffset,
  captureCameraYFromSearch,
  captureFovFromSearch,
  captureHeadOnFromSearch,
  captureLookYFromSearch,
  golfDollyForViewport,
  golfLookYOffsetForViewport,
  ogCaptureFromSearch,
  parallaxLookOffset,
  pointerOrbitEnabledForAspect,
  scrollOffsetForUnit,
  unitProgressForScrollOffset,
} from "./worldLayout";
import {
  roomDocumentEvents,
  roomWindowEvents,
} from "~/app/components/stacks/room/roomEvents";

/** Field of view while seated. Travel runs a narrow 33 so one shelf unit
 * fills the frame; a horizon needs more room than a bookcase does. */
const SEAT_FOV = 42;
/** Rate constant for the 0→1 seat blend, per SECOND rather than per frame.
 *
 * Per-frame easing is what the rest of this rig uses and it is wrong here.
 * The trip is 5.4 world units, about 5.6 m of room, and a per-frame constant
 * makes its duration a function of the display: measured on a 120 Hz panel the
 * old 0.055 landed the whole walk in roughly 250 ms, so the thing tuned to
 * read as walking read as a teleport on exactly the hardware most likely to
 * see it. 1.75/s reaches 99% in about 2.6 s on any display: slow enough to
 * read as one calm move, short enough not to become a cutscene.
 *
 * A brisk walk would take four seconds. This is faster than a person, and
 * deliberately: it is a transition, not a cutscene. */
const SEAT_RATE = 1.75;
/** Three deliberately overlapping beats: approach, turn, then descend.
 *
 * The old path had already completed 84% of its approach at seatAmount .57,
 * while it was still staring directly at the cushion. It cleared the AABB,
 * but the chair filled most of the frame and visually read as a collision.
 * Holding the approach until .84 (with the squared easing below), beginning
 * the vista turn at .42, and delaying the drop until .72 keeps that closest
 * pass high, distant, and looking over the upholstery. */
const WALK_END = 0.84;
const TURN_START = 0.42;
const TURN_END = 0.72;
const SIT_START = 0.72;
/** How far short of the seat you stand before dropping into it, in z. */
const STAND_BACK = 0.82;
/** Rise during the approach. The new couch is both deeper and taller; keeping
 * the travel camera at shelf height made the last diagonal skim its back. */
const APPROACH_LIFT = 0.65;
/** Walking cadence, rad/s. 11 is ~105 steps per minute, an unhurried indoor
 * walk. The bob rides a gait envelope that is zero at both ends, so the
 * camera never bobs while standing still or while seated. */
const GAIT_RATE = 11;

/** Convert a per-frame interpolation amount authored at 60 Hz into the
 * equivalent exponential rate. At 60 Hz these are pixel-identical to the old
 * alphas; at 30/120/144 Hz they now cover the same distance per second. */
const lambdaAt60Hz = (alpha: number) => -Math.log(1 - alpha) * 60;
const LEAN_LAMBDA = lambdaAt60Hz(0.08);
const BASE_Y_LAMBDA = lambdaAt60Hz(0.05);
const LOOK_X_LAMBDA = lambdaAt60Hz(0.045);
const LOOK_Y_LAMBDA = lambdaAt60Hz(0.05);
const FRAMING_LAMBDA = lambdaAt60Hz(0.12);
const SEAT_POINTER_LAMBDA = 5.5;
/** The damping step the rig takes while the boot screen still covers it.
 *
 * Nobody can see the room settle behind the vignette, so it does not: at
 * eight seconds against the slowest rate here (2.76/s) every damp lands on
 * its target within the frame. The alternative was measured: on a warm boot
 * the reveal came about 1.5 s after the canvas took its size, with the look
 * target still 1.5° behind the About-stop truck and drifting for another
 * second in full view, right after the boot stage had lined the bookcase up
 * exactly. The first visible frame is now the rest pose. */
const HIDDEN_SETTLE_SECONDS = 8;

const smoothstep = (x: number) => {
  const t = x < 0 ? 0 : x > 1 ? 1 : x;
  return t * t * (3 - 2 * t);
};
/** How far the travel offset may drift before the seat is dropped. Anything
 * that moves the room — wheel, rail, deep link, travelTo — wins over sitting;
 * this is the one place that has to notice, so SitChair does not have to
 * subscribe to five different input paths. */
const SEAT_TRAVEL_TOLERANCE = 0.0015;

const UP = new THREE.Vector3(0, 1, 0);

/** Allocation-free travel telemetry for the opt-in performance trace. Kept
 * outside React so observing the camera never creates another render path. */
export const cameraTravelDiagnostics = {
  targetX: 0,
  lookX: 0,
  lookLagX: 0,
};

/** Live rail measurement for desktop composition, omitted when capture
 * mode hides the chrome and the shelf should be centered in the viewport. */
function currentRailRightPx(): number | undefined {
  if (typeof window === "undefined") return undefined;
  if (captureHeadOnFromSearch(window.location.search)) return undefined;
  if (screenshotModeController.getSnapshot().enabled) return undefined;
  if (window.innerWidth < STACKS_DESKTOP_MIN_WIDTH) return undefined;
  return railRightPxRef.current || RAIL_RIGHT_PX_FALLBACK;
}

export default function CameraRig() {
  const scroll = useScroll();
  const look = useRef(new THREE.Vector3(0, -0.05, -0.2));
  const prevActive = useRef(0);
  const prevGolfFocused = useRef(false);
  // 0→1 while the mobile panel is open: dolly toward the unit, kill the bob.
  const lean = useRef(0);
  const ambientMotion = useRef(1);
  // Damped copy of the sheet's screen coverage, driving the frustum offset.
  const framing = useRef(0);
  // The same offset sideways, clear of a tab bar on one side (sideInsets.ts).
  const sideInsets = useRef(NO_SIDE_INSETS);
  const sideFraming = useRef(0);
  // Eased after the first measurement, so the camera's distance follows a card
  // closing beside the room instead of jumping.
  const easedInsets = useRef({ left: 0, right: 0 });
  useEffect(() => {
    const measure = () => {
      sideInsets.current = readSideInsets();
    };
    measure();
    easedInsets.current.left = sideInsets.current.left;
    easedInsets.current.right = sideInsets.current.right;
    return watchSideInsets(measure);
  }, []);
  const focusAmount = useRef(0);
  const focusX = useRef(0);
  const focusY = useRef(0);
  const interactionZoom = useRef(0);
  const visitorZoom = useRef(0);
  const pointerTilt = useRef(0);
  const pointerYaw = useRef(0);
  // The pointer's 0→1 say over the camera after the boot hands off
  // (pointerArrival.ts). It scales the pointer input below, so every reader
  // of pointerX/pointerY eases in together.
  const pointerArrival = useRef(0);
  // Golf's yaw pivot (golfYawPivot.ts), eased on the depth of field's clock
  // so the aim and the focus rack onto the cup together.
  const golfPivot = useRef(0);
  const golfRun = useRef(0);
  // Golf mode itself (golfMode.ts): decided in the frame loop from how much
  // of the green the pre-golf pose can see (golfVisibility.ts), published
  // to the store when its switch flips. The target is what the pivot above
  // and the lenses ease toward; it is read one frame behind the pose.
  const golfModeState = useRef(createGolfModeState());
  const golfModeTarget = useRef(0);
  const golfStopReference = useRef({
    width: 0,
    height: 0,
    rail: undefined as number | undefined,
    side: NO_SIDE_INSETS,
    occluders: true,
    pose: golfStopViewPose(1440, 900),
    coverage: 1,
  });
  const golfPose = useRef({
    eye: [0, 0, 0] as [number, number, number],
    look: [0, 0, 0] as [number, number, number],
    fovDegrees: 33,
    aspect: 1,
  });
  const golfInGolfBase = useRef({
    eye: [0, 0, 0] as [number, number, number],
    look: [0, 0, 0] as [number, number, number],
    fovDegrees: 33,
    aspect: 1,
  });
  const prevGolfStop = useRef(false);
  const pointerSwingFull = useRef(0);
  const pointerSwing = useRef(0);
  const headPitch = useRef(0);
  const headYaw = useRef(0);
  const focusBounds = useRef(new THREE.Box3());
  const focusCenter = useRef(new THREE.Vector3());
  const previousScenePosition = useRef(0);
  const cameraDelta = useRef(createCameraDelta());
  const wasBlockingTravel = useRef(false);
  const settledFor = useRef(0);
  // Travel height, integrated separately from camera.position.y. The seat
  // blend writes camera.position.y outright, and damping toward a target from
  // an already-blended value feeds back on itself.
  const baseY = useRef(0);
  // Raw 0→1 seat approach, its eased twin, and the offset the seat was taken
  // at (travel away from it stands you up).
  const seat = useRef(0);
  const wasSeated = useRef(false);
  const seatOffset = useRef(0);
  const seatAim = useRef(new THREE.Vector3());
  const seatEye = useRef(new THREE.Vector3());
  const seatPointer = useRef(new THREE.Vector2());
  const initialAboutPending = useRef(true);
  const initialAboutFrames = useRef(0);
  const travelEye = useRef(new THREE.Vector3());
  const travelLook = useRef(new THREE.Vector3());
  const previousCameraDepthEnabled = useRef<boolean | null>(null);
  // Walk-to-the-chair scratch: Bezier control point, the position along it,
  // and the point on the chair you keep your eyes on while approaching.
  const ctrl = useRef(new THREE.Vector3());
  const walkPos = useRef(new THREE.Vector3());
  const chairLook = useRef(new THREE.Vector3());
  const orient = useRef(new THREE.Matrix4());
  const qTravel = useRef(new THREE.Quaternion());
  const qWalk = useRef(new THREE.Quaternion());
  const qApproach = useRef(new THREE.Quaternion());
  const qSeat = useRef(new THREE.Quaternion());
  const qMix = useRef(new THREE.Quaternion());
  const freeRoamEuler = useRef(new THREE.Euler(0, 0, 0, "YXZ"));
  const freeRoamTargetEuler = useRef(new THREE.Euler(0, 0, 0, "YXZ"));
  const freeRoamKeys = useRef(new Set<string>());
  const freeRoamMove = useRef(new THREE.Vector3());
  const wasFreeRoaming = useRef(false);
  const freeRoamLastPoseWrite = useRef(0);
  const artifactCameraLock = useRef<SceneArtifactCameraLockState>("released");
  const size = useThree((s) => s.size);
  const camera = useThree((s) => s.camera);
  const freeRoam = useSyncExternalStore(
    freeRoamDiagnosticsController.subscribe,
    freeRoamDiagnosticsController.getSnapshot,
    freeRoamDiagnosticsController.getSnapshot,
  );
  const freeRoamEnabled = freeRoam.enabled;
  const freeRoamStorage = useMemo(
    () =>
      process.env.NODE_ENV === "development"
        ? browserStorage("localStorage")
        : null,
    [],
  );
  const pose = useMemo(
    () => cameraForAspect(size.width / size.height),
    [size.width, size.height],
  );
  const captureFov = useMemo(
    () =>
      typeof window === "undefined"
        ? null
        : captureFovFromSearch(window.location.search),
    [],
  );
  const captureLookY = useMemo(
    () =>
      typeof window === "undefined"
        ? null
        : captureLookYFromSearch(window.location.search),
    [],
  );
  const captureCameraY = useMemo(
    () =>
      typeof window === "undefined"
        ? null
        : captureCameraYFromSearch(window.location.search),
    [],
  );
  const ogCapture = useMemo(
    () =>
      typeof window === "undefined"
        ? false
        : ogCaptureFromSearch(window.location.search),
    [],
  );
  const reducedMotionQuery = useMemo(
    () =>
      typeof window === "undefined"
        ? null
        : window.matchMedia("(prefers-reduced-motion: reduce)"),
    [],
  );
  const finePointer = useMemo(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(hover: hover) and (pointer: fine)").matches,
    [],
  );
  // In the iOS app a phone's tilt turns the view (src/lib/ios/deviceTilt.ts):
  // the room moves like a window held in the hand. A finger still taps and
  // swipes; it no longer steers the parallax from wherever it last lifted.
  const tiltDriven = useMemo(
    () =>
      typeof window !== "undefined" &&
      !finePointer &&
      isNativeShell(window.navigator.userAgent),
    [finePointer],
  );
  useEffect(() => {
    if (tiltDriven) installDeviceTilt();
  }, [tiltDriven]);
  const tiltPointer = useRef(new THREE.Vector2());
  const deviceYaw = useRef(0);
  const devicePitch = useRef(0);

  // Apply distance/fov when the pose changes (mount, resize, orientation).
  useEffect(() => {
    if (useStacks.getState().modelArtifactHandoff) return;
    const initialY = captureCameraY ?? camera.position.y;
    baseY.current = initialY;
    camera.position.y = initialY;
    camera.position.z = pose.z;
    if ("fov" in camera) {
      (camera as THREE.PerspectiveCamera).fov = pose.fov;
      (camera as THREE.PerspectiveCamera).updateProjectionMatrix();
    }
  }, [camera, captureCameraY, pose]);

  useEffect(() => {
    const el = scroll.el;
    el.classList.add("stacks-scroll");
    const state = useStacks.getState();
    state.setScrollEl(el);
    // Instant jump: snap drei's damped offset (its internal target ref and the
    // eased value) plus our look target so deep-links land without a flythrough.
    const scrollTarget = (scroll as unknown as { scroll: { current: number } })
      .scroll;
    const clampedOffset = (unit: number) =>
      Math.min(1, Math.max(0, scrollOffsetForUnit(unit)));
    // Start on About's true stop, leaving a real native-scroll lead-in to its
    // left for the complete chair. ScrollControls can mount before its pages
    // have layout, when max === 0; writing scrollLeft then is silently lost
    // and its next frame pulls the camera back to the far-left lead-in. Retry
    // from the camera frame after layout, and let any deep link cancel the
    // pending About sync rather than overwriting explicit navigation.
    // Infer first-load intent from the URL rather than Drei's mutable native
    // sentinel. It deliberately seeds `scrollLeft = 1`, and depending on
    // effect ordering its damped offset may already be a tiny non-zero value
    // when this child mounts. No hash is the canonical About URL; an explicit
    // unit hash belongs to ScrollBridges and must never be overwritten.
    const initialScenePosition = initialScenePositionFromLocation(
      window.location.pathname,
      window.location.hash,
    );
    initialAboutPending.current = initialScenePosition === 0;
    initialAboutFrames.current = 0;
    const markInitialSync = (value: string) => {
      if (process.env.NODE_ENV === "development") {
        el.dataset.stacksInitialSync = value;
      }
    };
    markInitialSync(
      `armed:${initialAboutPending.current}:${window.location.hash}`,
    );
    const cancelInitialSync = (reason = "complete") => {
      markInitialSync(`done:${reason}`);
      initialAboutPending.current = false;
    };
    const cancelFromPointer = (event: Event) =>
      cancelInitialSync(`input:${event.type}`);
    const recordPointerType = (event: PointerEvent) => {
      if (
        event.pointerType === "touch" ||
        event.pointerType === "mouse" ||
        event.pointerType === "pen"
      ) {
        touchWorldRef.interactionPointerType = event.pointerType;
      }
    };
    const cancelFromKeyboard = (event: KeyboardEvent) => {
      if (
        event.key === "ArrowLeft" ||
        event.key === "ArrowRight" ||
        event.key === "ArrowUp" ||
        event.key === "ArrowDown" ||
        event.key === "PageUp" ||
        event.key === "PageDown" ||
        event.key === "Home" ||
        event.key === "End"
      ) {
        cancelInitialSync(`input:key:${event.key}`);
      }
    };
    el.addEventListener("pointerdown", cancelFromPointer, { passive: true });
    el.addEventListener("wheel", cancelFromPointer, { passive: true });
    el.addEventListener("touchstart", cancelFromPointer, { passive: true });
    roomWindowEvents.addEventListener("keydown", cancelFromKeyboard);
    roomWindowEvents.addEventListener("pointerdown", recordPointerType, {
      capture: true,
      passive: true,
    });
    roomWindowEvents.addEventListener("pointermove", recordPointerType, {
      capture: true,
      passive: true,
    });
    state.setJumpTo((unit: number) => {
      cancelInitialSync(`jump:${unit}`);
      const max = el.scrollWidth - el.clientWidth;
      const offset = clampedOffset(unit);
      el.scrollLeft = offset * max;
      scrollTarget.current = offset;
      scroll.offset = offset;
      progressRef.current = unitProgressForScrollOffset(offset);
      const targetX = cameraXForScrollOffset(offset);
      look.current.set(targetX, -0.08, -0.2);
      const active = Math.min(UNIT_COUNT - 1, Math.max(0, Math.round(unit)));
      // A jump lands inside or outside the golf stop's window; seed golf
      // mode from that so a deep link shows the tee at once, and let the
      // green's coverage take over from the next frame.
      const golfStop = golfFocusedForScenePosition(unit);
      prevActive.current = active;
      prevGolfStop.current = golfStop;
      prevGolfFocused.current = golfStop;
      golfModeState.current = createGolfModeState(golfStop);
      golfModeTarget.current = golfStop ? 1 : 0;
      golfPivot.current = golfStop ? 1 : 0;
      const current = useStacks.getState();
      current.setActiveUnit(active);
      current.setGolfStop(golfStop);
      current.setGolfFocused(golfStop);
      current.setSettledUnit(null);
    });
    // Damped travel: write the damp target directly (plus scrollLeft so the
    // native element agrees) — never depends on the scroll event.
    state.setTravelTo((unit: number) => {
      cancelInitialSync(`travel:${unit}`);
      const current = useStacks.getState();
      current.setSettledUnit(null);
      const max = el.scrollWidth - el.clientWidth;
      const offset = clampedOffset(unit);
      el.scrollLeft = offset * max;
      scrollTarget.current = offset;
    });
    return () => {
      cancelInitialSync("cleanup");
      el.removeEventListener("pointerdown", cancelFromPointer);
      el.removeEventListener("wheel", cancelFromPointer);
      el.removeEventListener("touchstart", cancelFromPointer);
      roomWindowEvents.removeEventListener("keydown", cancelFromKeyboard);
      roomWindowEvents.removeEventListener("pointerdown", recordPointerType, {
        capture: true,
      });
      roomWindowEvents.removeEventListener("pointermove", recordPointerType, {
        capture: true,
      });
      const cleanup = useStacks.getState();
      cleanup.setScrollEl(null);
      cleanup.setJumpTo(null);
      cleanup.setTravelTo(null);
      cleanup.setGolfFocused(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scroll.el]);

  useEffect(() => {
    if (!freeRoamEnabled) {
      freeRoamKeys.current.clear();
      return;
    }

    // The mouse is never captured. Looking is a right-button drag, so the
    // left button still reaches the scene for the layout editor: a click
    // selects a prop, and the gizmo is dragged with the pointer visible.
    const scrollElement = scroll.el;
    let lookPointerId: number | null = null;
    const persistPose = () => {
      if (!wasFreeRoaming.current) return;
      writeFreeRoamPose(freeRoamStorage, {
        position: [camera.position.x, camera.position.y, camera.position.z],
        rotation: [
          freeRoamEuler.current.x,
          freeRoamEuler.current.y,
          freeRoamEuler.current.z,
        ],
      });
    };
    const clearInput = () => {
      freeRoamKeys.current.clear();
      lookPointerId = null;
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== FREE_ROAM_LOOK_BUTTON) return;
      lookPointerId = event.pointerId;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerId !== lookPointerId) return;
      const look = freeRoamLookAfterPointer(
        {
          pitch: freeRoamTargetEuler.current.x,
          yaw: freeRoamTargetEuler.current.y,
        },
        event.movementX,
        event.movementY,
      );
      freeRoamTargetEuler.current.x = look.pitch;
      freeRoamTargetEuler.current.y = look.yaw;
    };
    const onPointerUp = (event: PointerEvent) => {
      if (event.pointerId === lookPointerId) lookPointerId = null;
    };
    const onContextMenu = (event: MouseEvent) => event.preventDefault();
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        !FREE_ROAM_MOVEMENT_CODES.has(event.code) ||
        isEditableShortcutTarget(event.target)
      )
        return;
      event.preventDefault();
      freeRoamKeys.current.add(event.code);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (!FREE_ROAM_MOVEMENT_CODES.has(event.code)) return;
      freeRoamKeys.current.delete(event.code);
    };
    // The wheel would otherwise scroll the authored traverse underneath a
    // camera that is no longer following it.
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };

    scrollElement.addEventListener("pointerdown", onPointerDown, true);
    scrollElement.addEventListener("contextmenu", onContextMenu);
    scrollElement.addEventListener("wheel", onWheel, {
      capture: true,
      passive: false,
    });
    roomDocumentEvents.addEventListener("pointermove", onPointerMove);
    roomDocumentEvents.addEventListener("pointerup", onPointerUp);
    roomDocumentEvents.addEventListener("pointercancel", onPointerUp);
    roomWindowEvents.addEventListener("keydown", onKeyDown);
    roomWindowEvents.addEventListener("keyup", onKeyUp);
    roomWindowEvents.addEventListener("blur", clearInput);
    roomWindowEvents.addEventListener("pagehide", persistPose);

    return () => {
      scrollElement.removeEventListener("pointerdown", onPointerDown, true);
      scrollElement.removeEventListener("contextmenu", onContextMenu);
      scrollElement.removeEventListener("wheel", onWheel, true);
      roomDocumentEvents.removeEventListener("pointermove", onPointerMove);
      roomDocumentEvents.removeEventListener("pointerup", onPointerUp);
      roomDocumentEvents.removeEventListener("pointercancel", onPointerUp);
      roomWindowEvents.removeEventListener("keydown", onKeyDown);
      roomWindowEvents.removeEventListener("keyup", onKeyUp);
      roomWindowEvents.removeEventListener("blur", clearInput);
      roomWindowEvents.removeEventListener("pagehide", persistPose);
      persistPose();
      clearInput();
    };
  }, [camera, freeRoamEnabled, freeRoamStorage, scroll.el]);

  useFrame(({ camera, pointer, clock }, delta) => {
    const handoff = useStacks.getState().modelArtifactHandoff;
    const foreground =
      roomEdgeMotion.getSnapshot().active ||
      (handoff && handoff.phase !== "inspecting");
    const roomDelta = cameraDelta.current(clock, delta, scroll.offset);
    if (!foreground) delta = roomDelta;
    if (
      !foreground &&
      delta === 0 &&
      overlayBackgroundMotion.getSnapshot().paused
    )
      return;
    // A rotating globe can move a dot under a stationary pointer without
    // changing the store's hovered prop. Resolve its cursor every frame.
    const interaction = useStacks.getState();
    const cursor =
      globeCursor(interaction.hovered) ??
      cursorForInteraction(interaction.hovered, interaction.dragging);
    const nextCursor =
      cursor ||
      (interaction.hovered &&
      !interaction.hovered.startsWith(INERT_HOVER) &&
      (interaction.hovered.startsWith("egg:") ||
        interaction.hovered.startsWith("sky:"))
        ? "pointer"
        : "");
    if (scroll.el.style.cursor !== nextCursor)
      scroll.el.style.cursor = nextCursor;

    const lockFrame = sceneArtifactCameraLockFrame(
      artifactCameraLock.current,
      useStacks.getState().modelArtifactHandoff?.phase ?? null,
    );
    artifactCameraLock.current = lockFrame.nextState;
    if (lockFrame.locked) return;
    // The room camera keeps breathing through the visible part of the
    // headset flight; the wearing pose is re-derived from the camera every
    // frame, so the clone rides along. It only freezes once the static
    // curtain is opaque, and the return starts under an opaque hold.
    if (useStacks.getState().visionRideRoomHidden) return;

    if (freeRoamEnabled) {
      if (!wasFreeRoaming.current) {
        const storedPose = freeRoam.startFromCurrentPose
          ? null
          : readFreeRoamPose(freeRoamStorage);
        if (storedPose) {
          camera.position.fromArray(storedPose.position);
          freeRoamEuler.current.set(...storedPose.rotation, "YXZ");
          camera.rotation.copy(freeRoamEuler.current);
        } else {
          freeRoamEuler.current.setFromQuaternion(camera.quaternion, "YXZ");
        }
        freeRoamTargetEuler.current.copy(freeRoamEuler.current);
        (camera as THREE.PerspectiveCamera).clearViewOffset();
        wasFreeRoaming.current = true;
        freeRoamLastPoseWrite.current = clock.elapsedTime;
      }

      const dt = freeRoamStepSeconds(delta);
      const look = dampFreeRoamLook(
        {
          pitch: freeRoamEuler.current.x,
          yaw: freeRoamEuler.current.y,
        },
        {
          pitch: freeRoamTargetEuler.current.x,
          yaw: freeRoamTargetEuler.current.y,
        },
        dt,
      );
      freeRoamEuler.current.x = look.pitch;
      freeRoamEuler.current.y = look.yaw;
      camera.rotation.set(look.pitch, look.yaw, 0, "YXZ");
      camera.position.add(
        freeRoamTranslation(
          freeRoamKeys.current,
          look.yaw,
          dt,
          freeRoamMove.current,
        ),
      );
      if (
        shouldWriteFreeRoamPose(
          clock.elapsedTime,
          freeRoamLastPoseWrite.current,
        )
      ) {
        freeRoamLastPoseWrite.current = clock.elapsedTime;
        writeFreeRoamPose(freeRoamStorage, {
          position: [camera.position.x, camera.position.y, camera.position.z],
          rotation: [
            freeRoamEuler.current.x,
            freeRoamEuler.current.y,
            freeRoamEuler.current.z,
          ],
        });
      }
      return;
    }
    wasFreeRoaming.current = false;

    const bootView = worldBoot.getView();
    // The drawing fades over the last painted camera, even during a fling.
    if (bootView.status === "flattening") return;
    // DOM navigation owns the current stop while the renderer is hidden.
    // Adopt it before computing the ordinary camera, including explicit
    // retries that skip illustration matching. Waiting until `live` makes
    // the transition travel to About and then jump back to the chosen shelf.
    if (worldBoot.getState().illustratedMode && !bootView.revealed) {
      const selected = useStacks.getState();
      const position =
        bootView.manual3D && dimensionTravel.position !== null
          ? dimensionTravel.position
          : selected.golfStop
            ? GOLF_STOP_POSITION
            : selected.activeUnit;
      const offset = Math.min(1, Math.max(0, scrollOffsetForUnit(position)));
      const el = scroll.el;
      const max = el.scrollWidth - el.clientWidth;
      if (el.isConnected && max > 0) {
        initialAboutPending.current = false;
        if (Math.abs(el.scrollLeft - offset * max) > 0.5)
          el.scrollLeft = offset * max;
        (scroll as unknown as { scroll: { current: number } }).scroll.current =
          offset;
        scroll.offset = offset;
      }
    }

    // Drei installs its horizontal listener over multiple effects and ignores
    // the first native scroll event. On a narrow/touch viewport its event
    // connection is not observable through the same object identity as on
    // desktop, so waiting on `events.connected === el` deadlocked the initial
    // camera at the left lead-in. Instead, once layout exposes a real range,
    // synchronize the native position, Drei's target, and its damped value
    // for twelve rendered frames. This spans listener installation and the
    // first-run guard without any browser-timer assumptions.
    if (initialAboutPending.current) {
      const urlScenePosition = initialScenePositionFromLocation(
        window.location.pathname,
        window.location.hash,
      );
      if (urlScenePosition > 0) {
        initialAboutPending.current = false;
      } else {
        const el = scroll.el;
        const max = el.scrollWidth - el.clientWidth;
        if (el.isConnected && max > 0) {
          const offset = Math.min(1, Math.max(0, scrollOffsetForUnit(0)));
          el.scrollLeft = offset * max;
          const target = (scroll as unknown as { scroll: { current: number } })
            .scroll;
          target.current = offset;
          scroll.offset = offset;
          progressRef.current = unitProgressForScrollOffset(offset);
          initialAboutFrames.current += 1;
          if (process.env.NODE_ENV === "development") {
            el.dataset.stacksInitialSync = `force:${initialAboutFrames.current}:${Math.round(el.scrollLeft)}:${offset.toFixed(5)}`;
          }
          if (initialAboutFrames.current >= 12) {
            initialAboutPending.current = false;
            if (process.env.NODE_ENV === "development") {
              el.dataset.stacksInitialSync = "done:render-frames";
            }
          }
        }
      }
    }
    // A backgrounded tab hands back one enormous delta on return. All camera
    // damping uses the same cap so resuming cannot snap any one subsystem.
    const frame = delta > 0.05 ? 0.05 : delta;
    // Behind the boot screen the damps take the hidden step instead, so the
    // room is already at rest when the vignette lifts (HIDDEN_SETTLE_SECONDS).
    const illustrationOwnsPose = illustrationOwnsCamera(bootView);
    const dt = bootView.revealed ? frame : HIDDEN_SETTLE_SECONDS;
    // Ease the visitor's preference into the existing pose. Navigation keeps
    // its scroll damping; decorative motion settles instead of snapping off.
    const motionTarget = desktopMotionPreference.getSnapshot() ? 0 : 1;
    if (ambientMotion.current !== motionTarget) {
      ambientMotion.current = THREE.MathUtils.damp(
        ambientMotion.current,
        motionTarget,
        6,
        dt,
      );
      if (Math.abs(ambientMotion.current - motionTarget) < 0.001)
        ambientMotion.current = motionTarget;
    }
    // A gizmo drag must not also steer the camera: while the layout editor
    // owns the pointer, the parallax reads a centred pointer instead.
    const layoutGesture =
      sceneLayoutEditorController.getSnapshot().gestureActive;
    // Screenshot mode reads a centred pointer too: a header framed by
    // wherever the mouse came to rest is not reproducible, and the point of
    // the mode is a shelf that sits in the middle.
    const screenshot = screenshotModeController.getSnapshot();
    // An OG capture reads the centred pointer too, as it always has.
    const neutralPointer = layoutGesture || screenshot.enabled || ogCapture;
    // How the pointer is allowed to move the camera this session: the
    // shipped orbit, the older parallax, a head-only turn, or a custom mix.
    const pointerMode = pointerCameraModeController.getSnapshot();
    const offset = scroll.offset;
    const progress = unitProgressForScrollOffset(offset);
    progressRef.current = progress;
    const targetX = cameraXForScrollOffset(offset);
    const scenePosition = progress * (UNIT_COUNT - 1);
    const insets = easedInsets.current;
    for (const edge of ["left", "right"] as const)
      insets[edge] = THREE.MathUtils.damp(
        insets[edge],
        sideInsets.current[edge],
        FRAMING_LAMBDA,
        dt,
      );
    const composition = cameraCompositionForViewport(
      size.width,
      size.height,
      scenePosition,
      currentRailRightPx(),
      insets,
    );
    // The boot screen hands off with the bookcase on the exact live shelf,
    // projected with no pointer in it. Rest the pointer at the parallax
    // centre, where it moves nothing, and start easing the real mouse in on
    // the first frame after the vignette lifts (pointerArrival.ts). Easing
    // the INPUT rather than any one output means the parallax, the truck, the
    // orbit, the head turn, the cup pivot and the seated sway all arrive
    // together.
    // In the app the pointer rests at the parallax centre, where it moves
    // nothing, and the phone's tilt turns the finished view instead (below,
    // about the grass at the bottom edge of the frame). It rides the same
    // arrival ramp.
    const tilt = tiltDriven ? deviceTilt.read() : null;
    const lookPointer = tilt
      ? tiltPointer.current.set(composition.parallaxCentre, 0)
      : pointer;
    pointerArrival.current = advancePointerArrival(pointerArrival.current, {
      revealed: bootView.revealed && !illustrationOwnsPose,
      pointerSeen: tilt
        ? deviceTilt.heard()
        : pointer.x !== 0 || pointer.y !== 0,
      frameSeconds: frame,
    });
    // The room reacts at half strength while a prop is up close.
    // Scale from the existing neutral so every pointer-driven camera motion
    // shares the reduction and its existing damping handles selection changes.
    const pointerWeight =
      pointerArrivalWeight(pointerArrival.current) *
      ambientMotion.current *
      (nearPropApproach() ? 0.5 : 1);
    const pointerX = illustrationOwnsPose
      ? composition.parallaxCentre
      : neutralPointer
        ? 0
        : pointerFromRest(
            lookPointer.x,
            composition.parallaxCentre,
            pointerWeight,
          );
    const pointerY =
      neutralPointer || illustrationOwnsPose
        ? 0
        : pointerFromRest(lookPointer.y, 0, pointerWeight);
    // The eye stands this far right of the scroll position at desktop stops
    // so the shelf clears the dock; the look target rides the same offset
    // below, so this is a truck, not a yaw.
    const eyeX = targetX + composition.lateralOffset;
    const lookY = captureLookY ?? composition.lookY;
    const cameraY = captureCameraY ?? composition.y;
    const t = clock.elapsedTime;
    const busy = useStacks.getState().panelState !== "closed";
    lean.current = THREE.MathUtils.damp(
      lean.current,
      busy ? 1 : 0,
      LEAN_LAMBDA,
      dt,
    );
    const calm = 1 - lean.current;
    const state = useStacks.getState();
    const golfStop = golfFocusedForScenePosition(scenePosition);
    golfPivot.current = advanceGolfFocusPull(
      golfPivot.current,
      golfModeTarget.current,
      dt,
    );
    const golfPivotWeight = golfFocusPullWeight(golfPivot.current);
    const travel = cameraTravelState({
      scenePosition,
      previousScenePosition: previousScenePosition.current,
      alternateStop: GOLF_STOP_POSITION,
      touchInteraction: touchWorldRef.interactionPointerType === "touch",
    });
    const { focusBlockedByTravel } = travel;
    const travelTransition = cameraTravelTransition(
      wasBlockingTravel.current,
      travel,
    );
    if (travelTransition.resetFocus) {
      touchWorldRef.zoomOffset = 0;
      if (state.focusedInteraction) state.setFocusedInteraction(null);
      if (state.hovered) state.setHovered(null);
    }
    wasBlockingTravel.current = travelTransition.blockingTravel;
    const focusSpec = getSceneInteraction(state.focusedInteraction);
    const golfControlFocused = isGolfControlInteraction(
      state.focusedInteraction,
    );
    const focusEnabled = Boolean(
      focusSpec &&
        !illustrationOwnsPose &&
        !golfControlFocused &&
        !state.dragging &&
        !focusBlockedByTravel &&
        !busy &&
        !isSeated(),
    );
    const portrait =
      presentationProfileForViewport(size.width, size.height) === "portrait";
    let desiredFocusX = 0;
    let desiredFocusY = 0;
    if (focusEnabled && focusSpec) {
      focusSpec.root.updateWorldMatrix(true, true);
      const authoredBounds = focusSpec.projectedLocalBounds;
      if (authoredBounds) {
        focusCenter.current
          .set(
            (authoredBounds.min[0] + authoredBounds.max[0]) * 0.5,
            (authoredBounds.min[1] + authoredBounds.max[1]) * 0.5,
            (authoredBounds.min[2] + authoredBounds.max[2]) * 0.5,
          )
          .applyMatrix4(focusSpec.root.matrixWorld);
      } else {
        focusBounds.current.setFromObject(focusSpec.root, true);
        if (!focusBounds.current.isEmpty())
          focusBounds.current.getCenter(focusCenter.current);
      }
      if (authoredBounds || !focusBounds.current.isEmpty()) {
        desiredFocusX = interactionFocusXOffset({
          centerX: focusCenter.current.x,
          eyeX,
          portrait,
        });
        desiredFocusY = interactionFocusYOffset({
          centerY: focusCenter.current.y,
          baselineLookY: lookY,
          portrait,
        });
      }
    }
    focusAmount.current = THREE.MathUtils.damp(
      focusAmount.current,
      focusEnabled ? 1 : 0,
      8,
      dt,
    );
    focusX.current = THREE.MathUtils.damp(focusX.current, desiredFocusX, 8, dt);
    focusY.current = THREE.MathUtils.damp(focusY.current, desiredFocusY, 8, dt);
    const pillZoom =
      size.width < STACKS_DESKTOP_MIN_WIDTH && state.sheetDismissed ? 0.16 : 0;
    // The punch-in rides golf mode's own clock with the focus rack and the
    // cup pivot (golfMode.ts), not the stop window: it eases in as the green
    // comes into view, wherever the scroll is and whatever brought it in.
    const golfDolly = golfDollyForViewport(size.width, true);
    const golfZoom = golfDolly * golfPivotWeight;
    visitorZoom.current = THREE.MathUtils.damp(
      visitorZoom.current,
      touchWorldRef.zoomOffset + pillZoom + golfZoom,
      8,
      dt,
    );
    const cameraTargetDistance = composition.z - composition.lookZ;
    interactionZoom.current = THREE.MathUtils.damp(
      interactionZoom.current,
      interactionZoomTarget({
        distance: cameraTargetDistance,
        focused: focusEnabled,
        // A prop up close already owns the framing (PropApproach flew it to
        // the camera); a press on it must not dolly in as well, or the view
        // lurches back out the moment a drag takes the press over.
        pressed:
          Boolean(state.pressedInteraction) &&
          !isGolfControlInteraction(state.pressedInteraction) &&
          !nearPropApproach(),
        hovered:
          Boolean(state.hovered) && !isGolfControlInteraction(state.hovered),
        dragging: Boolean(state.dragging),
        traveling: focusBlockedByTravel,
        blocked: busy || isSeated(),
        touchInteraction: touchWorldRef.interactionPointerType === "touch",
      }),
      7,
      dt,
    );

    // The seat. Moving the room always beats sitting in it, so the offset the
    // seat was taken at is the escape hatch for every travel path at once.
    if (isSeated() && !wasSeated.current) seatOffset.current = offset;
    if (
      isSeated() &&
      Math.abs(offset - seatOffset.current) > SEAT_TRAVEL_TOLERANCE
    ) {
      leaveSeat();
    }
    wasSeated.current = isSeated();
    seat.current +=
      ((isSeated() ? 1 : 0) - seat.current) * (1 - Math.exp(-SEAT_RATE * dt));
    if (seat.current < 0.0004) seat.current = 0;
    if (seat.current > 0.9996) seat.current = 1;
    const s = seat.current * seat.current * (3 - 2 * seat.current);
    setSeatAmount(s);

    // Travel pose, integrated whether or not it is the one being rendered —
    // standing up has to land on a live camera, not one frozen where it sat.
    const baselineEyeY =
      captureCameraY === null
        ? cameraY +
          (pointerY * 0.08 * pointerMode.truck +
            (illustrationOwnsPose
              ? 0
              : Math.sin(t * 0.4) * 0.03 * ambientMotion.current)) *
            calm
        : cameraY;
    const baselineLookY =
      lookY +
      golfLookYOffsetForViewport(size.width, true) * golfPivotWeight +
      focusY.current +
      pointerY * 0.12 * pointerMode.truck * calm;
    const cameraDepthEnabled = cameraDepthEffectEnabled(
      cameraDepthDiagnosticsController.getSnapshot().enabled,
      reducedMotionQuery?.matches ?? false,
      ogCapture,
    );
    const snapCameraDepth =
      previousCameraDepthEnabled.current !== null &&
      previousCameraDepthEnabled.current !== cameraDepthEnabled;
    previousCameraDepthEnabled.current = cameraDepthEnabled;
    baseY.current = snapCameraDepth
      ? baselineEyeY
      : THREE.MathUtils.damp(baseY.current, baselineEyeY, BASE_Y_LAMBDA, dt);
    const cameraZoom = clampCameraZoom(
      0.6 * lean.current + interactionZoom.current + visitorZoom.current,
      cameraTargetDistance,
    );
    // The screenshot dolly is added after the clamp on purpose: the clamp
    // is the visitor's zoom floor, and a banner needs to stand well past it.
    const baseZ =
      composition.z - cameraZoom + (screenshot.enabled ? screenshot.dolly : 0);
    // At the tee the pan hands over to the cup pivot below: the aim must not
    // wander off the green with the pointer while the rig is turning about it.
    // A portrait Touch Focus aims straight at the prop, and the tap that
    // made it left the pointer over the prop too, so its parallax would turn
    // the aim past the prop by the same swing again.
    const portraitFocusWeight = portrait ? focusAmount.current : 0;
    const pointerSwingTarget =
      parallaxLookOffset(pointerX, composition) *
      calm *
      (1 - golfPivotWeight) *
      (1 - portraitFocusWeight);
    const restingAimX = eyeX + focusX.current + pointerSwingTarget;
    // The pointer's share of the aim swing, damped like the aim itself, so
    // the sky's depth layers can read the head turn without the fling lag.
    pointerSwing.current = THREE.MathUtils.damp(
      pointerSwing.current,
      pointerSwingTarget,
      LOOK_X_LAMBDA,
      dt,
    );
    // The same swing with nothing faded out of it: what the pointer would
    // be doing to the aim if golf were off. Golf mode is measured on that.
    pointerSwingFull.current = THREE.MathUtils.damp(
      pointerSwingFull.current,
      parallaxLookOffset(pointerX, composition) * calm,
      LOOK_X_LAMBDA,
      dt,
    );
    look.current.x = THREE.MathUtils.damp(
      look.current.x,
      restingAimX,
      LOOK_X_LAMBDA,
      dt,
    );
    // The camera POSITION rides the (already-damped) scroll directly while
    // the look target damps again on top, so a fast fling used to open many
    // units of lag between them — the camera yawed ~50° down the row and
    // swept the frustum clean off the original meadow envelope ("I can see
    // behind the grass"). Keep the authored six-unit cap: the camera-side
    // grass apron is now verified against this full tilt, so coverage fixes
    // the corners without flattening the motion. Keep this travel momentum
    // in reduced-motion mode too; only decorative pointer motion settles.
    look.current.x = THREE.MathUtils.clamp(
      look.current.x,
      targetX - CAMERA_LOOK_X_MAX_LAG,
      targetX + CAMERA_LOOK_X_MAX_LAG,
    );
    look.current.y = snapCameraDepth
      ? baselineLookY
      : THREE.MathUtils.damp(look.current.y, baselineLookY, LOOK_Y_LAMBDA, dt);
    look.current.z = THREE.MathUtils.damp(
      look.current.z,
      composition.lookZ,
      LOOK_Y_LAMBDA,
      dt,
    );

    // Recentre into the EXTRA strip of screen the expanded mobile sheet takes.
    // Peek already equals the projected floor void (PlacardLayer derives it
    // from this exact camera pose), so counting all of peek as occlusion
    // pushed the shelf too high, while counting none planted it too low. The
    // DOM publisher discounts half the natural void: setViewOffset itself
    // shifts by half the published coverage, landing exactly midway between
    // those two measured compositions. Coverage beyond peek remains linear.
    // Aiming the
    // camera down was the old fix and it was wrong twice over: it is a
    // perspective change rather than a framing one, so the shelf keyed and
    // the horizon tilted, and it was a fixed amount while the sheet now has
    // three detents. A frustum offset is the exact answer — same projection,
    // image shifted up by exactly half the covered height.
    const coverage = panelCoverageRef.current;
    framing.current = THREE.MathUtils.damp(
      framing.current,
      coverage,
      FRAMING_LAMBDA,
      dt,
    );
    sideFraming.current = THREE.MathUtils.damp(
      sideFraming.current,
      size.width < STACKS_DESKTOP_MIN_WIDTH
        ? sideInsetShift(sideInsets.current)
        : 0,
      FRAMING_LAMBDA,
      dt,
    );
    const persp = camera as THREE.PerspectiveCamera;
    if (framing.current > 0.002 || Math.abs(sideFraming.current) > 0.25) {
      persp.setViewOffset(
        size.width,
        size.height,
        sideFraming.current,
        (size.height * framing.current) / 2,
        size.width,
        size.height,
      );
    } else if (persp.view?.enabled) {
      persp.clearViewOffset();
    }

    // Horizontal framing, focus, Golf, pointer, idle, panel, and carrying
    // corrections establish the baseline first. Camera depth can author both
    // the eye and the aim. The pointer and screenshot tilts then move the eye
    // around that finished aim, so the shelf stays centred while the viewpoint
    // changes the foreground-to-skyline perspective. The pointer yaw does the
    // same in the ground plane: the parallax above already turns the view
    // toward the pointer, and the orbit adds the step sideways that makes
    // near props slide against the far ones.
    const cameraDepth = cameraDepthOffsetsForViewport(
      size.width,
      size.height,
      scenePosition,
      cameraDepthEnabled,
    );
    let authoredEyeY = baseY.current;
    let authoredLookY = look.current.y;
    if (cameraDepth.eyeHeight !== 0 || cameraDepth.pitchRadians !== 0) {
      authoredEyeY += cameraDepth.eyeHeight * ambientMotion.current;
      const horizontalDistance = Math.hypot(
        look.current.x - eyeX,
        look.current.z - baseZ,
      );
      const baselinePitch = Math.atan2(
        look.current.y - baseY.current,
        horizontalDistance,
      );
      const authoredPitch =
        baselinePitch - cameraDepth.pitchRadians * ambientMotion.current;
      authoredLookY =
        authoredEyeY + Math.tan(authoredPitch) * horizontalDistance;
    }
    const pointerTiltEnabled =
      !screenshot.enabled &&
      !ogCapture &&
      finePointer &&
      pointerOrbitEnabledForAspect(size.width / Math.max(1, size.height)) &&
      !(reducedMotionQuery?.matches ?? false) &&
      pointerCameraTiltController.getSnapshot().enabled;
    const orbitPitchDown = pointerMode.orbitPitch;
    const orbitPitchUp =
      pointerMode.orbitPitch *
      (POINTER_CAMERA_ORBIT_UP_DEGREES / POINTER_CAMERA_ORBIT_DOWN_DEGREES);
    const orbitYaw = pointerMode.orbitYaw;
    const headPitchDegrees = pointerMode.headPitch;
    const headYawDegrees = pointerMode.headYaw;
    if (pointerTiltEnabled) {
      pointerTilt.current = THREE.MathUtils.damp(
        pointerTilt.current,
        pointerCameraTiltDegrees(pointerY, orbitPitchDown, orbitPitchUp) * calm,
        LOOK_Y_LAMBDA,
        dt,
      );
    } else if (pointerTilt.current !== 0) {
      pointerTilt.current = 0;
    }
    // A fast fling already yaws the view by up to the look-lag cap; the
    // pointer's own turn fades out in proportion so the two never stack. At
    // a 3:1 window the capped lag reaches exactly 90° off axis, which is
    // what the fling grass apron behind the eye was sized for, and the
    // meadow check poses this same product.
    const flingFraction = Math.min(
      1,
      Math.abs(look.current.x - restingAimX) / CAMERA_LOOK_X_MAX_LAG,
    );
    if (pointerTiltEnabled) {
      pointerYaw.current = THREE.MathUtils.damp(
        pointerYaw.current,
        pointerCameraYawDegrees(
          pointerX,
          composition.parallaxCentre,
          orbitYaw,
        ) *
          calm *
          (1 - flingFraction),
        LOOK_Y_LAMBDA,
        dt,
      );
    } else if (pointerYaw.current !== 0) {
      pointerYaw.current = 0;
    }
    // The head-only share of the same pointer: the aim swings about the eye
    // instead of the eye orbiting the aim. Zero in the shipped preset.
    if (pointerTiltEnabled) {
      headPitch.current = THREE.MathUtils.damp(
        headPitch.current,
        pointerCameraTiltDegrees(pointerY, headPitchDegrees) * calm,
        LOOK_Y_LAMBDA,
        dt,
      );
      headYaw.current = THREE.MathUtils.damp(
        headYaw.current,
        pointerCameraYawDegrees(
          pointerX,
          composition.parallaxCentre,
          headYawDegrees,
        ) *
          calm *
          (1 - flingFraction),
        LOOK_Y_LAMBDA,
        dt,
      );
    } else {
      headPitch.current = 0;
      headYaw.current = 0;
    }
    // The phone's tilt, eased like the pointer's turns and fading with the
    // fling the same way. It is applied to the finished pose below.
    const deviceTiltEnabled =
      tilt !== null &&
      !screenshot.enabled &&
      !ogCapture &&
      !neutralPointer &&
      !illustrationOwnsPose &&
      !(reducedMotionQuery?.matches ?? false) &&
      pointerCameraTiltController.getSnapshot().enabled;
    if (deviceTiltEnabled) {
      deviceYaw.current = THREE.MathUtils.damp(
        deviceYaw.current,
        tilt.x *
          pointerWeight *
          DEVICE_TILT_YAW_DEGREES *
          calm *
          (1 - flingFraction),
        LOOK_Y_LAMBDA,
        dt,
      );
      devicePitch.current = THREE.MathUtils.damp(
        devicePitch.current,
        pointerCameraTiltDegrees(
          tilt.y * pointerWeight,
          DEVICE_TILT_PITCH_DEGREES,
          0,
        ) * calm,
        LOOK_Y_LAMBDA,
        dt,
      );
    } else {
      deviceYaw.current = 0;
      devicePitch.current = 0;
    }
    // The head turn the pointer owns: its aim swing plus its orbit, in
    // radians, positive to the right. The sky dome's depth layers slide on it.
    skyPointerTurn.current =
      ((pointerYaw.current + headYaw.current + deviceYaw.current) * Math.PI) /
        180 +
      Math.atan2(pointerSwing.current, Math.abs(look.current.z - baseZ));
    const selectionPitch =
      !screenshot.enabled &&
      !ogCapture &&
      !(reducedMotionQuery?.matches ?? false) &&
      selectionCameraPitchController.getSnapshot().enabled
        ? focusAmount.current *
          SELECTION_CAMERA_PITCH_DEGREES *
          ambientMotion.current
        : 0;
    const tiltRadians = screenshot.enabled
      ? screenshotTiltRadians(screenshot.tilt)
      : ((pointerTilt.current + selectionPitch) * Math.PI) / 180;
    if (tiltRadians !== 0) {
      authoredEyeY = eyeYForTiltAroundTarget({
        eyeY: authoredEyeY,
        lookY: authoredLookY,
        horizontalDistance: Math.hypot(
          look.current.x - eyeX,
          look.current.z - baseZ,
        ),
        tiltRadians,
      });
    }
    let authoredEyeX = eyeX;
    let authoredEyeZ = baseZ;
    let authoredLookX = look.current.x;
    let authoredLookZ = look.current.z;
    const yawRadians = screenshot.enabled
      ? 0
      : (pointerYaw.current * Math.PI) / 180;
    if (yawRadians !== 0) {
      const orbited = eyeXZForYawAroundTarget({
        eyeX,
        eyeZ: baseZ,
        lookX: look.current.x,
        lookZ: look.current.z,
        yawRadians,
      });
      authoredEyeX = orbited.x;
      authoredEyeZ = orbited.z;
    }
    // Head-only turn, after the orbit above: the aim swings about the
    // finished eye, so the shelf slides with the world instead of holding
    // the frame's centre. The golf pivot below has the last word at the tee.
    const headPitchRadians = screenshot.enabled
      ? 0
      : (headPitch.current * Math.PI) / 180;
    const headYawRadians = screenshot.enabled
      ? 0
      : (headYaw.current * Math.PI) / 180;
    if (headPitchRadians !== 0 || headYawRadians !== 0) {
      const turned = aimForHeadTurn({
        eyeX: authoredEyeX,
        eyeY: authoredEyeY,
        eyeZ: authoredEyeZ,
        lookX: authoredLookX,
        lookY: authoredLookY,
        lookZ: authoredLookZ,
        pitchRadians: headPitchRadians,
        yawRadians: headYawRadians,
      });
      authoredLookX = turned.x;
      authoredLookY = turned.y;
      authoredLookZ = turned.z;
    }
    // The cup pivot at the tee (golfYawPivot.ts): the last word on the
    // horizontal aim before the push-in. Whatever the preset's orbit or head
    // turn did above, the green goes back where it was and the bay slides
    // left for a rightward pointer, the way the pan slides a shelf.
    // Its run is the pointer's own, not the orbit dial's, so it behaves the
    // same in every preset, including the ones with no orbit at all, and it
    // fades with the fling like the other pointer turns.
    golfRun.current = THREE.MathUtils.damp(
      golfRun.current,
      pointerTiltEnabled
        ? pointerCameraYawDegrees(pointerX, composition.parallaxCentre, 1) *
            calm *
            (1 - flingFraction)
        : 0,
      LOOK_Y_LAMBDA,
      dt,
    );
    // Golf mode (golfMode.ts) is decided here, from two poses the rig can
    // name without knowing the mode (golfVisibility.ts): the pose above with
    // the pointer's full pan restored, which is the view with golf off, and
    // the cup pivot at full weight for the same pointer, which is the view
    // golf would hold. The green must be in both. Measured on the blended
    // pose the camera actually holds, the mode would feed itself. Coverage
    // is relative to the same pose built at this viewport's golf stop. The
    // projection work only runs in the bay between the neighbouring Units;
    // a distant green cannot claim focus from elsewhere in the room.
    const golfTuning = golfModeConsoleController.getSnapshot();
    const reference = golfStopReference.current;
    const railRightPx = currentRailRightPx();
    let golfCoverage = golfStop ? 1 : 0;
    if (golfTuning.source === "visibility") {
      golfCoverage = 0;
      if (golfVisibilityRelevantForScenePosition(scenePosition)) {
        if (
          reference.width !== size.width ||
          reference.height !== size.height ||
          reference.rail !== railRightPx ||
          reference.side !== sideInsets.current ||
          reference.occluders !== golfTuning.occluders
        ) {
          reference.width = size.width;
          reference.height = size.height;
          reference.rail = railRightPx;
          reference.side = sideInsets.current;
          reference.occluders = golfTuning.occluders;
          reference.pose = golfStopViewPose(
            size.width,
            size.height,
            railRightPx,
            sideInsets.current,
          );
          reference.coverage = golfGreenCoverage(reference.pose, golfTuning);
        }
        // Both poses are measured at golf's own framing, the dollied one the
        // stop reference is built with; the dolly above follows the mode, so
        // whatever share of it is not in the camera yet is added back here.
        // Otherwise the punch-in would grow the near shelf over the green and
        // the mode would read its own dolly.
        const dollyNotYetIn = golfDolly * (1 - golfPivotWeight);
        const pose = golfPose.current;
        pose.eye[0] = authoredEyeX;
        pose.eye[1] = authoredEyeY;
        pose.eye[2] = authoredEyeZ - dollyNotYetIn;
        pose.look[0] =
          authoredLookX + (pointerSwingFull.current - pointerSwing.current);
        pose.look[1] = authoredLookY;
        pose.look[2] = authoredLookZ;
        pose.fovDegrees = composition.fov;
        pose.aspect = size.width / Math.max(1, size.height);
        // What the pivot below starts from, with the pan gone as it is at
        // full weight.
        const inGolf = golfInGolfBase.current;
        inGolf.eye[0] = eyeX;
        inGolf.eye[1] = authoredEyeY;
        inGolf.eye[2] = baseZ - dollyNotYetIn;
        inGolf.look[0] = look.current.x - pointerSwing.current;
        inGolf.look[1] = authoredLookY;
        inGolf.look[2] = look.current.z;
        inGolf.fovDegrees = pose.fovDegrees;
        inGolf.aspect = pose.aspect;
        golfCoverage = golfModeCoverage(
          {
            scenePosition,
            preGolf: pose,
            inGolfBase: inGolf,
            stop: reference.pose,
            stopCoverage: reference.coverage,
            run: golfRun.current,
          },
          golfTuning,
        );
      }
    }
    golfModeTarget.current = golfModeWeight(golfCoverage, golfTuning);
    golfMode.coverage = golfCoverage;
    golfMode.weight = golfModeTarget.current;
    golfMode.source = golfTuning.source;
    golfMode.engaged = advanceGolfMode(
      golfModeState.current,
      golfCoverage,
      frame,
      golfTuning,
    );
    if (golfPivotWeight > 0 && golfRun.current !== 0) {
      const rig = golfYawRig({
        eyeX,
        eyeZ: baseZ,
        lookX: look.current.x,
        lookZ: look.current.z,
        pivotX: GOLF_CUP_WORLD_CENTER.x,
        pivotZ: GOLF_CUP_WORLD_CENTER.z,
        run: golfRun.current,
      });
      authoredEyeX += (rig.eyeX - authoredEyeX) * golfPivotWeight;
      authoredEyeZ += (rig.eyeZ - authoredEyeZ) * golfPivotWeight;
      authoredLookX += (rig.lookX - authoredLookX) * golfPivotWeight;
      authoredLookZ += (rig.lookZ - authoredLookZ) * golfPivotWeight;
      // The sky's depth layers ride the pointer's turn, and the aim swing
      // they otherwise read fades by this same weight at the tee while the
      // pivot really does turn the camera about the cup. Hand them the
      // pivot's rotation so the skyline keeps swinging here.
      skyPointerTurn.current +=
        (Math.atan2(rig.lookX - rig.eyeX, -(rig.lookZ - rig.eyeZ)) -
          Math.atan2(look.current.x - eyeX, -(look.current.z - baseZ))) *
        golfPivotWeight;
    }
    // The phone's tilt turns the finished pose rigidly about the grass at
    // the bottom edge of the screen, under the app's card and tab bar, so
    // the bottom of the view holds still while the shelf and the skyline
    // swing above it (DEVICE_TILT_*). The frustum offset above has shifted
    // the image up by half of `framing`, which puts the screen's bottom row
    // this far below the lens's centre.
    if (Math.abs(deviceYaw.current) > 1e-4 || devicePitch.current > 1e-4) {
      const eyeNow = [authoredEyeX, authoredEyeY, authoredEyeZ] as const;
      const lookNow = [authoredLookX, authoredLookY, authoredLookZ] as const;
      const holdNdc = -1 - framing.current;
      const turned = turnViewAboutPivot({
        eye: eyeNow,
        look: lookNow,
        pivot: bottomEdgePivot({
          eye: eyeNow,
          look: lookNow,
          belowCentreRadians: Math.atan(
            -holdNdc *
              Math.tan(((persp.fov || composition.fov) * Math.PI) / 360),
          ),
          groundY: MEADOW_SHELF_CEILING_Y,
        }),
        yawRadians: (deviceYaw.current * Math.PI) / 180,
        pitchRadians: (devicePitch.current * Math.PI) / 180,
      });
      [authoredEyeX, authoredEyeY, authoredEyeZ] = turned.eye;
      [authoredLookX, authoredLookY, authoredLookZ] = turned.look;
    }
    travelLook.current.set(authoredLookX, authoredLookY, authoredLookZ);
    // The golf push-in (golf/golfSuspense.ts). While a rolling ball might
    // drop, the finished aim eases onto the cup and the lens tightens below.
    // It comes after the pitch and yaw so the pointer still plays on top,
    // and the weight alone carries it: at zero this is exactly the pose above.
    if (golfSuspense.weight > 0) {
      travelLook.current.x +=
        (golfSuspense.x - travelLook.current.x) * golfSuspense.weight;
      travelLook.current.y +=
        (golfSuspense.y - travelLook.current.y) * golfSuspense.weight;
      travelLook.current.z +=
        (golfSuspense.z - travelLook.current.z) * golfSuspense.weight;
    }

    let seatBlend = 0;
    if (s === 0) {
      camera.position.set(authoredEyeX, authoredEyeY, authoredEyeZ);
      camera.lookAt(travelLook.current);
    } else {
      // Seated pose keeps a breath and the pointer parallax: a camera that
      // stops dead reads as a still image rather than a place you are in.
      const [ex, ey, ez] = SEAT_POSE.eye;
      const [tx, ty, tz] = SEAT_POSE.target;
      // In the app the seat sways with the phone's tilt, as it does with
      // the pointer on the website.
      seatPointer.current.x = THREE.MathUtils.damp(
        seatPointer.current.x,
        deviceTiltEnabled
          ? composition.parallaxCentre + tilt.x * pointerWeight
          : pointerX,
        SEAT_POINTER_LAMBDA,
        dt,
      );
      seatPointer.current.y = THREE.MathUtils.damp(
        seatPointer.current.y,
        deviceTiltEnabled ? tilt.y * pointerWeight : pointerY,
        SEAT_POINTER_LAMBDA,
        dt,
      );
      seatEye.current.set(
        ex,
        ey +
          Math.sin(t * 0.33) * 0.012 * ambientMotion.current +
          seatPointer.current.y * 0.04,
        ez,
      );
      // You walk over to the chair, then you turn round and sit in it. Those
      // are two motions, and blending straight from the travel pose to the
      // seated pose collapses them into one: a single lerp slides the camera
      // sideways through the room while it spins, which is why this read as
      // "the room turned around me" rather than "I walked over there".
      //
      // `walk` carries the position, `sit` carries the turn and the drop.
      // Squaring the eased walk holds the camera in the open room through the
      // first half, then closes the remaining distance once the view has begun
      // turning toward the vista. This changes the route, not the global
      // exponential clock, so the calm ~2.6 s transition duration is intact.
      const easedWalk = smoothstep(s / WALK_END);
      const walk = easedWalk * easedWalk;
      const turn = smoothstep((s - TURN_START) / (TURN_END - TURN_START));
      const sit = smoothstep((s - SIT_START) / (1 - SIT_START));
      // The horizontal term is NEGATED, and that is not a taste call.
      //
      // The seat yaws the camera ~180°, which swaps which way screen-right
      // points in world space: standing (looking down -Z) screen-right is +X,
      // seated (looking down +Z) it is -X. Adding `pointer.x` to the aim's x
      // in both poses therefore pans the seated view the wrong way — the world
      // slides right when the pointer goes right, instead of the view turning
      // toward it. Vertical is untouched: a yaw cannot invert up.
      seatAim.current.set(
        tx - seatPointer.current.x * 1.1,
        ty + seatPointer.current.y * 0.45,
        tz,
      );
      travelEye.current.set(authoredEyeX, authoredEyeY, authoredEyeZ);

      // The walk, as a quadratic Bezier rather than a straight line. The
      // chair stands between the camera and the shelf, so a diagonal glide
      // would cut the corner and pass through where the armrest is. Holding
      // the control point near the travel z spends the first half of the
      // move going forward and the second half going across, which is the
      // path a person actually takes.
      const standZ = ez + STAND_BACK;
      ctrl.current.set(
        authoredEyeX + (ex - authoredEyeX) * 0.15,
        authoredEyeY + APPROACH_LIFT * 0.5,
        authoredEyeZ + (standZ - authoredEyeZ) * 0.55,
      );
      const iw = 1 - walk;
      const b0 = iw * iw;
      const b1 = 2 * iw * walk;
      const b2 = walk * walk;
      // Gait envelope: zero at both ends, so the camera never bobs while
      // standing at the shelf or while settled in the chair.
      const gait = walk * (1 - walk) * 4;
      walkPos.current.set(
        b0 * authoredEyeX + b1 * ctrl.current.x + b2 * ex,
        b0 * authoredEyeY +
          b1 * ctrl.current.y +
          b2 * (authoredEyeY + APPROACH_LIFT) +
          Math.sin(t * GAIT_RATE) * 0.018 * gait,
        b0 * authoredEyeZ + b1 * ctrl.current.z + b2 * standZ,
      );
      walkPos.current.x += Math.sin(t * GAIT_RATE * 0.5) * 0.012 * gait;

      camera.position.set(
        walkPos.current.x + (seatEye.current.x - walkPos.current.x) * sit,
        walkPos.current.y + (seatEye.current.y - walkPos.current.y) * sit,
        walkPos.current.z + (seatEye.current.z - walkPos.current.z) * sit,
      );

      // Orientation is slerped, never lerped through the look POINT: the two
      // aim points sit on opposite sides of the camera, so a positional lerp
      // walks the target straight through the eye and the lookAt degenerates
      // mid-turn.
      //
      // Three poses, not two. Facing the seat's final aim for the whole trip
      // would have you walking backwards; facing the direction of travel
      // snaps the view the instant the walk starts. Looking AT the chair you
      // are heading for is what a person does, and it also means the 180°
      // turn happens while you are stationary, where it belongs.
      // Keep the approach gaze on the upper cushion rather than the seat pan;
      // a low aim exaggerated the impression that the camera entered it.
      chairLook.current.set(ex, ey + 0.72, ez - 0.02);
      orient.current.lookAt(travelEye.current, travelLook.current, UP);
      qTravel.current.setFromRotationMatrix(orient.current);
      orient.current.lookAt(camera.position, chairLook.current, UP);
      qWalk.current.setFromRotationMatrix(orient.current);
      orient.current.lookAt(seatEye.current, seatAim.current, UP);
      qSeat.current.setFromRotationMatrix(orient.current);
      // Start turning toward the vista before descending. At the closest
      // lateral pass the couch therefore lives at the edge of the frame,
      // rather than becoming the frame.
      qApproach.current.slerpQuaternions(qWalk.current, qSeat.current, turn);
      qMix.current.slerpQuaternions(qTravel.current, qApproach.current, walk);
      camera.quaternion.slerpQuaternions(qMix.current, qSeat.current, sit);
      seatBlend = sit;
    }
    // Only touched while the seat is in play; at s = 0 it lands back exactly
    // on the pose's own fov, so a resize still wins. Keyed to the SIT phase,
    // not the whole blend: the frame widening while you are still crossing
    // the room reads as the room growing, and the widening is meant to be
    // the moment you settle and the horizon opens up.
    const travelFov =
      captureFov ??
      (screenshot.enabled ? screenshot.fov : null) ??
      composition.fov;
    const fov =
      (travelFov + (SEAT_FOV - travelFov) * seatBlend) *
      golfSuspenseFovScale(golfSuspense.weight);
    if (
      "fov" in camera &&
      Math.abs((camera as THREE.PerspectiveCamera).fov - fov) > 0.001
    ) {
      (camera as THREE.PerspectiveCamera).fov = fov;
      (camera as THREE.PerspectiveCamera).updateProjectionMatrix();
    }
    if (illustrationOwnsPose) {
      const selected = useStacks.getState();
      const selectedPosition = selected.golfStop
        ? GOLF_STOP_POSITION
        : selected.activeUnit;
      handoffCamera.targetX = targetX;
      handoffCamera.scenePosition = selectedPosition;
      // About has a rail-clearance offset within its stop. Compare the real
      // scroll target to that authored rest position, not integer progress.
      handoffCamera.scrollError =
        offset - scrollOffsetForUnit(selectedPosition);
      handoffCamera.aimError = look.current.x - restingAimX;
      handoffCamera.frame++;
    }
    if (!illustrationOwnsPose && s === 0) applyRoomEdgeCameraRotation(camera);
    if (
      homeTapMotion.getSnapshot().active &&
      !illustrationOwnsPose &&
      !neutralPointer &&
      s === 0 &&
      !(reducedMotionQuery?.matches ?? false) &&
      !desktopMotionPreference.getSnapshot() &&
      useStacks.getState().activeUnit === 0
    ) {
      // Local Z moves straight back along the finished camera's viewing axis.
      // Apply after the authored pose so the impulse cannot accumulate drift.
      camera.translateZ(
        camera.position.distanceTo(travelLook.current) *
          homeTapPullback(homeTapMotion.getOffset()),
      );
    }
    cameraTravelDiagnostics.targetX = targetX;
    cameraTravelDiagnostics.lookX = look.current.x;
    cameraTravelDiagnostics.lookLagX = look.current.x - eyeX;

    // The illustrated navigation owns selection until promotion finishes.
    // Preparing the hidden camera must not change an open DOM content panel.
    if (illustrationOwnsPose) return;
    const movement = Math.abs(scenePosition - previousScenePosition.current);
    previousScenePosition.current = scenePosition;
    if (
      movement < 0.000_02 &&
      Math.abs(scenePosition - Math.round(scenePosition)) < 0.01
    ) {
      // The real frame, not the hidden step: a boot must not stamp a unit
      // as settled the instant the rig lands on it.
      settledFor.current += frame;
      if (settledFor.current >= 0.12) {
        const settled = Math.round(scenePosition);
        if (useStacks.getState().settledUnit !== settled)
          useStacks.getState().setSettledUnit(settled);
      }
    } else {
      settledFor.current = 0;
      if (useStacks.getState().settledUnit !== null)
        useStacks.getState().setSettledUnit(null);
    }
    const active = Math.min(
      UNIT_COUNT - 1,
      Math.max(0, Math.round(scenePosition)),
    );
    if (active !== prevActive.current) {
      prevActive.current = active;
      useStacks.getState().setActiveUnit(active);
    }
    if (golfStop !== prevGolfStop.current) {
      prevGolfStop.current = golfStop;
      useStacks.getState().setGolfStop(golfStop);
    }
    if (golfMode.engaged !== prevGolfFocused.current) {
      prevGolfFocused.current = golfMode.engaged;
      useStacks.getState().setGolfFocused(golfMode.engaged);
    }
  });
  return null;
}
