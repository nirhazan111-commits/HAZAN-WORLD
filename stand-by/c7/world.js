import * as T from '../three.module.min.js';
import { merge } from './merge.js';
const V = (x, y, z) => new T.Vector3(x, y, z);
let sd = 7; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647, rr = (a, b) => a + (b - a) * rnd();
const hs = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s) };
const vn = (x, y) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g); return (hs(i, j) * (1 - u) + hs(i + 1, j) * u) * (1 - v) + (hs(i, j + 1) * (1 - u) + hs(i + 1, j + 1) * u) * v };
const fbm = (x, y, o = 5) => { let a = .5, s = 0; for (let k = 0; k < o; k++) { s += a * vn(x, y); x = x * 2.03 + 17; y = y * 2.03 + 9; a *= .5 } return s };
export const height = (x, z) => { const b = Math.max(-z - 18.5 + 1.6 * vn(x * .25, 3), -x - 9.5 + 1.2 * vn(z * .25, 8), x - 15 + vn(z * .25, 18)); if (b < 0) return .03 * fbm(x, z); const t = Math.min(1, b / 7.5), top = 7.2 + 1.5 * vn(x * .16 + 3, z * .16); return top * (t * t * (3 - 2 * t) * .55 + t * .45) + (fbm(x * .55, z * .55) - .48) * 2.1 * Math.min(1, b / 2) + (fbm(x * 2, z * 2, 4) - .48) * .5 * Math.min(1, b) };
const cv = (w, h, f) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; t.wrapS = t.wrapT = T.RepeatWrapping; return t };
// sun: color, power, direction. sky: horizon, middle, top. cloud: how much of the sky it covers
const THEMES = {
  forest: { sky: [[.74,.87,.93],[.46,.70,.90],[.24,.47,.78]], cloud: .55, fog: 0xaac6d4, fn: 24, ff: 190, hemi: [0xcfdff0, 0x8f8a62, 1.7], sun: [0xffe6c0, 3.4, -22, 46, 30], tint: [1.3, 1.27, 1.18], grass: 1, wet: .8, tree: 0xf0ffe0, exp: 1.6 },
  range:  { sky: [[.80,.905,.95],[.50,.745,.925],[.27,.53,.83]], cloud: .42, fog: 0xb4d2e4, fn: 30, ff: 220, hemi: [0xcfdff0, 0xb0a071, 1.8], sun: [0xffe6c0, 2.85, 38, 52, 24], tint: [1.3, 1.26, 1.14], grass: 1, wet: .25, tree: 0xffffec, exp: 1.55 },
  desert: { sky: [[.88,.90,.88],[.56,.74,.90],[.30,.52,.80]], cloud: .18, fog: 0xd6cdb4, fn: 34, ff: 260, hemi: [0xd8e6f4, 0xb89468, 1.5], sun: [0xffdfb0, 3.4, -28, 40, 22], tint: [1.75, 1.52, 1.2], grass: .25, wet: 0, tree: 0xd0c8a0, exp: 1.2 },
  dusk:   { sky: [[1.0,.66,.42],[.62,.50,.66],[.20,.24,.46]], cloud: .5, fog: 0xa8949c, fn: 24, ff: 180, hemi: [0xa8b0e0, 0x7a5a48, 1.25], sun: [0xffbc88, 3.0, -40, 24, 12], tint: [1.2, 1.17, 1.22], grass: .8, wet: .9, tree: 0xd8b8a0, exp: 1.65 } };

// fog grows softly and stops at 94%
T.ShaderChunk.fog_fragment = `#ifdef USE_FOG
  float fogFactor = .94 * (1. - exp(-max(vFogDepth - fogNear, 0.) / (fogFar - fogNear) * 2.6));
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
#endif`;

const SKY_V = 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}';
const SKY_F = `varying vec3 d;uniform sampler2D clouds;uniform vec3 low,mid,top,sunDir,sunCol;uniform float cover,time;
void main(){
  vec3 r=normalize(d);float h=max(r.y,0.);
  vec3 c=mix(low,mid,smoothstep(0.,.22,h));c=mix(c,top,smoothstep(.22,.85,h));
  float s=max(dot(r,sunDir),0.);c+=sunCol*(pow(s,900.)*14.+pow(s,60.)*.22+pow(s,7.)*.1);
  vec2 uv=vec2(atan(r.z,r.x)/6.2832+.5+time*.0015,1.-clamp(h*1.6,0.,1.));
  vec2 m=texture2D(clouds,uv).rg;float k=smoothstep(1.-cover,1.-cover+.28,m.r)*smoothstep(.01,.09,h);
  vec3 cl=mix(mid*.55+low*.35,vec3(1.08,1.05,1.0)*(.55+.45*sunCol),m.g);c=mix(c,cl,k*.95);
  gl_FragColor=vec4(c,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
// cumulus painted once into a panorama: red is how much cloud, green is how lit
function cloudMap() {
  const W = 512, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), im = g.createImageData(W, H);
  const f = (x, y) => { const a = x / W * 6.2832, el = (1 - y / H) * .62, k = 2.2 / (Math.sin(el) + .2); return fbm(Math.cos(a) * k + 31, Math.sin(a) * k + 17 + el * 3, 5) };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const n = f(x, y), i = (y * W + x) * 4; im.data[i] = Math.max(0, Math.min(1, (n - .28) * 2.3)) * 255; im.data[i + 1] = Math.max(0, Math.min(1, .55 + (n - f(x + 3, y - 5)) * 5)) * 255; im.data[i + 3] = 255 }
  g.putImageData(im, 0, 0); const t = new T.CanvasTexture(c); t.wrapS = T.RepeatWrapping; return t;
}

export class World {
  constructor(R, scene, tex, props) {
    this.R = R; this.S = scene; this.tex = tex; this.props = props; this.stage = new T.Group(); scene.add(this.stage); this.pm = new T.PMREMGenerator(R);
    const v3 = () => ({ value: new T.Vector3() }); this.sky = { clouds: { value: cloudMap() }, low: v3(), mid: v3(), top: v3(), sunDir: v3(), sunCol: v3(), cover: { value: .4 }, time: { value: 0 } };
    this.dome = new T.Mesh(new T.SphereGeometry(150, 32, 16), new T.ShaderMaterial({ vertexShader: SKY_V, fragmentShader: SKY_F, uniforms: this.sky, side: T.BackSide, depthWrite: false })); scene.add(this.dome);
    this.hemi = new T.HemisphereLight(); scene.add(this.hemi); const s = this.sun = new T.DirectionalLight(); scene.add(s, s.target); s.castShadow = true; s.shadow.mapSize.set(2048, 2048); Object.assign(s.shadow.camera, { left: -13, right: 13, top: 12, bottom: -13, near: 1, far: 50 }); s.shadow.radius = 4; s.shadow.bias = -.0006; s.shadow.normalBias = .05;
    this.u = { tint: { value: V(1,1,1) }, wet: { value: 1 }, grs: { value: 1 } };
    this.terrain(); this.nature(); this.mats();
  }
  terrain() {
    const g = new T.PlaneGeometry(76, 60, 230, 180); g.rotateX(-Math.PI / 2); g.translate(3, 0, -14); const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, height(p.getX(i), p.getZ(i))); g.computeVertexNormals();
    const m = new T.MeshStandardMaterial({ roughness: .95 }), t = this.tex, U = this.u;
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, { tg: { value: t.g }, td: { value: t.d }, tgn: { value: t.gn }, tdn: { value: t.dn }, uT: U.tint, uW: U.wet, uG: U.grs });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 wp;varying vec3 wn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nwp=position;wn=normal;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 wp;varying vec3 wn;uniform sampler2D tg,td,tgn,tdn;uniform vec3 uT;uniform float uW,uG;float gw;float mx;
float h2(vec2 p){p=fract(p*vec2(.1031,.1130));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x*17.);}float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
float fb(vec2 p){p+=40.;return .53*n2(p)+.27*n2(p*2.1+3.)+.14*n2(p*4.3+7.);}
vec3 tri(sampler2D t,float s){vec3 b=pow(abs(wn),vec3(4.));b/=b.x+b.y+b.z;return texture2D(t,wp.zy*s).rgb*b.x+texture2D(t,wp.xz*s).rgb*b.y+texture2D(t,wp.xy*s).rgb*b.z;}`)
        .replace('#include <map_fragment>', `vec3 A=tri(tg,.42),D=tri(td,.23);vec3 A2=texture2D(tg,wp.xz*.131+wp.y*.1).rgb;A=pow(A,vec3(1.5));float n=fb(wp.xz*.5+wp.y*.4),nn=fb(wp.xz*1.7+wp.y);
mx=smoothstep(.38,.6,n);vec3 col=mix(A*vec3(.33,.27,.21),D*vec3(.52,.44,.40),mx)*(.55+.9*dot(A2,vec3(.33)));
float up=smoothstep(.55,.95,wn.y)*smoothstep(3.2,6.,wp.y);float gr=uG*max(up*smoothstep(.3,.5,nn),smoothstep(.54,.64,n)*smoothstep(.45,.6,nn)*.7*smoothstep(.4,1.2,wp.y));col=mix(col,dot(A,vec3(.4))*vec3(.27,.31,.10),gr);
gw=uW*(1.-smoothstep(.0,.3,wp.y))*smoothstep(.52,.62,fb(wp.xz*.55+11.));col*=1.-.55*gw;col*=.75+.5*n;col=mix(vec3(dot(col,vec3(.3,.59,.11))),col,.54)*uT;diffuseColor.rgb=col*1.15;`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(.95,.16,smoothstep(.35,.9,gw));')
        .replace('#include <normal_fragment_maps>', `{vec3 b=pow(abs(wn),vec3(4.));b/=b.x+b.y+b.z;
#define NT(u) (mix(texture2D(tgn,(u)*.42).xy,texture2D(tdn,(u)*.23).xy,mx)*2.-1.)
vec2 nx=NT(wp.zy),ny=NT(wp.xz),nz=NT(wp.xy);vec3 w=normalize(wn);float a=1.-.95*smoothstep(.3,.8,gw);w=normalize(w+a*(vec3(0.,nx.y,nx.x)*b.x+vec3(ny.x,0.,-ny.y)*b.y+vec3(nz.x,nz.y,0.)*b.z));normal=normalize((viewMatrix*vec4(w,0.)).xyz);}`) };
    // hollows and the foot of the berms see less sky: measured once from the grid itself and kept in the vertices
    const nx = 231, ny = 181, ao = new Float32Array(p.count * 3), base = this.ao = new Float32Array(p.count);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, y = p.getY(k); let occ = 0;
      for (const [r, wgt] of [[2, .45], [6, .55]]) for (let d = 0; d < 8; d++) { const a = d * Math.PI / 4, x = Math.min(nx - 1, Math.max(0, i + Math.round(Math.cos(a) * r))), z = Math.min(ny - 1, Math.max(0, j + Math.round(Math.sin(a) * r))), q = z * nx + x, dist = Math.hypot(p.getX(q) - p.getX(k), p.getZ(q) - p.getZ(k)) || 1; occ += wgt / 8 * Math.max(0, (p.getY(q) - y) / dist) }
      base[k] = 1 - Math.min(.55, occ * .9); ao.fill(base[k], k * 3, k * 3 + 3);
    }
    g.setAttribute('color', new T.BufferAttribute(ao, 3)); m.vertexColors = true; this.ground = g;
    const e = new T.Mesh(g, m); e.receiveShadow = true; this.S.add(e);
  }
  nature() {
    const M = new T.Matrix4(), Q = new T.Quaternion(), E = new T.Euler(), c = new T.Color();
    const g = new T.IcosahedronGeometry(1, 0), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = .75 + .45 * hs(p.getX(i) * 3.1 + p.getY(i) * 7, p.getZ(i) * 5); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * .65, p.getZ(i) * k) } g.computeVertexNormals();
    const N = 4200, I = new T.InstancedMesh(g, new T.MeshStandardMaterial({ roughness: .9 }), N); for (let i = 0; i < N; i++) { let x, z; if (i < 2600) { x = rr(-20, 24); z = rr(-27, -16) } else { x = rr(-12, 16); z = rr(-19, 4) } const s = Math.pow(rnd(), 3) * (i < 2600 ? .09 : .045) + .012; M.compose(V(x, height(x, z) + s * .2, z), Q.setFromEuler(E.set(rr(0, .6), rr(0, 6), rr(0, .6))), V(s, s, s)); I.setMatrixAt(i, M); const v = rr(.13, .34); I.setColorAt(i, c.setRGB(v, v * .93, v * .84)) } I.receiveShadow = true; this.S.add(I);
    const mk = o => { const b = new T.BufferGeometry(); b.setAttribute('position', new T.Float32BufferAttribute(o.p, 3)); b.setAttribute('uv', new T.Float32BufferAttribute(o.u, 2)); b.setIndex(o.i); b.computeVertexNormals(); return b };
    const rm = new T.MeshStandardMaterial({ map: this.tex.rock, roughness: .95, side: 2 }); this.props.rock.forEach(o => { const n = 26, R = new T.InstancedMesh(mk(o), rm, n); for (let i = 0; i < n; i++) { const w = rnd(); const x = w < .7 ? rr(-14, 19) : w < .85 ? rr(-13.5, -11) : rr(15.5, 18), z = w < .7 ? rr(-23.5, -18.3) : rr(-18, 2), s = rr(.16, .62) ** 1.2; M.compose(V(x, height(x, z) - s * .26, z), Q.setFromEuler(E.set(rr(-.15, .15), rr(0, 6), rr(-.3, .3))), V(s, s, s)); R.setMatrixAt(i, M) } R.castShadow = R.receiveShadow = true; this.S.add(R) });
    this.grass = []; this.trees = []; for (const [u0, u1, v0, v1] of [[.19, .485, .735, .905], [.6, .81, .735, .865]]) { const pg = new T.PlaneGeometry(1, .62); pg.translate(0, .27, 0); for (let i = 0; i < 4; i++) pg.attributes.normal.setXYZ(i, 0, 1, 0); const uv = pg.attributes.uv; for (let i = 0; i < 4; i++) uv.setXY(i, uv.getX(i) ? u1 : u0, uv.getY(i) ? 1 - v0 : 1 - v1); const n = 620, G = new T.InstancedMesh(pg, new T.MeshStandardMaterial({ map: this.tex.grass, alphaTest: .3, side: 2, roughness: 1, color: 0x9c9a70 }), n); let k = 0, tries = 0; while (k < n && tries++ < 20000) { const x = rr(-22, 27), z = rr(-30, 0), y = height(x, z); if (y < .8 || (vn(x * .6, z * .6) < .5 && y < 5.5)) continue; const s = rr(.4, 1.25); M.compose(V(x, y - .03, z), Q.setFromEuler(E.set(0, rr(-.9, .9), 0)), V(s, s, s)); G.setMatrixAt(k++, M) } G.count = k; this.grass.push(G); this.S.add(G) }
    const asp = [[.371, 17.2], [.592, 15.9], [.483, 23.3], [.447, 22.1], [.604, 13]]; this.tm = new T.MeshBasicMaterial({ map: this.tex.trees, alphaTest: .32, side: 2 });
    asp.forEach(([a, h], k) => { const pg = new T.PlaneGeometry(a, 1); pg.translate(0, .49, 0); const uv = pg.attributes.uv; for (let i = 0; i < 4; i++) uv.setX(i, (k + (uv.getX(i) ? .998 : .002)) / 5); const n = 64, G = new T.InstancedMesh(pg, this.tm, n); for (let i = 0; i < n; i++) { const an = rr(-2.6, 2.6), d = rr(29, 50), x = 3 + Math.sin(an) * d, z = -7 - Math.cos(an) * d * .85, s = h * rr(.3, .52); M.compose(V(x, 5.6, z), Q.setFromEuler(E.set(0, -an + rr(-.25, .25), 0)), V(s * (rnd() < .5 ? -1 : 1) * 1.1, s, s)); G.setMatrixAt(i, M); const v = rr(.7, 1.1); G.setColorAt(i, c.setRGB(v * .96, v * .94, v * .9)) } this.trees.push(G); this.S.add(G) });
  }
  mats() {
    const wood = cv(256, 256, (g, w, h) => { g.fillStyle = '#7a5f43'; g.fillRect(0, 0, w, h); for (let i = 0; i < 420; i++) { g.strokeStyle = `rgba(${rnd() < .6 ? '44,28,15' : '172,138,96'},${rr(.08, .4)})`; g.lineWidth = rr(.5, 2.5); const y = rr(0, h); g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(80, y + rr(-6, 6), 170, y + rr(-6, 6), w, y); g.stroke() } });
    // cardboard with perforated zone lines, drawn from the same numbers hit() scores by: what you see is what counts.
    // Canvas 512: a point (x, y) of the target, in metres, is at (x / .6 + .5, 1 - y / .8) of it.
    const card = (c, line, zones) => cv(512, 512, (g, w, h) => {
      const X = x => (x / .6 + .5) * w, Y = y => (1 - y / .8) * h;
      g.fillStyle = c; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 60; i++) { const x = rr(0, w), y = rr(0, h), r = rr(20, 90), q = g.createRadialGradient(x, y, 0, x, y, r), k = rnd() < .5 ? '60,35,10' : '255,240,215'; q.addColorStop(0, `rgba(${k},${rr(.03, .09)})`); q.addColorStop(1, `rgba(${k},0)`); g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2) }
      for (let i = 0; i < 5200; i++) { g.fillStyle = `rgba(${rnd() < .55 ? '40,22,8' : '255,245,225'},${rr(.04, .14)})`; g.fillRect(rr(0, w), rr(0, h), rr(1, 7), 1.3) }
      g.strokeStyle = line; g.lineCap = 'butt';
      const box = (x, y0, y1) => g.strokeRect(X(-x), Y(y1), X(x) - X(-x), Y(y0) - Y(y1));
      if (zones) {
        g.lineWidth = 2.6; g.setLineDash([9, 6]); box(.078, .27, .575); box(.15, .11, .61); box(.052, .645, .725);
        g.fillStyle = line; g.font = '700 22px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('A', X(0), Y(.42)); g.fillText('A', X(0), Y(.685)); g.fillText('C', X(.114), Y(.36)); g.fillText('D', X(.19), Y(.36));
      }
      // the cut edge
      g.setLineDash([]); g.lineWidth = 7; g.beginPath(); [[-.075, .76], [.075, .76], [.075, .61], [.15, .61], [.229, .5], [.229, .19], [.13, 0], [-.13, 0], [-.229, .19], [-.229, .5], [-.15, .61], [-.075, .61]].forEach(([x, y], i) => i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))); g.closePath(); g.stroke();
    });
    // beams: one photographed weathered plank with its relief (Poly Haven, CC0)
    this.m = { wood: new T.MeshStandardMaterial({ map: this.tex.wood, normalMap: this.tex.woodN, roughness: .85 }), stick: new T.MeshStandardMaterial({ color: 0xe0b47a, roughness: .8, map: wood }), blk: new T.MeshStandardMaterial({ color: 0x171713, roughness: .6 }), steel: new T.MeshStandardMaterial({ color: 0xe9ebe8, roughness: .45, metalness: .25 }),
      yel: new T.MeshStandardMaterial({ roughness: .7, map: cv(128, 32, g => { g.fillStyle = '#dcb53a'; g.fillRect(0, 0, 128, 32); for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(70,45,15,${rr(.05, .35)})`; g.fillRect(rr(0, 128), rr(0, 32), rr(4, 40), rr(1, 3)) } }) }),
      net: new T.MeshStandardMaterial({ transparent: true, depthWrite: false, side: 2, roughness: .8, map: cv(64, 64, g => { g.clearRect(0, 0, 64, 64); g.strokeStyle = '#0d0d0c'; g.lineWidth = 8; g.strokeRect(0, 0, 64, 64) }) }),
      brown: new T.MeshStandardMaterial({ map: card('#b58658', '#5f3f22cc', true), roughness: .9 }), white: new T.MeshStandardMaterial({ map: card('#dfe4e8', '#8f97a0', false), roughness: .8 }), hole: new T.MeshBasicMaterial({ color: 0x0a0806 }), splat: new T.MeshBasicMaterial({ color: 0x55585a }) };
    const sh = pts => { const s = new T.Shape(); pts.forEach((a, i) => i ? s.lineTo(...a) : s.moveTo(...a)); return s };
    const ex = (s, d) => new T.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: 20 }); this.poly = [[-.075, .76], [.075, .76], [.075, .61], [.15, .61], [.229, .5], [.229, .19], [.13, 0], [-.13, 0], [-.229, .19], [-.229, .5], [-.15, .61], [-.075, .61]];
    const uvf = g => { const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) / .6 + .5, u.getY(i) / .8); return g };
    for (const [m, k] of [[this.m.brown, .3], [this.m.white, .16]]) { m.emissive.set(0xffffff); m.emissiveMap = m.map; m.emissiveIntensity = k }
    this.geo = { t: uvf(ex(sh(this.poly), .006)), hc: ex(sh([[-.232, .52], [-.232, .19], [-.132, -.002], [.12, -.002]]), .004), plate: new T.CylinderGeometry(.115, .115, .012, 28).rotateX(Math.PI / 2), hole: new T.CircleGeometry(.0115, 10), splat: new T.CircleGeometry(.022, 9) };
    const ps = new T.Shape(); ps.moveTo(-.13, 0); ps.lineTo(-.13, .5); ps.lineTo(-.06, .72); ps.absarc(0, .82, .13, Math.PI * 1.32, Math.PI * -.32, true); ps.lineTo(.06, .72); ps.lineTo(.13, .5); ps.lineTo(.13, 0); this.geo.popper = ex(ps, .012);
  }
  theme(n) {
    const t = THEMES[n], U = this.sky, dir = U.sunDir.value.set(t.sun[2], t.sun[3], t.sun[4]).normalize();
    U.low.value.set(...t.sky[0]); U.mid.value.set(...t.sky[1]); U.top.value.set(...t.sky[2]); U.cover.value = t.cloud; const c = new T.Color(t.sun[0]); U.sunCol.value.set(c.r, c.g, c.b);
    const s2 = new T.Scene(); s2.add(new T.Mesh(this.dome.geometry, this.dome.material)); this.env?.dispose(); this.env = this.pm.fromScene(s2, .02); this.S.environment = this.env.texture; this.S.environmentIntensity = .42;
    this.S.fog = new T.Fog(t.fog, t.fn, t.ff); this.hemi.color.set(t.hemi[0]); this.hemi.groundColor.set(t.hemi[1]); this.hemi.intensity = t.hemi[2]; this.sun.color.set(t.sun[0]); this.sun.intensity = t.sun[1]; this.sun.position.set(3, 0, -6).addScaledVector(dir, 24); this.sun.target.position.set(3, 0, -6); this.u.tint.value.set(...t.tint); this.u.wet.value = t.wet; this.u.grs.value = t.grass; this.tm.color.set(t.tree); this.grass.forEach(g => { g.visible = n !== 'desert' }); this.trees.forEach(g => { g.visible = n !== 'desert' }); this.exposure = t.exp; this.R.toneMappingExposure = t.exp; this.look = t;
  }
  // what the ground is made of at a point, the same rules the ground shader paints with
  surface(x, z) {
    const y = height(x, z), t = this.look, fr = v => v - Math.floor(v);
    const h2 = (a, b) => { let px = fr(a * .1031), py = fr(b * .1130); const d = px * (py + 33.33) + py * (px + 33.33); px += d; py += d; return fr((px + py) * px * 17) };
    const n2 = (a, b) => { const i = Math.floor(a), j = Math.floor(b), f = a - i, g = b - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g); return (h2(i, j) * (1 - u) + h2(i + 1, j) * u) * (1 - v) + (h2(i, j + 1) * (1 - u) + h2(i + 1, j + 1) * u) * v };
    const fb = (a, b) => { a += 40; b += 40; return .53 * n2(a, b) + .27 * n2(a * 2.1 + 3, b * 2.1 + 3) + .14 * n2(a * 4.3 + 7, b * 4.3 + 7) };
    const normal = V(height(x - .12, z) - height(x + .12, z), .24, height(x, z - .12) - height(x, z + .12)).normalize();
    let mat = 'soil'; if (t.wet * (y < .12 ? 1 : 0) * (fb(x * .55 + 11, z * .55 + 11) > .59 ? 1 : 0) > .5) mat = 'water'; else if (t.grass > .5 && y > 3.6 && fb(x * 1.7 + y, z * 1.7 + y) > .4) mat = 'grass'; else if (y > .5 && normal.y < .72) mat = 'stone';
    return { mat, normal };
  }
  box(m, a, b, w, h) { const A = V(...a), B = V(...b), l = A.distanceTo(B), g = new T.BoxGeometry(l, h, w), u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setX(i, u.getX(i) * l * 1.2 + hs(l, i >> 2)); const e = new T.Mesh(g, m); e.position.copy(A).lerp(B, .5); e.quaternion.setFromUnitVectors(V(1, 0, 0), B.sub(A).normalize()); e.castShadow = e.receiveShadow = true; this.stage.add(e) }
  // soft dark contact under walls and stands, so they sit on the ground instead of floating over it
  contact(st) {
    const g = this.ground, p = g.attributes.position, c = g.attributes.color;
    const lines = st.walls.map(w => [w[0], w[1], w[2], w[3], .5, .34]).concat(st.targets.map(([, x, z]) => [x, z, x + .001, z, .6, .42]));
    for (let k = 0; k < p.count; k++) {
      const x = p.getX(k), z = p.getZ(k); let s = 1;
      if (x > -12 && x < 18 && z > -18 && z < 5) for (const [x1, z1, x2, z2, r, dark] of lines) { const dx = x2 - x1, dz = z2 - z1, t = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / (dx * dx + dz * dz))), d = Math.hypot(x - x1 - dx * t, z - z1 - dz * t); if (d < r) s = Math.min(s, 1 - dark * (1 - d / r)) }
      const v = this.ao[k] * s; c.setXYZ(k, v, v, v);
    }
    c.needsUpdate = true;
  }
  build(st) {
    this.stage.traverse(o => { if (o.isMesh && !Object.values(this.geo).includes(o.geometry)) o.geometry.dispose() }); this.stage.clear(); this.theme(st.theme); sd = 99; const M = this.m, H = 1.9;
    for (const [x1, z1, x2, z2] of st.walls) { const l = Math.hypot(x2 - x1, z2 - z1), dx = (x2 - x1) / l, dz = (z2 - z1) / l; for (const [x, z] of [[x1, z1], [x2, z2]]) { this.box(M.wood, [x, 0, z], [x, H, z], .1, .1); this.box(M.stick, [x - .2, .05, z], [x + .2, .05, z], .3, .03) } this.box(M.wood, [x1, H, z1], [x2, H, z2], .1, .1); this.box(M.wood, [x1, .2, z1], [x2, .2, z2], .06, .12); for (const [x, z, s] of [[x1, z1, 1], [x2, z2, -1]]) this.box(M.wood, [x, H - .45, z], [x + dx * .45 * s, H, z + dz * .45 * s], .05, .08);
      const g = new T.PlaneGeometry(l, H - .2), u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * l / .075, u.getY(i) * (H - .2) / .075); const m = new T.Mesh(g, M.net); m.position.set((x1 + x2) / 2, H / 2 + .1, (z1 + z2) / 2); m.rotation.y = -Math.atan2(z2 - z1, x2 - x1); this.stage.add(m) }
    const A = st.area; for (let i = 0; i < A.length; i++) { const p = A[i], q = A[(i + 1) % A.length]; this.box(M.yel, [p[0], .035, p[1]], [q[0], .035, q[1]], .08, .07) }
    this.targets = st.targets.map((a, i) => this.target(a, i, st));
    // stands never move: they join the stage, so one call draws all of one material
    for (const t of this.targets) { t.g.updateMatrix(); for (const m of [...t.g.children]) if (m.isMesh) { m.updateMatrix(); m.applyMatrix4(t.g.matrix); this.stage.add(m) } }
    merge(this.stage); this.contact(st); return this.targets;
  }
  target([type, x, z, fx, fz], i, st) {
    const g = new T.Group(), M = this.m, G = this.geo, t = { i, type, x, z, g, steel: type === 'plate' || type === 'popper', holes: [], hitAt: null }; g.position.set(x, 0, z); g.rotation.y = Math.atan2(fx - x, fz - z);
    const sw = t.sw = new T.Group(); g.add(sw); const add = (geo, m, p, par = sw) => { const e = new T.Mesh(geo, m); e.castShadow = e.receiveShadow = true; e.position.set(...p); par.add(e); return e };
    if (type === 'plate') { sw.position.y = 1.0; add(G.plate, M.steel, [0, .115, 0]); add(new T.BoxGeometry(.34, .05, .07), M.blk, [0, .97, 0], g); add(new T.BoxGeometry(.05, .97, .05), M.blk, [0, .48, 0], g); add(new T.BoxGeometry(.4, .03, .4), M.blk, [0, .03, 0], g); t.need = 1; t.h = 1.115 }
    else if (type === 'popper') { sw.position.y = .06; add(G.popper, M.steel, [0, 0, 0]); add(new T.BoxGeometry(.5, .05, .4), M.blk, [0, .03, 0], g); t.need = 1; t.h = .72 }
    else { t.y0 = 1.02; sw.position.y = 0; add(G.t, M.brown, [0, t.y0, 0]); if (type === 'ns') { const w = add(G.t, M.white, [0, t.y0 + .4, .013]); w.rotation.z = Math.PI } if (type === 'hc') add(G.hc, M.blk, [0, t.y0, .009]);
      const par = type === 'swing' ? sw : g; for (const q of [-.19, .19]) { add(new T.BoxGeometry(.035, 1.2, .02), M.stick, [q, .63, -.02], par); add(new T.BoxGeometry(.06, .05, .5), M.blk, [q, .05, -.02], g) } add(new T.BoxGeometry(.5, .04, .05), M.blk, [0, .08, 0], g); if (type === 'swing') { t.swing = true; add(new T.BoxGeometry(1.5, .1, .1), M.wood, [0, .3, -.1], g) } t.need = st.per || 2; t.h = type === 'ns' ? t.y0 + .5 : t.y0 + .44 }
    merge(sw); merge(g); this.stage.add(g); g.updateMatrixWorld(true); t.inv = new T.Matrix4(); return t;
  }
  // Everything visible on a target is a function of run time, so live play and replay share it.
  pose(time, swingAt) {
    for (const t of this.targets) { const d = t.hitAt == null || time < t.hitAt ? -1 : time - t.hitAt; if (t.steel) t.sw.rotation.x = d < 0 ? 0 : -Math.min(1.53, t.type === 'plate' ? d * d * 40 : d * d * 9); if (t.swing) { const s = swingAt == null || time < swingAt ? -1 : time - swingAt; t.sw.rotation.z = s < 0 ? 0 : Math.sin(s * 2.3) * .55 * Math.exp(-s * .05) } for (const h of t.holes) h.m.visible = h.t <= time } }
  // local-space test; returns null or {zone, d, p}
  hit(t, o, dir) {
    t.sw.updateWorldMatrix(true, false); t.inv.copy(t.sw.matrixWorld).invert(); const O = o.clone().applyMatrix4(t.inv), D = dir.clone().transformDirection(t.inv); if (Math.abs(D.z) < 1e-4) return null; const d = (.014 - O.z) / D.z; if (d <= 0) return null; const x = O.x + D.x * d, y = O.y + D.y * d; let zone = null;
    if (t.type === 'plate') { if (Math.hypot(x, y - .115) < .125) zone = 'S' } else if (t.type === 'popper') { if (Math.hypot(x, y - .82) < .135 || (Math.abs(x) < .135 && y > 0 && y < .7)) zone = 'S' }
    else { const Y = y - t.y0, inside = (px, py) => { let c = false; const P = this.poly; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > py) !== (P[j][1] > py) && px < (P[j][0] - P[i][0]) * (py - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c };
      if (t.type === 'ns' && inside(-x, .4 - Y)) zone = 'NS'; else if (inside(x, Y)) { if (t.type === 'hc' && Y < .52 - (x + .229) * 1.48 ) zone = 'HC'; else if (Math.abs(x) < .078 && Y > .27 && Y < .575) zone = 'A'; else if (Y > .61) zone = Math.abs(x) < .052 && Y > .645 && Y < .725 ? 'A' : 'C'; else zone = Math.abs(x) < .15 && Y > .11 ? 'C' : 'D' } }
    return zone && { zone, d, x, y, t };
  }
  hole(h, time) { const s = h.t.steel, m = new T.Mesh(s ? this.geo.splat : this.geo.hole, s ? this.m.splat : this.m.hole); m.position.set(h.x, h.y, .016 + (s ? 0 : .002)); if (h.zone === 'NS') m.position.z = .021; h.t.sw.add(m); h.t.holes.push({ m, t: time }) }
  clear() { for (const t of this.targets) { t.holes.forEach(h => t.sw.remove(h.m)); t.holes = []; t.hitAt = null } this.pose(0, null) }
}
export { V, cv, rnd, rr };
