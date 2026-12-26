import { SEA_FIELD, SEA_LEVEL, SEA_RADIUS } from "./coordinationSeaGeometry";

const float = (n: number) => n.toFixed(5);

/** Clouds the shader draws. The component moves them (CoordinationSeaGlobe). */
export const SEA_CLOUDS = 4;

export const SEA_VERTEX = /* glsl */ `
  varying vec3 vAt;
  varying vec3 vFrom;
  void main(){
    vAt=position;
    vFrom=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
  }
`;

// Traces the view through the ball: air with clouds in it, then the water's
// surface, then the water. Drawn twice, once behind the floating mark and once
// in front of it, so the sea covers the part of the mark that is under it.
export const SEA_FRAGMENT = /* glsl */ `
  precision highp sampler3D;
  uniform float uTime,uNight,uFront,uSwell;
  uniform sampler3D uWater;
  uniform vec4 uMark;
  uniform vec4 uClouds[${SEA_CLOUDS}];
  varying vec3 vAt,vFrom;
  const float R=${float(SEA_RADIUS)},LEVEL=${float(SEA_LEVEL)};

  float hash(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
  float noise(vec3 x){
    vec3 i=floor(x),f=fract(x); f=f*f*(3.-2.*f);
    return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
      mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);
  }
  vec2 water(vec3 p){ return texture(uWater,p/(2.*R)+.5).rg; }
  // How far a point is above the water, about. The fluid is drawn on a coarse
  // grid (coordinationSea.ts), so the finest ripples are added here.
  float above(vec3 p){
    float swell=.0016*sin(p.x*58.+uTime*1.5)+.0012*sin(p.z*74.-uTime*1.9+p.x*31.)+.0006*sin((p.x+p.z)*150.+uTime*2.7);
    return (.5-water(p).r)*${float((2.4 * 2 * SEA_RADIUS) / SEA_FIELD)}-swell*uSwell;
  }
  float cloud(vec3 p){
    float near=-1.;
    for(int i=0;i<${SEA_CLOUDS};i++){
      vec3 q=(p-uClouds[i].xyz)/max(uClouds[i].w,.0001);
      // Flat underneath, heaped on top.
      q.y*=q.y<0.?3.4:1.5; q.x*=.72;
      near=max(near,1.-length(q));
    }
    if(near<-.35)return 0.;
    vec3 at=p*95.+vec3(uTime*.05,0.,0.);
    float puff=noise(at)*.6+noise(at*2.3+4.)*.28+noise(at*4.9+9.)*.12;
    return smoothstep(.02,.36,near+(puff-.5)*1.15);
  }
  void main(){
    vec3 d=normalize(vAt-vFrom);
    float b=dot(vFrom,d),c=dot(vFrom,vFrom)-R*R,h=b*b-c;
    if(h<=0.)discard;
    h=sqrt(h);
    float t0=max(0.,-b-h),t1=-b+h;
    float plane=clamp((uMark.w-dot(uMark.xyz,vFrom))/(dot(uMark.xyz,d)+1e-6),t0,t1);
    if(uFront>.5)t1=plane; else t0=plane;
    if(t1-t0<1e-5)discard;

    vec3 deep=mix(vec3(.003,.042,.18),vec3(.003,.022,.075),uNight);
    vec3 shallow=mix(vec3(.014,.19,.5),vec3(.012,.12,.26),uNight);
    vec3 sky=mix(vec3(.42,.68,.93),vec3(.07,.1,.24),uNight);
    vec3 lamp=vec3(1.,.55,.22);
    vec3 cloudLit=mix(vec3(.4,.56,.8),vec3(.17,.22,.4),uNight);
    vec3 cloudDark=mix(vec3(.25,.38,.58),vec3(.04,.06,.14),uNight);

    vec3 sum=vec3(0.); float clear=1.;
    const int STEPS=34;
    float dt=(t1-t0)/float(STEPS);
    float t=t0+dt*hash(vec3(gl_FragCoord.xy,uFront));
    vec3 p=vFrom+d*t0;
    float over=above(p);
    bool wet=over<0.;
    float before=t0,enter=t0;
    // The lit line where the water meets the glass.
    if(uFront>.5){
      float line=(1.-smoothstep(.0004,.0017,abs(over+.0006)));
      sum+=line*.55*mix(vec3(.75,.93,1.),vec3(.3,.45,.75),uNight); clear*=1.-line*.55;
    }
    for(int i=0;i<=STEPS;i++){
      float at=min(t,t1);
      p=vFrom+d*at;
      float now=above(p);
      if((now<0.)!=wet){
        float hit=mix(before,at,clamp(over/(over-now+1e-7),0.,1.));
        vec3 q=vFrom+d*hit;
        const float e=.0042;
        vec3 n=normalize(vec3(above(q+vec3(e,0.,0.))-above(q-vec3(e,0.,0.)),above(q+vec3(0.,e,0.))-above(q-vec3(0.,e,0.)),above(q+vec3(0.,0.,e))-above(q-vec3(0.,0.,e)))+vec3(0.,1e-6,0.));
        if(wet){
          // Seen from below: what the water hid so far, then its bright ceiling.
          float fade=exp(-(hit-enter)*17.);
          sum+=clear*(1.-fade)*mix(deep,shallow,.55); clear*=fade;
          sum+=clear*.22*sky; clear*=.78;
        }else{
          float facing=clamp(dot(n,-d),0.,1.);
          float f=.03+.97*pow(1.-facing,5.);
          vec3 r=reflect(d,n);
          vec3 mirror=mix(sky,sky*.45,clamp(r.y,0.,1.));
          mirror=mix(mirror,cloudLit*.8,.6*cloud(q+r*.035));
          float glitter=pow(max(0.,dot(r,normalize(vec3(-.62,.5,-.42)))),48.);
          vec3 shine=mirror*f+glitter*mix(vec3(1.,.93,.8),lamp,.35+.5*uNight)*.8;
          sum+=clear*shine; clear*=1.-min(.9,f);
          // Where it breaks, it's full of air and goes white.
          float torn=smoothstep(.34,.85,water(q).g)*(.35+.65*noise(q*150.+vec3(0.,uTime*2.,0.)));
          sum+=clear*torn*.7*mix(vec3(.78,.9,1.),vec3(.36,.5,.78),uNight); clear*=1.-.7*torn;
          enter=hit;
        }
        wet=!wet;
      }
      if(!wet){
        float thick=cloud(p);
        if(thick>.004){
          float shade=clamp(.42+(thick-cloud(p+vec3(-.006,.011,.004)))*1.1,0.,1.);
          vec3 c=mix(cloudDark,cloudLit,shade)+lamp*(.05+.2*uNight)*(1.-smoothstep(-.09,.02,p.x))*shade;
          float hide=1.-exp(-thick*dt*165.);
          sum+=clear*hide*c; clear*=1.-hide;
        }
        // A breath of air, so the meadow behind reads as far away.
        float air=1.-exp(-dt*mix(.9,2.4,uNight));
        sum+=clear*air*mix(sky,sky*1.25,1.-smoothstep(LEVEL,.07,p.y)); clear*=1.-air;
      }
      before=at; over=now;
      if(at>=t1||clear<.015)break;
      t+=dt;
    }
    if(wet){
      float run=t1-enter;
      float fade=exp(-run*mix(17.,21.,uNight));
      vec3 q=vFrom+d*(enter+run*.35);
      float down=clamp((LEVEL-q.y)/(R+LEVEL),0.,1.);
      vec3 body=mix(shallow,deep,smoothstep(0.,.85,down));
      // Light bent by the swell plays over the shallows.
      float net=abs(sin(q.x*88.+sin(q.z*61.+uTime)*1.6+uTime*.6)*sin(q.z*83.-sin(q.x*57.-uTime*.8)*1.6));
      body+=shallow*pow(1.-net,5.)*.85*(1.-down);
      body+=lamp*.1*(1.-smoothstep(-.09,.02,q.x))*(1.-down)*(.5+uNight);
      sum+=clear*(1.-fade)*body; clear*=fade;
    }
    float alpha=1.-clear;
    if(alpha<.002)discard;
    gl_FragColor=vec4(sum/alpha,alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export const MARK_VERTEX = /* glsl */ `
  attribute float role;
  uniform float uFlat;
  varying vec3 vNormalView,vEye;
  varying vec2 vLocal;
  varying float vRole;
  void main(){
    vec4 eye=modelViewMatrix*vec4(position.xy,position.z*(1.-.999*uFlat),1.);
    vNormalView=normalMatrix*normal;
    vEye=-eye.xyz;
    vLocal=position.xy;
    vRole=role;
    gl_Position=projectionMatrix*eye;
  }
`;

// Glazed ceramic on the shelf. In the crossing uFlat turns it into the flat CR
// strokes: white arcs at 55%, a white ring and an amber one.
export const MARK_FRAGMENT = /* glsl */ `
  uniform float uFlat,uHot,uSweep,uNight;
  varying vec3 vNormalView,vEye;
  varying vec2 vLocal;
  varying float vRole;
  void main(){
    vec3 n=normalize(vNormalView),v=normalize(vEye);
    float sun=step(1.5,vRole);
    // The logo's arcs are white at 55%, so they sit back from both rings.
    // The clouds sit further back still.
    vec3 glaze=mix(vRole<.5?vec3(.64,.7,.8):vec3(.9,.91,.92),vec3(.97,.2,.01),sun);
    vec3 key=normalize(vec3(-.5,.62,.6));
    float lit=.5+.5*dot(n,key);
    vec3 light=mix(mix(vec3(.3,.42,.5),vec3(.92,.9,.85),lit),mix(vec3(.13,.17,.3),vec3(.86,.74,.62),lit),uNight);
    vec3 color=glaze*light+sun*vec3(.12,.012,0.);
    float rim=pow(1.-clamp(dot(n,v),0.,1.),3.);
    color+=rim*mix(vec3(.3,.4,.5),vec3(.12,.18,.36),uNight);
    color+=pow(max(0.,dot(reflect(-v,n),key)),42.)*.5;
    if(uHot>.002&&uSweep>0.&&uSweep<1.){
      float head=mix(1.24,-1.24,smoothstep(0.,1.,uSweep));
      float d=dot(vLocal,vec2(.707107))/333.-head;
      color+=uHot*mix(vec3(.47,.82,1.),vec3(1.,.51,.12),smoothstep(-.48,.48,head))*(.16*exp(-32.*d*d)+.5*exp(-155.*d*d));
    }
    // A glint rolls down the bevel as it goes flat.
    float front=1.6*uFlat-.3+dot(vLocal,vec2(.00065,.00085));
    float finish=smoothstep(.03,.97,front);
    color+=vec3(.76,.89,1.)*.42*exp(-55.*(front-.43)*(front-.43))*step(.0001,uFlat);
    vec3 face=mix(vec3(1.),sRGBTransferEOTF(vec4(1.,158./255.,71./255.,1.)).rgb,sun);
    gl_FragColor=vec4(mix(color,face,finish),mix(1.,vRole<.5?.55:1.,finish));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// How far off the ball's middle a line of sight passes, in radii, pointing
// across and up the screen. Exact for a ball anywhere in view, where a flat
// circle isn't: near the edge of the view some of that distance is depth.
const SIGHT = /* glsl */ `
  uniform vec3 uCenter;
  uniform float uRadius;
  varying vec3 vWorld;
  vec2 sight(){
    vec3 d=normalize(vWorld-cameraPosition),to=uCenter-cameraPosition;
    vec3 off=(d*dot(to,d)-to)/uRadius;
    vec2 across=vec2(dot(off,vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0])),
                     dot(off,vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1])));
    return across*length(off)/max(length(across),1e-6);
  }
  // Lamp light on the left, sky on the right.
  vec3 rimTint(float x){ return mix(vec3(1.,.66,.36),vec3(.2,.52,1.),smoothstep(-.95,.25,x)); }
`;

export const BALL_VERTEX = /* glsl */ `
  varying vec3 vWorld;
  void main(){
    vec4 world=modelMatrix*vec4(position,1.);
    vWorld=world.xyz;
    gl_Position=projectionMatrix*viewMatrix*world;
  }
`;

// The glass ball on Peer's home page (GLASS_BALL in its hand-lit-earth.ts),
// over a copy of what is already drawn. Peer's throws away the outer two fifths
// of the picture as it turns it back at the rim. This one bends later, since
// what matters is inside. Colors are worked in sRGB, as there.
export const BALL_FRAGMENT = /* glsl */ `
  ${SIGHT}
  uniform sampler2D uRoom;
  uniform vec3 uPatch;
  uniform vec2 uMiddle;
  uniform float uPixels,uDisplay,uNight,uHot;
  vec3 room(vec2 at){
    vec3 c=texture2D(uRoom,clamp((at-uPatch.xy)/uPatch.z,.002,.998)).rgb;
    // Lamps run past 1 here. Keep that for the bloom and tone mapping.
    return uDisplay>.5?c:sRGBTransferOETF(vec4(clamp(c,0.,64.),1.)).rgb;
  }
  void main(){
    vec2 q=sight();
    float k=length(q),px=1./max(uPixels,1.);
    float inside=1.-smoothstep(1.-1.5*px,1.,k);
    if(inside<=0.)discard;
    vec3 t=rimTint(q.x);
    // In Peer's points, on a ball 110 of them in radius.
    float d=(k-1.)*110.;
    float hair=max(1.7,2.6*110.*px);
    float angle=.5+.5*abs(dot(normalize(q+1e-5),normalize(vec2(-.55,.84))));
    float line=(1.-smoothstep(hair*.12,hair,abs(-d-hair*.55)))*angle*mix(.62,.8,uHot);
    float milk=smoothstep(.15,1.,q.y)*smoothstep(.55,1.,k)*mix(.06,.13,uNight);
    float glow=exp(d/5.)*mix(.16,.3,uNight)*(1.+.5*uHot);
    vec3 light=mix(vec3(1.),t+.35,.18);
    if(uPatch.z>0.){
      float bend=pow(k,11.)*.62;
      vec3 sum=vec3(0.),parts=vec3(0.);
      vec2 out2=gl_FragCoord.xy-uMiddle;
      for(int i=0;i<21;i++){
        float l=float(i)/20.;
        vec3 w=max(vec3(0.),1.-abs(l-vec3(.12,.5,.88))*2.6);
        sum+=room(uMiddle+out2*(1.-bend*(1.+(l-.5)*.42)-(l-.5)*.03*k*k))*w; parts+=w;
      }
      vec3 g=sum/parts;
      g=mix(g,vec3(.55,.7,1.),milk);
      g+=vec3(.012,.016,.026);
      g=mix(g,light,line);
      g+=t*glow;
      gl_FragColor=vec4(sRGBTransferEOTF(vec4(max(g,0.),1.)).rgb,inside);
    }else{
      // No copy of the room: only the light on the glass.
      float a=clamp(line+milk+glow*.8,0.,1.);
      gl_FragColor=vec4(mix(t,light,line/max(a,.001)),a*inside);
    }
    #include <colorspace_fragment>
  }
`;

// Light spilling off the rim, on a card facing the camera.
export const SPILL_VERTEX = /* glsl */ `
  uniform vec3 uCenter;
  uniform float uRadius;
  varying vec3 vWorld;
  void main(){
    vec3 right=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]);
    vec3 up=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
    vWorld=uCenter+(right*position.x+up*position.y)*uRadius*1.75;
    gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);
  }
`;
export const SPILL_FRAGMENT = /* glsl */ `
  ${SIGHT}
  uniform float uNight,uHot;
  void main(){
    vec2 q=sight();
    float k=length(q);
    if(k<.985||k>1.72)discard;
    float d=max(0.,k-1.)*110.;
    vec3 c=rimTint(q.x)*(exp(-d/8.)*.55+exp(-d/26.)*.2)*(1.-smoothstep(1.4,1.7,k));
    gl_FragColor=vec4(c*mix(.1,.42,uNight)*(1.+.8*uHot),1.);
    #include <colorspace_fragment>
  }
`;
