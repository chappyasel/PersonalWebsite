import * as THREE from "three";

import { ABOUT_LANDMARK_NODE_PREFIX as landmark } from "./aboutBootComposition";
import { type GlassFrame } from "./coordinationHandoff";
import { waterFragment } from "./coordinationTideWater";

const ease = THREE.MathUtils.smoothstep;
const targetX = 0.21;

// Coordinates here and in the compositing shader are viewport fractions,
// with positive y pointing down. CR's waterline is 5.7% below its horizon.
export function waterline(t: number, horizon: number) {
  return (
    0.76 -
    0.065 * ease(t, 0.56, 2.2) -
    (0.695 - horizon - 0.057) * ease(t, 2.17, 3.52)
  );
}

export function globePose(
  t: number,
  origin: THREE.Vector2,
  radius: number,
  width: number,
  height: number,
  horizon: number,
) {
  const release = 1.54;
  if (t <= release) return { x: origin.x, y: origin.y, scale: 1, turn: 0 };
  const finalRadius =
    Math.min(0.063 * width, THREE.MathUtils.clamp(0.037 * height, 18, 36)) /
    height;
  const rollAt = (time: number) => ease(time, 1.64, 3.37);
  const radiusAt = (time: number) =>
    THREE.MathUtils.lerp(radius, finalRadius, rollAt(time));
  const floatingY = (time: number) =>
    waterline(time, horizon) - radiusAt(time) * 0.46;
  const fallingY = (time: number) => origin.y + 1.55 * (time - release) ** 2;

  const roll = rollAt(t);
  const r = radiusAt(t);
  let y = fallingY(t);
  if (origin.y >= floatingY(release)) {
    // On a low shelf the tide can already be above the stand at release.
    // Let buoyancy lift the globe from that exact position, without a drop.
    y = THREE.MathUtils.lerp(
      origin.y,
      floatingY(t),
      ease(t, release, release + 0.42),
    );
  } else if (y >= floatingY(t)) {
    // Find contact with the rising surface while the globe recedes. Solve
    // from elapsed time so a dropped frame doesn't delay the first bounce.
    let low = release,
      high = t;
    for (let i = 0; i < 15; i++) {
      const mid = (low + high) / 2;
      if (fallingY(mid) < floatingY(mid)) low = mid;
      else high = mid;
    }
    const age = t - high;
    y = floatingY(t) + Math.sin(12 * age) * Math.exp(-3.9 * age) * r * 1.15;
  }
  return {
    x: THREE.MathUtils.lerp(origin.x, targetX, roll),
    y,
    scale: r / Math.max(radius, 0.0001),
    turn: roll * 1.04,
  };
}

// Keep a snapshot of the illuminated room on each piece of real geometry.
// Project before rotating, so the portrait and book covers stay attached
// to their meshes. No edits to the live transforms, rigid bodies or materials.
const pieceVertex = `
uniform vec3 pivot;
uniform vec2 drift;
uniform mat3 spin;
uniform float size;
varying vec4 source;
void main(){
  vec4 local=modelViewMatrix*vec4(position,1.);
  source=projectionMatrix*local;
  vec3 pos=pivot+spin*(local.xyz-pivot)*size;
  pos.xy+=vec2(2.,-2.)*drift*(-pivot.z)/vec2(projectionMatrix[0][0],projectionMatrix[1][1]);
  gl_Position=projectionMatrix*vec4(pos,1.);
}`;
const pieceFragment = `
uniform sampler2D plate;
varying vec4 source;
void main(){
  vec2 uv=.5+.5*source.xy/source.w;
  vec3 ink=texture2D(plate,uv).rgb;
  gl_FragColor=vec4(ink*(gl_FrontFacing?1.:.63),1.);
}`;

function makeShelf(
  scene: THREE.Scene,
  eye: THREE.Camera,
  plate: THREE.Texture,
) {
  const mark = scene.getObjectByName(landmark + "coordination-globe");
  const shelf = new THREE.Scene();
  const impacts = Array.from({ length: 10 }, () => new THREE.Vector3(0, 99, 0));
  const bodies = new Map<string, THREE.Mesh[]>();
  // Isolate the wood belonging to this shelf, even with adjacent units in view.
  let base = mark?.parent;
  while (
    base &&
    !base.children.some((o) => o.name.startsWith("shelf-structure:"))
  )
    base = base.parent;
  const wood = base?.children.find((o) =>
    o.name.startsWith("shelf-structure:"),
  );
  const add = (id: string, mesh: THREE.Mesh) => {
    if (!bodies.has(id)) bodies.set(id, []);
    bodies.get(id)!.push(mesh);
  };
  scene.traverseVisible((object) => {
    if (
      !(object instanceof THREE.Mesh) ||
      object instanceof THREE.InstancedMesh
    )
      return;
    const mesh = object as THREE.Mesh;
    const materials = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material];
    if (
      materials.every(
        (m) =>
          !m.visible ||
          !m.colorWrite ||
          m.opacity === 0 ||
          (!m.depthWrite && m.transparent),
      )
    )
      return;
    let ball = false;
    for (let n: THREE.Object3D | null = object; n; n = n?.parent ?? null) {
      if (n === wood) {
        add("wood", mesh);
        return;
      }
      if (n.name === "stacks-spin") ball = true;
      if (!n.name.startsWith(landmark)) continue;
      const key = n.name.slice(landmark.length);
      if (key !== "coordination-globe" && key !== "large-plant")
        add(key === "globe" && !ball ? "stand" : key, mesh);
      return;
    }
  });
  const updates: Array<
    (t: number, w: number, h: number, horizon: number) => void
  > = [];
  const materials: THREE.ShaderMaterial[] = [];
  let drops = 0;
  for (const [name, meshes] of bodies) {
    const box = new THREE.Box3(),
      local = new THREE.Box3();
    for (const mesh of meshes) {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      local.copy(mesh.geometry.boundingBox!).applyMatrix4(mesh.matrixWorld);
      box.union(local);
    }
    if (box.isEmpty()) continue;
    const center = box.getCenter(new THREE.Vector3());
    const pivot = center.clone().applyMatrix4(eye.matrixWorldInverse);
    if (pivot.z >= 0) continue;
    const ndc = center.clone().project(eye);
    const origin = new THREE.Vector2(0.5 + ndc.x * 0.5, 0.5 - ndc.y * 0.5);
    const radius = Math.max(
      0.004,
      ((box.max.y - center.y) * eye.projectionMatrix.elements[5]) /
        (-2 * pivot.z),
    );
    const ball = name === "globe",
      board = name === "wood";
    // The mark is waiting just left of centre. Let the frame fall on its
    // other side, even if the camera started a little to the right.
    const direction = name === "portrait" || origin.x >= 0.5 ? 1 : -1;
    const start = board
      ? 0.89
      : ball
        ? 1.54
        : name === "portrait"
          ? 1.89
          : name === "stand"
            ? 1.48
            : origin.y > 0.45
              ? 1.08 + 0.31 * origin.x
              : 1.47 + 0.26 * origin.x;
    const uniforms = {
      plate: { value: plate },
      pivot: { value: pivot },
      size: { value: 1 },
      drift: { value: new THREE.Vector2() },
      spin: { value: new THREE.Matrix3() },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: pieceVertex,
      fragmentShader: pieceFragment,
      side: THREE.DoubleSide,
    });
    materials.push(mat);
    for (const original of meshes) {
      const mesh = new THREE.Mesh(original.geometry, mat);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(original.matrixWorld);
      mesh.frustumCulled = false;
      shelf.add(mesh);
    }
    const hit = ball ? impacts[0] : !board ? impacts[++drops] : undefined;
    const rotation = new THREE.Matrix4(),
      angles = new THREE.Euler();
    updates.push((t, w, h, horizon) => {
      const dt = Math.max(0, t - start);
      const lean = ease(dt, 0, board ? 0.98 : 1.09);
      let dx =
        direction *
        (name === "portrait"
          ? 0.18 * ease(dt, 0, 0.72)
          : lean * (board ? 0.025 : 0.112));
      let dy = dt * dt * (board ? 1.08 : 1.55);
      let turn = board
        ? -0.16 * lean
        : -direction * lean * (name === "portrait" ? 0.72 : 1.3);
      if (ball) {
        const pose = globePose(t, origin, radius, w, h, horizon);
        dx = pose.x - origin.x;
        dy = pose.y - origin.y;
        uniforms.size.value = pose.scale;
        turn = pose.turn;
      }
      if (
        hit?.y === 99 &&
        dt > 0 &&
        origin.y + dy + radius >= waterline(t, horizon)
      ) {
        hit.set(origin.x + dx, t, Math.min(0.115, radius));
      }
      uniforms.drift.value.set(dx, dy);
      angles.set(lean * (board ? 0.44 : 0.34), lean * direction * 0.52, turn);
      uniforms.spin.value.setFromMatrix4(
        rotation.makeRotationFromEuler(angles),
      );
    });
  }
  return {
    shelf,
    impacts,
    update(t: number, w: number, h: number, horizon: number) {
      for (const update of updates) update(t, w, h, horizon);
    },
    dispose() {
      for (const m of materials) m.dispose();
    },
  };
}

export function createTide(
  gl: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  frame: GlassFrame,
) {
  const buffer = gl.getDrawingBufferSize(new THREE.Vector2());
  const room = new THREE.FramebufferTexture(buffer.x, buffer.y);
  room.minFilter = room.magFilter = THREE.LinearFilter;
  gl.copyFramebufferToTexture(room);
  const eye = camera.clone();
  eye.matrix.copy(camera.matrixWorld);
  eye.matrixAutoUpdate = false;
  eye.updateMatrixWorld(true);
  const props = makeShelf(scene, eye, room);
  const k = Math.min(1, 1600 / Math.max(buffer.x, buffer.y));
  const layer = new THREE.WebGLRenderTarget(
    Math.round(buffer.x * k),
    Math.round(buffer.y * k),
  );
  const uniforms = {
    plate: { value: room },
    objects: { value: layer.texture },
    time: { value: 0 },
    water: { value: 0.76 },
    origin: {
      value: new THREE.Vector2(
        frame.x / window.innerWidth,
        frame.y / window.innerHeight,
      ),
    },
    aspect: { value: 1 },
    hits: { value: props.impacts },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader:
      "varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }",
    fragmentShader: waterFragment,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const screen = new THREE.Scene();
  screen.add(quad);
  const lens = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const clear = new THREE.Color();
  return {
    draw(t: number) {
      const w = window.innerWidth,
        h = window.innerHeight;
      // A narrow title wraps onto two lines and pushes the horizon down.
      const text = Math.max(44, Math.min(88, w * 0.062));
      const horizon = Math.min(
        0.84,
        Math.max(
          0.5,
          0.11 +
            (Math.max(108, Math.min(156, w * 0.096)) +
              20 +
              text * 1.02 * (w - 48 < text * 9.8 ? 2 : 1) +
              Math.max(60, 0.085 * h)) /
              h,
        ),
      );
      uniforms.time.value = t;
      uniforms.aspect.value = w / h;
      uniforms.water.value = waterline(t, horizon);
      const oldAlpha = gl.getClearAlpha(),
        oldAuto = gl.autoClear,
        oldTarget = gl.getRenderTarget();
      gl.getClearColor(clear);
      try {
        gl.autoClear = false;
        gl.setClearColor(0, 0);
        if (t < 3.72) {
          props.update(t, w, h, horizon);
          gl.setRenderTarget(layer);
          gl.clear();
          gl.render(props.shelf, eye);
        }
        gl.setRenderTarget(null);
        gl.clear();
        if (t < 3.72) gl.render(screen, lens);
      } finally {
        gl.setClearColor(clear, oldAlpha);
        gl.autoClear = oldAuto;
        gl.setRenderTarget(oldTarget);
      }
    },
    dispose() {
      layer.dispose();
      room.dispose();
      props.dispose();
      material.dispose();
      quad.geometry.dispose();
    },
  };
}
