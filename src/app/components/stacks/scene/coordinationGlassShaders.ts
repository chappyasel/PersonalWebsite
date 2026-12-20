export const GLASS_VERTEX = /* glsl */ `
  attribute float role;
  uniform float uFlat;
  varying vec3 vNormalView, vEye;
  varying vec2 vLocal;
  varying float vRole;
  void main(){
    vec4 eye = modelViewMatrix * vec4(position.xy,position.z*(1.-.999*uFlat),1.);
    vNormalView = normalMatrix * normal;
    vEye = -eye.xyz;
    vLocal = position.xy;
    vRole = role;
    gl_Position = projectionMatrix * eye;
  }
`;

// Both arcs cross the same plane of light. Follow it on the wood, too.
const SWEEP = /* glsl */ `
  uniform float uSweep;
  float lightPosition(){
    return mix(1.24,-1.24,smoothstep(0.,1.,uSweep));
  }
  vec3 lightColor(float position){
    return mix(vec3(.47,.82,1.),vec3(1.,.51,.12),smoothstep(-.48,.48,position));
  }
`;

export const GLASS_FRAGMENT = /* glsl */ `
  varying vec3 vNormalView,vEye;
  varying vec2 vLocal;
  varying float vRole;
  uniform sampler2D uRoom;
  uniform vec3 uPatch;
  uniform float uSize,uTime,uHot,uPulse,uDisplay,uFlat;
  ${SWEEP}
  void main(){
    vec3 N = normalize(vNormalView);
    vec3 V = normalize(vEye);
    vec3 R = reflect(-V,N);
    vec3 T = refract(-V,N,1./1.49);
    float edge = pow(1.-clamp(dot(N,V),0.,1.),2.4);
    float sun = step(1.5,vRole);
    vec3 ink = mix(vec3(.82,.91,1.),vec3(1.,.345,.06),sun);
    vec3 behind = vec3(.12,.185,.24);
    if(uPatch.z>0.){
      vec2 uv = (gl_FragCoord.xy-uPatch.xy+uSize*.113*T.xy)/uPatch.z;
      behind = texture2D(uRoom,clamp(uv,.004,.996)).rgb;
      if(uDisplay>.5)behind = sRGBTransferEOTF(vec4(behind,1.)).rgb;
    }
    // A cool sky and warm shelf reflected on the convex bevels.
    vec3 image = mix(vec3(.46,.21,.055),vec3(.26,.55,.92),smoothstep(-.55,.62,R.y));
    float windowLight = pow(max(0.,dot(R,normalize(vec3(-.55,.42,.72)))),26.);
    float a = fract(uTime/4.6+.28);
    float angle = 3.141593*(a-.25);
    vec2 glint = 222.*vec2(cos(angle),sin(angle));
    float strength = sin(3.141593*a);
    strength *= strength;
    vec3 shine = (vec3(1.,.64,.28)*exp(-length(vLocal-glint)*.023)
                 +vec3(.57,.87,1.)*exp(-length(vLocal+glint)*.023))*strength;
    vec3 tint = mix(behind*ink,ink,vRole<.5?.39:mix(.68,.85,sun));
    vec3 color = mix(tint,image,.09+edge*.37)+edge*vec3(.74,.84,.98);
    color += windowLight*.47+shine*(.93-.48*uHot)+uPulse*.19;
    if(uHot>.002 && uSweep>0. && uSweep<1.){
      // Project onto the amber-to-clear diagonal. The outer rims lie at
      // +/-333 along it. Narrow the highlight across the face of each ring.
      float head=lightPosition();
      float d=dot(vLocal,vec2(.707107))/333.-head;
      float streak=exp(-155.*d*d);
      float halo=exp(-32.*d*d);
      vec3 ray=lightColor(head)*(.16*halo+.56*streak);
      color+=uHot*(ray+vec3(.18*streak))*(.78+.22*abs(N.z));
    }
    // A glint rolls down the bevel as the solid glass becomes the flat
    // CR strokes. Work in linear light until the output conversion.
    float front=1.6*uFlat-.3+dot(vLocal,vec2(.00065,.00085));
    float finish=smoothstep(.03,.97,front);
    float glintBand=exp(-55.*(front-.43)*(front-.43));
    color+=vec3(.76,.89,1.)*.42*glintBand;
    vec3 face=mix(vec3(1.),sRGBTransferEOTF(vec4(1.,158./255.,71./255.,1.)).rgb,sun);
    float opacity=uPatch.z>0.?1.:(vRole<.5?.70:.97);
    gl_FragColor=vec4(mix(color,face,finish),mix(opacity,vRole<.5?.55:1.,finish));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export const CARD_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main(){
    vUv=uv;
    gl_Position=projectionMatrix * modelViewMatrix * vec4(position,1.);
  }
`;

export const POOL_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  uniform float uTime,uHot,uAge;
  ${SWEEP}
  void main(){
    vec2 p=(vUv-.5)*vec2(1.,.52);
    float r=length(p);
    float f=sin(uTime*1.366);
    float shimmer=.72+.28*sin(390.*p.y+sin(43.*p.x+uTime)*2.+uTime*2.);
    float caustic=exp(-length(p*vec2(1.,1.35))*18.)*shimmer;
    float wave=0.;
    for(int i=0;i<3;i++){
      float age=clamp((uAge-float(i)*.135)/1.05,0.,1.);
      float ring=abs(r-(.018+.45*(1.-(1.-age)*(1.-age))));
      wave+=exp(-ring*340.)*(1.-smoothstep(.36,1.,age))*smoothstep(0.,.09,age);
    }
    float light=(caustic*(.45+uHot*.36)+wave*.83)*(1.-smoothstep(.21,.26,abs(p.y)));
    vec3 col=mix(vec3(.47,.79,1.),vec3(1.,.47,.125),smoothstep(-.04,.04,p.x+.018*f));
    if(uHot>.002 && uSweep>0. && uSweep<1.){
      float head=lightPosition();
      vec2 offset=(p-vec2(.105*head,0.))*vec2(19.,42.);
      float glint=.56*uHot*exp(-dot(offset,offset))*(1.-smoothstep(.87,1.22,abs(head)));
      col=mix(col,lightColor(head),glint/max(.001,light+glint));
      light+=glint;
    }
    if(!(light>.002))discard;
    gl_FragColor=vec4(col,light);
    #include <colorspace_fragment>
  }
`;
