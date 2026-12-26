import { swellReader } from "./coordinationSwell";

// Clear the frozen room before the real pieces leave their resting places.
export const SHELF_RELEASE = 1.54;
/** The first of the spill reaches the grass, and the flood starts from there. */
export const FLOOD_AT = 0.47;

// The water itself is CR's live canvas underneath. This pass paints what
// remains of the room, and the waves its pieces make as they go in. Return
// premultiplied colour to the compositor.
export const waterFragment = /* glsl */ `
varying vec2 v;
uniform sampler2D plate, objects, uSea;
uniform vec2 uSource, uCover, brim;
uniform float time, aspect, water, afloat, uLive;
uniform vec3 uGlint;
${swellReader}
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
vec4 objectAt(vec2 p){return texture2D(objects,vec2(p.x,1.-p.y));}
vec4 over(vec4 base,vec4 top){return base*(1.-top.a)+top;}
// The picture the page's sea opens with, laid over the window as it lays it.
vec3 sea(vec2 p,float blur){
  return textureLod(uSea,.5+(vec2(p.x,1.-p.y)-.5)*uCover,blur).rgb;
}
float light(vec3 c){return dot(c,vec3(.3,.59,.11));}
// What water leaning this way shows from here: the sky it mirrors, or the deep.
vec3 facet(vec2 p,vec2 slope){
  vec3 d=normalize(vec3((p.x-.5)*aspect*1.4,(horizon-p.y)*1.4,1.));
  vec3 n=normalize(vec3(-slope.x,1.,-slope.y));
  vec3 r=reflect(d,n);
  r.y=abs(r.y);
  float skim=pow(1.-clamp(dot(-d,n),0.,1.),5.);
  vec2 up=vec2(.5+r.x/(max(r.z,.25)*1.4*aspect),.5-min(.46,r.y/(max(r.z,.25)*1.4)));
  vec3 deep=sea(vec2(p.x,.88),5.)*.8;
  return mix(deep,sea(up,3.5),.04+.96*skim);
}
// The short waves the wind keeps up, wider than they are deep.
vec2 chop(vec2 at){
  vec2 q=at*vec2(.55,1.5)+vec2(.5,-.9)*time;
  vec2 k=at*vec2(1.5,3.7)-vec2(.7,1.6)*time;
  return vec2(noise(q)+.6*noise(k),noise(q+31.)*1.3+.9*noise(k+17.));
}
// Foam is a net of bubbles that tears open as it goes.
float net(vec2 at){
  float a=1.-3.2*abs(noise(at)),b=1.-3.2*abs(noise(at*2.3+9.));
  return .62*a+.38*b;
}
void main(){
  vec2 p=vec2(v.x,1.-v.y);
  float under=p.y-horizon;
  vec4 swell=sheet(p);
  vec2 slope=swell.yz;

  // The flood runs out over the ground from where the globe's water lands. On
  // flat ground its edge covers each stretch faster than the last.
  vec2 at=plane(p),from=plane(vec2(uSource.x,clamp(uSource.y,horizon+.12,1.05)));
  vec2 away=at-from;
  float far=length(away*vec2(1.,.8));
  float front=(time-${FLOOD_AT})*6.4-.5;
  float depth=front-log(max(far,.2))+.55*noise(normalize(away+.001)*2.3+7.)
    +.42*noise(at*.32)+.16*noise(at*1.3);
  if(time<${FLOOD_AT})depth=-1.;
  // Seen through it, the ground bends with the surface.
  vec2 bent=v+vec2(slope.x,slope.y*.6)*.02*step(0.,depth)*vec2(1./aspect,1.);
  vec3 ground=texture2D(plate,objectAt(vec2(bent.x,1.-bent.y)).a>.001?v:bent).rgb;
  // Bright tips stand up out of it and go under last.
  vec2 px=1./vec2(textureSize(plate,0));
  vec3 round=.25*(texture2D(plate,v+px*vec2(9.,3.)).rgb+texture2D(plate,v+px*vec2(-9.,5.)).rgb
    +texture2D(plate,v+px*vec2(4.,-9.)).rgb+texture2D(plate,v+px*vec2(-5.,-8.)).rgb);
  float blade=clamp(.5+.9*(light(ground)-light(round))/(light(round)+.04),0.,1.);
  float soak=smoothstep(-.06,.1,depth-.75*blade);
  float gone=smoothstep(.15,1.15,depth-.55*blade);
  vec3 wet=mix(ground,ground*vec3(.36,.5,.58)+sea(p,4.5)*.22,soak);

  // The far country has no place in the sea's view. Haze the colour of that
  // sky rolls in over it, and thins to show the real one.
  float height=max(0.,-under);
  float roll=smoothstep(.62,1.16,time-.34*height+.1*noise(vec2(p.x*3.,2.)));
  float thin=smoothstep(1.0,${SHELF_RELEASE},time-.16*height);
  float hang=exp(-max(0.,under)*16.);
  vec3 haze=sea(vec2(p.x,min(p.y,horizon-.02)),5.);
  haze=mix(haze,sea(vec2(.5,.47),5.),.45*exp(-height*7.));
  wet=mix(wet,haze,roll*hang);
  float land=(1.-gone)*(1.-smoothstep(1.2,1.42,time));
  land=mix(land,min(land,1.-thin),hang);
  // The ground right under the horizon goes with the haze above it.
  land=mix(land,1.-thin,under>0.?exp(-under*60.):1.);
  land*=1.-smoothstep(1.5,${SHELF_RELEASE},time);
  vec4 color=vec4(wet*land,land);

  float fade=1.-afloat;
  float open=smoothstep(.0,.6,depth)*step(0.,under);
  float steep=length(slope);
  if(open>.0&&(steep>.002||swell.a>.004)){
    // Until CR's own sea is up this is only a picture, so it can bend.
    float bend=smoothstep(.004,.05,steep)*open*(1.-uLive)*(1.-land);
    vec3 moved=sea(p+vec2(slope.x*.035/aspect,-slope.y*.075),0.);
    color=over(color,vec4(moved,1.)*bend*fade);
    // Over either sea, only the difference the lean makes: some faces catch
    // more of the sky, and others look down into the dark.
    vec2 wind=chop(at)*.34;
    vec3 calm=facet(p,wind);
    vec3 now=facet(p,wind+slope);
    vec3 more=max(now-calm,0.);
    more=min(mix(more,vec3(light(more)),.45)*1.05,vec3(.7));
    float less=clamp(1.-light(now)/max(light(calm),.004),0.,1.)*.72;
    float much=smoothstep(.0,.12,steep);
    color=over(color,vec4(more*much,max(less*much,light(more)*.5*much))*open*fade);
    // White where it has been broken up, in a net that opens as it clears.
    vec2 drift=at+slope*.5;
    float torn=net(drift*vec2(1.1,1.7))*.75+.25*net(drift*vec2(3.1,4.3)+4.);
    float churn=smoothstep(.0,.4,torn-.95+.95*min(1.,swell.a));
    float froth=churn*(.5+.5*clamp(.5+2.*(slope.y+wind.y),0.,1.))*.78*open*fade;
    color=over(color,vec4(uGlint*froth,froth));
  }

  // The lip of the flood, where the sheet curls over.
  float lip=smoothstep(-.05,.03,depth-.5*blade)*(1.-smoothstep(.05,.3,depth-.5*blade));
  lip*=step(.004,under)*(1.-hang)*land;
  color.rgb+=lip*mix(sea(vec2(p.x,.3),4.),uGlint,.35)*.13;

  float stand=p.x>brim.x&&brim.y<1.5?brim.y:water;
  float line=stand+sheet(vec2(p.x,stand)).x*(stand-horizon)/6.
    +.007*noise(vec2(p.x*aspect*13.+time,time*1.7))*smoothstep(.6,1.2,time);
  float fine=noise(at*vec2(2.4,1.1)-vec2(.3,1.6)*time);
  float h=p.y-line;
  vec2 offset=vec2((slope.x*.05+.014*fine)/aspect,slope.y*.05+.006*fine);
  float edge=smoothstep(-.002,.003,h);
  float amount=smoothstep(.3,.56,time)*fade;
  float flooded=smoothstep(.2,1.1,depth);
  vec4 prop=objectAt(p);
  vec4 mirror=objectAt(vec2(p.x,line-1.35*h)+offset);
  vec4 sunk=objectAt(p+offset-vec2(0.,h*.28));
  float deep=exp(-max(h,0.)*10.);
  // Only a narrow strip of the submerged side shows through the lip.
  // Below it the viewer sees reflected light, not a second transparent ball.
  float shallows=1.-smoothstep(.0,.014,h);
  color=over(color,mirror*(edge*.36*amount*deep*flooded));
  color=over(color,sunk*vec4(.53,.73,.86,1.)*(edge*.55*amount*shallows));
  // Before the water is up to it, all of the shelf is dry.
  color=over(color,prop*((1.-edge*flooded)*smoothstep(.0,.02,time)*fade));
  // Water stands up a little where it meets something.
  float meet=exp(-h*h/.000012)*prop.a*flooded*(.06+min(.4,swell.a))*(.5+noise(at*3.));
  color=over(color,vec4(uGlint,1.)*meet*fade);
  // Never more light than cover: browsers disagree on how to draw that.
  color.rgb=min(color.rgb,vec3(1.));
  gl_FragColor=vec4(color.rgb,clamp(color.a,max(color.r,max(color.g,color.b)),1.));
}
`;
