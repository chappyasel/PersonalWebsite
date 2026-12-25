import * as THREE from "three";

import { ABOUT_LANDMARK_NODE_PREFIX as landmark } from "./aboutBootComposition";
import { liftGlass } from "./coordinationGlassFlight";
import {
  DIP_END,
  DIP_SECONDS,
  type GlassFrame,
  type SeaPlayback,
} from "./coordinationHandoff";
import {
  SHELF_RELEASE as release,
  waterFragment,
} from "./coordinationTideWater";

const ease = THREE.MathUtils.smoothstep;
// Half the acceleration, in viewport heights per squared shader second
// at the globe's depth. The shader clock already applies slow motion.
const halfGravity = 1.55;
const GLASS_TINT = new THREE.Color(0.2, 0.36, 0.62);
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
uniform bool glass;
uniform vec4 core;
varying vec4 source;
varying vec2 paintUv;
varying vec2 across;
uniform mat3 paintTransform;
void main(){
  paintUv=(paintTransform*vec3(uv,1.)).xy;
  vec4 local=modelViewMatrix*vec4(position,1.);
  source=projectionMatrix*local;
  // A glass ball looks the same whichever way it rolls, and its water stays
  // level. Carry its middle round with its stand, but never turn its picture.
  across=(local.xy-core.xy)/core.w;
  vec3 arm=glass?spin*(core.xyz-pivot)+local.xyz-core.xyz:spin*(local.xyz-pivot);
  vec3 pos=pivot+arm*size;
  pos.x=pivot.x+(pos.x-pivot.x)*widthScale;
  pos.xy+=vec2(2.,-2.)*drift*(-pivot.z)/vec2(projectionMatrix[0][0],projectionMatrix[1][1]);
  gl_Position=projectionMatrix*vec4(pos,1.);
}`;
const pieceFragment = `
uniform sampler2D plate, owners, paint;
uniform bool mapping, textured, glass, plank;
uniform float piece, visibility, seaBehind;
uniform vec3 tint;
varying vec4 source;
varying vec2 paintUv;
varying vec2 across;
bool mine(vec2 p){
  return abs(texture2D(owners,p).r-piece)<.5/255.&&all(equal(clamp(p,0.,1.),p));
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
void main(){
  if(mapping){
    gl_FragColor=vec4(piece,0.,0.,1.);
    return;
  }
  if (visibility <= 0.) discard;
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
    vec3 color=tint;
    if(textured) color*=texture2D(paint,paintUv).rgb;
    ink=.65*sqrt(max(color,vec3(0.)));
  }
  float solid=visibility;
  // Through the air in the glass, show what is behind it now, not the room
  // that was there. Its water and rim stay as they were lit.
  if(glass) solid*=1.-.62*seaBehind*(1.-smoothstep(.72,.93,length(across)))*smoothstep(-.2,-.08,across.y);
  gl_FragColor=vec4(ink*(gl_FrontFacing?1.:.63),1.)*solid;
}`;

export function makeShelf(
  scene: THREE.Scene,
  eye: THREE.Camera,
  plate: THREE.Texture,
  clock?: SeaPlayback,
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
      if (key !== "large-plant")
        add(key === "globe" && !ball ? "stand" : key, mesh);
      return;
    }
  });
  const updates: Array<
    (t: number, w: number, h: number, horizon: number) => void
  > = [];
  const materials: THREE.ShaderMaterial[] = [];
  const mapping = { value: true };
  const owners = { value: null as THREE.Texture | null };
  // Keep the globe's screen trajectory fixed for the CR handoff. All
  // pieces use its depth once the loop has collected the whole shelf.
  // Fall back to the boards when the globe hasn't loaded.
  // The glass globe on screen: its middle, and its radius across and
  // down as shares of the captured picture.
  const calm = new THREE.Vector4(0, 0, 0, 0);
  let globe: string | undefined;
  let referenceDepth: number | undefined;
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
      piece: { value: (updates.length + 1) / 255 },
      pivot: { value: pivot },
      size: { value: 1 },
      widthScale: { value: 1 },
      drift: { value: new THREE.Vector2() },
      spin: { value: new THREE.Matrix3() },
      seaBehind: { value: 0 },
    };
    const materialFor = (source: THREE.Material, original: THREE.Mesh) => {
      const glass = name === "coordination-globe" && source.transparent;
      const core = new THREE.Vector4(0, 0, 0, 1);
      if (glass) {
        const middle = new THREE.Vector3()
          .setFromMatrixPosition(original.matrixWorld)
          .applyMatrix4(eye.matrixWorldInverse);
        original.geometry.computeBoundingSphere();
        const reach =
          original.geometry.boundingSphere!.radius *
          original.matrixWorld.getMaxScaleOnAxis();
        core.set(middle.x, middle.y, middle.z, reach);
        const scale = eye.projectionMatrix.elements;
        const size = reach / (-2 * middle.z);
        middle.applyMatrix4(eye.projectionMatrix);
        calm.set(
          0.5 + middle.x * 0.5,
          0.5 - middle.y * 0.5,
          size * scale[0],
          size * scale[5],
        );
      }
      const clear = ball || glass;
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
          glass: { value: glass },
          plank: { value: board },
          core: { value: core },
          tint: { value: glass ? GLASS_TINT : tint },
          textured: { value: !!paint },
          paint: { value: paint },
          paintTransform: { value: paint?.matrix ?? new THREE.Matrix3() },
        },
        vertexShader: pieceVertex,
        fragmentShader: pieceFragment,
        // The closed sphere needs only its front surface. Draw it last
        // over the opaque props, so its underwater fade reveals the
        // pieces behind it without blending in the back hemisphere.
        side: clear ? THREE.FrontSide : THREE.DoubleSide,
        transparent: clear,
        depthWrite: !clear,
        premultipliedAlpha: clear,
      });
      materials.push(mat);
      return mat;
    };
    for (const original of meshes) {
      const material = Array.isArray(original.material)
        ? original.material.map((source) => materialFor(source, original))
        : materialFor(original.material, original);
      const mesh = new THREE.Mesh(original.geometry, material);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(original.matrixWorld);
      mesh.frustumCulled = false;
      shelf.add(mesh);
    }
    const hit = ball ? impacts[0] : !board ? impacts[++drops] : undefined;
    const rotation = new THREE.Matrix4(),
      angles = new THREE.Euler();
    updates.push((t, w, h, horizon) => {
      const dt = Math.max(0, t - release);
      uniforms.seaBehind.value = ease(t, 0.2, 1.1);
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
    globe,
    calm,
    impacts,
    captureOwners(gl: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget) {
      if (!mapping.value) return;
      gl.setRenderTarget(target);
      gl.clear();
      gl.render(shelf, eye);
      mapping.value = false;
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

export function createTide(
  gl: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  frame: GlassFrame,
  clock?: SeaPlayback,
) {
  const buffer = gl.getDrawingBufferSize(new THREE.Vector2());
  const room = new THREE.FramebufferTexture(buffer.x, buffer.y);
  room.minFilter = room.magFilter = THREE.LinearFilter;
  gl.copyFramebufferToTexture(room);
  const eye = camera.clone();
  eye.matrix.copy(camera.matrixWorld);
  eye.matrixAutoUpdate = false;
  eye.updateMatrixWorld(true);
  const props = makeShelf(scene, eye, room, clock);
  const glass = liftGlass(scene, eye);
  const k = Math.min(1, 1600 / Math.max(buffer.x, buffer.y));
  const layer = new THREE.WebGLRenderTarget(
    Math.round(buffer.x * k),
    Math.round(buffer.y * k),
  );
  // One depth-tested ID pass at rest separates overlapping props before
  // they move. Keep it on the GPU and sample without interpolating IDs.
  const owners = new THREE.WebGLRenderTarget(layer.width, layer.height, {
    format: THREE.RedFormat,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });
  const uniforms = {
    plate: { value: room },
    objects: { value: layer.texture },
    time: { value: 0 },
    afloat: { value: 0 },
    water: { value: 0.76 },
    origin: {
      value: new THREE.Vector2(
        frame.x / window.innerWidth,
        frame.y / window.innerHeight,
      ),
    },
    aspect: { value: 1 },
    calm: { value: props.calm },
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
      uniforms.water.value = waterline(t, horizon);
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
          gl.setRenderTarget(layer);
          gl.clear();
          gl.render(props.shelf, eye);
        }
        gl.setRenderTarget(null);
        gl.clear();
        if (handoff < 1) gl.render(screen, lens);
        glass?.(gl, t);
      } finally {
        gl.setClearColor(clear, oldAlpha);
        gl.autoClear = oldAuto;
        gl.setRenderTarget(oldTarget);
      }
    },
    dispose() {
      owners.dispose();
      layer.dispose();
      room.dispose();
      props.dispose();
      material.dispose();
      quad.geometry.dispose();
    },
  };
}
