// The About portrait's physical form, in scene units. Pure so the boot
// composition (SSR) and the perch fixtures can share it with the live frame
// in objects.tsx without importing the 3D modules.
//
// 5:4 landscape since 2026-12-27 (Owner), and the palms photo's file is cropped
// to match: sky above the roof, down to the laptop's Apple logo. The frame always takes its file's shape: a crop made only here had
// the clicked print read as over-zoomed while it crossfaded into the full
// preview. The width leaves a gap to the succulent and the desk portrait.
export const PORTRAIT_IMAGE = { width: 0.9, height: 0.72 } as const;
/** The mat and frame each add this much a side. */
export const PORTRAIT_MAT_INSET = 0.04;
export const PORTRAIT_FRAME_INSET = 0.08;
export const PORTRAIT_FRAME_RADIUS = 0.012;
export const PORTRAIT_FRAME_SIZE = {
  width: PORTRAIT_IMAGE.width + PORTRAIT_FRAME_INSET * 2,
  height: PORTRAIT_IMAGE.height + PORTRAIT_FRAME_INSET * 2,
} as const;
export const PORTRAIT_MAT_SIZE = {
  width: PORTRAIT_IMAGE.width + PORTRAIT_MAT_INSET * 2,
  height: PORTRAIT_IMAGE.height + PORTRAIT_MAT_INSET * 2,
} as const;
/** The frame group's pose inside its landmark: centred at half its height
 * so the bottom edge rests on the shelf, set back, and tilted a little. */
export const PORTRAIT_FRAME_POSE = {
  position: [0, PORTRAIT_FRAME_SIZE.height / 2, -0.08],
  rotation: [-0.06, 0.06, 0],
  frameDepth: 0.04,
} as const;
