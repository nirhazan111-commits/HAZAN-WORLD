// Shooting effects, for the picture only: nothing here decides what was hit.
// Particles are written once at birth and moved by the vertex shader from the clock, in two ring buffers
// (glow and sparks, smoke and dust). The newest replaces the oldest; a shot allocates nothing on the GPU.
import * as T from '../three.module.min.js';
import { cv } from './world.js';

const V3 = () => new T.Vector3(), rr = (a, b) => a + (b - a) * Math.random();
const PUFF = 0, PLUME = 1, SPARK = 2, DOT = 3, RING = 4;

// two films of 16 frames: a ball of smoke that swells and falls apart, and a plume of dirt thrown up.
// Red is how thick it is, green is light from the upper left.
function smokeFilm() {
  const h = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s) };
  const vn = (x, y) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g); return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v };
  const fbm = (x, y) => .55 * vn(x, y) + .3 * vn(x * 2.1 + 5, y * 2.1) + .15 * vn(x * 4.3, y * 4.3 + 9);
  const S = 64, c = document.createElement('canvas'); c.width = S * 8; c.height = S * 4; const g = c.getContext('2d'), im = g.createImageData(c.width, c.height);
  for (let film = 0; film < 2; film++) for (let f = 0; f < 16; f++) {
    const k = f / 15, ox = (f % 8) * S, oy = (film * 2 + (f >> 3)) * S;
    const dens = (x, y) => {
      const n = fbm(x * 3 + film * 9, y * 3 - k * 1.6);
      if (!film) { const r = Math.hypot(x, y) / (.55 + .4 * Math.sqrt(k)); return Math.max(0, Math.min(1, (1 - r * r + (n - .5) * 1.7) * 1.6 - k * k * .9)) }
      const t = (1 - y) / 2, top = .25 + .72 * Math.sqrt(k), w = (.12 + t * .55) * (.6 + .6 * k);
      return Math.max(0, Math.min(1, (1 - Math.pow(x / w, 2) + (n - .5) * 2.4) * 1.3)) * Math.max(0, Math.min(1, (top - t) * 5)) * (1 - k * k * .8) * Math.min(1, t * 14 + .3);
    };
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const x = (i + .5) / S * 2 - 1, y = (j + .5) / S * 2 - 1, edge = Math.min(1, Math.min(i, j, S - 1 - i, S - 1 - j) / 3);
      const d = dens(x, y) * edge, lit = Math.max(0, Math.min(1, .6 + (d - dens(x - .16, y - .16)) * 1.1));
      const q = ((oy + j) * c.width + ox + i) * 4; im.data[q] = d * 255; im.data[q + 1] = lit * 255; im.data[q + 3] = 255;
    }
  }
  g.putImageData(im, 0, 0); const t = new T.CanvasTexture(c); t.colorSpace = T.NoColorSpace; t.flipY = false; t.generateMipmaps = false; t.minFilter = T.LinearFilter; return t;
}

const PVS = `attribute vec4 a0,a1,a2,a3,a4,a5;uniform float time;varying vec2 q;varying vec4 col;varying vec3 info;varying float vz;
void main(){
  float t=time-a0.w,life=a1.w;
  if(t<0.||t>=life){gl_Position=vec4(2.,2.,2.,1.);return;}
  float drag=max(a3.z,.001),grav=a3.w,kind=a4.x,e=exp(-drag*t),f=(1.-e)/drag,u=t/life;
  vec3 p=a0.xyz+a1.xyz*f,vel=a1.xyz*e;p.y+=grav/drag*(t-f);vel.y+=grav*f;
  vec3 n=a5.xyz;
  if((kind>1.5&&kind<3.5)&&dot(n,n)>0.){float h=dot(n,p)+a5.w;if(h<0.){p-=n*h*1.38;vel-=n*dot(vel,n)*1.4;}}
  float size=mix(a3.x,a3.y,kind<1.5?1.-(1.-u)*(1.-u):u);
  vec2 c=position.xy;q=uv;
  float alpha=a2.w;
  if(kind<.5)alpha*=min(1.,t*30.)*(1.-u*u);else if(kind<1.5)alpha*=min(1.,t*40.)*(1.-u*u*u);else alpha*=1.-u*u;
  vec4 mv;
  if(kind>3.5){
    vec3 tx=normalize(cross(abs(n.y)<.9?vec3(0.,1.,0.):vec3(1.,0.,0.),n)),ty=cross(n,tx);
    mv=viewMatrix*vec4(p+(tx*c.x+ty*c.y)*size,1.);
  }else{
    vec3 centre=kind>.5&&kind<1.5?p+n*size*.42:p;
    mv=viewMatrix*vec4(centre,1.);
    if(kind>1.5&&kind<2.5){
      vec3 vv=(viewMatrix*vec4(vel,0.)).xyz;float sp=length(vv.xy);vec2 d=sp>1e-4?vv.xy/sp:vec2(0.,1.);
      float len=max(size,length(vel)*.035);mv.xy+=d*c.y*len+vec2(-d.y,d.x)*c.x*size;
    }else if(kind>.5&&kind<1.5){
      vec2 d=(viewMatrix*vec4(n,0.)).xy;float l=length(d);d=l>.25?d/l:vec2(0.,1.);
      mv.xy+=(d*c.y+vec2(d.y,-d.x)*c.x)*size;
    }else{
      float r=a4.z+a4.w*t,s=sin(r),k=cos(r);mv.xy+=mat2(k,s,-s,k)*c*size;
    }
  }
  float near=-mv.z;if(kind<1.5)alpha*=smoothstep(.25,.9,near);
  col=vec4(a2.rgb,alpha);info=vec3(kind,u,a4.y);vz=mv.z;
  gl_Position=projectionMatrix*mv;
}`;
const PFS = `uniform sampler2D film,depth;uniform float soft,camNear,camFar;uniform vec2 res;varying vec2 q;varying vec4 col;varying vec3 info;varying float vz;
void main(){
  float kind=info.x,u=info.y,light=info.z,a=col.a;vec3 rgb=col.rgb;
  if(kind<1.5){
    float f=min(u*15.,14.999),i=floor(f),row=kind<.5?0.:2.;
    vec2 c=vec2(clamp(q.x,.01,.99),clamp(1.-q.y,.01,.99));
    vec2 s0=vec2((mod(i,8.)+c.x)/8.,(row+floor(i/8.)+c.y)/4.),s1=vec2((mod(i+1.,8.)+c.x)/8.,(row+floor((i+1.)/8.)+c.y)/4.);
    vec2 t=mix(texture2D(film,s0).rg,texture2D(film,s1).rg,f-i);
    a*=t.r;rgb*=.55+.75*t.g;
  }else if(kind<2.5){a*=(1.-abs(q.x*2.-1.))*smoothstep(0.,.5,q.y);}
  else if(kind<3.5){a*=smoothstep(.5,.15,length(q-.5));}
  else{float r=length(q-.5)*2.;a*=smoothstep(.62,.86,r)*(1.-smoothstep(.86,1.,r));}
  if(soft>0.){
    float d=texture2D(depth,gl_FragCoord.xy/res).x*2.-1.,z=2.*camNear*camFar/(camFar+camNear-d*(camFar-camNear));
    a*=clamp((z+vz+(kind>.5?.12:0.))/.22,0.,1.);
  }
  if(a<.004)discard;
  gl_FragColor=vec4(rgb*a,a*(1.-light));
}`;

class Pool {
  constructor(n, uniforms) {
    this.n = n; this.i = 0; const g = new T.InstancedBufferGeometry(), quad = new T.PlaneGeometry(1, 1);
    g.index = quad.index; g.setAttribute('position', quad.attributes.position); g.setAttribute('uv', quad.attributes.uv); g.instanceCount = n;
    this.a = [0, 1, 2, 3, 4, 5].map(k => { const b = new T.InstancedBufferAttribute(new Float32Array(n * 4), 4); b.setUsage(T.DynamicDrawUsage); g.setAttribute('a' + k, b); return b });
    this.mesh = new T.Mesh(g, new T.ShaderMaterial({ vertexShader: PVS, fragmentShader: PFS, uniforms, transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 3; this.clear();
  }
  add(rows) { const i = this.i; this.i = (i + 1) % this.n; for (let k = 0; k < 6; k++) { this.a[k].array.set(rows[k], i * 4); this.a[k].addUpdateRange(i * 4, 4); this.a[k].needsUpdate = true } }
  clear() { this.i = 0; for (let i = 0; i < this.n; i++) this.a[1].array[i * 4 + 3] = 0; this.a[1].clearUpdateRanges(); this.a[1].needsUpdate = true }
}

// marks on the ground and on wood, each kind drawn in the shader
const MVS = `attribute vec2 info;attribute float seed;uniform float time;varying vec2 q;varying vec3 d;
void main(){q=uv*2.-1.;float age=time-info.y;d=vec3(info.x,clamp((22.-age)/2.5,0.,1.),seed);
  gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(position,1.);}`;
const MFS = `varying vec2 q;varying vec3 d;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
void main(){
  float kind=d.x,s=d.z*40.;vec2 p=q;if(kind>.5&&kind<1.5)p.x*=2.1;
  float an=atan(p.y,p.x),r=length(p)+(n(vec2(an*2.6+s,s))-.5)*.34+(n(q*6.+s)-.5)*.2;
  vec3 c;float a;
  if(kind<.5){ /* stone */ a=1.-smoothstep(.55,.72,r);c=mix(vec3(.62,.58,.5),vec3(.04),1.-smoothstep(.14,.3,r));
    float crack=(1.-smoothstep(.0,.07,abs(sin(an*3.+n(q*4.+s)*3.))))*(1.-smoothstep(.55,1.,r));a=max(a,crack*.7);c=mix(c,vec3(.07),crack*step(.3,r));}
  else if(kind<1.5){ /* wood */ a=1.-smoothstep(.6,.8,r);c=mix(vec3(.5,.34,.18)*(.7+.6*n(vec2(q.x*14.,q.y*2.)+s)),vec3(.015,.008,.004),1.-smoothstep(.22,.42,r));}
  else if(kind<2.5){ /* metal */ a=1.-smoothstep(.5,.95,r);c=mix(vec3(.03),vec3(.8,.82,.84),smoothstep(.2,.3,r)*(1.-smoothstep(.38,.52,r)));}
  else if(kind<3.5){ /* earth */ float cr=step(.72,n(q*9.+s))*(1.-smoothstep(.6,1.,r));a=max(1.-smoothstep(.45,.75,r),cr*.8);c=mix(vec3(.028,.017,.01),vec3(.11,.07,.04),max(cr,smoothstep(.2,.7,r)));}
  else{a=(1.-smoothstep(.2,.8,r))*.8;c=vec3(.03,.02,.02);}
  a*=d.y;if(a<.02)discard;gl_FragColor=vec4(c,a);
  #include <colorspace_fragment>
}`;
const MARK = { stone: [0, 1.5], wood: [1, 1.1], metal: [2, .85], grass: [3, 1.6], soil: [3, 1.6], soft: [4, 1.1] };

//                     dust color, dust amount
const MAT = { grass: [0xa49c6a, .8], soil: [0xc2a476, 1.2], stone: [0xd8ccb2, 1.15], wood: [0xbc9a72, .7], metal: [0x9a9a9a, .45], soft: [0xeee0c8, .7], water: [0xdfeaf0, .6] };
const COLORS = new Map(); const lin = hex => COLORS.get(hex) || COLORS.set(hex, new T.Color(hex)).get(hex);

export class FX {
  constructor(scene, ground) {
    this.scene = scene; this.ground = ground; this.smokeScene = new T.Scene(); this.time = 0; this.amount = 1; this.heat = 0; this.idle = 0; this.next = 0; this.flashT = 0; this.flashLife = .045; this.last = -1;
    this.u = { time: { value: 0 }, film: { value: smokeFilm() }, depth: { value: null }, soft: { value: 0 }, res: { value: new T.Vector2(1, 1) }, camNear: { value: .05 }, camFar: { value: 320 } };
    this.glow = new Pool(384, { ...this.u, soft: { value: 0 }, depth: { value: null } }); this.smoke = new Pool(256, this.u); scene.add(this.glow.mesh, this.smoke.mesh);
    // muzzle flash: four variations of a pistol's jets, two cards for depth
    const atlas = cv(512, 128, g => {
      for (let k = 0; k < 4; k++) {
        g.save(); g.translate(k * 128 + 64, 64); g.globalCompositeOperation = 'lighter';
        const jets = 3 + (k & 1); for (let i = 0; i < jets; i++) { const a = i / jets * 6.283 + rr(-.35, .35), l = rr(34, 60), w = rr(6, 11), gr = g.createLinearGradient(0, 0, Math.cos(a) * l, Math.sin(a) * l); gr.addColorStop(0, 'rgba(255,214,140,.85)'); gr.addColorStop(.5, 'rgba(255,140,40,.35)'); gr.addColorStop(1, 'rgba(255,80,10,0)'); g.fillStyle = gr; g.beginPath(); g.moveTo(Math.cos(a + 1.57) * w, Math.sin(a + 1.57) * w); g.quadraticCurveTo(Math.cos(a) * l * .55 + rr(-6, 6), Math.sin(a) * l * .55 + rr(-6, 6), Math.cos(a) * l, Math.sin(a) * l); g.lineTo(Math.cos(a - 1.57) * w, Math.sin(a - 1.57) * w); g.fill() }
        const c = g.createRadialGradient(0, 0, 0, 0, 0, 26); c.addColorStop(0, 'rgba(255,250,228,1)'); c.addColorStop(.45, 'rgba(255,208,118,.75)'); c.addColorStop(1, 'rgba(255,140,40,0)'); g.fillStyle = c; g.fillRect(-30, -30, 60, 60); g.restore();
      }
    });
    this.flash = [0, 1].map(() => { const t = atlas.clone(); t.repeat.set(.25, 1); t.wrapS = T.ClampToEdgeWrapping; const s = new T.Sprite(new T.SpriteMaterial({ map: t, blending: T.AdditiveBlending, depthWrite: false, fog: false, color: new T.Color(3, 3, 3) })); s.visible = false; scene.add(s); return s });
    this.light = new T.PointLight(0xffd890, 0, 3, 1.5); scene.add(this.light);
    // on weak phones the shot's light on the ground is a faint disc instead of a screen pass
    const disc = cv(128, 128, g => { const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, 'rgba(255,200,120,.5)'); r.addColorStop(1, 'rgba(255,160,60,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128) });
    this.disc = new T.Mesh(new T.PlaneGeometry(3, 3).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ map: disc, blending: T.AdditiveBlending, transparent: true, depthWrite: false })); this.disc.visible = false; scene.add(this.disc); this.useDisc = false;
    this.lamps = [0, 1, 2, 3].map(() => ({ pos: V3(), color: new T.Color(), radius: 1, power: 0, t: 0, life: 1 })); this.li = 0;
    // marks
    const mg = new T.PlaneGeometry(1, 1); this.minfo = new T.InstancedBufferAttribute(new Float32Array(192), 2); this.mseed = new T.InstancedBufferAttribute(new Float32Array(96), 1); mg.setAttribute('info', this.minfo); mg.setAttribute('seed', this.mseed);
    this.marks = new T.InstancedMesh(mg, new T.ShaderMaterial({ vertexShader: MVS, fragmentShader: MFS, uniforms: { time: this.u.time }, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), 96); this.marks.frustumCulled = false; this.marks.renderOrder = 1; scene.add(this.marks);
    // solid chips
    this.chips = new T.InstancedMesh(new T.TetrahedronGeometry(1), new T.MeshStandardMaterial({ roughness: .9 }), 110); this.chips.frustumCulled = false; this.chips.instanceMatrix.setUsage(T.DynamicDrawUsage); scene.add(this.chips);
    this.chip = Array.from({ length: 110 }, () => ({ p: V3(), v: V3(), s: V3(), r: new T.Euler(), w: 0, t: 0, life: 1, floor: 0, hop: 0 })); this.ci = 0;
    // tracers
    this.tracers = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), new T.MeshBasicMaterial({ color: new T.Color(0xffd88a).multiplyScalar(3), blending: T.AdditiveBlending, depthWrite: false, fog: false }), 32); this.tracers.frustumCulled = false; scene.add(this.tracers);
    this.tr = Array.from({ length: 32 }, () => ({ a: V3(), d: V3(), len: 0, at: 0, on: false })); this.ti = 0;
    this.M = new T.Matrix4(); this.Q = new T.Quaternion(); this.S = V3(); this.P = V3(); this.clear();
  }
  setSoft(on) { const s = on ? this.smokeScene : this.scene; if (this.smoke.mesh.parent !== s) s.add(this.smoke.mesh); this.u.soft.value = on ? 1 : 0; if (!on) this.u.depth.value = null }
  depth(tex, w, h) { this.u.depth.value = tex; this.u.res.value.set(w, h) }
  get smoking() { return this.time < this.smokeUntil }
  // one particle. o: pos, vel, life, color, alpha, size0, size1, drag, grav, kind, light, rot, spin, normal
  p(o) {
    const n = o.normal, P = o.pos, v = o.vel || ZERO, c = lin(o.color), k = o.light ? 3.7 : 1, kind = o.kind || 0;
    const rows = [[P.x, P.y, P.z, this.time + (o.delay || 0)], [v.x, v.y, v.z, o.life], [c.r * k, c.g * k, c.b * k, o.alpha ?? 1], [o.size0, o.size1 ?? o.size0, o.drag || 0, o.grav || 0], [kind, o.light || 0, o.rot ?? rr(0, 6.28), o.spin || 0], n ? [n.x, n.y, n.z, -n.dot(o.plane || P)] : [0, 0, 0, 0]];
    if (kind < 2) { this.smoke.add(rows); this.smokeUntil = Math.max(this.smokeUntil, this.time + o.life + (o.delay || 0)) } else this.glow.add(rows);
  }
  lamp(pos, color, radius, power, life) { const l = this.lamps[this.li++ % 4]; l.pos.copy(pos); l.color.set(color); l.radius = radius; l.power = power; l.t = l.life = life }
  // the flash, smoke and tracer of a shot. m: muzzle, f: barrel direction, end: where the bullet went
  shot(m, f, end, eye, fp, port, side) {
    let k; do k = Math.random() * 4 | 0; while (k === this.last); this.last = k;
    const size = (fp ? .2 : .34) * rr(.75, 1.25), rot = rr(-.35, .35);
    this.flash.forEach((s, i) => { s.material.map.offset.x = ((k + i) % 4) / 4; s.material.rotation = rot; s.position.copy(m).addScaledVector(f, i ? .03 + size * .55 : .03); s.scale.setScalar(size * (i ? .62 : 1)); s.material.opacity = 1; s.visible = true });
    this.flashT = this.flashLife = .045; this.light.position.copy(m).addScaledVector(f, .12); this.lightK = 1.5 * (size / (fp ? .2 : .34));
    this.lamp(this.P.copy(m).addScaledVector(f, .4), 0xffcf8a, 5, 1.3, .07);
    if (this.useDisc) { this.disc.position.set(m.x + f.x * .8, this.ground(m.x, m.z) + .03, m.z + f.z * .8); this.disc.visible = true }
    const n = this.amount < 1 && Math.random() > this.amount ? 0 : Math.random() < .5 ? 1 : 2;
    for (let i = 0; i < n; i++) this.p({ pos: V3().copy(m).addScaledVector(f, .06 + i * .07), vel: V3().copy(f).multiplyScalar(rr(.5, 1.1)).add(V3().set(rr(-.15, .15), rr(.1, .35), rr(-.15, .15))), life: rr(.32, .5), color: 0xc4c7cb, alpha: fp ? .24 : .42, size0: .03, size1: .18, drag: 3, grav: .25, spin: rr(-1.5, 1.5) });
    if (Math.random() < .3) this.p({ pos: V3().copy(m).addScaledVector(f, .03), vel: V3().copy(f).multiplyScalar(rr(3, 6)).add(V3().set(rr(-1, 1), rr(-.6, 1), rr(-1, 1))), life: rr(.08, .18), color: 0xffb050, light: 1, size0: .006, kind: SPARK, drag: 4, grav: -6 });
    this.p({ pos: port, vel: V3().copy(side).multiplyScalar(.3).setY(.25), life: .25, color: 0xc4c7cb, alpha: .25, size0: .02, size1: .09, drag: 3 });
    this.heat = Math.min(1, this.heat + .16); this.idle = 0;
    const t = this.tr[this.ti++ % 32]; t.a.copy(m); t.d.subVectors(end, m); t.len = t.d.length(); t.d.divideScalar(t.len || 1); t.at = 0; t.on = t.len > 1.5;
  }
  // what a bullet does to what it met. mat: grass soil stone wood metal soft water. scale: less when far
  impact(mat, pos, normal, dist) {
    const [col, amt] = MAT[mat], far = Math.max(.25, Math.min(1, 1.2 - dist / 48)) * this.amount, N = v => Math.max(1, Math.round(v * far)), n = V3().copy(normal).normalize();
    const out = (speed, spread) => V3().set(rr(-1, 1), rr(-1, 1), rr(-1, 1)).multiplyScalar(spread).add(n).normalize().multiplyScalar(speed);
    const at = V3().copy(pos).addScaledVector(n, .02), big = 1 + Math.min(1.2, dist / 30); // a little larger far away, so it reads
    this.p({ pos: at, normal: n, kind: PLUME, life: rr(.38, .55), color: col, alpha: 1, size0: .34 * amt * big, size1: rr(.75, 1.05) * amt * big });
    for (let i = 0; i < N(2); i++) this.p({ pos: at, vel: out(rr(.4, 1.1), .7), normal: n, life: rr(.5, .95), color: col, alpha: Math.min(.85, .75 * amt), size0: .14 * big, size1: .7 * amt * big, drag: 2.6, grav: -.1, spin: rr(-1.2, 1.2) });
    const sparks = (count, speed, spread) => { for (let i = 0; i < N(count); i++) this.p({ pos: at, vel: out(rr(speed * .4, speed), spread), normal: n, plane: pos, kind: SPARK, light: 1, color: 0xffb347, life: rr(.18, .42), size0: .02 * big, drag: 1.6, grav: -11 }) };
    const chips = (count, color, long, sp = 3) => { for (let i = 0; i < N(count); i++) { const c = this.chip[this.ci++ % 110]; c.p.copy(at); c.v.copy(out(rr(1, sp), .9)); c.v.y += rr(.3, 1.6); const s = rr(.018, .036); c.s.set(s, s, s * long); c.r.set(rr(0, 6), rr(0, 6), rr(0, 6)); c.w = rr(8, 22); c.t = c.life = rr(.6, 1.1); c.floor = this.ground(pos.x, pos.z) + .01; c.hop = 1; this.chips.setColorAt((this.ci - 1) % 110, lin(color)); this.chips.instanceColor.needsUpdate = true } };
    if (mat === 'grass') { chips(4, 0x6c8a34, 3.5); chips(4, 0x6e5433, 1) }
    else if (mat === 'soil') chips(8, 0x6e5433, 1);
    else if (mat === 'stone') { chips(5, 0xb8ad97, 1.2, 4); sparks(2, 5, .55) }
    else if (mat === 'wood') chips(5, 0xb89060, 3, 3.5);
    else if (mat === 'metal') {
      sparks(8, 8, .55); this.p({ pos: at, kind: DOT, light: 1, color: 0xffc870, life: .04, size0: .22 * big });
      this.p({ pos: at, kind: DOT, light: 1, color: 0xff7a2a, life: .7, size0: .06, size1: .02 }); this.lamp(at, 0xffb060, 2.5, 1.5, .09);
    } else if (mat === 'soft') { chips(4, 0xc9a06a, 1); this.p({ pos: at, normal: n, plane: pos, kind: DOT, light: 1, color: 0xffc890, life: .06, size0: .12 * big }) }
    else if (mat === 'water') {
      for (let i = 0; i < N(8); i++) this.p({ pos: at, vel: out(rr(1.5, 3.5), .5), normal: n, plane: pos, kind: DOT, color: 0xdfeaf0, alpha: .8, life: rr(.3, .6), size0: .02, grav: -11, drag: .8 });
      this.p({ pos: at, normal: n, kind: RING, color: 0xdfeaf0, alpha: .7, life: .7, size0: .08, size1: .9 });
    }
    if (mat !== 'water' && mat !== 'metal' && mat !== 'soft') this.mark(mat, pos, n);
  }
  // a steel or bright hit on a target: a small ring that tells the player at once
  ring(pos, normal, color, size) { this.p({ pos, normal, kind: RING, light: 1, color, alpha: .8, life: .2, size0: size * .2, size1: size }) }
  mark(mat, pos, n) {
    const [kind, f] = MARK[mat], i = this.mi++ % 96, size = rr(.13, .19) * f;
    this.Q.setFromUnitVectors(FWD, n); if (kind !== 1) this.Q.multiply(QZ.setFromAxisAngle(FWD, rr(0, 6.28)));
    this.marks.setMatrixAt(i, this.M.compose(this.P.copy(pos).addScaledVector(n, .012), this.Q, this.S.set(size, size, 1))); this.marks.instanceMatrix.needsUpdate = true;
    this.minfo.setXY(i, kind, this.time); this.minfo.needsUpdate = true; this.mseed.setX(i, Math.random()); this.mseed.needsUpdate = true;
  }
  update(dt, cam, muzzle) {
    this.time += dt; this.u.time.value = this.time; this.u.camNear.value = cam.near; this.u.camFar.value = cam.far;
    if ((this.flashT -= dt) <= 0) { this.flash[0].visible = this.flash[1].visible = this.disc.visible = false; this.light.intensity = 0 }
    else { const k = this.flashT / this.flashLife; this.flash[0].material.opacity = this.flash[1].material.opacity = Math.min(1, k * 1.6); this.light.intensity = this.lightK * k }
    for (const l of this.lamps) if (l.t > 0) l.t -= dt;
    // a hot barrel smokes once the shooting stops
    this.idle += dt; this.heat = Math.max(0, this.heat - dt * .22);
    if (muzzle && this.idle > .12 && this.heat > .25 && (this.next -= dt) <= 0) { this.next = .075; this.p({ pos: muzzle(), vel: V3().set(rr(-.03, .03), rr(.12, .2), rr(-.03, .03)), life: 1.1, color: 0xc4c7cb, alpha: .34 * this.heat, size0: .012, size1: .08, drag: .5, spin: rr(-1, 1) }) }
    let live = false;
    for (let i = 0; i < 110; i++) {
      const c = this.chip[i]; if (c.t <= 0) continue; c.t -= dt; live = true;
      c.v.y -= 11 * dt; c.p.addScaledVector(c.v, dt); c.r.x += c.w * dt; c.r.y += c.w * .6 * dt;
      if (c.p.y < c.floor) { c.p.y = c.floor; if (c.hop-- > 0) { c.v.y = Math.abs(c.v.y) * .35; c.v.x *= .4; c.v.z *= .4 } else { c.v.set(0, 0, 0); c.w = 0 } }
      const k = c.t <= 0 ? 0 : Math.min(1, c.t * 4); this.chips.setMatrixAt(i, this.M.compose(c.p, this.Q.setFromEuler(c.r), this.S.copy(c.s).multiplyScalar(k)));
    }
    if (live) this.chips.instanceMatrix.needsUpdate = true;
    let any = false;
    for (let i = 0; i < 32; i++) {
      const t = this.tr[i]; if (!t.on) continue; any = true; t.at += 230 * dt;
      const head = Math.min(t.at, t.len), tail = Math.max(0, t.at - 3); if (tail >= t.len) { t.on = false; this.tracers.setMatrixAt(i, NONE); continue }
      const mid = this.P.copy(t.a).addScaledVector(t.d, (head + tail) / 2), w = .009 + Math.min(.03, .0009 * mid.distanceTo(cam.position));
      this.tracers.setMatrixAt(i, this.M.compose(mid, this.Q.setFromUnitVectors(FWD, t.d), this.S.set(w, w, Math.max(.01, head - tail))));
    }
    if (any) this.tracers.instanceMatrix.needsUpdate = true;
  }
  clear() {
    this.glow.clear(); this.smoke.clear(); this.smokeUntil = 0; this.heat = 0; this.flashT = 0; this.flash.forEach(s => { s.visible = false }); this.light.intensity = 0; this.disc.visible = false; this.mi = 0;
    for (const l of this.lamps) l.t = 0;
    for (let i = 0; i < 96; i++) this.marks.setMatrixAt(i, NONE); this.marks.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < 110; i++) { this.chip[i].t = 0; this.chips.setMatrixAt(i, NONE); this.chips.setColorAt(i, lin(0x808080)) } this.chips.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < 32; i++) { this.tr[i].on = false; this.tracers.setMatrixAt(i, NONE) } this.tracers.instanceMatrix.needsUpdate = true;
  }
}
const ZERO = new T.Vector3(), FWD = new T.Vector3(0, 0, 1), QZ = new T.Quaternion(), NONE = new T.Matrix4().makeScale(0, 0, 0);
