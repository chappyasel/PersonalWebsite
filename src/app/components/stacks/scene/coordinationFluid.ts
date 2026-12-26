// A small FLIP fluid: particles carry the water, and a grid keeps it from
// squashing. The grid solve is what makes it read as water. It piles up against
// a wall, folds over, throws drops and runs back, with its volume kept.
//
// The Coordination globe runs one in a ball (coordinationSea.ts). The crossing
// pours the same particles over the shelf when the glass breaks
// (coordinationSpill.ts).

const SWEEPS = 24;
const OVERRELAX = 1.8;
/** Points tested along each side of a cell or a face for how open it is. */
const PROBES = [1 / 6, 1 / 2, 5 / 6];

type Axes = readonly [Float32Array, Float32Array, Float32Array];

export type FluidShape = Readonly<{
  /** Cells across, up and deep. */
  size: readonly [number, number, number];
  /** The low corner of the grid. */
  from: readonly [number, number, number];
  cell: number;
  /** Particles in a full cell. */
  crowd: number;
  /** Water runs out through the edge of the grid and falls. */
  open?: boolean;
  /** Is this point deeper than `depth` inside something hard? Asked once, as
   * the grid is made. */
  solid: (x: number, y: number, z: number, depth: number) => boolean;
  /** Puts the particle at offset `p` back outside anything hard, and stops
   * the part of its motion that went in. */
  collide: (at: Float32Array, speed: Float32Array, p: number) => void;
}>;

export class Fluid {
  readonly count: number;
  /** The fastest particle after the last step. */
  fastest = 0;
  /** How much of the water's own motion each step keeps. The rest is smoothed
   * through the grid, which is what calms it. */
  lively = 0.97;
  private wetCount = 0;
  private readonly wetCells: Int32Array;
  /** What the pull adds to the speed in a step. */
  private readonly pull = new Float32Array(3);
  private readonly wet: Uint8Array;
  private readonly density: Float32Array;
  /** The open share of each cell, and of each cell's low x, y and z face. */
  private readonly room: Float32Array;
  private readonly open: Axes;
  /** Cells mostly inside a wall. */
  private readonly edges: number[] = [];
  private readonly faces: Axes;
  private readonly before: Axes;
  private readonly weights: Axes;
  private readonly strides: readonly [number, number, number];
  // The eight cells round the last point asked about, and their shares.
  private corner = 0;
  private readonly share = new Float32Array(8);
  private readonly around: Int32Array;

  constructor(
    readonly shape: FluidShape,
    readonly at: Float32Array,
    readonly speed = new Float32Array(at.length),
  ) {
    this.count = at.length / 3;
    const [nx, ny, nz] = shape.size;
    const cells = nx * ny * nz;
    const axes = (): Axes => [
      new Float32Array(cells),
      new Float32Array(cells),
      new Float32Array(cells),
    ];
    this.strides = [1, nx, nx * ny];
    const [, up, back] = this.strides;
    this.around = Int32Array.of(
      0,
      1,
      up,
      up + 1,
      back,
      back + 1,
      back + up,
      back + up + 1,
    );
    this.wetCells = new Int32Array(cells);
    this.wet = new Uint8Array(cells);
    this.density = new Float32Array(cells);
    this.room = new Float32Array(cells);
    this.open = axes();
    this.faces = axes();
    this.before = axes();
    this.weights = axes();
    this.measure();
  }

  private measure() {
    const { cell, from, size, solid } = this.shape;
    const [nx, ny, nz] = size;
    const free = (x: number, y: number, z: number, depth: number) =>
      solid(from[0] + x * cell, from[1] + y * cell, from[2] + z * cell, depth)
        ? 0
        : 1;
    // Drops rest against a wall in cells that are nearly all wall. Flow gets a
    // little way into it, so those feel the water's push like any other.
    const skin = 0.3 * cell;
    // The grid's own edge is a wall, unless it's open.
    const low = this.shape.open ? 0 : 1;
    for (let k = 1; k < nz - low; k++)
      for (let j = 1; j < ny - low; j++)
        for (let i = 1; i < nx - low; i++) {
          const c = (k * ny + j) * nx + i;
          let whole = 0;
          let x = 0;
          let y = 0;
          let z = 0;
          for (const a of PROBES)
            for (const b of PROBES) {
              x += free(i, j + a, k + b, skin);
              y += free(i + a, j, k + b, skin);
              z += free(i + a, j + b, k, skin);
              for (const d of PROBES) whole += free(i + a, j + b, k + d, 0);
            }
          this.room[c] = whole / 27;
          this.open[0][c] = i > low ? x / 9 : 0;
          this.open[1][c] = j > low ? y / 9 : 0;
          this.open[2][c] = k > low ? z / 9 : 0;
          if (whole < 18 && i < nx - 1 && j < ny - 1 && k < nz - 1)
            this.edges.push(c);
        }
  }

  /** One step under a pull. Keep it short enough that nothing crosses more
   * than a cell or two. */
  step(dt: number, pullX: number, pullY: number, pullZ: number) {
    const { at, speed } = this;
    const { collide } = this.shape;
    for (let p = 0; p < at.length; p += 3) {
      at[p]! += speed[p]! * dt;
      at[p + 1]! += speed[p + 1]! * dt;
      at[p + 2]! += speed[p + 2]! * dt;
      collide(at, speed, p);
    }
    this.pull[0] = pullX * dt;
    this.pull[1] = pullY * dt;
    this.pull[2] = pullZ * dt;
    this.toGrid();
    this.solve(dt);
    this.fromGrid();
  }

  /** Finds the eight grid points round a particle. `axis` 0 to 2 is that
   * axis's faces, 3 the cells' middles. Water off the grid just falls. */
  private find(p: number, axis: number) {
    const { from, cell, size } = this.shape;
    const { at, share } = this;
    const gx = (at[p]! - from[0]) / cell - (axis === 0 ? 0 : 0.5);
    const gy = (at[p + 1]! - from[1]) / cell - (axis === 1 ? 0 : 0.5);
    const gz = (at[p + 2]! - from[2]) / cell - (axis === 2 ? 0 : 0.5);
    const i = Math.floor(gx);
    const j = Math.floor(gy);
    const k = Math.floor(gz);
    if (
      !(i >= 0 && j >= 0 && k >= 0) ||
      i > size[0] - 2 ||
      j > size[1] - 2 ||
      k > size[2] - 2
    )
      return false;
    const x = gx - i;
    const y = gy - j;
    const z = gz - k;
    const near = (1 - y) * (1 - z);
    const above = y * (1 - z);
    const far = (1 - y) * z;
    const both = y * z;
    share[0] = (1 - x) * near;
    share[1] = x * near;
    share[2] = (1 - x) * above;
    share[3] = x * above;
    share[4] = (1 - x) * far;
    share[5] = x * far;
    share[6] = (1 - x) * both;
    share[7] = x * both;
    this.corner = (k * size[1] + j) * size[0] + i;
    return true;
  }

  private toGrid() {
    const { speed, density, share, around, wet, wetCells } = this;
    const { from, cell, size } = this.shape;
    for (let axis = 0; axis < 3; axis++) {
      const face = this.faces[axis]!.fill(0);
      const weight = this.weights[axis]!.fill(0);
      const open = this.open[axis]!;
      for (let p = 0; p < speed.length; p += 3) {
        if (!this.find(p, axis)) continue;
        const v = speed[p + axis]!;
        for (let n = 0; n < 8; n++) {
          const c = this.corner + around[n]!;
          const w = share[n]!;
          face[c]! += v * w;
          weight[c]! += w;
        }
      }
      const old = this.before[axis]!;
      // The pull goes on every open face, wet or not. Left off the empty
      // slivers along a wall, it would make bubbles of them, and the water
      // would sink past.
      for (let c = 0; c < face.length; c++) {
        old[c] = weight[c]! > 0 && open[c]! > 0 ? face[c]! / weight[c]! : 0;
        face[c] = open[c]! > 0 ? old[c]! + this.pull[axis]! : 0;
      }
    }
    density.fill(0);
    wet.fill(0);
    let found = 0;
    for (let p = 0; p < this.at.length; p += 3) {
      if (!this.find(p, 3)) continue;
      for (let n = 0; n < 8; n++)
        density[this.corner + around[n]!]! += share[n]!;
      const i = Math.floor((this.at[p]! - from[0]) / cell);
      const j = Math.floor((this.at[p + 1]! - from[1]) / cell);
      const k = Math.floor((this.at[p + 2]! - from[2]) / cell);
      // The outermost cells have no neighbours to push against.
      if (i < 1 || j < 1 || k < 1) continue;
      if (i > size[0] - 2 || j > size[1] - 2 || k > size[2] - 2) continue;
      const c = (k * size[1] + j) * size[0] + i;
      if (!wet[c]) {
        wet[c] = 1;
        wetCells[found++] = c;
      }
    }
    // A sliver of a cell between the water and the wall is often empty. Taken
    // for air, it would let the water above sink into it for ever.
    const [, up, back] = this.strides;
    for (const c of this.edges)
      if (
        !wet[c] &&
        (wet[c + up] === 1 ||
          wet[c - 1] === 1 ||
          wet[c + 1] === 1 ||
          wet[c - back] === 1 ||
          wet[c + back] === 1)
      ) {
        wet[c] = 2;
        wetCells[found++] = c;
      }
    this.wetCount = found;
  }

  /** Pushes at the faces of every wet cell until as much flows out as in. */
  private solve(dt: number) {
    const { density, wetCells, wetCount, room } = this;
    const [, up, back] = this.strides;
    const [u, v, w] = this.faces;
    const [ou, ov, ow] = this.open;
    // A cell packed too tight lets some out, so water never sinks into itself.
    const relief = (0.06 * this.shape.cell) / dt;
    for (let sweep = 0; sweep < SWEEPS; sweep++)
      for (let n = 0; n < wetCount; n++) {
        const c = wetCells[n]!;
        const x0 = ou[c]!;
        const x1 = ou[c + 1]!;
        const y0 = ov[c]!;
        const y1 = ov[c + up]!;
        const z0 = ow[c]!;
        const z1 = ow[c + back]!;
        const open = x0 + x1 + y0 + y1 + z0 + z1;
        if (open < 0.05) continue;
        let out =
          x1 * u[c + 1]! -
          x0 * u[c]! +
          y1 * v[c + up]! -
          y0 * v[c]! +
          z1 * w[c + back]! -
          z0 * w[c]!;
        const packed =
          density[c]! / (this.shape.crowd * Math.max(room[c]!, 0.15)) - 1.28;
        if (packed > 0) out -= Math.min(packed, 2) * relief * open * 0.5;
        const push = (-out / open) * OVERRELAX;
        if (x0 > 0) u[c]! -= push;
        if (x1 > 0) u[c + 1]! += push;
        if (y0 > 0) v[c]! -= push;
        if (y1 > 0) v[c + up]! += push;
        if (z0 > 0) w[c]! -= push;
        if (z1 > 0) w[c + back]! += push;
      }
  }

  private fromGrid() {
    const { speed, share, around, lively } = this;
    for (let axis = 0; axis < 3; axis++) {
      const face = this.faces[axis]!;
      const old = this.before[axis]!;
      const weight = this.weights[axis]!;
      const open = this.open[axis]!;
      for (let p = 0; p < speed.length; p += 3) {
        if (!this.find(p, axis)) {
          speed[p + axis]! += this.pull[axis]!;
          continue;
        }
        let now = 0;
        let change = 0;
        let sum = 0;
        for (let n = 0; n < 8; n++) {
          const c = this.corner + around[n]!;
          if (weight[c]! <= 0 || open[c]! <= 0) continue;
          const w = share[n]!;
          now += face[c]! * w;
          change += (face[c]! - old[c]!) * w;
          sum += w;
        }
        if (sum < 1e-4) {
          speed[p + axis]! += this.pull[axis]!;
          continue;
        }
        speed[p + axis] =
          lively * (speed[p + axis]! + change / sum) +
          ((1 - lively) * now) / sum;
      }
    }
    let most = 0;
    for (let p = 0; p < speed.length; p += 3)
      most = Math.max(
        most,
        speed[p]! ** 2 + speed[p + 1]! ** 2 + speed[p + 2]! ** 2,
      );
    this.fastest = Math.sqrt(most);
  }
}
