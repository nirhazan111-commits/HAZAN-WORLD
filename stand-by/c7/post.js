// The picture after the world is drawn. The world goes into a half float buffer; this file adds ambient occlusion,
// light shafts, smoke (drawn at half size against the depth), the light thrown by a shot, bloom, tone mapping and color.
// Quality: 0 low (nothing here, the renderer draws straight to the screen), 1 medium (bloom), 2 high, 3 ultra.
import * as T from '../three.module.min.js';

const VS = 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}';
const DEPTH = `uniform sampler2D tD;uniform mat4 ip;
vec3 viewAt(vec2 u){vec4 p=ip*vec4(u*2.-1.,texture2D(tD,u).x*2.-1.,1.);return p.xyz/p.w;}`;
const pass = (frag, uniforms) => new T.ShaderMaterial({ vertexShader: VS, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });

// occlusion (r) and light shafts (g), a third of the size. The 4x4 pattern is removed exactly by the 4x4 blur.
const AIR = `#include <packing>
varying vec2 v;${DEPTH}
uniform sampler2D tS;uniform mat4 cw,sm,pr;uniform vec3 eyeW,sunW;uniform vec2 px;uniform float time,shafts;
float bayer(vec2 p){ivec2 i=ivec2(mod(p,4.));int k=i.x+i.y*4;float m[16]=float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);return (m[k]+.5)/16.;}
void main(){
  vec3 p=viewAt(v);float z=-p.z,o=0.,j=bayer(gl_FragCoord.xy);
  if(z>1.&&z<45.){
    vec3 n=normalize(cross(viewAt(v+vec2(px.x,0.))-p,viewAt(v+vec2(0.,px.y))-p));if(n.z<0.)n=-n;
    for(int i=0;i<9;i++){float a=(float(i)+j)*2.39996,r=.06+.5*(float(i)+1.)/9.;
      vec3 s=p+vec3(cos(a),sin(a),0.)*r+n*r*.6;vec4 c=pr*vec4(s,1.);vec2 u=c.xy/c.w*.5+.5;
      vec3 d=viewAt(u)-p;float l=length(d);
      if(l<.9)o+=max(0.,dot(n,d/max(l,1e-4))-.12)*(1.-l/.9);}
    o=clamp(o/9.*3.2,0.,1.)*(1.-smoothstep(25.,45.,z))*smoothstep(1.,1.6,z);
  }
  float lit=0.;
  if(shafts>0.){
    vec3 w=(cw*vec4(p,1.)).xyz,ray=w-eyeW;float len=min(length(ray),75.);ray=normalize(ray);
    float c=dot(ray,sunW),gain=.1+1.1*pow(c*.5+.5,6.),prev=0.;
    for(int i=0;i<14;i++){float f=(float(i)+j)/14.,t=len*f*f,seg=t-prev;prev=t;
      vec3 q=eyeW+ray*t;vec4 s=sm*vec4(q,1.);vec3 sc=s.xyz/s.w;float l=1.;
      if(sc.x>0.&&sc.x<1.&&sc.y>0.&&sc.y<1.&&sc.z<1.)l=step(sc.z-.002,unpackRGBAToDepth(texture2D(tS,sc.xy)));
      float gap=smoothstep(.25,.75,.5+.5*sin(q.x*.33+q.z*.21+time*.14)*sin(q.z*.47-q.x*.13-time*.09));
      lit+=l*(.35+.65*gap)*exp(-max(q.y,0.)*.075)*seg;}
    lit=clamp(lit*gain*.0042,0.,.42);
  }
  gl_FragColor=vec4(o,lit,0.,1.);
}`;
const BLUR = `varying vec2 v;uniform sampler2D tA;uniform vec2 px;${DEPTH}
void main(){float z=-viewAt(v).z;vec2 s=vec2(0.);float n=0.;
  for(int x=-2;x<2;x++)for(int y=-2;y<2;y++){vec2 u=v+(vec2(x,y)+.5)*px;float w=1./(1.+abs(-viewAt(u).z-z)*(6./max(z,1.)));s+=texture2D(tA,u).rg*w;n+=w;}
  gl_FragColor=vec4(s/n,0.,1.);}`;
// bloom: only what is brighter than sunlit white. The first step also keeps single bright pixels from flickering.
const DOWN = `varying vec2 v;uniform sampler2D tI;uniform vec2 px;uniform float first;
void main(){vec3 s=vec3(0.);float n=0.;
  for(int i=0;i<4;i++){vec3 c=texture2D(tI,v+px*(vec2(i&1,i>>1)*2.-1.)).rgb;float w=1.;
    if(first>0.){float b=max(c.r,max(c.g,c.b));c*=smoothstep(1.35,2.3,b);w=1./(1.+b);}s+=c*w;n+=w;}
  gl_FragColor=vec4(min(s/n,vec3(24.)),1.);}`;
const UP = `varying vec2 v;uniform sampler2D tI;uniform vec2 px;
void main(){vec3 s=vec3(0.);for(int x=-1;x<2;x++)for(int y=-1;y<2;y++){float w=(x==0?2.:1.)*(y==0?2.:1.);s+=texture2D(tI,v+vec2(x,y)*px).rgb*w;}gl_FragColor=vec4(s/16.,1.);}`;

export const LOOKS = [
  ['Natural', [1, 1, 1], [1, 1, 1], 1, 0],
  ['Cinematic', [.93, .99, 1.08], [1.05, 1.01, .95], 1.04, .14],
  ['Vivid', [1, 1, 1], [1, 1, 1], 1.2, .35],
  ['Warm', [1.04, .99, .93], [1.07, 1.01, .9], 1.05, .15],
  ['Cool', [.92, .99, 1.1], [.96, 1, 1.06], .98, .15]];

const FINAL = `varying vec2 v;${DEPTH}
uniform sampler2D tC,tA,tB,tSm;uniform float air,smoke,bloom,exposure,sat,con,time;uniform vec3 shade,high;
uniform vec4 lamp[4];uniform vec3 lampC[4];
vec3 neutral(vec3 c){const float S=.76,D=.15;float x=min(c.r,min(c.g,c.b)),o=x<.08?x-6.25*x*x:.04;c-=o;float p=max(c.r,max(c.g,c.b));if(p<S)return c;
  float d=1.-S,np=1.-d*d/(p+d-S);c*=np/p;float g=1.-1./(D*(p-np)+1.);return mix(c,vec3(np),g);}
void main(){
  vec3 c=texture2D(tC,v).rgb,p=viewAt(v);float z=-p.z;
  if(air>0.){vec2 a=texture2D(tA,v).rg;c*=mix(vec3(1.),vec3(.16,.14,.2),a.r*.65);c=c*(1.-a.g*.8)+vec3(1.,.93,.76)*a.g;}
  vec3 sum=vec3(0.);for(int i=0;i<4;i++){if(lamp[i].w>0.){float l=distance(p,lamp[i].xyz),k=max(0.,1.-l/lamp[i].w);sum+=lampC[i]*k*k/(1.+l*l*.35);}}
  if(z>.75)c+=(c+.02)*sum;
  if(smoke>0.){vec4 s=texture2D(tSm,v);c=c*(1.-s.a)+s.rgb;}
  if(bloom>0.)c+=texture2D(tB,v).rgb*.2;
  c=neutral(c*exposure);
  c=pow(max(c,0.),vec3(1./2.2));
  float l=dot(c,vec3(.299,.587,.114));c*=mix(shade,high,smoothstep(.15,.85,l));
  c=clamp(mix(vec3(dot(c,vec3(.299,.587,.114))),c,sat),0.,1.);
  c=mix(c,c*c*(3.-2.*c),con);
  c+=(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.;
  gl_FragColor=vec4(c,1.);
}`;

export class Post {
  constructor(R) {
    this.R = R; this.quality = 2; this.cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.scene = new T.Scene();
    this.quad = new T.Mesh(new T.PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.scene.add(this.quad);
    const V2 = () => ({ value: new T.Vector2() }), M4 = () => ({ value: new T.Matrix4() }), t = () => ({ value: null });
    const depth = this.depth = { tD: t(), ip: M4() };
    this.air = pass(AIR, { ...depth, tS: t(), cw: M4(), sm: M4(), pr: M4(), eyeW: { value: new T.Vector3() }, sunW: { value: new T.Vector3() }, px: V2(), time: { value: 0 }, shafts: { value: 0 } });
    this.blur = pass(BLUR, { ...depth, tA: t(), px: V2() });
    this.down = pass(DOWN, { tI: t(), px: V2(), first: { value: 0 } });
    this.up = pass(UP, { tI: t(), px: V2() }); this.up.blending = T.AdditiveBlending; this.up.transparent = true;
    this.final = pass(FINAL, { ...depth, tC: t(), tA: t(), tB: t(), tSm: t(), air: { value: 0 }, smoke: { value: 0 }, bloom: { value: 1 }, exposure: { value: 1 }, sat: { value: 1 }, con: { value: 0 }, time: { value: 0 }, shade: { value: new T.Vector3(1, 1, 1) }, high: { value: new T.Vector3(1, 1, 1) }, lamp: { value: [0, 1, 2, 3].map(() => new T.Vector4()) }, lampC: { value: [0, 1, 2, 3].map(() => new T.Vector3()) } });
    this.size = new T.Vector2(); this.rt = null; this.look(1);
  }
  look(i) { const [, s, h, sat, con] = LOOKS[i] || LOOKS[0], u = this.final.uniforms; u.shade.value.set(...s); u.high.value.set(...h); u.sat.value = sat; u.con.value = con }
  drop() { if (!this.rt) return; this.rt.depthTexture.dispose(); for (const r of [this.rt, this.smoke, this.a, this.b, ...this.mips]) r.dispose(); this.rt = null }
  setQuality(q) { this.quality = q; this.drop() }
  build(w, h) {
    this.drop(); this.w = w; this.h = h;
    const make = (W, H, o = {}) => new T.WebGLRenderTarget(Math.max(1, W | 0), Math.max(1, H | 0), { type: T.HalfFloatType, depthBuffer: false, ...o });
    this.rt = make(w, h, { depthBuffer: true, samples: 4, depthTexture: new T.DepthTexture(w, h) });
    this.smoke = make(w / 2, h / 2); this.a = make(w / 3, h / 3); this.b = make(w / 3, h / 3);
    this.mips = []; for (let i = 0, W = w / 2, H = h / 2; i < 5; i++, W /= 2, H /= 2) this.mips.push(make(W, H));
  }
  draw(mat, target, clear = true) { this.quad.material = mat; this.R.setRenderTarget(target); const a = this.R.autoClear; this.R.autoClear = clear; this.R.render(this.scene, this.cam); this.R.autoClear = a }
  // o: { sun, exposure, time, lamps, smokeScene (or null), onDepth(texture, width, height) }
  render(scene, cam, o) {
    const R = this.R;
    if (!this.quality) { R.toneMappingExposure = o.exposure; R.setRenderTarget(null); R.render(scene, cam); return }
    R.getDrawingBufferSize(this.size); const w = this.size.x, h = this.size.y; if (!this.rt || w !== this.w || h !== this.h) this.build(w, h);
    R.setRenderTarget(this.rt); R.render(scene, cam);
    const high = this.quality > 1, f = this.final.uniforms; this.depth.tD.value = this.rt.depthTexture; this.depth.ip.value.copy(cam.projectionMatrixInverse);
    if (high) {
      const u = this.air.uniforms, s = o.sun.shadow; u.cw.value.copy(cam.matrixWorld); u.pr.value.copy(cam.projectionMatrix); u.eyeW.value.setFromMatrixPosition(cam.matrixWorld);
      u.sunW.value.subVectors(o.sun.position, o.sun.target.position).normalize(); u.time.value = o.time; u.shafts.value = s.map ? 1 : 0; if (s.map) { u.tS.value = s.map.texture; u.sm.value.copy(s.matrix) }
      u.px.value.set(1 / this.a.width, 1 / this.a.height); this.draw(this.air, this.a);
      this.blur.uniforms.tA.value = this.a.texture; this.blur.uniforms.px.value.set(1 / this.a.width, 1 / this.a.height); this.draw(this.blur, this.b);
    }
    f.air.value = high ? 1 : 0; f.tA.value = this.b.texture;
    f.smoke.value = 0;
    if (high && o.smokeScene) {
      o.onDepth(this.rt.depthTexture, this.smoke.width, this.smoke.height);
      const col = R.getClearColor(this.col || (this.col = new T.Color())), al = R.getClearAlpha(); R.setRenderTarget(this.smoke); R.setClearColor(0x000000, 0); R.clear(); R.render(o.smokeScene, cam); R.setClearColor(col, al);
      f.smoke.value = 1; f.tSm.value = this.smoke.texture;
    }
    let src = this.rt;
    for (let i = 0; i < 5; i++) { const u = this.down.uniforms; u.tI.value = src.texture; u.px.value.set(.5 / this.mips[i].width, .5 / this.mips[i].height); u.first.value = i ? 0 : 1; this.draw(this.down, this.mips[i]); src = this.mips[i] }
    for (let i = 4; i > 0; i--) { const u = this.up.uniforms; u.tI.value = this.mips[i].texture; u.px.value.set(1 / this.mips[i].width, 1 / this.mips[i].height); this.draw(this.up, this.mips[i - 1], false) }
    f.tC.value = this.rt.texture; f.tB.value = this.mips[0].texture; f.exposure.value = o.exposure;
    for (let i = 0; i < 4; i++) {
      const l = high && o.lamps[i], v = f.lamp.value[i]; if (!l || l.t <= 0) { v.w = 0; continue }
      const p = l.pos.clone().applyMatrix4(cam.matrixWorldInverse); v.set(p.x, p.y, p.z, l.radius); const k = l.power * (l.t / l.life); f.lampC.value[i].set(l.color.r * k, l.color.g * k, l.color.b * k);
    }
    this.draw(this.final, null);
  }
}
