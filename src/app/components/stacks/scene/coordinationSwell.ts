import * as THREE from "three";

// The top of the page's sea, as a sheet of heights. Whatever falls in pushes it
// down, and the waves that makes run out, cross and die away. The crossing
// (coordinationTide.ts) draws it over CR's own sea, which can't be reached from
// here, so it is laid out in that sea's metres: the eye stands 6 above it.

const EYE = 6;
/** Half of CR's picture is this many times as wide as it is far. */
const SPREAD = 1.4004;
const COLUMNS = 208;
const ROWS = 144;
/** Waves start to die this many cells from the edge, so none comes back. */
const SHORE = 14;
/** Long waves' speed. Short ones are slower, as on deep water. */
const FAST = 4.6;
const SLOWER = 0.105;
const LONGEST_STEP = 1 / 60;

export class Swell {
  readonly columns = COLUMNS;
  readonly rows = ROWS;
  readonly height = new Float32Array(COLUMNS * ROWS);
  readonly foam = new Float32Array(COLUMNS * ROWS);
  private readonly speed = new Float32Array(COLUMNS * ROWS);
  private readonly curve = new Float32Array(COLUMNS * ROWS);
  private readonly keep = new Float32Array(COLUMNS * ROWS);
  private left = 0;
  /** Anything has fallen in since it was last flat. */
  awake = false;
  readonly cell: number;
  /** The nearest row's distance from the eye's foot. */
  readonly near: number;

  constructor(
    readonly aspect: number,
    readonly horizon: number,
  ) {
    this.near = EYE / (SPREAD * (1.08 - horizon));
    // Wide and deep enough for where the shelf goes in, two fifths of the way
    // down. On a short window that is far off, so the cells get large.
    const drop = 0.4 * (1 - horizon);
    const wide = (aspect * EYE) / drop;
    const deep = EYE / (SPREAD * drop) - this.near;
    this.cell = Math.max(0.13, (1.25 * wide) / COLUMNS, (1.25 * deep) / ROWS);
    for (let j = 0; j < ROWS; j++)
      for (let i = 0; i < COLUMNS; i++) {
        const edge = Math.min(i, COLUMNS - 1 - i, j, ROWS - 1 - j);
        this.keep[j * COLUMNS + i] =
          1 - 0.16 * Math.max(0, 1 - edge / SHORE) ** 2;
      }
  }

  /** Where a place in the window is on the sea, in cells. `x` and `y` are
   * shares of the window from its top left. */
  place(x: number, y: number, aspect: number) {
    const drop = Math.max(0.004, y - this.horizon);
    return {
      column: ((x - 0.5) * aspect * EYE) / drop / this.cell + COLUMNS / 2,
      row: (EYE / (SPREAD * drop) - this.near) / this.cell,
      /** How many cells the window's height is, across the view there. */
      tall: EYE / drop / this.cell,
    };
  }

  /** Dents the water by `depth` metres. What goes down in the middle comes up
   * round it, so the sea keeps its volume. */
  push(column: number, row: number, radius: number, depth: number, foam = 0) {
    const r = Math.max(1.1, radius);
    const reach = Math.ceil(r * 2.4);
    const ci = Math.round(column);
    const cj = Math.round(row);
    if (ci < -reach || cj < -reach) return;
    if (ci > COLUMNS + reach || cj > ROWS + reach) return;
    this.awake = true;
    for (
      let j = Math.max(1, cj - reach);
      j <= Math.min(ROWS - 2, cj + reach);
      j++
    )
      for (
        let i = Math.max(1, ci - reach);
        i <= Math.min(COLUMNS - 2, ci + reach);
        i++
      ) {
        const far = ((i - column) ** 2 + (j - row) ** 2) / (r * r);
        const bell = Math.exp(-far);
        const c = j * COLUMNS + i;
        this.height[c]! -= depth * (1 - far) * bell;
        this.foam[c] = Math.min(1.1, this.foam[c]! + foam * bell);
      }
  }

  run(seconds: number) {
    if (!this.awake) return;
    // After a stall it carries on from where it was.
    this.left = Math.min(0.1, this.left + Math.max(0, seconds));
    while (this.left >= LONGEST_STEP) {
      this.left -= LONGEST_STEP;
      this.step(LONGEST_STEP);
    }
  }

  private step(dt: number) {
    const { height, speed, curve, keep, foam } = this;
    const pull = (FAST / this.cell) ** 2 * dt;
    const calm = Math.exp(-0.45 * dt);
    const fade = Math.exp(-0.65 * dt);
    for (let j = 1; j < ROWS - 1; j++)
      for (let c = j * COLUMNS + 1; c < (j + 1) * COLUMNS - 1; c++)
        curve[c] =
          height[c - 1]! +
          height[c + 1]! +
          height[c - COLUMNS]! +
          height[c + COLUMNS]! -
          4 * height[c]!;
    for (let j = 1; j < ROWS - 1; j++)
      for (let c = j * COLUMNS + 1; c < (j + 1) * COLUMNS - 1; c++) {
        const bend =
          curve[c - 1]! +
          curve[c + 1]! +
          curve[c - COLUMNS]! +
          curve[c + COLUMNS]! -
          4 * curve[c]!;
        speed[c] =
          (speed[c]! + pull * (curve[c]! + SLOWER * bend)) * calm * keep[c]!;
      }
    for (let c = 0; c < height.length; c++) {
      // A little of each bend goes as heat, which takes the finest waves first.
      height[c] = (height[c]! + speed[c]! * dt + 0.012 * curve[c]!) * keep[c]!;
      foam[c]! *= fade;
    }
  }

  /** Height, slope across, slope away and foam of every cell. */
  picture() {
    const data = new Uint16Array(COLUMNS * ROWS * 4);
    const texture = new THREE.DataTexture(
      data,
      COLUMNS,
      ROWS,
      THREE.RGBAFormat,
      THREE.HalfFloatType,
    );
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    const half = (value: number) => THREE.DataUtils.toHalfFloat(value);
    return {
      texture,
      update: () => {
        if (!this.awake) return;
        const { height, foam } = this;
        const over = 0.5 / this.cell;
        for (let j = 1; j < ROWS - 1; j++)
          for (let i = 1; i < COLUMNS - 1; i++) {
            const c = j * COLUMNS + i;
            const at = c * 4;
            data[at] = half(height[c]!);
            data[at + 1] = half((height[c + 1]! - height[c - 1]!) * over);
            data[at + 2] = half(
              (height[c + COLUMNS]! - height[c - COLUMNS]!) * over,
            );
            data[at + 3] = half(foam[c]!);
          }
        texture.needsUpdate = true;
      },
    };
  }
}

/** Reads the sheet in a shader. `sheet(p)` takes a place in the window from its
 * top left, and gives height, slope across, slope away and foam. */
export const swellReader = /* glsl */ `
uniform sampler2D uSwell;
uniform vec4 uSheet; // columns, rows, cell, the nearest row's distance
uniform float horizon;
vec2 plane(vec2 p){
  float away=${EYE.toFixed(1)}/(${SPREAD}*max(p.y-horizon,.004));
  return vec2((p.x-.5)*aspect*${SPREAD}*away,away);
}
vec4 sheet(vec2 p){
  if(p.y<horizon+.01) return vec4(0.);
  vec2 cell=(plane(p)-vec2(0.,uSheet.w))/uSheet.z+vec2(.5*uSheet.x,0.);
  vec2 edge=min(cell,uSheet.xy-1.-cell);
  if(min(edge.x,edge.y)<1.) return vec4(0.);
  // A smooth curve through the cells, or their corners would show.
  vec2 i=floor(cell),f=cell-i;
  vec2 a=f*f*f/6.,b=(1.-f)*(1.-f)*(1.-f)/6.;
  vec2 c=2./3.-.5*f*f*(2.-f);
  vec2 low=b+c,high=1.-low;
  vec2 u=(i-1.+c/low+.5)/uSheet.xy,v=(i+1.+a/high+.5)/uSheet.xy;
  vec4 near=mix(texture2D(uSwell,vec2(v.x,u.y)),texture2D(uSwell,u),low.x);
  vec4 far=mix(texture2D(uSwell,v),texture2D(uSwell,vec2(u.x,v.y)),low.x);
  return mix(far,near,low.y);
}`;
