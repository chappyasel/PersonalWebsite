export const POINTER_CAMERA_TILT_MAX_DEGREES = 2;
export const POINTER_CAMERA_ORBIT_DOWN_DEGREES = 4;
export const POINTER_CAMERA_ORBIT_UP_DEGREES = 7;
export const POINTER_CAMERA_YAW_MAX_DEGREES = 3;

/** The phone's tilt in the iOS app (`src/lib/ios/deviceTilt.ts`) turns the
 * whole camera about the grass at the bottom edge of the frame
 * (`turnViewAboutPivot`), so the bottom of the view holds still under the
 * app's card and tab bar while the shelf and the skyline swing above it,
 * the way a room moves through a window held in the hand. Pitch goes only
 * toward the top, where the eye rises and looks down: a lower eye looking up
 * would find the meadow's front line. The meadow check poses this envelope
 * on every portrait lens (`scripts/stacks-meadow-check.ts`). */
// Turning about the near grass turns the whole view, so on the phone's
// narrow lens 6° carried the shelf half out of frame; 3.5° moves it about
// as far as the old orbit did while the skyline turns the full angle.
export const DEVICE_TILT_YAW_DEGREES = 3.5;
export const DEVICE_TILT_PITCH_DEGREES = 2.5;

type Vec3 = readonly [number, number, number];

/** The ground point seen `belowCentreRadians` under the view's centre line,
 * straight below it: the row of the frame the tilt holds still. Falls back to
 * the look target when that row clears the horizon, and stops at the ground
 * below the target when the ground lies past it. */
export function bottomEdgePivot({
  eye,
  look,
  belowCentreRadians,
  groundY,
}: {
  eye: Vec3;
  look: Vec3;
  belowCentreRadians: number;
  groundY: number;
}): Vec3 {
  const dx = look[0] - eye[0];
  const dz = look[2] - eye[2];
  const horizontal = Math.hypot(dx, dz);
  if (horizontal < 1e-6) return look;
  const pitch = Math.atan2(look[1] - eye[1], horizontal);
  const bottom = pitch - belowCentreRadians;
  const drop = eye[1] - groundY;
  if (bottom >= -1e-3 || drop <= 0) return look;
  // Past the target (a zoomed lens), hold the ground below the target
  // rather than jumping to the target itself.
  const reach = Math.min(horizontal, drop / Math.tan(-bottom));
  return [
    eye[0] + (dx / horizontal) * reach,
    groundY,
    eye[2] + (dz / horizontal) * reach,
  ];
}

/** Turn the eye and the look target together, rigidly, about a world
 * point: yaw about the vertical through it, then pitch about the view's
 * horizontal right axis through it. The pivot keeps its place on screen,
 * and with `camera.lookAt` and a world-up camera there is no roll. A
 * positive yaw turns the view right and a positive pitch looks down, as in
 * `eyeXZForYawAroundTarget` and `eyeYForTiltAroundTarget`. */
export function turnViewAboutPivot({
  eye,
  look,
  pivot,
  yawRadians,
  pitchRadians,
}: {
  eye: Vec3;
  look: Vec3;
  pivot: Vec3;
  yawRadians: number;
  pitchRadians: number;
}): { eye: Vec3; look: Vec3 } {
  const cosY = Math.cos(yawRadians);
  const sinY = Math.sin(yawRadians);
  const yaw = (p: Vec3): Vec3 => {
    const x = p[0] - pivot[0];
    const z = p[2] - pivot[2];
    return [
      pivot[0] + x * cosY - z * sinY,
      p[1],
      pivot[2] + x * sinY + z * cosY,
    ];
  };
  const eyeYawed = yaw(eye);
  const lookYawed = yaw(look);
  const fx = lookYawed[0] - eyeYawed[0];
  const fz = lookYawed[2] - eyeYawed[2];
  const fLength = Math.hypot(fx, fz);
  if (fLength < 1e-6 || pitchRadians === 0)
    return { eye: eyeYawed, look: lookYawed };
  const ux = fx / fLength;
  const uz = fz / fLength;
  // In the vertical plane of the view: s runs forward, y up. Looking down
  // by `pitchRadians` rotates that plane by its negative.
  const cosP = Math.cos(-pitchRadians);
  const sinP = Math.sin(-pitchRadians);
  const pitch = (p: Vec3): Vec3 => {
    const rx = p[0] - pivot[0];
    const rz = p[2] - pivot[2];
    const s = rx * ux + rz * uz;
    const sideX = rx - s * ux;
    const sideZ = rz - s * uz;
    const y = p[1] - pivot[1];
    const s2 = s * cosP - y * sinP;
    const y2 = s * sinP + y * cosP;
    return [
      pivot[0] + sideX + s2 * ux,
      pivot[1] + y2,
      pivot[2] + sideZ + s2 * uz,
    ];
  };
  return { eye: pitch(eyeYawed), look: pitch(lookYawed) };
}

export type PointerCameraTiltState = Readonly<{
  enabled: boolean;
}>;

const POINTER_CAMERA_TILT_DEFAULT: PointerCameraTiltState = Object.freeze({
  enabled: true,
});

/** Map the full pointer height to pitch, with separate down and up limits.
 * Positive pointer Y is the top of the viewport, where the camera looks down. */
export function pointerCameraTiltDegrees(
  pointerY: number,
  maxDegrees = POINTER_CAMERA_TILT_MAX_DEGREES,
  maxUpDegrees = maxDegrees,
) {
  const finitePointerY = Number.isFinite(pointerY) ? pointerY : 0;
  return (
    Math.min(1, Math.max(-1, finitePointerY)) *
    (finitePointerY < 0 ? maxUpDegrees : maxDegrees)
  );
}

/** Map the pointer's run to either side of `centre` onto a three-degree yaw.
 * Positive pointer X is the right of the viewport, where the view turns
 * right: a head turn, in the same direction the horizontal parallax already
 * swings the aim. `centre` is the same neutral the parallax uses (the gap
 * beside the dock on desktop stops), so the two motions rest together. */
export function pointerCameraYawDegrees(
  pointerX: number,
  centre = 0,
  maxDegrees = POINTER_CAMERA_YAW_MAX_DEGREES,
) {
  const finitePointerX = Number.isFinite(pointerX) ? pointerX : 0;
  const finiteCentre =
    Number.isFinite(centre) && Math.abs(centre) < 1 ? centre : 0;
  const run =
    finitePointerX < finiteCentre ? 1 + finiteCentre : 1 - finiteCentre;
  const rel = Math.min(
    1,
    Math.max(-1, (finitePointerX - finiteCentre) / Math.max(0.05, run)),
  );
  return rel * maxDegrees;
}

/** Turn the head: swing the aim about a stationary eye by a pitch (up
 * positive) and a yaw (right positive), keeping the eye-to-aim distance.
 * The counterpart of the two orbit helpers, for the head-only pointer mode
 * where the shelf slides in the frame with the rest of the world. */
export function aimForHeadTurn({
  eyeX,
  eyeY,
  eyeZ,
  lookX,
  lookY,
  lookZ,
  pitchRadians,
  yawRadians,
}: {
  eyeX: number;
  eyeY: number;
  eyeZ: number;
  lookX: number;
  lookY: number;
  lookZ: number;
  pitchRadians: number;
  yawRadians: number;
}) {
  const dx = lookX - eyeX;
  const dy = lookY - eyeY;
  const dz = lookZ - eyeZ;
  const horizontal = Math.hypot(dx, dz);
  const distance = Math.hypot(horizontal, dy);
  const pitch = Math.atan2(dy, horizontal) + pitchRadians;
  // Yaw from the standing camera's forward (−z), right positive.
  const yaw = Math.atan2(dx, -dz) + yawRadians;
  const level = distance * Math.cos(pitch);
  return {
    x: eyeX + level * Math.sin(yaw),
    y: eyeY + distance * Math.sin(pitch),
    z: eyeZ - level * Math.cos(yaw),
  };
}

/** Change pitch by moving the eye around an unchanged look target. */
export function eyeYForTiltAroundTarget({
  eyeY,
  lookY,
  horizontalDistance,
  tiltRadians,
}: {
  eyeY: number;
  lookY: number;
  horizontalDistance: number;
  tiltRadians: number;
}) {
  const baselinePitch = Math.atan2(lookY - eyeY, horizontalDistance);
  const pitched = baselinePitch - tiltRadians;
  return lookY - Math.tan(pitched) * horizontalDistance;
}

/** Change yaw by moving the eye around an unchanged look target in the
 * ground plane. The distance to the target is preserved, so this is an
 * orbit rather than a truck. A positive yaw TURNS THE VIEW right, which
 * carries the eye toward −x (screen left for the standing camera): the aim
 * stays on the shelf, the background sweeps left as the head turns right,
 * and the near props sweep the other way. The first cut orbited the eye
 * toward the pointer instead, and because the parallax turns the aim the
 * same way, the two cancelled into a sideways truck with no turn in it. */
export function eyeXZForYawAroundTarget({
  eyeX,
  eyeZ,
  lookX,
  lookZ,
  yawRadians,
}: {
  eyeX: number;
  eyeZ: number;
  lookX: number;
  lookZ: number;
  yawRadians: number;
}) {
  const dx = eyeX - lookX;
  const dz = eyeZ - lookZ;
  const cos = Math.cos(yawRadians);
  const sin = Math.sin(yawRadians);
  return {
    x: lookX + dx * cos - dz * sin,
    z: lookZ + dx * sin + dz * cos,
  };
}

export function createPointerCameraTiltController() {
  let snapshot = POINTER_CAMERA_TILT_DEFAULT;
  const listeners = new Set<() => void>();

  const publish = (enabled: boolean) => {
    if (snapshot.enabled === enabled) return snapshot;
    snapshot = Object.freeze({ enabled });
    for (const listener of listeners) listener();
    return snapshot;
  };

  return {
    getSnapshot: () => snapshot,

    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    setEnabled: (enabled: boolean) => publish(enabled),

    reset: () => publish(POINTER_CAMERA_TILT_DEFAULT.enabled),
  };
}

export const pointerCameraTiltController = createPointerCameraTiltController();
