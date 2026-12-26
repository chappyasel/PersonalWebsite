import * as THREE from "three";

import type { GlobeSea } from "./coordinationSea";
import { SEA_GLOBE_RADIUS } from "./coordinationSeaGeometry";
import { seeded } from "./coordinationShards";
import {
  BREAK_AT,
  CRACK_AT,
  FLOOR,
  Spill,
  measureBoard,
} from "./coordinationSpill";

// Draws the globe breaking over the crossing's frame (coordinationTide.ts).
// The water and the glass bend what is behind them, so each is first drawn as
// a map of how it bends the light, and one last pass looks through both at the
// finished frame. The page's own sea shows through wherever that frame is clear.

/** The part of the globe the crossing hides and breaks. The stand stays. */
export const GLOBE_NAME = "cr-globe";
/** Its water, level with the room, carrying its `sea`. */
export const WATER_NAME = "cr-water";
/** The pieces are gone or under water by now, and the pass stops. */
const OVER_AT = 1.75;

const DROP_RADIUS = 0.0135;

const dropVertex = /* glsl */ `
  uniform float uSize,uTall,uSea;
  attribute vec3 speed;
  attribute float girth;
  varying float vFast,vLong,vShare;
  varying vec2 vWay;
  void main(){
    vec4 eye=modelViewMatrix*vec4(position,1.);
    gl_Position=projectionMatrix*eye;
    // A falling drop is drawn along its path, thinner the faster it goes.
    vec2 way=(modelViewMatrix*vec4(speed,0.)).xy;
    float fast=length(way);
    vWay=fast>1e-4?way/fast:vec2(0.,1.);
    vLong=1.+1.7*smoothstep(.5,2.6,length(speed));
    // It breaks up as it falls, and the rising sea takes it.
    float fallen=clamp((${(FLOOR - 0.03).toFixed(4)}-position.y)/.42,0.,1.);
    vShare=1.-smoothstep(.55,1.,fallen)*uSea;
    float size=uSize*girth*mix(1.,.62,fallen)*step(.01,vShare);
    gl_PointSize=max(1.5,size*vLong*projectionMatrix[1][1]*uTall/gl_Position.w);
    vFast=smoothstep(.9,2.8,length(speed));
  }
`;
// Behind something on the shelf, or past the edge of the picture.
const HIDDEN = /* glsl */ `
  uniform sampler2D uDepth;
  uniform vec2 uGrid;
  bool hidden(){
    return texture2D(uDepth,gl_FragCoord.xy/uGrid).r<gl_FragCoord.z;
  }
`;
const dropFragment = /* glsl */ `
  ${HIDDEN}
  varying float vFast,vLong,vShare;
  varying vec2 vWay;
  void main(){
    vec2 p=(gl_PointCoord*2.-1.)*vec2(1.,-1.);
    p=vec2(dot(p,vec2(vWay.y,-vWay.x))*vLong*sqrt(sqrt(vLong)),dot(p,vWay));
    float w=max(0.,1.-dot(p,p));
    if(w<=0.||hidden())discard;
    w*=w*vShare;
    gl_FragColor=vec4(w,w*vFast,0.,0.);
  }
`;

const glassVertex = /* glsl */ `
  attribute float rim,reach;
  varying float vRim,vReach;
  varying vec3 vNormal,vEye;
  void main(){
    vec4 eye=modelViewMatrix*vec4(position,1.);
    vRim=rim; vReach=reach;
    vNormal=normalMatrix*normal; vEye=eye.xyz;
    gl_Position=projectionMatrix*eye;
  }
`;
// Red and green say which way the glass bends the view, blue is the light on
// it, and alpha is how much of it there is.
const glassFragment = /* glsl */ `
  ${HIDDEN}
  uniform float uCrack,uLoose,uFade;
  varying float vRim,vReach;
  varying vec3 vNormal,vEye;
  void main(){
    if(hidden())discard;
    vec3 n=normalize(vNormal),e=normalize(-vEye);
    if(dot(n,e)<0.)n=-n;
    float facing=dot(n,e);
    vec2 inward=vec2(dFdx(vRim),dFdy(vRim));
    float wide=max(length(inward),.0001);
    float seam=1.-smoothstep(wide*.35,wide*1.35,vRim);
    float lip=1.-smoothstep(0.,.0045,vRim);
    // A cut edge flares only where it faces a light.
    float caught=pow(.5+.5*dot(inward/wide,normalize(vec2(.6,-.8))),3.);
    float cracked=1.-smoothstep(uCrack-.12,uCrack,vReach);
    // The newest end of a crack is brightest.
    float fresh=smoothstep(uCrack-.7,uCrack-.1,vReach);
    vec3 r=reflect(-e,n);
    float key=pow(max(0.,dot(r,normalize(vec3(-.55,.62,.56)))),22.);
    float sky=smoothstep(.1,.95,r.y*.7+r.z*.3);
    float rim=pow(1.-facing,3.);
    float crack=seam*cracked*(.3+.45*caught+.35*fresh);
    float loose=seam*(.1+.75*caught)+lip*(.04+.16*caught)+key*1.1+sky*.1+rim*.32;
    float light=mix(crack,loose,uLoose);
    gl_FragColor=vec4(n.xy*uLoose*(.6+.8*lip),light,uLoose)*uFade;
  }
`;

const viewFragment = /* glsl */ `
  varying vec2 v;
  uniform sampler2D uFrame,uWhole,uDrops,uGlass;
  uniform vec4 uBall;
  uniform vec2 uTexel;
  uniform float uAspect,uNight,uGlow,uKeep,uFade,uFlash;
  float drops(vec2 p){
    // Rounded off, so a deep pool is as flat as a shallow one.
    float a=texture2D(uDrops,p).r;
    return a/(1.+.22*a);
  }
  void main(){
    vec2 metric=vec2(uAspect,1.);
    vec4 glass=texture2D(uGlass,v);
    vec2 bend=clamp(glass.rg,-1.5,1.5)*.016;

    float thick=drops(v);
    float body=smoothstep(.2,.42,thick)*uFade;
    vec2 e=uTexel*1.6;
    vec2 slope=vec2(drops(v+vec2(e.x,0.))-drops(v-vec2(e.x,0.)),
      drops(v+vec2(0.,e.y))-drops(v-vec2(0.,e.y)));
    vec3 n=normalize(vec3(-slope*1.5,1.));
    bend-=n.xy*.034*body;

    vec4 color=texture2D(uFrame,v+bend/metric);
    if(body>.001){
      vec3 deep=mix(vec3(.05,.33,.72),vec3(.02,.15,.42),uNight);
      vec3 shallow=mix(vec3(.4,.72,.93),vec3(.09,.34,.66),uNight);
      float depth=1.-exp(-thick*.42);
      vec3 blue=mix(shallow,deep,smoothstep(.1,.85,depth));
      float hide=body*mix(.18,.64,depth);
      color=color*(1.-hide)+vec4(blue,1.)*hide;
      // White where it's thrown about.
      float foam=texture2D(uDrops,v).g/max(texture2D(uDrops,v).r,.05);
      float white=body*foam*mix(.3,.2,uNight);
      color=color*(1.-white)+vec4(mix(vec3(.95,.98,1.),vec3(.62,.8,1.),uNight),1.)*white;
      float edge=body*(1.-smoothstep(.42,.95,thick));
      float shine=pow(max(0.,dot(n,normalize(vec3(-.45,.62,.64)))),60.);
      // The top of every fold mirrors the sky.
      float sheen=smoothstep(.15,.8,n.y)*.16;
      float lit=body*(shine*.7+sheen+edge*.1);
      color+=vec4(vec3(.86,.95,1.)*lit,lit);
    }
    // A cool side and a warm one, as on the whole globe.
    float side=clamp(.5+.5*glass.r,0.,1.);
    vec3 tint=mix(vec3(1.,.86,.7),vec3(.72,.88,1.),side);
    float veil=clamp(glass.a,0.,2.)*.05;
    color=color*(1.-veil)+vec4(mix(vec3(.8,.92,1.),vec3(.4,.6,1.),uNight),1.)*veil;
    float light=min(glass.b,1.2)*mix(.8,.92,uNight);
    color+=vec4(tint*light,min(light,1.));

    // Until it breaks, the picture of the whole globe stands in front.
    vec2 q=(v-uBall.xy)/uBall.zw;
    float k=length(q);
    float in1=1.-smoothstep(.985,1.03,k);
    float whole=max(in1*uKeep,(1.-in1)*uGlow*(1.-smoothstep(1.6,2.5,k)));
    vec4 before=vec4(texture2D(uWhole,v).rgb+tint*light*in1,1.);
    color=mix(color,before,whole);
    float flash=uFlash*exp(-k*k*1.5);
    color+=vec4(vec3(.75,.9,1.)*flash,flash);
    gl_FragColor=vec4(min(color.rgb,vec3(1.)),min(color.a,1.));
  }
`;

const additive = {
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneFactor,
  transparent: true,
  depthTest: false,
  depthWrite: false,
} as const;

/** How many samples a pixel the glass can have, or null if this device can't
 * draw to the kind of texture the break needs. */
export function breakSamples(gl: THREE.WebGLRenderer) {
  const context = gl.getContext() as WebGL2RenderingContext;
  if (
    !context.getExtension("EXT_color_buffer_float") &&
    !context.getExtension("EXT_color_buffer_half_float")
  )
    return null;
  const counts = context.getInternalformatParameter(
    context.RENDERBUFFER,
    context.RGBA16F,
    context.SAMPLES,
  ) as Int32Array | null;
  return Math.min(4, Math.max(0, ...(counts ?? [])));
}

/** The room with the globe still in it. */
export type WholeGlobe = {
  picture: THREE.Texture;
  /** Where the ball is in that picture: its middle, and its radius each way.
   * The camera can have moved by the next frame. */
  ball: THREE.Vector4;
};

export function findBall(scene: THREE.Scene, eye: THREE.Camera) {
  const ball = new THREE.Vector4(0, 0, 0, 0);
  const globe = scene.getObjectByName(GLOBE_NAME);
  if (!globe) return ball;
  const middle = new THREE.Vector3().setFromMatrixPosition(globe.matrixWorld);
  const depth = -middle.clone().applyMatrix4(eye.matrixWorldInverse).z;
  const across =
    (SEA_GLOBE_RADIUS * globe.matrixWorld.getMaxScaleOnAxis()) / (2 * depth);
  const lens = eye.projectionMatrix.elements;
  middle.project(eye);
  return ball.set(
    0.5 + middle.x / 2,
    0.5 + middle.y / 2,
    across * lens[0],
    across * lens[5],
  );
}

/** Returns null when the globe isn't on the shelf, and the crossing plays
 * without it. `whole` is the room with the globe still in it, and `depth` that
 * of the crossing's own shelf. */
export function createBreak(
  scene: THREE.Scene,
  eye: THREE.Camera,
  whole: WholeGlobe,
  depth: THREE.Texture,
  width: number,
  height: number,
  samples: number,
) {
  const globe = scene.getObjectByName(GLOBE_NAME);
  const water = scene.getObjectByName(WATER_NAME);
  const sea = water?.userData.sea as GlobeSea | undefined;
  if (!globe || !water || !sea) return null;

  // The globe's size and place, but standing straight, facing as its shelf does.
  const middle = new THREE.Vector3().setFromMatrixPosition(globe.matrixWorld);
  const scale = globe.matrixWorld.getMaxScaleOnAxis();
  let shelf: THREE.Object3D = globe;
  while (
    shelf.parent &&
    !shelf.children.some((o) => o.name.startsWith("shelf-structure:"))
  )
    shelf = shelf.parent;
  const facing = new THREE.Vector3(0, 0, 1).transformDirection(
    shelf.matrixWorld,
  );
  const frame = new THREE.Matrix4().compose(
    middle,
    new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      Math.atan2(facing.x, facing.z),
    ),
    new THREE.Vector3().setScalar(scale),
  );
  const wood = shelf.children.find((o) =>
    o.name.startsWith("shelf-structure:"),
  );
  const board = wood
    ? measureBoard(wood, frame)
    : { left: 0.4, right: 0.4, back: 0.2, front: 0.2 };

  const inverse = frame.clone().invert();
  const carry = inverse.clone().multiply(water.matrixWorld);
  const drops = sea.fluid.at.slice();
  const speed = sea.fluid.speed.slice();
  const point = new THREE.Vector3();
  const swing = new THREE.Matrix3().setFromMatrix4(carry);
  for (let p = 0; p < drops.length; p += 3) {
    point.fromArray(drops, p).applyMatrix4(carry).toArray(drops, p);
    point.fromArray(speed, p).applyMatrix3(swing).toArray(speed, p);
  }
  // The mark comes out up and towards the viewer.
  const blow = new THREE.Vector3()
    .setFromMatrixPosition(eye.matrixWorld)
    .applyMatrix4(inverse)
    .normalize();
  blow.y += 0.45;
  blow.normalize();
  const spill = new Spill(drops, speed, board, blow);

  const dropShape = new THREE.BufferGeometry();
  const dropAt = new THREE.BufferAttribute(spill.fluid.at, 3);
  const dropSpeed = new THREE.BufferAttribute(spill.fluid.speed, 3);
  dropAt.setUsage(THREE.DynamicDrawUsage);
  dropSpeed.setUsage(THREE.DynamicDrawUsage);
  dropShape.setAttribute("position", dropAt);
  dropShape.setAttribute("speed", dropSpeed);
  const random = seeded(11);
  dropShape.setAttribute(
    "girth",
    new THREE.BufferAttribute(
      Float32Array.from(
        { length: spill.fluid.count },
        () => 0.62 + 0.55 * random() ** 1.6,
      ),
      1,
    ),
  );

  const { shards } = spill;
  const glassShape = new THREE.BufferGeometry();
  const glassAt = new THREE.BufferAttribute(
    new Float32Array(shards.corner.length),
    3,
  );
  const glassNormal = new THREE.BufferAttribute(shards.normal.slice(), 3);
  glassAt.setUsage(THREE.DynamicDrawUsage);
  glassNormal.setUsage(THREE.DynamicDrawUsage);
  glassShape.setAttribute("position", glassAt);
  glassShape.setAttribute("normal", glassNormal);
  glassShape.setAttribute("rim", new THREE.BufferAttribute(shards.rim, 1));
  glassShape.setAttribute("reach", new THREE.BufferAttribute(shards.reach, 1));
  glassShape.setIndex(shards.index);
  const lay = () => {
    spill.glass.forEach((piece, i) => {
      const { start, count } = shards.pieces[i]!;
      for (let p = start * 3; p < (start + count) * 3; p += 3) {
        point
          .fromArray(shards.corner, p)
          .applyQuaternion(piece.turn)
          .add(piece.at)
          .toArray(glassAt.array, p);
        point
          .fromArray(shards.normal, p)
          .applyQuaternion(piece.turn)
          .toArray(glassNormal.array, p);
      }
    });
    glassAt.needsUpdate = glassNormal.needsUpdate = true;
  };
  lay();

  // The water is soft to begin with, so half the detail is plenty.
  const dropGrid = new THREE.Vector2(
    Math.ceil(width / 2),
    Math.ceil(height / 2),
  );
  const target = (w: number, h: number, options = {}) =>
    new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      ...options,
    });
  const dropMap = target(dropGrid.x, dropGrid.y);
  const glassMap = target(width, height, { samples });
  const composed = new THREE.WebGLRenderTarget(
    whole.picture.width || width,
    whole.picture.height || height,
    { depthBuffer: false },
  );

  const dropMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uSize: { value: DROP_RADIUS * scale },
      uTall: { value: dropGrid.y },
      uSea: { value: 0 },
      uDepth: { value: depth },
      uGrid: { value: dropGrid },
    },
    vertexShader: dropVertex,
    fragmentShader: dropFragment,
    ...additive,
  });
  const glassMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uDepth: { value: depth },
      uGrid: { value: new THREE.Vector2(width, height) },
      uCrack: { value: 0 },
      uLoose: { value: 0 },
      uFade: { value: 1 },
    },
    vertexShader: glassVertex,
    fragmentShader: glassFragment,
    side: THREE.DoubleSide,
    ...additive,
  });
  const night = (water.userData.night as { value: number } | undefined) ?? {
    value: 0,
  };
  const uniforms = {
    uFrame: { value: composed.texture },
    uWhole: { value: whole.picture },
    uDrops: { value: dropMap.texture },
    uGlass: { value: glassMap.texture },
    uBall: { value: whole.ball },
    uTexel: { value: new THREE.Vector2(1 / dropGrid.x, 1 / dropGrid.y) },
    uAspect: { value: 1 },
    uNight: night,
    uGlow: { value: 1 },
    uKeep: { value: 1 },
    uFade: { value: 1 },
    uFlash: { value: 0 },
  };
  const viewMaterial = new THREE.ShaderMaterial({
    uniforms,
    vertexShader:
      "varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }",
    fragmentShader: viewFragment,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
  });

  const things = new THREE.Scene();
  const waterMesh = new THREE.Points(dropShape, dropMaterial);
  const glassMesh = new THREE.Mesh(glassShape, glassMaterial);
  for (const mesh of [waterMesh, glassMesh]) {
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(frame);
    things.add(mesh);
  }
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), viewMaterial);
  quad.frustumCulled = false;
  const view = new THREE.Scene();
  view.add(quad);
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  return {
    /** Draw the crossing's frame here first while this is true. */
    playing: (t: number) => t < OVER_AT,
    frame: composed,
    draw(gl: THREE.WebGLRenderer, t: number, aspect: number) {
      const { smoothstep } = THREE.MathUtils;
      const loose = t >= BREAK_AT;
      if (loose) {
        spill.runTo(t - BREAK_AT);
        lay();
        dropAt.needsUpdate = dropSpeed.needsUpdate = true;
      }
      const gone = 1 - smoothstep(t, 1.2, 1.7);
      glassMaterial.uniforms.uCrack!.value =
        3.5 * smoothstep(t, CRACK_AT, BREAK_AT - 0.01) ** 0.8;
      glassMaterial.uniforms.uLoose!.value = loose ? 1 : 0;
      glassMaterial.uniforms.uFade!.value = gone;
      dropMaterial.uniforms.uSea!.value = smoothstep(t, 0.35, 0.6);
      uniforms.uAspect.value = aspect;
      uniforms.uFade.value = loose ? gone : 0;
      uniforms.uKeep.value = loose ? 0 : 1;
      uniforms.uGlow.value = 1 - smoothstep(t, BREAK_AT, BREAK_AT + 0.16);
      uniforms.uFlash.value = loose ? 0.5 * Math.exp((BREAK_AT - t) * 34) : 0;

      waterMesh.visible = loose;
      glassMesh.visible = false;
      gl.setRenderTarget(dropMap);
      gl.clear();
      if (loose) gl.render(things, eye);
      waterMesh.visible = false;
      glassMesh.visible = true;
      gl.setRenderTarget(glassMap);
      gl.clear();
      gl.render(things, eye);
      gl.setRenderTarget(null);
      gl.clear();
      gl.render(view, flat);
    },
    dispose() {
      for (const map of [dropMap, glassMap, composed]) map.dispose();
      for (const shape of [dropShape, glassShape, quad.geometry])
        shape.dispose();
      for (const material of [dropMaterial, glassMaterial, viewMaterial])
        material.dispose();
    },
  };
}
