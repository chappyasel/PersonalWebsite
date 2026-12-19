// Clear the frozen room before the real pieces leave their resting places.
export const SHELF_RELEASE = 1.54;

// The water itself is CR's live canvas underneath. This pass only paints
// what remains of the room. Return premultiplied colour to the compositor.
export const waterFragment = /* glsl */ `
varying vec2 v;
uniform sampler2D plate, objects;
uniform vec2 origin;
uniform float time, aspect, water;
uniform vec3 hits[10];
float hash(vec2 p) {
  vec3 b=fract(p.xyx*vec3(.1031,.1030,.0973));
  b+=dot(b,b.yzx+33.33);
  return fract((b.x+b.y)*b.z);
}
float noise(vec2 p) {
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),
    mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y)-.5;
}
float crest(float d,float width){
  return exp(-d*d/(width*width));
}
vec4 objectAt(vec2 p){return texture2D(objects,vec2(p.x,1.-p.y));}
vec4 over(vec4 base,vec4 top){return base*(1.-top.a)+top;}
void main(){
  vec2 p=vec2(v.x,1.-v.y);
  vec2 metric=vec2(aspect,1.);
  vec2 q=p*metric;
  float wind=noise(q*vec2(4.,9.)+vec2(.12,.39)*time);
  float ripple=noise(q*vec2(14.,40.)+vec2(-.27,.83)*time);
  float fine=noise(q*vec2(36.,153.)-vec2(.5,2.8)*time);
  vec2 delta=(p-origin)*metric;
  delta.y-=.068;
  float reach=length(delta*vec2(.79,delta.y>0.?1.66:2.28));
  float travel=(time-.14)*max(.8,.58*aspect);
  float d=reach-travel+.12*wind+.065*ripple;
  float ridge=crest(d,.16)*smoothstep(.14,.36,time);
  float curl=ridge*(.015*sin(59.*d+3.*ripple)+.022*ripple);
  vec2 shift=vec2(sign(delta.x)*curl+.014*wind*ridge,-abs(curl)-.017*ridge);
  vec3 meadow=texture2D(plate,v+shift/metric).rgb;
  float pool=(1.-smoothstep(-.19,.14,d))*smoothstep(.17,.43,time);
  float sky=smoothstep(.54,1.95,time+.25*wind+.13*ripple+.65*(p.y-.3));
  float ground=smoothstep(.37,.61,p.y-.08*wind-.027*ripple);
  float wet=mix(sky,pool,ground);
  // The last far corners of very wide and portrait windows clear too.
  float land=(1.-wet)*(1.-smoothstep(1.16,${SHELF_RELEASE},time));
  vec4 color=vec4(meadow*land,land);
  float foam=ridge*ground*(.12+.36*pow(max(.0,wind+ripple+.12),2.)+.17*pow(max(0.,cos(d*82.+3.*ripple)),9.));
  float line=water+.009*wind+.006*sin(30.*q.x-4.*time)+.008*ripple;
  float h=p.y-line;
  vec2 offset=vec2((.035*fine+.016*ripple)/aspect,.008*ripple+.005*fine);
  float edge=smoothstep(-.006,.008,h);
  float appear=smoothstep(.18,.45,time);
  float fade=1.-smoothstep(3.02,3.66,time);
  float amount=appear*fade;
  vec4 prop=objectAt(p);
  vec4 mirror=objectAt(vec2(p.x,line-1.35*h)+offset);
  vec4 under=objectAt(p+offset-vec2(0.,h*.28));
  float deep=exp(-max(h,0.)*10.);
  color=over(color,mirror*(edge*.43*amount*deep*wet));
  color=over(color,under*vec4(.32,.66,.83,1.)*(edge*.7*amount*deep*deep*deep));
  color=over(color,prop*((1.-edge)*amount));
  float spark=0.;
  for(int i=0;i<10;i++){
    float age=time-hits[i].y;
    if(age>0. && age<1.){
      float x=(p.x-hits[i].x)*aspect;
      float radius=.55*hits[i].z+.25*(1.-exp(-age*3.));
      float r=length(vec2(x,h*5.2))+.003*fine;
      float rings=crest(r-radius,.004)+.6*crest(r-radius*.74,.0026);
      float spray=crest(abs(x)-.6*radius,.04)*crest(h+.20*age-.58*age*age,.016)*smoothstep(.16,.44,fine);
      spark+=((.42+.36*ripple)*rings+spray)*(1.-smoothstep(.06,.91,age));
    }
  }
  float sheen=clamp((foam*(1.-prop.a)+spark+.24*crest(h,.004)*prop.a*appear)*fade,0.,.92);
  gl_FragColor=over(color,vec4(vec3(.70,.90,1.)*sheen,sheen));
}
`;
