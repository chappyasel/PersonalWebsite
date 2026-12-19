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

export const GLASS_FRAGMENT = /* glsl */ `
  varying vec3 vNormalView,vEye;
  varying vec2 vLocal;
  varying float vRole;
  uniform sampler2D uRoom;
  uniform vec3 uPatch;
  uniform float uSize,uTime,uHot,uPulse,uDisplay,uFlat;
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
    vec3 tint = mix(behind*ink,ink,vRole<.5?.39:.85);
    vec3 color = mix(tint,image,.09+edge*.37)+edge*vec3(.74,.84,.98);
    color += windowLight*.47+shine*(.93+uHot)+uPulse*.19;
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

export const SEA_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D uSea;
  uniform float uHot;
  void main(){
    vec2 p = vUv-.5;
    float alpha = uHot*(1.-smoothstep(.28,.50,length(p)));
    if(!(alpha>.002))discard;
    gl_FragColor=vec4(texture2D(uSea,p*vec2(.56,.98)+.5).rgb,alpha);
    #include <colorspace_fragment>
  }
`;

export const POOL_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  uniform float uTime,uHot,uAge;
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
    if(!(light>.002))discard;
    vec3 col=mix(vec3(.47,.79,1.),vec3(1.,.47,.125),smoothstep(-.04,.04,p.x+.018*f));
    gl_FragColor=vec4(col,light);
    #include <colorspace_fragment>
  }
`;
