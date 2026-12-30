import { BufferAttribute, type BufferGeometry } from "three";

/**
 * three-stdlib's `toCreasedNormals`, with the same output for less work.
 *
 * It groups vertices by position rounded to 0.01, then gives each vertex the
 * average of its group's face normals that lie within the crease angle. The
 * room's bevels are a few thousandths of a unit, so a whole rounded corner
 * lands in one group, and the original compares every vertex there with every
 * face there. It also builds a string key per vertex, twice.
 *
 * Here a face counts once per group, with a weight for how many of its
 * vertices are in it, and each pair of faces is compared once for both of
 * them. Summing in that order can move a normal by a rounding error at most;
 * `creasedNormals.test.ts` compares the result with the original.
 *
 * Adds the normals to an unindexed geometry in place and returns it.
 */
export function applyCreasedNormals<T extends BufferGeometry>(
  geometry: T,
  creaseAngle: number,
): T {
  if (geometry.index)
    throw new Error("applyCreasedNormals needs an unindexed geometry");
  const position = geometry.getAttribute("position");
  const vertexCount = position.count;
  // Read through the attribute, which may be interleaved or normalized.
  const positions = new Float64Array(vertexCount * 3);
  for (let v = 0; v < vertexCount; v += 1) {
    positions[v * 3] = position.getX(v);
    positions[v * 3 + 1] = position.getY(v);
    positions[v * 3 + 2] = position.getZ(v);
  }
  const faceCount = vertexCount / 3;
  const creaseDot = Math.cos(creaseAngle);
  // The original's rounding, tiny bias included.
  const hashMultiplier = (1 + 1e-10) * 100;

  const faceNormals = new Float64Array(vertexCount);
  for (let f = 0; f < vertexCount; f += 3) {
    const p = f * 3;
    const bx = positions[p + 3]!;
    const by = positions[p + 4]!;
    const bz = positions[p + 5]!;
    const cbx = positions[p + 6]! - bx;
    const cby = positions[p + 7]! - by;
    const cbz = positions[p + 8]! - bz;
    const abx = positions[p]! - bx;
    const aby = positions[p + 1]! - by;
    const abz = positions[p + 2]! - bz;
    const x = cby * abz - cbz * aby;
    const y = cbz * abx - cbx * abz;
    const z = cbx * aby - cby * abx;
    const scale = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
    faceNormals[f] = x * scale;
    faceNormals[f + 1] = y * scale;
    faceNormals[f + 2] = z * scale;
  }

  // Give each vertex its group, through an open-addressed table whose slots
  // hold a group id plus one.
  let tableSize = 1;
  while (tableSize < vertexCount * 2) tableSize *= 2;
  const table = new Int32Array(tableSize);
  const groupKeys = new Int32Array(vertexCount * 3);
  const groupOf = new Int32Array(vertexCount);
  let groupCount = 0;
  for (let v = 0; v < vertexCount; v += 1) {
    const x = ~~(positions[v * 3]! * hashMultiplier);
    const y = ~~(positions[v * 3 + 1]! * hashMultiplier);
    const z = ~~(positions[v * 3 + 2]! * hashMultiplier);
    let slot =
      (Math.imul(x, 73856093) ^
        Math.imul(y, 19349663) ^
        Math.imul(z, 83492791)) &
      (tableSize - 1);
    for (;;) {
      const group = table[slot]! - 1;
      if (group < 0) {
        groupKeys[groupCount * 3] = x;
        groupKeys[groupCount * 3 + 1] = y;
        groupKeys[groupCount * 3 + 2] = z;
        groupOf[v] = groupCount;
        groupCount += 1;
        table[slot] = groupCount;
        break;
      }
      if (
        groupKeys[group * 3] === x &&
        groupKeys[group * 3 + 1] === y &&
        groupKeys[group * 3 + 2] === z
      ) {
        groupOf[v] = group;
        break;
      }
      slot = (slot + 1) & (tableSize - 1);
    }
  }

  // List each group's vertices together, in vertex order.
  const groupStart = new Int32Array(groupCount + 1);
  for (let v = 0; v < vertexCount; v += 1) groupStart[groupOf[v]! + 1]! += 1;
  for (let g = 0; g < groupCount; g += 1) groupStart[g + 1]! += groupStart[g]!;
  const cursor = groupStart.slice(0, groupCount);
  const members = new Int32Array(vertexCount);
  for (let v = 0; v < vertexCount; v += 1) {
    const g = groupOf[v]!;
    members[cursor[g]!] = v;
    cursor[g]! += 1;
  }

  const normals = new Float32Array(vertexCount * 3);
  // One group's distinct faces: normal, weight, and running sum.
  const nx = new Float64Array(faceCount);
  const ny = new Float64Array(faceCount);
  const nz = new Float64Array(faceCount);
  const weight = new Float64Array(faceCount);
  const sx = new Float64Array(faceCount);
  const sy = new Float64Array(faceCount);
  const sz = new Float64Array(faceCount);
  const faceSlot = new Int32Array(vertexCount);

  for (let g = 0; g < groupCount; g += 1) {
    const start = groupStart[g]!;
    const end = groupStart[g + 1]!;
    let count = 0;
    for (let m = start; m < end; m += 1) {
      const v = members[m]!;
      const f = v - (v % 3);
      const x = faceNormals[f]!;
      const y = faceNormals[f + 1]!;
      const z = faceNormals[f + 2]!;
      const last = count - 1;
      if (count > 0 && nx[last] === x && ny[last] === y && nz[last] === z) {
        weight[last]! += 1;
      } else {
        nx[count] = x;
        ny[count] = y;
        nz[count] = z;
        weight[count] = 1;
        sx[count] = 0;
        sy[count] = 0;
        sz[count] = 0;
        count += 1;
      }
      faceSlot[m] = count - 1;
    }

    for (let i = 0; i < count; i += 1) {
      const x = nx[i]!;
      const y = ny[i]!;
      const z = nz[i]!;
      const w = weight[i]!;
      let sumX = sx[i]!;
      let sumY = sy[i]!;
      let sumZ = sz[i]!;
      if (x * x + y * y + z * z > creaseDot) {
        sumX += w * x;
        sumY += w * y;
        sumZ += w * z;
      }
      for (let j = i + 1; j < count; j += 1) {
        const ox = nx[j]!;
        const oy = ny[j]!;
        const oz = nz[j]!;
        if (x * ox + y * oy + z * oz > creaseDot) {
          const ow = weight[j]!;
          sumX += ow * ox;
          sumY += ow * oy;
          sumZ += ow * oz;
          sx[j]! += w * x;
          sy[j]! += w * y;
          sz[j]! += w * z;
        }
      }
      const scale =
        1 / (Math.sqrt(sumX * sumX + sumY * sumY + sumZ * sumZ) || 1);
      sx[i] = sumX * scale;
      sy[i] = sumY * scale;
      sz[i] = sumZ * scale;
    }

    for (let m = start; m < end; m += 1) {
      const v = members[m]! * 3;
      const i = faceSlot[m]!;
      normals[v] = sx[i]!;
      normals[v + 1] = sy[i]!;
      normals[v + 2] = sz[i]!;
    }
  }

  geometry.setAttribute("normal", new BufferAttribute(normals, 3));
  return geometry;
}
