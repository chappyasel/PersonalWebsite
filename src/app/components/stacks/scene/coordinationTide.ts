import * as THREE from "three";

import { ABOUT_LANDMARK_NODE_PREFIX as landmark } from "./aboutBootComposition";
import { seaPreview } from "../dom/coordinationSeaPreview";
import {
  SEA_ASPECT,
  type WholeGlobe,
  breakSamples,
  createBreak,
  findBall,
} from "./coordinationBreak";
import { liftGlass } from "./coordinationGlassFlight";
import {
  DIP_END,
  DIP_SECONDS,
  type GlassFrame,
  type SeaPlayback,
  TIDE_MS_PER_SECOND,
} from "./coordinationHandoff";
import { matchLight } from "./coordinationRelight";
import { BREAK_AT } from "./coordinationSpill";
import { Swell } from "./coordinationSwell";
import {
  SHELF_RELEASE as release,
  waterFragment,
} from "./coordinationTideWater";

const ease = THREE.MathUtils.smoothstep;
// Half the acceleration, in viewport heights per squared shader second
// at the globe's depth. The shader clock already applies slow motion.
const halfGravity = 1.55;
// The framed CR renderer starts showing its globe at 2.95 seconds.
// Settle on its waterline before either silhouette can show through.
const afloat = 2.95;

// Keep the contact point two fifths of the way down the visible sea.
// CR samples its swell at the same depth, including on short screens.
export function waterline(t: number, horizon: number) {
  const surface = horizon + 0.4 * (1 - horizon);
  return surface + 0.06 * (1 - ease(t, 0.56, 2.2));
}

// Preserve the projected footprint. Only pull an offscreen globe in
// far enough to let the waves rock it without clipping the edges.
function landing(x: number, radius: number, aspect: number) {
  const r = Math.min(radius, 0.16, 0.18 * aspect);
  const edge = (1.25 * r) / aspect;
  return { x: THREE.MathUtils.clamp(x, edge, 1 - edge), radius: r };
}

export function globePose(
  t: number,
  origin: THREE.Vector2,
  radius: number,
  width: number,
  height: number,
  horizon: number,
  clock?: SeaPlayback,
) {
  if (t <= release) return { x: origin.x, y: origin.y, scale: 1, turn: 0 };
  const spot = landing(origin.x, radius, width / height);
  const rollAt = (time: number) => ease(time, 1.64, afloat);
  const radiusAt = (time: number) =>
    THREE.MathUtils.lerp(radius, spot.radius, rollAt(time));
  const floatingY = (time: number) =>
    waterline(time, horizon) - radiusAt(time) * 0.46;
  const fallingY = (time: number) =>
    origin.y + halfGravity * (time - release) ** 2;

  const roll = rollAt(t);
  const r = radiusAt(t);
  let y = fallingY(t);
  if (origin.y >= floatingY(release)) {
    clock?.contact(release);
    // On a low shelf the tide can already be above the stand at release.
    // Let buoyancy lift the globe from that exact position, without a drop.
    y = THREE.MathUtils.lerp(
      origin.y,
      floatingY(t),
      ease(t, release, release + 0.42),
    );
  } else if (y >= floatingY(t)) {
    // Solve for contact from elapsed time so a dropped frame doesn't
    // delay the first bounce.
    let low = release,
      high = t;
    for (let i = 0; i < 15; i++) {
      const mid = (low + high) / 2;
      if (fallingY(mid) < floatingY(mid)) low = mid;
      else high = mid;
    }
    clock?.contact(high);
    const age = t - high;
    // Settle the impact bounce before CR takes over with the live swell.
    const bounce = Math.sin(12 * age) * Math.exp(-3.9 * age) * r * 1.15;
    y = floatingY(t) + bounce * (1 - ease(t, afloat - 0.4, afloat));
  }
  if (clock && clock.diveAt !== null) {
    // Carry the fall velocity into the first dip. A cubic brakes it
    // under water, with zero velocity where CR begins the upswing.
    const phase = Math.min(1, clock.surfacing / DIP_END);
    const depth = Math.max(0, origin.y - floatingY(release));
    const distance = Math.max(0, 1.6 * r - depth);
    const velocity = 2 * halfGravity * (clock.diveAt - release);
    const tangent = Math.min(3 * distance, velocity * DIP_SECONDS);
    y =
      floatingY(t) +
      depth +
      distance * ease(phase, 0, 1) +
      tangent * phase * (1 - phase) ** 2;
  }
  return {
    x: THREE.MathUtils.lerp(origin.x, spot.x, roll),
    y,
    scale: r / Math.max(radius, 0.0001),
    turn: roll * 0.3,
  };
}

// Keep a snapshot of the illuminated room on each piece of real geometry.
// Project before rotating, so the portrait and book covers stay attached
// to their meshes. No edits to the live transforms, rigid bodies or materials.
const pieceVertex = `
uniform vec3 pivot;
uniform vec2 drift;
uniform mat3 spin;
uniform float size, widthScale;
varying vec4 source;
varying vec2 paintUv;
uniform mat3 paintTransform;
void main(){
  paintUv=(paintTransform*vec3(uv,1.)).xy;
  vec4 local=modelViewMatrix*vec4(position,1.);
  source=projectionMatrix*local;
  vec3 arm=spin*(local.xyz-pivot);
  vec3 pos=pivot+arm*size;
  pos.x=pivot.x+(pos.x-pivot.x)*widthScale;
  pos.xy+=vec2(2.,-2.)*drift*(-pivot.z)/vec2(projectionMatrix[0][0],projectionMatrix[1][1]);
  gl_Position=projectionMatrix*vec4(pos,1.);
}`;
const pieceFragment = `
uniform sampler2D plate, owners, paint;
uniform int mapping;
uniform bool textured, plank;
uniform float piece, visibility, brim;
uniform vec3 tint, gain, lift;
varying vec4 source;
varying vec2 paintUv;
bool off(vec2 p){ return any(notEqual(clamp(p,0.,1.),p)); }
// The grass in front of the shelf's feet stays behind.
bool grass(vec3 c){ return plank&&c.g>=c.r*1.08; }
bool mine(vec2 p){
  if(off(p)||abs(texture2D(owners,p).r-piece)>.5/255.) return false;
  return !grass(texture2D(plate,p).rgb);
}
// The nearest lit part of this same piece, or alpha 0.
vec4 nearby(vec2 p){
  vec2 texel=1./vec2(textureSize(owners,0));
  // Where something stood on a board, carry the lit grain across the gap.
  vec4 sum=vec4(0.);
  if(plank) for(int side=-1;side<2;side+=2){
    // Even steps, so a narrow strip of wood between two props still counts.
    float reach=4.;
    for(int i=0;i<64;i++){
      vec2 at=p+vec2(float(side)*reach*texel.x,0.);
      if(mine(at)){
        // Close in on the gap's edge, then step past the shadow beside it, so
        // the whole row takes the same grain.
        float low=reach-4.,high=reach;
        for(int j=0;j<3;j++){
          float mid=.5*(low+high);
          if(mine(p+vec2(float(side)*mid*texel.x,0.))) high=mid; else low=mid;
        }
        vec2 past=p+vec2(float(side)*(high+7.)*texel.x,0.);
        sum+=vec4(texture2D(plate,mine(past)?past:at).rgb,1.)/high;
        break;
      }
      reach+=4.;
    }
  }
  if(sum.a>0.) return vec4(sum.rgb/sum.a,1.);
  // A cut edge misses its own pixel by one or two.
  for(int i=0;i<16;i++){
    float a=.7854*float(i);
    vec2 at=p+vec2(cos(a),sin(a))*texel*(i<8?1.2:2.4);
    if(mine(at)) return vec4(texture2D(plate,at).rgb,1.);
  }
  return vec4(0.);
}
vec3 bare(){
  vec3 color=tint;
  if(textured) color*=texture2D(paint,paintUv).rgb;
  return .65*sqrt(max(color,vec3(0.)));
}
void main(){
  // Read outside any branch. At a branch's edge the GPU can't tell how fine a
  // copy of the paint to read, and leaves a grey dashed line.
  vec3 own=bare();
  if(mapping>0){
    vec3 seen=texture2D(plate,.5+.5*source.xy/source.w).rgb;
    gl_FragColor=mapping==1?vec4(piece,0.,0.,1.):mapping==2?vec4(own,1.)
      :vec4(seen,grass(seen)?0.:1.);
    return;
  }
  if(visibility<=0.||1.-gl_FragCoord.y/float(textureSize(owners,0).y)>brim) discard;
  vec2 p=.5+.5*source.xy/source.w;
  // Use the lit room only where this piece was visible. Newly exposed
  // faces get their own material, never the cover of the book in front.
  vec3 ink;
  vec4 near;
  if(mine(p)){
    ink=texture2D(plate,p).rgb;
  }else if((near=nearby(p)).a>0.){
    ink=near.rgb;
  }else{
    ink=own;
    // What was off the screen was lit like the part that showed.
    if(off(p)) ink=clamp(ink*gain+lift,0.,1.);
  }
  gl_FragColor=vec4(ink*(gl_FrontFacing?1.:.63),1.)*visibility;
}`;

/** Something going through the surface. All in shares of the window's height,
 * except `x`, a share of its width. */
export type Plunge = {
  x: number;
  /** Half its width. */
  half: number;
  /** Where the water stands there. */
  line: number;
  depth: number;
  /** How far it went down in this frame. Less than zero on the way up. */
  moved: number;
  /** It has just touched the water, or just gone under. */
  touch: "in" | "under" | null;
};

/** How finely the room's light on each piece is measured. */
const LIGHT_SIZE = 96;

export function makeShelf(
  scene: THREE.Scene,
  eye: THREE.Camera,
  plate: THREE.Texture,
  clock?: SeaPlayback,
  plunge?: (event: Plunge) => void,
) {
  const mark = scene.getObjectByName(landmark + "coordination-globe");
  const shelf = new THREE.Scene();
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
      // The big plant stands behind the shelf, and goes down with it.
      if (n.name === "stacks-monstera-anchor") {
        add("monstera", mesh);
        return;
      }
      if (!n.name.startsWith(landmark)) continue;
      const key = n.name.slice(landmark.length);
      if (key !== "large-plant")
        add(key === "globe" && !ball ? "stand" : key, mesh);
      return;
    }
  });
  const updates: Array<
    (t: number, w: number, h: number, horizon: number) => void
  > = [];
  const materials: THREE.ShaderMaterial[] = [];
  /** 1 marks whose pixel each one is, 2 draws the paint alone and 3 the room's
   * light on it. 0 draws the shelf. */
  const mapping = { value: 1 };
  const lights: Array<{
    round: boolean;
    gain: THREE.Vector3;
    lift: THREE.Vector3;
  }> = [];
  const owners = { value: null as THREE.Texture | null };
  // Keep the globe's screen trajectory fixed for the CR handoff. All
  // pieces use its depth once the loop has collected the whole shelf.
  // Fall back to the boards when the globe hasn't loaded.
  let globe: string | undefined;
  let referenceDepth: number | undefined;
  // Right of the shelf the water meets the plant, further off: from where
  // across the window, and how far down.
  const brim = new THREE.Vector2(0, 2);
  for (const [name, meshes] of bodies) {
    const box = new THREE.Box3(),
      local = new THREE.Box3();
    for (const mesh of meshes) {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      local.copy(mesh.geometry.boundingBox!).applyMatrix4(mesh.matrixWorld);
      box.union(local);
    }
    if (box.isEmpty()) continue;
    // The map is eight octants. Rotating their bounding boxes can add
    // over 40% to the radius. Measure in the common axle frame first.
    const axle = meshes[0]?.parent;
    if (name === "globe" && axle?.name === "stacks-spin") {
      box.makeEmpty();
      for (const mesh of meshes) box.union(mesh.geometry.boundingBox!);
      const r =
        box.getSize(new THREE.Vector3()).y *
        0.5 *
        axle.matrixWorld.getMaxScaleOnAxis();
      const point = new THREE.Vector3().setFromMatrixPosition(axle.matrixWorld);
      box.setFromCenterAndSize(point, new THREE.Vector3().setScalar(2 * r));
    }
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
    const edge = new THREE.Vector3();
    if (board)
      brim.x =
        0.53 + 0.5 * edge.set(box.max.x, center.y, box.max.z).project(eye).x;
    // The mark is waiting just left of centre. Let the frame fall on its
    // other side, even if the camera started a little to the right.
    const direction = name === "portrait" || origin.x >= 0.5 ? 1 : -1;
    const depth = -pivot.z;
    if (ball) {
      referenceDepth = depth;
      // Send the captured fractions before the screen-edge clamp. Both
      // renderers then fit them to the current viewport, even on rotation.
      const x = THREE.MathUtils.clamp(Math.round(origin.x * 1000), 1, 999);
      globe = x + "-" + Math.round(Math.min(radius, 0.16) * 1000);
    } else if (board) referenceDepth ??= depth;
    const uniforms = {
      plate: { value: plate },
      mapping,
      owners,
      visibility: { value: 1 },
      brim: { value: 2 },
      piece: { value: (updates.length + 1) / 255 },
      gain: { value: new THREE.Vector3(1, 1, 1) },
      lift: { value: new THREE.Vector3() },
      pivot: { value: pivot },
      size: { value: 1 },
      widthScale: { value: 1 },
      drift: { value: new THREE.Vector2() },
      spin: { value: new THREE.Matrix3() },
    };
    lights.push({
      round: ball,
      gain: uniforms.gain.value,
      lift: uniforms.lift.value,
    });
    const materialFor = (source: THREE.Material) => {
      const paint =
        "map" in source && source.map instanceof THREE.Texture
          ? source.map
          : null;
      const tint =
        "color" in source && source.color instanceof THREE.Color
          ? source.color
          : new THREE.Color(1, 1, 1);
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          ...uniforms,
          plank: { value: board },
          tint: { value: tint },
          textured: { value: !!paint },
          paint: { value: paint },
          paintTransform: { value: paint?.matrix ?? new THREE.Matrix3() },
        },
        vertexShader: pieceVertex,
        fragmentShader: pieceFragment,
        // The closed sphere needs only its front surface. Draw it last
        // over the opaque props, so its underwater fade reveals the
        // pieces behind it without blending in the back hemisphere.
        side: ball ? THREE.FrontSide : THREE.DoubleSide,
        transparent: ball,
        depthWrite: !ball,
        premultipliedAlpha: ball,
      });
      materials.push(mat);
      return mat;
    };
    for (const original of meshes) {
      const material = Array.isArray(original.material)
        ? original.material.map(materialFor)
        : materialFor(original.material);
      const mesh = new THREE.Mesh(original.geometry, material);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(original.matrixWorld);
      mesh.frustumCulled = false;
      shelf.add(mesh);
    }
    const half =
      ((box.max.x - box.min.x) * eye.projectionMatrix.elements[5]) /
      (-4 * pivot.z);
    // The boards go in one after the other, and everything else at once.
    const parts = (board ? [radius, -radius] : [0]).map((lift) => ({
      lift,
      tall: board ? 0.01 : radius,
      was: null as { y: number; line: number } | null,
    }));
    const foot =
      name === "monstera"
        ? 0.472 - 0.5 * edge.set(center.x, box.min.y, center.z).project(eye).y
        : null;
    if (foot !== null) brim.y = foot;
    const rotation = new THREE.Matrix4(),
      angles = new THREE.Euler();
    updates.push((t, w, h, horizon) => {
      const dt = Math.max(0, t - release);
      const lean = ease(dt, 0, board ? 0.98 : 1.09);
      // Carry the portrait sideways with its neighbours so it cannot
      // overtake the smaller frames while they fall together.
      let dx = direction * lean * (board ? 0.025 : 0.112);
      // Screen drift is inversely proportional to camera depth.
      let dy = halfGravity * dt * dt * ((referenceDepth ?? depth) / depth);
      let turn = board
        ? -0.16 * lean
        : -direction * lean * (name === "portrait" ? 0.72 : 1.3);
      if (ball) {
        const pose = globePose(t, origin, radius, w, h, horizon, clock);
        if (clock && clock.diveAt !== null)
          uniforms.visibility.value = 1 - ease(clock.surfacing, 0.19, DIP_END);
        dx = pose.x - origin.x;
        dy = pose.y - origin.y;
        uniforms.size.value = pose.scale;
        // Match the captured room until it clears, then restore the
        // globe's round outline if the phone rotated during the crossing.
        const projection = eye.projectionMatrix.elements;
        uniforms.widthScale.value = THREE.MathUtils.lerp(
          1,
          (projection[5] / projection[0]) * (h / w),
          ease(t, release, release + 0.35),
        );
        turn = pose.turn;
      }
      // The plant stands further off, so the water meets it higher up, above
      // the grass it stood in.
      if (foot !== null) uniforms.brim.value = foot + 0.012;
      const line = foot ?? waterline(t, horizon);
      for (const part of parts) {
        const y = origin.y + part.lift + dy;
        // The water rises too, so each place goes with the line of its frame.
        const was = part.was ?? { y, line };
        part.was = { y, line };
        if (dt <= 0 || !plunge) continue;
        const low = y + part.tall;
        const top = y - part.tall;
        if (low < line || was.y - part.tall > was.line) continue;
        const enters = was.y + part.tall < was.line;
        const closes = top > line;
        const moved = y - was.y;
        const event = { x: origin.x + dx, half, line, depth, moved };
        if (enters || !closes) plunge({ ...event, touch: enters ? "in" : null });
        // A thin board can do both between two frames.
        if (closes)
          plunge({ ...event, moved: enters ? 0 : moved, touch: "under" });
      }
      uniforms.drift.value.set(dx, dy);
      angles.set(lean * (board ? 0.44 : 0.34), lean * direction * 0.52, turn);
      uniforms.spin.value.setFromMatrix4(
        rotation.makeRotationFromEuler(angles),
      );
    });
  }
  // Nothing waits for this. The first hidden part shows seconds later.
  async function readLight(
    gl: THREE.WebGLRenderer,
    small: THREE.WebGLRenderTarget,
  ) {
    const each = LIGHT_SIZE * LIGHT_SIZE * 4;
    const pixels = new Uint8Array(each * 3);
    try {
      await gl.readRenderTargetPixelsAsync(
        small,
        0,
        0,
        LIGHT_SIZE,
        LIGHT_SIZE * 3,
        pixels,
      );
    } catch {
      // The context is gone. Hidden parts keep their bare paint.
      return;
    } finally {
      small.dispose();
    }
    const [owner, bare, lit] = [0, 1, 2].map((n) =>
      pixels.subarray(n * each, (n + 1) * each),
    ) as [Uint8Array, Uint8Array, Uint8Array];
    // The rim of a ball is darker than the rest, so it says too little about
    // itself and nothing about the other props.
    for (let at = 0; at < owner.length; at += 4)
      if (lights[owner[at]! - 1]?.round) owner[at] = 0;
    matchLight(bare, lit, owner, lights.length).forEach((light, i) => {
      if (lights[i]!.round) return;
      lights[i]!.gain.fromArray(light.gain);
      lights[i]!.lift.fromArray(light.lift);
    });
  }
  return {
    shelf,
    globe,
    brim,
    captureOwners(gl: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget) {
      if (!mapping.value) return;
      gl.setRenderTarget(target);
      gl.clear();
      gl.render(shelf, eye);
      // Three small pictures, one above the other: whose, bare paint, lit.
      const small = new THREE.WebGLRenderTarget(LIGHT_SIZE, LIGHT_SIZE * 3);
      small.scissorTest = true;
      for (const stage of [1, 2, 3]) {
        const from = (stage - 1) * LIGHT_SIZE;
        mapping.value = stage;
        small.viewport.set(0, from, LIGHT_SIZE, LIGHT_SIZE);
        small.scissor.copy(small.viewport);
        gl.setRenderTarget(small);
        gl.clear();
        gl.render(shelf, eye);
      }
      gl.setRenderTarget(null);
      void readLight(gl, small);
      mapping.value = 0;
      owners.value = target.texture;
    },
    update(t: number, w: number, h: number, horizon: number) {
      for (const update of updates) update(t, w, h, horizon);
    },
    dispose() {
      for (const m of materials) m.dispose();
    },
  };
}

/** Pushes the sea aside under something going into it, all along its width. */
function dent(sea: Swell, event: Plunge, aspect: number) {
  const { half, line, moved, touch } = event;
  const middle = sea.place(event.x, line, aspect);
  const wide = half * middle.tall;
  // Never one clean ring: a scatter of dents, each its own size.
  const usual = Math.min(Math.max(1.6, wide), 0.95 / sea.cell);
  const count = Math.max(2, Math.round((1.6 * wide) / usual));
  // Water closing over it jumps back up.
  const depth = moved * 20 + (touch === "under" ? -0.5 : 0);
  for (let n = 0; n < count; n++) {
    const radius = usual * (0.5 + 0.8 * Math.random());
    const along = 2 * ((n + Math.random()) / count) - 1;
    sea.push(
      middle.column + along * Math.max(0, wide - 0.5 * radius),
      middle.row + (Math.random() - 0.5) * 2.6 * usual,
      radius,
      depth * radius * sea.cell * (0.5 + Math.random()),
      (touch ? 0.5 : Math.min(0.035, Math.abs(moved) * 2)) *
        Math.random() *
        (half > 0.3 ? 0.5 : 1.4),
    );
  }
}

/** A copy of what is on screen now. */
function copyScreen(gl: THREE.WebGLRenderer) {
  const buffer = gl.getDrawingBufferSize(new THREE.Vector2());
  const copy = new THREE.FramebufferTexture(buffer.x, buffer.y);
  copy.minFilter = copy.magFilter = THREE.LinearFilter;
  gl.copyFramebufferToTexture(copy);
  return copy;
}

/** The room with the glass globe still in it, from the frame on screen now. */
export function keepWhole(
  gl: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
): WholeGlobe {
  return { picture: copyScreen(gl), ball: findBall(scene, camera) };
}

/** `whole` is from a frame earlier. The tide takes it over and disposes of it. */
export function createTide(
  gl: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  frame: GlassFrame,
  clock?: SeaPlayback,
  whole?: WholeGlobe,
) {
  const samples = breakSamples(gl);
  // Without it the globe would just vanish. The poster is better than that.
  if (samples === null) throw new Error("This device can't draw the break");
  const buffer = gl.getDrawingBufferSize(new THREE.Vector2());
  const room = copyScreen(gl);
  const eye = camera.clone();
  eye.matrix.copy(camera.matrixWorld);
  eye.matrixAutoUpdate = false;
  eye.updateMatrixWorld(true);
  const falling: Plunge[] = [];
  const props = makeShelf(scene, eye, room, clock, (event) =>
    falling.push(event),
  );
  const glass = liftGlass(scene, eye);
  const k = Math.min(1, 1600 / Math.max(buffer.x, buffer.y));
  const layer = new THREE.WebGLRenderTarget(
    Math.round(buffer.x * k),
    Math.round(buffer.y * k),
  );
  layer.depthTexture = new THREE.DepthTexture(layer.width, layer.height);
  const globe = whole
    ? createBreak(
        scene,
        eye,
        whole,
        layer.depthTexture,
        layer.width,
        layer.height,
        samples,
        frame.image,
      )
    : null;
  // One depth-tested ID pass at rest separates overlapping props before
  // they move. Keep it on the GPU and sample without interpolating IDs.
  const owners = new THREE.WebGLRenderTarget(layer.width, layer.height, {
    format: THREE.RedFormat,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });
  const day = frame.image.endsWith("/sun.webp");
  // The small copy is here already. The page has asked for the full one.
  const pictures: THREE.Texture[] = [];
  const show = (url: string) => {
    const picture = new THREE.TextureLoader().load(url, () => {
      if (pictures.indexOf(picture) >= pictures.indexOf(uniforms.uSea.value!))
        uniforms.uSea.value = picture;
    });
    picture.minFilter = THREE.LinearMipmapLinearFilter;
    pictures.push(picture);
  };
  let swell: Swell | null = null;
  let sheet: ReturnType<Swell["picture"]> | null = null;
  let last = 0;
  const uniforms = {
    plate: { value: room },
    objects: { value: layer.texture },
    time: { value: 0 },
    afloat: { value: 0 },
    water: { value: 0.76 },
    brim: { value: props.brim },
    horizon: { value: 0.5 },
    uLive: { value: 0 },
    uSea: { value: null as THREE.Texture | null },
    uCover: { value: new THREE.Vector2(1, 1) },
    uSwell: { value: null as THREE.Texture | null },
    uSheet: { value: new THREE.Vector4() },
    // Sunlit foam, or moonlit.
    uGlint: {
      value: day
        ? new THREE.Vector3(0.93, 0.97, 1)
        : new THREE.Vector3(0.42, 0.48, 0.58),
    },
    // Where the spill comes down, and the flood starts.
    uSource: {
      value: new THREE.Vector2(
        frame.x / window.innerWidth,
        frame.y / window.innerHeight + 0.12,
      ),
    },
    aspect: { value: 1 },
  };
  if (globe) uniforms.uSource.value.copy(globe.source);
  show(day ? seaPreview.sun : seaPreview.moon);
  show(frame.image);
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
    globe: props.globe,
    draw(t: number, handoff: number) {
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
      uniforms.afloat.value = handoff;
      uniforms.aspect.value = w / h;
      const line = waterline(t, horizon);
      const aspect = w / h;
      uniforms.water.value = line;
      uniforms.horizon.value = horizon;
      uniforms.uLive.value = clock?.live ?? 0;
      uniforms.uCover.value.set(
        Math.min(1, aspect / SEA_ASPECT),
        Math.min(1, SEA_ASPECT / aspect),
      );
      if (swell?.horizon !== horizon || swell.aspect !== aspect) {
        // A turned phone starts again with a flat sea.
        sheet?.texture.dispose();
        swell = new Swell(aspect, horizon);
        sheet = swell.picture();
        uniforms.uSwell.value = sheet.texture;
        uniforms.uSheet.value.set(
          swell.columns,
          swell.rows,
          swell.cell,
          swell.near,
        );
      }
      const sea = swell;
      const oldAlpha = gl.getClearAlpha(),
        oldAuto = gl.autoClear,
        oldTarget = gl.getRenderTarget();
      gl.getClearColor(clear);
      try {
        gl.autoClear = false;
        gl.setClearColor(0, 0);
        if (handoff < 1) {
          props.captureOwners(gl, owners);
          props.update(t, w, h, horizon);
          for (const event of falling.splice(0)) {
            dent(sea, event, aspect);
            if (event.touch || event.moved > 0)
              globe?.splash(event, aspect);
          }
          sea.run(((t - last) * TIDE_MS_PER_SECOND) / 1000);
          sheet?.update();
          last = t;
          gl.setRenderTarget(layer);
          gl.clear();
          gl.render(props.shelf, eye);
        }
        const breaking = globe?.playing(t) ? globe : null;
        gl.setRenderTarget(breaking?.frame ?? null);
        gl.clear();
        if (handoff < 1) gl.render(screen, lens);
        breaking?.draw(gl, t, aspect, line, (x, y, weight) => {
          const { column, row } = sea.place(x, y, aspect);
          // Some push down and some splash up. All one way, a pour would dig a
          // dish that mirrors the sky as a white disc.
          const way = Math.random() < 0.5 ? -1 : 1;
          sea.push(
            column,
            row,
            (1.1 + weight) * (0.7 + 0.6 * Math.random()),
            0.05 * weight * way,
            0.018 * weight,
          );
        });
        // The picture of the whole globe has the mark in it.
        if (!breaking || t >= BREAK_AT) glass?.(gl, t);
      } finally {
        gl.setClearColor(clear, oldAlpha);
        gl.autoClear = oldAuto;
        gl.setRenderTarget(oldTarget);
      }
    },
    dispose() {
      globe?.dispose();
      whole?.picture.dispose();
      owners.dispose();
      sheet?.texture.dispose();
      for (const picture of pictures) picture.dispose();
      layer.depthTexture?.dispose();
      layer.dispose();
      room.dispose();
      props.dispose();
      material.dispose();
      quad.geometry.dispose();
    },
  };
}
