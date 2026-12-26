/** The glass globe with a small sea in it, and the CR mark afloat. */
export const SEA_GLOBE_RADIUS = 0.1;
export const SEA_GLOBE_CENTER_Y = 0.128;
export const SEA_GLOBE_BASE_HEIGHT = 0.04;
export const SEA_GLOBE_BASE_TOP_RADIUS = 0.07;
export const SEA_GLOBE_BASE_BOTTOM_RADIUS = 0.082;
/** The inside of the glass, where the water and the air end. */
export const SEA_RADIUS = SEA_GLOBE_RADIUS * 0.985;
/** Water fills the bottom 40% of the globe's height. */
export const SEA_LEVEL = -0.2 * SEA_GLOBE_RADIUS;
/** The mark keeps clear of the rim, where the glass bends the view back in. */
export const SEA_MARK_SCALE = 0.54;
export const SEA_MARK_Y = 0.012;
/** Cells along each side of the picture of the water the shader reads. */
export const SEA_FIELD = 32;
