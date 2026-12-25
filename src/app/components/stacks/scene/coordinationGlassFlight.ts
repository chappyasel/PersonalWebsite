import * as THREE from "three";

import { advanceSweep } from "./coordinationGlassMotion";
import { GLASS_DIAMETER } from "./coordinationHandoff";

// The room is frozen without the mark. Borrow the lens for
// the flight, leaving the live transforms and material settings intact.
export function liftGlass(room: THREE.Scene, capture: THREE.Camera) {
  const source = room.getObjectByName("cr-lens");
  const sign = document.querySelector<HTMLElement>(".cr-sign");
  if (
    !sign ||
    !(source instanceof THREE.Mesh) ||
    !(source.material instanceof THREE.ShaderMaterial)
  ) {
    if (sign) sign.dataset.flat = "true";
    return null;
  }
  // The props project into the original room plate. Only the mark follows
  // the changing aspect ratio of the live viewport during rotation.
  const eye = capture.clone();
  const glass = new THREE.Scene();
  const lens = source.clone(false);
  // The room plate hides the one on the shelf (CoordinationCrossingPass).
  lens.visible = true;
  lens.onBeforeRender = source.onBeforeRender.bind(lens);
  glass.add(lens);
  const opening = source.getWorldQuaternion(new THREE.Quaternion());
  const facing = eye.getWorldQuaternion(new THREE.Quaternion());
  const depth = source.getWorldPosition(new THREE.Vector3()).project(eye).z;
  const right = new THREE.Vector3();
  const flat = source.material.uniforms.uFlat!;
  const hot = source.material.uniforms.uHot!;
  const sweep = source.material.uniforms.uSweep!;
  const initialHot = Number(hot.value);
  const initialSweep = Number(sweep.value);

  return (gl: THREE.WebGLRenderer, t: number) => {
    // By the middle of the turn both drawings have the same face, scale
    // and orientation. Stop the extra pass and its layout reads there.
    if (t >= 2.05) {
      sign.dataset.flat ??= "true";
      return;
    }
    const projection = eye.projectionMatrix.elements;
    projection[0] = (projection[5] * innerHeight) / innerWidth;
    eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
    const rect = sign.getBoundingClientRect();
    const ink = getComputedStyle(sign, "::before");
    const turn = new DOMMatrixReadOnly(ink.transform);
    const diameter = rect.width * (parseFloat(ink.scale) || 1);
    const x = (2 * rect.left + rect.width) / innerWidth - 1;
    const y = 1 - (2 * rect.top + rect.height) / innerHeight;
    const center = glass.position.set(x, y, depth).unproject(eye);
    right.set(x + diameter / innerWidth, y, depth).unproject(eye);
    glass.scale.setScalar((2 * right.distanceTo(center)) / GLASS_DIAMETER);
    const level = THREE.MathUtils.smoothstep(t, 0.62, 1.98);
    glass.quaternion.copy(opening).slerp(facing, level);
    glass.rotateZ(-Math.atan2(turn.b, turn.a));

    const previousHot = Number(hot.value);
    const previousSweep = Number(sweep.value);
    try {
      hot.value = initialHot * (1 - THREE.MathUtils.smoothstep(t, 0.24, 1.39));
      sweep.value = advanceSweep(initialSweep, t);
      flat.value = level;
      gl.clearDepth();
      gl.render(glass, eye);
    } finally {
      flat.value = 0;
      hot.value = previousHot;
      sweep.value = previousSweep;
    }
  };
}
