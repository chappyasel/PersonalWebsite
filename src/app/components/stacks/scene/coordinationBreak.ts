import { seaPreview } from "../dom/coordinationSeaPreview";
import * as THREE from "three";

import type { GlobeSea } from "./coordinationSea";
import {
  SEA_GLOBE_BASE_HEIGHT,
  SEA_GLOBE_RADIUS,
} from "./coordinationSeaGeometry";
import { seeded } from "./coordinationShards";
import {
  BREAK_AT,
  CRACK_AT,
  FLOOR,
  Spill,
  Spray,
  measureBoard,
} from "./coordinationSpill";
import type { Plunge } from "./coordinationTide";
import { FLOOD_AT } from "./coordinationTideWater";
import { SHELF_GEOMETRY } from "./shelfGeometry";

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
/** The shape of the sea's pictures, which cover the window. */
export const SEA_ASPECT = 1.6;

const dropVertex = /* glsl */ `
  uniform float uSize,uTall,uStay,uLoose,uSurface,uClock;
  attribute vec3 speed;
  attribute float girth;
  varying float vFast,vLong,vShare,vFine,vSpill;
  varying vec2 vWay;
  void main(){
    vec3 at=position;
    float size=girth;
    if(uLoose<.5){
      // A few large drops fly ahead of the burst.
      float burst=smoothstep(${BREAK_AT},.3,uClock)*(1.-smoothstep(.3,.46,uClock));
      float stray=burst*smoothstep(1.162,1.17,girth);
      at+=vec3(.36*position.x,.02,.36*position.z)*stray;

      const float board=${FLOOR.toFixed(4)};
      float below=board-position.y;
      float fall=clamp(below/max(.001,board-uSurface),0.,1.);
      vSpill=1.-fall;
      // Water spreads flat along the board and stand.
      float gap=min(abs(below),abs(below+${SEA_GLOBE_BASE_HEIGHT.toFixed(4)}));
      float film=(1.-smoothstep(.002,.014,gap))*(1.-smoothstep(.22,.63,abs(speed.y)));
      // Follow each fold back to the lip.
      float lip=smoothstep(0.,.01,below);
      float drain=smoothstep(.57,.85,uClock);
      float spread=1.65*(1.-drain);
      float x=position.x/(1.+spread*max(below,0.));
      float time=uClock-sqrt(2.*max(below,0.)/9.81);
      float fold=125.*x+1.6*sin(37.*x)+2.*time;
      float flow=smoothstep(-.74,1.2,
        sin(fold)+.73*sin(51.*x-5.*time)+.6*sin(319.*x-15.*time)-drain);
      // Thin folds tear first.
      float thin=fall-.2*flow;
      float tear=max(drain,smoothstep(.15,.55,thin));
      float tip=smoothstep(.9,1.3,thin+.6*girth);
      float run=1.-smoothstep(.8,1.15,time);
      vWay=normalize(mix(vec2(spread*x,-1.),vec2(x<0.?-1.:1.,0.),film));
      float width=mix(1.2-.9*fall,.7,stray);
      width=mix(width,mix(.3,.5*girth*girth,tip),tear);
      float stretch=mix(3.*girth/width,1.5,tip);
      vLong=mix(mix(1.,stretch,lip),2.,film);
      size=mix(width*run,1.04*girth,film);
      // Gather trickles at the folds and keep their tops below the lip.
      float hanging=smoothstep(0.,.5,drain)*smoothstep(0.,.003,below);
      at.x+=.007*cos(fold)*hanging;
      at.y-=max(0.,${DROP_RADIUS}*(size*vLong+1.)-below)*hanging;

      float feed=.15+.42*smoothstep(.42,.8,uClock);
      float weight=mix(.15,feed*(.4*(1.-drain)+flow),lip);
      weight=mix(weight,feed*smoothstep(.8,1.1,girth),tip);
      vShare=mix(mix(weight*run,.87,stray),.068*uStay,film);
      vFast=1.-film;
    }
    gl_Position=projectionMatrix*(modelViewMatrix*vec4(at,1.));
    if(uLoose>=.5){
      vec2 way=(modelViewMatrix*vec4(speed,0.)).xy;
      float fast=length(way);
      vWay=fast>1e-4?way/fast:vec2(0.,1.);
      vLong=1.+1.3*smoothstep(.05,.6,fast*projectionMatrix[1][1]/(2.*gl_Position.w));
      vShare=uStay;
      vSpill=0.;
      vFast=mix(smoothstep(.9,2.8,length(speed)),1.,.8);
    }
    // Fine spray is only white. The few big drops of it are water.
    vFine=uLoose*(1.-smoothstep(1.3,1.7,girth));
    gl_PointSize=max(1.5,uSize*size*vLong*projectionMatrix[1][1]*uTall/gl_Position.w);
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
  varying float vFast,vLong,vShare,vFine,vSpill;
  varying vec2 vWay;
  void main(){
    vec2 p=(gl_PointCoord*2.-1.)*vec2(1.,-1.);
    p=vec2(dot(p,vec2(vWay.y,-vWay.x))*vLong*sqrt(sqrt(vLong)),dot(p,vWay));
    float w=max(0.,1.-dot(p,p));
    if(w<=0.||hidden())discard;
    w*=w*vShare;
    gl_FragColor=vec4(vec2(w,w*vFast)*(1.-vFine),w*vFine,w*vSpill);
  }
`;

const glassVertex = /* glsl */ `
  attribute float rim,reach;
  attribute vec3 cant;
  varying float vRim,vReach;
  varying vec3 vNormal,vEye,vCant,vAt;
  void main(){
    vec4 eye=modelViewMatrix*vec4(position,1.);
    vRim=rim; vReach=reach; vCant=cant; vAt=position;
    vNormal=normalMatrix*normal; vEye=eye.xyz;
    gl_Position=projectionMatrix*eye;
  }
`;
// Red and green say which way the glass bends the view, blue is the light on
// it, and alpha is how much light it keeps back.
const glassFragment = /* glsl */ `
  ${HIDDEN}
  uniform float uCrack,uLoose,uFade;
  varying float vRim,vReach;
  varying vec3 vNormal,vEye,vCant,vAt;
  void main(){
    if(hidden())discard;
    vec3 n=normalize(vNormal),e=normalize(-vEye);
    float front=step(0.,dot(n,e));
    n*=2.*front-1.;
    float facing=dot(n,e);
    float wide=max(length(vec2(dFdx(vRim),dFdy(vRim))),.00001);
    vec3 r=reflect(-e,n);
    // The lamp on one side and the sky on the other.
    float key=pow(max(0.,dot(r,normalize(vec3(-.55,.6,.58)))),26.);
    float fill=pow(max(0.,dot(r,normalize(vec3(.7,.35,.62)))),14.);
    float rim=pow(1.-facing,3.);
    if(uLoose<.5){
      // Still in one ball. A crack is a hair, lit only where it turns to the
      // light, and each piece sits a little out of true.
      if(vCant.z>.5)discard;
      float cracked=1.-smoothstep(uCrack-.1,uCrack,vReach);
      float seam=1.-smoothstep(wide*.15,wide*.95,vRim);
      float lit=.5+.5*sin(vAt.x*173.+3.*sin(vAt.y*131.)+vAt.z*90.);
      float crush=exp(-vReach*vReach*30.);
      float near=mix(.22,1.,front);
      float light=seam*(.08+.7*lit*lit+.5*crush)+front*(key*.35+crush*.1);
      gl_FragColor=vec4(vCant.xy*front*.8,light*near,front*(seam*.3+.04))*cracked;
      return;
    }
    if(vCant.z>.5){
      // The cut face. It's either bright or dark, hardly ever between, and
      // can't be seen at all until its piece has let go and moved off.
      float open=vCant.z-1.;
      float flash=.05+.9*key+.5*fill+.22*smoothstep(.6,.95,r.y);
      gl_FragColor=vec4(n.xy*1.1,flash,.34)*open*uFade;
      return;
    }
    float lip=1.-smoothstep(wide*.4,wide*1.3,vRim);
    float glance=smoothstep(.2,.9,r.y*.8+r.x*.25);
    float light=key*1.2+fill*.6+rim*.32+glance*.12+lip*(.12+.4*key+.3*fill)+.03;
    gl_FragColor=vec4(n.xy*(.6+.9*rim)+vCant.xy*.8,light,.07+.4*rim+.12*lip)*uFade;
  }
`;

const viewFragment = /* glsl */ `
  varying vec2 v;
  uniform sampler2D uFrame,uWhole,uDrops,uGlass,uSea;
  uniform vec4 uBall;
  uniform vec2 uTexel,uCover;
  uniform vec3 uGlint;
  uniform float uSky;
  uniform float uAspect,uNight,uGlow,uKeep,uFlash,uPreview;
  // The picture of the sea, laid over the window as the page lays it.
  vec3 sea(vec2 p,float blur){
    return textureLod(uSea,.5+(p-.5)*uCover,blur).rgb;
  }
  void main(){
    vec2 metric=vec2(uAspect,1.);
    vec4 glass=texture2D(uGlass,v);
    vec2 bend=clamp(glass.rg,-1.5,1.5)*.02;

    vec4 water=texture2D(uDrops,v);
    bool spill=water.a>0.;
    float thick=water.r/(1.+.22*water.r);
    float moving=water.g/max(water.r,.001);
    float sheet=spill?moving:0.;
    // The last film thins smoothly. The pour needs a sharper edge.
    float body=spill?1.-exp(-water.r):smoothstep(.2,.42,thick);
    body=mix(body,.7*smoothstep(.015,.66,water.r)+.15*body,sheet);
    vec3 n=vec3(0.,0.,1.);
    if(body>.001){
      vec2 e=uTexel*(spill?.88+.48*sheet:1.6);
      vec4 h=vec4(textureLod(uDrops,v+vec2(e.x,0.),0.).r,
        textureLod(uDrops,v+vec2(0.,e.y),0.).r,
        textureLod(uDrops,v-vec2(e.x,0.),0.).r,
        textureLod(uDrops,v-vec2(0.,e.y),0.).r);
      // Even the thickest part of the pour has folds.
      h=spill?log(1.+1.4*h):1.5*h/(1.+.22*h);
      h.xz*=1.+.34*sheet;
      n=normalize(vec3(h.zw-h.xy,1.));
    }
    vec2 through=-n.xy*(spill?.014:.034)*body;

    // Glass splits what it bends into colours, a little.
    vec4 color=texture2D(uFrame,v+(through+bend)/metric);
    if(glass.a>.001){
      color.r=min(color.a,texture2D(uFrame,v+(through+bend*.84)/metric).r);
      color.b=min(color.a,texture2D(uFrame,v+(through+bend*1.18)/metric).b);
    }
    if(body>.001){
      float depth=1.-exp(-thick*.42);
      // Alpha holds the share still blue from the globe, weighted by thickness.
      float pour=uPreview*(1.-smoothstep(.06,1.,water.a/water.r));
      vec3 own=mix(vec3(.1,.64,1.),vec3(.02,.34,.8),depth);
      vec3 far=sea(vec2(v.x,.36),4.5),near=sea(vec2(v.x,.14),4.5);
      vec3 deep=mix(far,near,smoothstep(.1,.9,depth))+uSky*sea(vec2(v.x,.85),5.);
      // Blurred, its white crests have greyed it.
      deep=max(vec3(0.),mix(vec3(dot(deep,vec3(.3,.59,.11))),deep,1.75));
      vec3 blue=mix(own,deep,pour);
      float film=spill?1.-moving:0.;
      float hide;
      if(spill){
        // Keep the grain and the moving grass, but lose the lamp's red first.
        color.rgb*=mix(vec3(1.),vec3(.19,.61,1.),body*body);
        hide=body*mix(.3,.54,depth)*mix(1.,.28,pour*(1.-color.a));
        color.b+=.17*body*color.a*(1.-pour);
      }else{
        // The larger drops of spray keep their sharp edge against the sea.
        float drop=mix(.42,.88,depth);
        hide=body*mix(drop,mix(drop*.3,mix(.78,.96,depth),color.a),pour);
      }
      color=color*(1.-hide)+vec4(blue,1.)*hide;
      // Every fold carries the sky of that same sea.
      vec3 r=reflect(vec3(0.,0.,-1.),n);
      vec3 sky=sea(vec2(.5+r.x*.45,.78+r.y*.2),3.);
      float f=body*(.05+.8*pow(1.-n.z,1.2)+film*.21);
      sky=mix(mix(vec3(.8,.92,1.),vec3(.3,.5,.85),uNight),sky*(.7+uSky),pour);
      sky=mix(sky,vec3(.53,.82,1.),film);
      color=color*(1.-f)+vec4(sky,1.)*f;
      // Over the sea only the tops of it catch the light.
      float crest=mix(.02,.06,color.a)+.5*smoothstep(.25,.75,n.y-.3*n.x);
      float white=body*moving*mix(spill?.02:.26,crest,pour);
      color=color*(1.-white)+vec4(uGlint*.9,1.)*white;
      float shine=pow(max(0.,dot(n,normalize(vec3(-.45,.62,.64)))),60.);
      float lit;
      if(spill){
        float fold=pow(max(0.,dot(n,normalize(vec3(.63,.14,.76)))),58.);
        float gleam=pow(max(0.,dot(n,normalize(vec3(-.04,.24,1.)))),150.);
        float ridge=pow(max(0.,dot(n,normalize(vec3(.52,.02,1.)))),78.);
        float roll=smoothstep(.43,.85,-n.y);
        lit=body*mix(1.1*shine+.75*fold+.2*smoothstep(.55,.95,r.y)+gleam*.71,
          .64*shine+.7*ridge+.3*smoothstep(.65,.98,r.y)+.48*roll+.33*gleam,sheet);
      }else{
        float edge=body*(1.-smoothstep(.42,.95,thick));
        lit=body*(shine*.9+edge*.06*(1.-pour));
      }
      color+=vec4(mix(vec3(.84,.96,1.),uGlint,pour)*lit,lit);
    }
    float mist=.7*(1.-exp(-1.5*water.b));
    color=color*(1.-mist)+vec4(uGlint,1.)*mist;
    // Clear glass, faintly green where there is more of it to look through.
    float keep=min(glass.a,.8);
    color=color*(1.-keep)+vec4(mix(vec3(.3,.42,.44),vec3(.035,.07,.09),uNight),1.)*keep;
    // A cool side and a warm one, as on the whole globe.
    float side=clamp(.5+.5*glass.r,0.,1.);
    vec3 tint=mix(vec3(1.,.88,.74),vec3(.8,.93,1.),side);
    float light=min(glass.b,1.3)*mix(.85,.95,uNight);
    color+=vec4(tint*light,min(light,1.));

    // Until it breaks, the picture of the whole globe stands in front, and the
    // cracked pieces each show it from where they now sit.
    vec2 q=(v-uBall.xy)/uBall.zw;
    float k=length(q);
    float in1=1.-smoothstep(.985,1.03,k);
    float whole=max(in1*uKeep,(1.-in1)*uGlow*(1.-smoothstep(1.6,2.5,k)));
    vec3 ball=texture2D(uWhole,v+bend*in1/metric).rgb;
    vec4 before=vec4(ball*(1.-keep*in1)+tint*light*in1,1.);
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
  /** The picture the page's sea opens with. */
  sky: string,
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
  const glassCant = new THREE.BufferAttribute(shards.cant, 3);
  glassShape.setAttribute("cant", glassCant);
  glassShape.setIndex(shards.index);
  const lay = () => {
    spill.glass.forEach((piece, i) => {
      const { start, count } = shards.pieces[i]!;
      // A cut face counts up from 1 to 2 once its piece has let go.
      const open = 1 + THREE.MathUtils.clamp(-piece.wait / 0.05, 0, 1);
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
        if (shards.cant[p + 2]! > 0) shards.cant[p + 2] = open;
      }
    });
    glassAt.needsUpdate = glassNormal.needsUpdate = true;
    glassCant.needsUpdate = true;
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
      uStay: { value: 1 },
      uSurface: { value: FLOOR },
      uClock: { value: 0 },
      uLoose: { value: 0 },
      uDepth: { value: depth },
      uGrid: { value: dropGrid },
    },
    vertexShader: dropVertex,
    fragmentShader: dropFragment,
    ...additive,
  });
  const sprayMaterial = dropMaterial.clone();
  sprayMaterial.uniforms.uDepth!.value = depth;
  sprayMaterial.uniforms.uGrid!.value = dropGrid;
  sprayMaterial.uniforms.uLoose!.value = 1;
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
  // A small copy that is already here, since the water only needs its colours.
  const day = sky.endsWith("/sun.webp");
  let pictured = false;
  let previewAt = Infinity;
  const picture = new THREE.TextureLoader().load(
    day ? seaPreview.sun : seaPreview.moon,
    () => (pictured = true),
  );
  picture.minFilter = THREE.LinearMipmapLinearFilter;
  const uniforms = {
    uSea: { value: picture },
    uCover: { value: new THREE.Vector2(1, 1) },
    // Sunlight on the crests, or moonlight.
    uGlint: {
      value: day
        ? new THREE.Vector3(0.96, 0.98, 1)
        : new THREE.Vector3(0.66, 0.66, 0.64),
    },
    // How much of its sky the water shows. A bright one would wash it out.
    uSky: { value: day ? 0.06 : 0.55 },
    uPreview: { value: 0 },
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

  // From here on in the globe's own measure, as the spill is.
  const seen = eye.projectionMatrix
    .clone()
    .multiply(eye.matrixWorldInverse)
    .multiply(frame);
  /** Where a place is in the window, from its top left. */
  const window2d = (at: ArrayLike<number>, p: number) => {
    point.fromArray(at, p).applyMatrix4(seen);
    return { x: 0.5 + point.x / 2, y: 0.5 - point.y / 2 };
  };
  const lens = eye.projectionMatrix.elements;
  const reach = -middle.clone().applyMatrix4(eye.matrixWorldInverse).z;
  /** The height of the window at the globe. */
  const tall = (2 * reach) / lens[5] / scale;
  const spray = new Spray(3.1 * tall);
  // The same few pixels in any window.
  sprayMaterial.uniforms.uSize!.value = 0.0034 * tall * scale;
  const sprayShape = new THREE.BufferGeometry();
  const sprayAt = new THREE.BufferAttribute(spray.at, 3);
  const spraySpeed = new THREE.BufferAttribute(spray.speed, 3);
  const sprayGirth = new THREE.BufferAttribute(spray.girth, 1);
  for (const [name, attribute] of Object.entries({
    position: sprayAt,
    speed: spraySpeed,
    girth: sprayGirth,
  })) {
    attribute.setUsage(THREE.DynamicDrawUsage);
    sprayShape.setAttribute(name, attribute);
  }
  const ground = (SHELF_GEOMETRY.groundY - SHELF_GEOMETRY.lower.centerY) / scale;
  /** The height the water has come to: from the grass to `line`, a share of
   * the window, by the time the shelf stands in it. */
  const surfaceAt = (t: number, line: number) => {
    let low = FLOOR + ground;
    let high = SEA_GLOBE_RADIUS;
    const bed = low;
    for (let i = 0; i < 16; i++) {
      const half = (low + high) / 2;
      if (window2d([0, half, board.front], 0).y > line) low = half;
      else high = half;
    }
    return THREE.MathUtils.lerp(
      bed,
      low,
      THREE.MathUtils.smoothstep(t, 0.42, 1.15),
    );
  };

  const things = new THREE.Scene();
  const waterMesh = new THREE.Points(dropShape, dropMaterial);
  const glassMesh = new THREE.Mesh(glassShape, glassMaterial);
  const sprayMesh = new THREE.Points(sprayShape, sprayMaterial);
  for (const mesh of [waterMesh, glassMesh, sprayMesh]) {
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
    playing: (t: number) => t < OVER_AT || spray.count > 0,
    frame: composed,
    /** Where in the window most of the water reaches the ground. */
    source: (() => {
      const { x, y } = window2d([0, FLOOR + ground, board.front + 0.05], 0);
      return new THREE.Vector2(x, y);
    })(),
    /** Throws up water where something from the shelf goes in. */
    splash(event: Plunge, aspect: number) {
      const { x, half, line, depth: away, touch } = event;
      const near = away * 0.985;
      const many = Math.round(
        THREE.MathUtils.clamp(half * 1300, 34, 200) *
          (touch === "in" ? 1 : touch ? 0.5 : 0.05),
      );
      for (let n = 0; n < many; n++) {
        const side = 2 * random() - 1;
        const at = x + (side * half) / aspect;
        point
          .set(
            // A phone's view is shifted up the lens.
            ((2 * at - 1 + lens[8]) * near) / lens[0],
            ((1 - 2 * line + lens[9]) * near) / lens[5],
            -near,
          )
          .applyMatrix4(eye.matrixWorld)
          .applyMatrix4(inverse);
        const up = Math.sqrt(6.2 * (0.004 + 0.1 * random() ** 4));
        spray.throw(
          point,
          (side * 0.16 + 0.14 * (random() - 0.5)) * tall,
          up * tall,
          (random() - 0.3) * 0.22 * tall,
          (0.45 + 1.5 * random() ** 4) * (away / reach),
        );
      }
    },
    /** `line` is how high the sea stands. `land` hears where in the window each
     * thing falls into it, and how heavily. */
    draw(
      gl: THREE.WebGLRenderer,
      t: number,
      aspect: number,
      line: number,
      land: (x: number, y: number, weight: number) => void,
    ) {
      const { smoothstep } = THREE.MathUtils;
      const loose = t >= BREAK_AT;
      const pouring = loose && t < OVER_AT;
      if (pouring) {
        spill.runTo(t - BREAK_AT);
        let odd = 0;
        const surface = surfaceAt(t, line);
        dropMaterial.uniforms.uClock!.value = t;
        dropMaterial.uniforms.uSurface!.value = surface;
        spill.land(surface, (at, p, weight) => {
          // On grass it only wets the ground.
          if (t < FLOOD_AT + 0.05) return;
          const { x, y } = window2d(at, p);
          if (weight < 1 && ++odd % 2) return;
          land(x, y, weight);
        });
        lay();
        dropAt.needsUpdate = dropSpeed.needsUpdate = true;
      }
      const gone = 1 - smoothstep(t, 1.2, 1.7);
      glassMaterial.uniforms.uCrack!.value =
        3.5 * smoothstep(t, CRACK_AT, BREAK_AT - 0.01) ** 0.8;
      glassMaterial.uniforms.uLoose!.value = loose ? 1 : 0;
      glassMaterial.uniforms.uFade!.value = gone;
      dropMaterial.uniforms.uStay!.value = 1 - smoothstep(t, 0.56, 1.48);
      uniforms.uAspect.value = aspect;
      uniforms.uCover.value.set(
        Math.min(1, aspect / SEA_ASPECT),
        Math.min(1, SEA_ASPECT / aspect),
      );
      // Ease in a late picture so the falling water doesn't change in one frame.
      if (pictured) previewAt = Math.min(previewAt, t);
      uniforms.uPreview.value = smoothstep(t, previewAt, previewAt + 0.2);
      uniforms.uKeep.value = loose ? 0 : 1;
      uniforms.uGlow.value = 1 - smoothstep(t, BREAK_AT, BREAK_AT + 0.07);
      uniforms.uFlash.value = loose ? 0.3 * Math.exp((BREAK_AT - t) * 34) : 0;

      spray.runTo(t, (p, girth) => {
        const { x, y } = window2d(spray.at, p);
        if (girth > 1) land(x, y, 0.3 * girth);
      });
      sprayAt.needsUpdate = spraySpeed.needsUpdate = true;
      sprayGirth.needsUpdate = true;
      sprayShape.setDrawRange(0, spray.count);

      // The splinters are only there once it breaks.
      glassShape.setDrawRange(0, loose ? Infinity : shards.wholeIndex);
      waterMesh.visible = pouring && dropMaterial.uniforms.uStay!.value > 0;
      sprayMesh.visible = spray.count > 0;
      glassMesh.visible = false;
      gl.setRenderTarget(dropMap);
      gl.clear();
      if (loose) gl.render(things, eye);
      waterMesh.visible = sprayMesh.visible = false;
      glassMesh.visible = true;
      gl.setRenderTarget(glassMap);
      gl.clear();
      if (t < OVER_AT) gl.render(things, eye);
      gl.setRenderTarget(null);
      gl.clear();
      gl.render(view, flat);
    },
    dispose() {
      for (const map of [dropMap, glassMap, composed, picture]) map.dispose();
      for (const shape of [dropShape, sprayShape, glassShape, quad.geometry])
        shape.dispose();
      for (const material of [
        dropMaterial,
        sprayMaterial,
        glassMaterial,
        viewMaterial,
      ])
        material.dispose();
    },
  };
}
