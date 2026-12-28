// Rigged soldier: analytic IK on the Rocketbox (Biped) skeleton. Actor space: +z forward, +y up, +x is the actor's LEFT.
import { merge } from './merge.js';
import * as T from '../three.module.min.js';
import { clone } from '../jsm/utils/SkeletonUtils.js';
const V = (x, y, z) => new T.Vector3(x, y, z), q0 = new T.Quaternion();
const X = V(1,0,0), Y = V(0,1,0), Z = V(0,0,1);
const basis = (a, b) => { const x = a.clone().normalize(), z = x.clone().cross(b).normalize(), y = z.clone().cross(x); return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x, y, z)) };
const rot = (ax, a) => new T.Quaternion().setFromAxisAngle(ax, a);
const TILT = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, -1, 0), new T.Vector3(0, -1, -.2).normalize());
const damp = (k, dt) => 1 - Math.exp(-k * dt);
const ORDER = ['Pelvis','Spine','Spine1','Spine2','Neck','Head']; for (const s of 'LR') { ORDER.push(...['Clavicle','UpperArm','Forearm','Hand'].map(n => s + ' ' + n)); for (let f = 0; f < 5; f++) for (const j of ['','1','2']) ORDER.push(`${s} Finger${f}${j}`); ORDER.push(...['Thigh','Calf','Foot'].map(n => s + ' ' + n)) }

// solved hand poses on the pistol (gun frame): wrist offset, finger direction, index side, joint rotations in the hand's own axes
const HOL = new T.Vector3(-.226, .845, -.045), HQ = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(new T.Vector3(1,0,0), new T.Vector3(0,.06,1).normalize(), new T.Vector3(0,-1,.06).normalize())); // drop-leg holster in the bind pose
const GRIP = {"R":{"o":[0.00978,0.00265,-0.08733],"f":[-0.42529,-0.05758,0.90323],"u":[-0.05334,0.99783,0.0385],"q":[[[-0.4506,-0.1173,0.2348,0.8533],[-0.45,-0.1079,0.2306,0.856],[-0.4521,-0.1462,0.2474,0.8444]],[[0.0089,0.1852,0.0472,0.9815],[0.0089,0.1852,0.0472,0.9815],[0.026,0.5405,0.0404,0.84]],[[-0.0047,0.2473,-0.0183,0.9688],[-0.0139,0.7328,-0.0129,0.6801],[-0.0184,0.9697,-0.0046,0.2434]],[[-0.0001,0.2148,-0.0006,0.9767],[-0.0004,0.6806,-0.0004,0.7326],[-0.0006,0.9495,-0.0002,0.3139]],[[0.001,0.0614,0.017,0.998],[0.01,0.5836,0.0138,0.8118],[0.0151,0.8879,0.0078,0.4597]]]},"L":{"o":[0.04597,-0.02046,-0.06871],"f":[-0.02832,-0.0285,0.99919],"u":[0.1031,0.99418,0.03128],"q":[[[-0.4484,0.0945,-0.2197,0.8612],[-0.4442,0.0442,-0.197,0.8729],[-0.4446,0.0489,-0.1991,0.8719]],[[0.0204,-0.2757,-0.071,0.9584],[0.0353,-0.4768,-0.0649,0.8759],[0.0538,-0.7263,-0.0506,0.6834]],[[0.0018,-0.2577,-0.0066,0.9662],[0.0043,-0.6207,-0.0054,0.784],[0.0055,-0.7979,-0.0041,0.6027]],[[-0.0085,-0.2715,0.0301,0.9619],[-0.0165,-0.5271,0.0266,0.8492],[-0.0236,-0.7533,0.0206,0.6569]],[[-0.0099,-0.1282,0.0763,0.9888],[-0.0298,-0.3868,0.0709,0.919],[-0.048,-0.6222,0.0601,0.7791]]]}};
for (const s of 'LR') { const g = GRIP[s]; g.o = new T.Vector3(...g.o); g.f = new T.Vector3(...g.f); g.u = new T.Vector3(...g.u); g.q = g.q.map(j => j.map(q => new T.Quaternion(...q))) }
const gunQ = (f, u) => { const z = f.clone().normalize(), x = u.clone().cross(z).normalize(); return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x, z.clone().cross(x), z)) };
const TILE = .07;
const boxUV = geo => { const g = geo.index ? geo.toNonIndexed() : geo; const p = g.attributes.position, n = g.attributes.normal, u = new Float32Array(p.count * 2); for (let i = 0; i < p.count; i++) { const a = Math.abs(n.getX(i)), b = Math.abs(n.getY(i)), c = Math.abs(n.getZ(i)); const [x, y] = a >= b && a >= c ? [p.getZ(i), p.getY(i)] : b >= c ? [p.getZ(i), p.getX(i)] : [p.getX(i), p.getY(i)]; u[i * 2] = x / TILE; u[i * 2 + 1] = y / TILE } g.setAttribute('uv', new T.BufferAttribute(u, 2)); return g };
const pbr = (t, k, color, o = {}) => new T.MeshStandardMaterial({ color, map: t[k + '_c'], roughnessMap: t[k + '_r'], metalnessMap: t[k + '_r'], normalMap: t[k + '_n'], roughness: 1, metalness: 1, normalScale: new T.Vector2(.45, .45), envMapIntensity: 1.9, ...o });
export const SIGHT = .1095, RACK_T = 2, SHOW_T = 3.6;
const FP_MODES = ['aim', 'reload', 'rack'];
// one unit long from the elbow (y = 0) toward the wrist: thick, creased, with a cuff
const SLEEVE = () => { const g = new T.LatheGeometry([[.048, -.45], [.054, -.15], [.054, .05], [.05, .22], [.052, .3], [.048, .42], [.05, .55], [.045, .7], [.047, .8], [.043, .92], [.046, .95], [.046, 1], [.037, 1]].map(([r, y]) => new T.Vector2(r * .9, y)), 18); g.computeVertexNormals(); return g };
let camo;
const sleeveMat = () => { if (!camo) { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); g.fillStyle = '#77734f'; g.fillRect(0, 0, 256, 256); let n = 5; const r = () => (n = (n * 16807) % 2147483647) / 2147483647;
  for (const [col, count] of [['#565c3a', 46], ['#8d8560', 36], ['#4a3f2c', 30], ['#a39b76', 18]]) { g.fillStyle = col; for (let i = 0; i < count; i++) { const x = r() * 256, y = r() * 256; for (const [ox, oy] of [[0, 0], [-256, 0], [0, -256]]) { g.beginPath(); for (let k = 0; k < 5; k++) g.ellipse(x + ox + Math.sin(k * 2.1 + i) * 11, y + oy + Math.cos(k * 1.7 + i) * 8, 9 + (k * 3 + i) % 9, 5 + (k + i) % 6, i, 0, 6.3); g.fill() } } }
  for (let i = 0; i < 5000; i++) { g.fillStyle = `rgba(${r() < .5 ? '0,0,0' : '255,255,230'},.09)`; g.fillRect(r() * 256, r() * 256, 2, 2) }
  camo = new T.CanvasTexture(c); camo.colorSpace = T.SRGBColorSpace; camo.wrapS = camo.wrapT = T.RepeatWrapping; camo.repeat.set(2, 3); camo.anisotropy = 4 }
  return new T.MeshStandardMaterial({ map: camo, roughness: .95, side: T.DoubleSide }) };
const MAX = new T.Vector3(0, -1, -.2).normalize(), SEAT = new T.Vector3(0, -.008, -.012), HOLD = new T.Vector3(0, -.075, -.024); // magazine axis, seated centre, where the hand holds it (gun frame)
export function makeMag(tx) {
  const g = new T.Group(), m = pbr(tx, 'metal', 0x4a4d53), b = pbr(tx, 'poly', 0x1d1f22), br = pbr(tx, 'metal', 0xe0a840, { roughness: .6 }), add = (geo, mt, y, z = 0) => { const o = new T.Mesh(boxUV(geo), mt); o.position.set(0, y, z); o.castShadow = true; o.frustumCulled = false; g.add(o) };
  add(new T.BoxGeometry(.0165, .1, .029), m, 0); add(new T.BoxGeometry(.021, .01, .038), b, -.053, .002); const r = new T.CylinderGeometry(.0046, .0046, .024, 10); r.rotateX(Math.PI / 2); add(r, br, .053); for (const y of [-.03, -.012, .006, .024]) { const c = new T.CylinderGeometry(.0022, .0022, .0172, 8); c.rotateZ(Math.PI / 2); add(c, br, y, -.006) }
  merge(g);
  return g;
}
export function makePistol(tx) {
  const g = new T.Group(), M = (color, roughness, metalness) => new T.MeshStandardMaterial({ color, roughness, metalness }), slideM = pbr(tx, 'metal', 0x8b9097, { roughness: .9 }), serr = pbr(tx, 'metal', 0x1c1d20), steel = pbr(tx, 'metal', 0xb4b9c0, { roughness: .8 }), poly = pbr(tx, 'poly', 0x34363a, { normalScale: new T.Vector2(.28, .28) }), dark = pbr(tx, 'poly', 0x24262a), lit = M(0xe8ece8, .5, 0);
  const slide = new T.Group(), frame = new T.Group(); slide.name = 'slide'; frame.name = 'frame'; g.add(slide, frame);
  const put = (to, geo, m, x, y, z) => { const o = new T.Mesh(boxUV(geo), m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; to.add(o); return o }, box = (to, m, w, h, d, x, y, z) => put(to, new T.BoxGeometry(w, h, d), m, x, y, z);
  const sec = new T.Shape(); [[-.0122, .061], [.0122, .061], [.0122, .0805], [.0085, .0858], [-.0085, .0858], [-.0122, .0805]].forEach((p, i) => i ? sec.lineTo(...p) : sec.moveTo(...p)); sec.closePath();
  put(slide, new T.ExtrudeGeometry(sec, { depth: .172, bevelEnabled: true, bevelSize: .0007, bevelThickness: .0012, bevelSegments: 2 }), slideM, 0, 0, -.029);
  for (let k = 0; k < 8; k++) box(slide, serr, .0264, .016, .0014, 0, .0712, -.024 + k * .0038); // rear serrations
  box(slide, slideM, .0225, .021, .001, 0, .0705, -.0305); box(slide, dark, .0112, .0182, .0006, 0, .0715, -.0311); box(slide, steel, .0096, .0168, .0006, 0, .0715, -.0314); for (let k = 0; k < 6; k++) box(slide, serr, .0096, .00065, .0005, 0, .0652 + k * .00252, -.0318); // ridged striker plate box(slide, steel, .0135, .013, .034, -.0072, .0805, .073); box(slide, dark, .001, .006, .02, -.013, .072, .05); // back plate, ejection port, extractor
  box(slide, dark, .004, .005, .007, 0, .0885, .134); box(slide, lit, .002, .002, .0004, 0, .0892, .1303);
  const cyl = (to, m, r, d, y, z) => { const c = new T.CylinderGeometry(r, r, d, 16); c.rotateX(Math.PI / 2); return put(to, c, m, 0, y, z) }; cyl(frame, steel, .0068, .17, .0745, .0605); cyl(slide, dark, .0046, .001, .0745, .1455); cyl(slide, dark, .0036, .003, .0655, .144);
  // frame: side profile (z along the barrel, y up), pushed out to the width of the grip
  const P = new T.Shape(); P.moveTo(-.034, .0605); P.lineTo(.136, .0605); P.lineTo(.138, .048); P.lineTo(.09, .044); P.lineTo(.085, .012); P.quadraticCurveTo(.082, .003, .072, .002); P.lineTo(.036, .002); P.lineTo(.026, -.004); P.lineTo(.009, -.05); P.lineTo(-.035, -.05); P.quadraticCurveTo(-.031, -.02, -.022, .024); P.lineTo(-.026, .04); P.closePath();
  const H = new T.Path(); H.moveTo(.033, .039); H.lineTo(.079, .039); H.lineTo(.076, .012); H.quadraticCurveTo(.074, .0075, .069, .0075); H.lineTo(.04, .0075); H.quadraticCurveTo(.034, .012, .033, .039); P.holes.push(H);
  const f = new T.ExtrudeGeometry(P, { depth: .02, bevelEnabled: true, bevelSize: .0018, bevelThickness: .003, bevelSegments: 3 }); f.translate(0, 0, -.01); f.applyMatrix4(new T.Matrix4().makeBasis(V(0, 0, 1), V(0, 1, 0), V(-1, 0, 0))); put(frame, f, poly, 0, 0, 0);
  box(frame, dark, .006, .02, .005, 0, .0235, .052).rotation.x = -.25; for (const x of [-.0133, .0133]) { box(frame, dark, .0012, .004, .024, x, .055, .04); const q = box(frame, dark, .0012, .042, .03, x, -.026, -.006); q.rotation.x = .2 }
  g.muzzle = V(0, .0745, .152);
  // reflex sight, rides on the slide; the window centre is SIGHT above the frame
  const o = new T.Group(), k = pbr(tx, 'metal', 0x2a2c30), add = (geo, mt, y, z) => { const q = new T.Mesh(mt === k ? boxUV(geo) : geo, mt); q.position.set(0, y, z); q.castShadow = true; o.add(q); return q };
  const rr = (P, w, h, r) => { P.moveTo(-w + r, -h); P.lineTo(w - r, -h); P.quadraticCurveTo(w, -h, w, -h + r); P.lineTo(w, h - r); P.quadraticCurveTo(w, h, w - r, h); P.lineTo(-w + r, h); P.quadraticCurveTo(-w, h, -w, h - r); P.lineTo(-w, -h + r); P.quadraticCurveTo(-w, -h, -w + r, -h); return P };
  // a thick hood, round at the top, on a deep body that steps out to a wider base
  const hood = new T.Shape(); hood.moveTo(-.02, -.0158); hood.lineTo(.02, -.0158); hood.lineTo(.02, .0082); hood.quadraticCurveTo(.0196, .0172, .0098, .0176); hood.lineTo(-.0098, .0176); hood.quadraticCurveTo(-.0196, .0172, -.02, .0082); hood.closePath();
  hood.holes.push(rr(new T.Path(), .015, .0118, .0044));
  const bevel = (shape, depth) => new T.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: .0008, bevelThickness: .0009, bevelSegments: 2, curveSegments: 8 });
  const edge = pbr(tx, 'metal', 0x44474d), black = M(0x0b0c0e, .7, .2), box2 = (mt, w, h, d, x, y, z) => { const q = add(mt === k ? new T.BoxGeometry(w, h, d) : new T.BoxGeometry(w, h, d), mt, y, z); q.position.x = x; return q };
  add(bevel(hood, .011), k, SIGHT, .034);
  const lip = rr(new T.Shape(), .0162, .013, .005); lip.holes.push(rr(new T.Path(), .015, .0118, .0044)); add(bevel(lip, .0004), black, SIGHT, .0327); // the shadowed inner lip
  box2(k, .04, .0085, .024, 0, .0925, .029); box2(k, .0435, .0045, .046, 0, .0872, .022); // body and base plate
  box2(edge, .024, .0012, .0012, 0, .0962, .0164); box2(black, .012, .0035, .001, 0, .0918, .0167); // ledge and emitter window
  for (const x of [-1, 1]) { box2(edge, .0016, .0045, .009, x * .0207, .0925, .026); const c = new T.CylinderGeometry(.0017, .0017, .0014, 10); c.rotateZ(Math.PI / 2); add(c, edge, .0872, .008).position.x = x * .0222 } // side buttons and screws
  box2(edge, .019, .001, .009, 0, SIGHT + .0182, .0395); // top screw plate
  const gl = add(new T.PlaneGeometry(.03, .0236), new T.MeshBasicMaterial({ color: 0x5f86a0, transparent: true, opacity: .1, side: T.DoubleSide, depthWrite: false }), SIGHT, .04); gl.castShadow = false;
  const dot = add(new T.CircleGeometry(.0011, 16), new T.MeshBasicMaterial({ color: 0xff2418, side: T.DoubleSide, fog: false, toneMapped: false, depthWrite: false, transparent: true }), SIGHT, .0385); dot.castShadow = false; dot.renderOrder = 5;
  const halo = new T.Mesh(new T.CircleGeometry(.0022, 16), new T.MeshBasicMaterial({ color: 0xff2010, opacity: .3, transparent: true, side: T.DoubleSide, blending: T.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false })); halo.renderOrder = 4; dot.add(halo);
  merge(o, m => m === dot || m === gl); merge(slide); merge(frame); g.getObjectByName('slide').add(o); g.optic = o; g.dot = dot; return g;
}
// open-top belt holster, in the pistol's own frame (barrel = +z)
export function makeHolster(tx) {
  const g = new T.Group(), sh = new T.Shape(); // shape x = along the barrel, y = up from the frame
  sh.moveTo(-.012, .036); sh.lineTo(.012, .03); sh.lineTo(.03, .008); sh.lineTo(.085, .004); sh.lineTo(.1, .03); sh.lineTo(.186, .034); sh.lineTo(.19, .094); sh.lineTo(.02, .098); sh.lineTo(-.004, .09); sh.closePath();
  const e = new T.ExtrudeGeometry(sh, { depth: .04, bevelEnabled: true, bevelSize: .004, bevelThickness: .005, bevelSegments: 3 }); e.translate(0, 0, -.02); e.applyMatrix4(new T.Matrix4().makeBasis(V(0,0,1), V(0,1,0), V(-1,0,0)));
  const k = pbr(tx, 'poly', 0x3a3c40), b = pbr(tx, 'poly', 0x24262a), add = (geo, m, x, y, z) => { const o = new T.Mesh(boxUV(geo), m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; g.add(o) };
  add(e, k, 0, 0, 0); const ps = new T.Shape(); ps.moveTo(-.05, .0); ps.lineTo(-.03, -.012); ps.lineTo(.03, -.012); ps.lineTo(.05, 0); ps.lineTo(.05, .15); ps.lineTo(.035, .165); ps.lineTo(-.035, .165); ps.lineTo(-.05, .15); ps.closePath(); // leg panel, x = fore-aft, y = down
  const pg = new T.ExtrudeGeometry(ps, { depth: .005, bevelEnabled: true, bevelSize: .002, bevelThickness: .0015, bevelSegments: 2 }); pg.applyMatrix4(new T.Matrix4().makeBasis(V(0,1,0), V(0,0,1), V(1,0,0))); add(pg, b, .0255, .055, .0);
  for (const z of [.045, .13]) for (const y of [.012, .098]) { add(new T.BoxGeometry(.006, .012, .034), b, .024, y, z) } add(new T.BoxGeometry(.01, .022, .026), b, .02, .055, -.02);
  for (const [y, z] of [[.045, .06], [.082, .06], [.082, .15]]) { const c = new T.CylinderGeometry(.0045, .0045, .004, 10); c.rotateZ(Math.PI / 2); add(c, b, -.026, y, z) }
  merge(g); return g;
}
export class Actor {
  constructor(gltf, pistol, holster, tx) {
    this.g = new T.Group(); this.body = clone(gltf.scene); this.g.add(this.body); this.g.updateMatrixWorld(true);
    this.b = {}; this.Pb = {}; this.Qb = {}; this.D = {}; this.P = {}; this.Qw = {};
    const nm = n => 'Bip01 ' + n; const all = {};
    this.body.traverse(o => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = true; o.receiveShadow = true; o.material = o.material.clone(); if (o.material.name === 'glove') { const rep = t => { const c = t.clone(); c.repeat.set(24, 24); return c }, m = o.material; m.map = rep(tx.leather_c); m.normalMap = rep(tx.leather_n); m.normalScale.set(.45, .45); m.roughnessMap = rep(tx.leather_r); m.roughness = 1; m.metalness = 0; m.color.set(0x4c4946) } o.material.envMapIntensity = .8; if (/pistol/i.test(o.name) || /pistol/i.test(o.material.name)) o.visible = false } if (o.isBone) all[o.name.replace(/_/g, ' ')] = o });
    for (const n of ORDER) { const o = all[nm(n)]; if (!o) continue; this.b[n] = o; this.Pb[n] = o.getWorldPosition(V()); this.Qb[n] = o.getWorldQuaternion(new T.Quaternion()); this.D[n] = new T.Quaternion(); this.P[n] = V(); this.Qw[n] = new T.Quaternion() }
    this.par = {}; for (const n of ORDER) if (this.b[n]) { const p = this.b[n].parent; this.par[n] = ORDER.find(k => this.b[k] === p) || null }
    const r = this.b.Pelvis.parent; this.rootInv = r.matrixWorld.clone().invert(); this.rootQ = r.getWorldQuaternion(new T.Quaternion());
    const P = this.Pb; this.F = {};
    for (const s of 'LR') { const u = P[s+' Forearm'].clone().sub(P[s+' UpperArm']), f = P[s+' Hand'].clone().sub(P[s+' Forearm']), n = u.clone().cross(f).normalize(), el = n.clone().cross(u).negate();
      const k = P[s+' Finger2'].clone().sub(P[s+' Hand']), a = P[s+' Finger1'].clone().sub(P[s+' Finger4']);
      this.F[s] = { lu: u.length(), lf: f.length(), up: basis(u, n).invert(), fo: basis(f, n).invert(), ha: basis(k, a).invert(), pole: el };
      const t = P[s+' Calf'].clone().sub(P[s+' Thigh']), c = P[s+' Foot'].clone().sub(P[s+' Calf']); Object.assign(this.F[s], { lt: t.length(), lc: c.length(), th: basis(t, Z).invert(), ca: basis(c, Z).invert() }) }
    this.gun = pistol; if (pistol) { this.g.add(pistol); this.mag = makeMag(tx); this.g.add(this.mag) } this.fe = V(0, 0, 0); this.hol = holster; if (holster) this.g.add(holster);
    this.ph = 0; this.sp = 0; this.kick = 0; this.hipYaw = 0; this.cr = 0; this.lean = 0; this.L = { p: V(.3,.85,.08), f: V(0,-1,.2), u: V(0,.2,1), c: .3 }; this.R = { p: V(-.3,.85,.08), f: V(0,-1,.2), u: V(0,.2,1), c: .3 }; this.gq = new T.Quaternion(); this.gp = V(-.2,.86,-.02); this.slide = 0; this.pitch = 0; this.calm = false; this.trig = 0; this.lag = { x: 0, y: 0, yaw: null, pitch: 0, vz: 0 }; this.swayT = V(0, 0, 0); this.kb = [0, 0]; this.ku = [0, 0]; this.ky = [0, 0]; this.kr = [0, 0]; this.last = -9; this.vl = V(0,0,0); this.onStep = null; this.t = 0;
  }
  // targets for hands by mode. s.k = progress 0..1 where a mode has a timeline
  hands(s) {
    const L = { p: V(.31,.84,.06), f: V(.05,-1,.15), u: V(-.15,.15,1), c: .35 }, R = { p: V(-.31,.84,.06), f: V(-.05,-1,.15), u: V(.15,.15,1), c: .35 };
    const aim = V(0, Math.sin(s.pitch), Math.cos(s.pitch)), up = V(0, Math.cos(s.pitch), -Math.sin(s.pitch)); let att = 1, gd = aim, gu = up, dy = 0;
    const eye = V(-.04, 1.561, .12), k = s.k || 0;
    const grip = (p, f, u) => { const q = gunQ(f, u), g = p.clone().sub(GRIP.R.o.clone().applyQuaternion(q)), at = (h, o) => { o.p = h.o.clone().applyQuaternion(q).add(g); o.f = h.f.clone().applyQuaternion(q); o.u = h.u.clone().applyQuaternion(q); o.c = .8; o.g = 1 }; at(GRIP.R, R); at(GRIP.L, L) };
    let mag = 1, sl = 0; // mag: 1 seated, 0 none, else {s} in the left hand; sl: slide pulled 0..1
    const S = (t, a, b) => { const q = Math.min(1, Math.max(0, (t - a) / (b - a))); return q * q * (3 - 2 * q) };
    // left hand on the gun: at the magazine (s = metres out of the grip) or over the front of the slide
    const work = (p, f, u) => { const z = f.clone().normalize(), x = u.clone().cross(z).normalize(), q = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x, z.clone().cross(x), z)), w = v => v.applyQuaternion(q), g = w(GRIP.R.o.clone().negate()).add(p);
      const mf = w(V(-.12, .97, .2)).normalize(), rf = w(V(-.86, .28, .42)).normalize();
      return { q, g, mf, rf, mu: w(V(0, .1, -1)), ru: w(V(-.25, .15, -1)), mw: s => g.clone().add(w(HOLD.clone().addScaledVector(MAX, s))).add(w(V(.052, 0, .004))).addScaledVector(mf, -.088), rw: s => g.clone().add(w(V(-.02, .1, -.016 - .036 * s))).addScaledVector(rf, -.085) } };
    const put = (p, f, u, c, a, g = 0) => { L.p.lerp(p, a); L.f.normalize().lerp(f, a); L.u.normalize().lerp(u, a); L.c += (c - L.c) * a; L.g = (L.g || 0) * (1 - a) + a * g };
    if (s.mode === 'aim' || s.mode === 'reload' || s.mode === 'rack') {
      const dur = RACK_T, t = k * dur, on = s.mode !== 'aim', back = on ? S(t, 1.5, dur - .06) : 0, rl = on ? S(t, 0, .17) * (1 - back) : 0, rk = on ? S(t, .82, 1.06) : 0, up0 = on ? 1 - S(t, .16, .32) : 0;
      const p = eye.clone().addScaledVector(aim, (this.isFP ? .35 : .43) - .034 * this.kick - this.kb[0]); gd = aim.clone().addScaledVector(up, .06 * this.kick + this.ku[0]).normalize(); gd.x += this.ky[0] * Math.cos(this.pitch) + (this.isFP && !on ? .14 : 0); gd.normalize(); gu = up.clone(); gu.x += this.kr[0] + (this.isFP && !on ? .12 : 0); gu.normalize();
      if (on) { // the pistol swings across the body, left side to the eye
        const d1 = aim.clone().multiplyScalar(.34 + .3 * rk).addScaledVector(up, .4 + .5 * up0 + .28 * rk).add(V(.86 - .1 * up0 - .24 * rk, 0, 0)).normalize(), u1 = up.clone().addScaledVector(aim, -.5 + .1 * rk).add(V(-.1, 0, 0)); u1.addScaledVector(d1, -u1.dot(d1)).normalize();
        gd.lerp(d1, rl).normalize(); gu.lerp(u1, rl); gu.addScaledVector(gd, -gu.dot(gd)).normalize();
        const G = eye.clone().add(V(-.03 - .012 * rk, 0, 0)).addScaledVector(up, .098 + .02 * up0 - .02 * rk - .008 * Math.exp(-(((t - .74) / .05) ** 2)) * -1).addScaledVector(aim, .35), z = gd, x = gu.clone().cross(z), q = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x, z.clone().cross(x), z)); p.lerp(G.sub(GRIP.R.o.clone().negate().applyQuaternion(q)), rl) }
      if (this.isFP && !on) this.swayed(p, gd, gu); else this.swayT.set(0, 0, 0);
      grip(p, gd, gu);
      if (on) { const w = work(p, gd, gu), belt = V(.16, 1.12, .3), bf = V(-.3, .8, .5), bu = V(0, .4, -.8), g0 = { p: L.p.clone(), f: L.f.clone().normalize(), u: L.u.clone().normalize() };
        mag = t < .16 && !s.ready ? 1 : t < .36 ? 0 : t < .76 ? {} : 1;
        if (t < .4) put(belt, bf, bu, .6, S(t, .02, .26)); else { L.p.copy(belt); L.f.copy(bf); L.u.copy(bu); put(w.mw(.13 * (1 - S(t, .64, .75))), w.mf, w.mu, .75, S(t, .38, .62)); put(w.rw(-.5), w.rf, w.ru, .35, S(t, .8, .98)); put(w.rw(S(t, 1.12, 1.32) * 1.0 + S(t, 1.36, 1.5) * .8), w.rf, w.ru, t < 1.38 ? .85 : .25, S(t, .96, 1.06)); put(g0.p, g0.f, g0.u, .8, S(t, 1.5, dur - .04), 1) }
        sl = t < 1.37 ? (S(t, 1.12, 1.32)) : 0; if (mag && mag !== 1) mag = { p: L.p.clone(), f: L.f.clone().normalize(), q: w.q } } }
    else if (s.mode === 'low') { const p = V(-.06, 1.3, .3); gd = V(.0, .42, .9).normalize(); gu = V(0, .9, -.42).normalize(); grip(p, gd, gu); L.p.add(V(.02, 0, 0)) }
    else if (s.mode === 'draw') { if (k < .45) { R.p = V(-.265, .98, .02); R.f = V(.05, -.75, .5); R.u = V(0, .5, .8); R.c = k > .25 ? 1 : .4; L.p = V(.08, 1.2, .2); L.f = V(-.7, 0, .7); L.u = Y; att = k > .4 ? 1 : 0; gd = V(0, -1, .1); gu = V(0, .1, 1) } else { grip(eye.clone().add(V(0, -.1, 0)).addScaledVector(aim, .16 + .25 * (k - .45) / .55), aim, up) } }
    else if (s.mode === 'show') { const p = V(-.1, 1.36, .4), t = k * SHOW_T; gd = V(.05, .12, 1).normalize(); gu = V(.55, .8, 0).normalize(); grip(p, gd, gu); const w = work(p, gd, gu), belt = V(.2, 1.06, .2);
      put(w.mw(.15 * S(t, .32, .62)), w.mf, w.mu, .75, S(t, 0, .28)); mag = t < .3 ? 1 : t < 1 ? {} : 0; put(belt, V(-.35, .55, .75), V(0, .6, -.6), .6, S(t, .66, .98)); put(w.rw(S(t, 1.36, 1.54)), w.rf, w.ru, .8, S(t, 1.05, 1.32)); put(V(.2, 1.2, .25), V(-.4, .1, .8), Y, .5, S(t, 1.75, 2.1)); sl = t < 1.36 ? 0 : t < 1.75 ? S(t, 1.36, 1.54) : 0; if (mag && mag !== 1) mag = { p: L.p.clone(), f: L.f.clone().normalize(), q: w.q } }
    else if (s.mode === 'holster') { R.p = V(-.265, .98 + .25 * Math.max(0, 1 - k * 2.2), .04 + .15 * Math.max(0, 1 - k * 2.2)); R.f = V(.05, -.75, .5); R.u = V(0, .5, .8); R.c = 1; gd = V(0, -1, .12); gu = V(0, .12, 1); att = k < .6 ? 1 : 0 }
    else if (s.mode === 'timer') { att = 0; R.p = V(-.16, 1.33, .36); R.f = V(.35, .5, .8); R.u = V(0, .8, -.5); R.c = .8; L.p = V(.3, .9, .08) }
    else if (s.mode === 'cross') { att = 0 } else att = 0;
    if (this.hol && !att && s.mode !== 'timer' && s.mode !== 'draw' && s.mode !== 'holster') R.p.x -= .05;
    return { L, R, att, gd, gu, mag, sl, tie: att && R.g ? 1 : 0 };
  }
  update(dt, s) {
    this.t += dt; const g = this.g; g.position.set(s.x, s.y || 0, s.z); g.rotation.y = s.yaw;
    const c = Math.cos(s.yaw), si = Math.sin(s.yaw), lx = s.vx * c - s.vz * si, lz = s.vx * si + s.vz * c, k = damp(12, dt); this.vl.x += (lx - this.vl.x) * k; this.vl.z += (lz - this.vl.z) * k;
    const sp = Math.hypot(this.vl.x, this.vl.z), mv = Math.min(1, sp / 1.2), run = Math.min(1, Math.max(0, (sp - 1.5) / 2.5)); this.kick *= Math.exp(-14 * dt); this.springs(Math.min(dt, .05)); this.pitch = s.pitch;
    const stride = .55 + .24 * sp, old = this.ph; this.ph = (this.ph + dt * sp / stride / 1.0 * .5) % 1; if (sp > .5 && this.onStep && (Math.floor(old * 2) !== Math.floor(this.ph * 2))) this.onStep(sp);
    let my = 0; if (sp > .3) { my = Math.atan2(this.vl.x, this.vl.z); if (my > 1.75) my -= Math.PI; if (my < -1.75) my += Math.PI; my = Math.max(-1, Math.min(1, my * .62)) * mv } this.hipYaw += (my - this.hipYaw) * damp(9, dt);
    const armed = ['aim','reload','rack','draw','low'].includes(s.mode); const wcr = (armed ? .055 : .008) + .05 * mv + .05 * run; this.cr += (wcr - this.cr) * damp(9, dt); this.lean += (((armed ? .1 : 0) + .12 * run) - this.lean) * damp(8, dt);
    const D = this.D, P = this.P, Pb = this.Pb; const hy = rot(Y, this.hipYaw + (armed ? -.22 * (1 - mv) : 0)), side = -this.vl.x * .02;
    const bob = Math.cos(this.ph * 4 * Math.PI) * .022 * mv, br = Math.sin(this.t * 1.7) * .004;
    P.Pelvis.set(Pb.Pelvis.x, Pb.Pelvis.y - this.cr + bob, Pb.Pelvis.z - (armed ? .02 : 0)); D.Pelvis.copy(hy); D.Spine.copy(hy);
    const le = rot(X, this.lean), ro = rot(Z, side); D.Spine1.copy(rot(Y, this.hipYaw * .5)).multiply(le).multiply(ro); D.Spine2.copy(rot(X, this.lean - s.pitch * .25)).multiply(ro);
    D.Neck.copy(rot(X, this.lean * .4 - s.pitch * .4)); D.Head.copy(rot(X, -s.pitch * .75 + (s.mode === 'show' ? .3 : .03))); if (armed && s.mode !== 'low') D.Head.multiply(rot(Z, .1));
    const fk = n => { const p = this.par[n]; P[n].copy(Pb[n]).sub(Pb[p]).applyQuaternion(D[p]).add(P[p]) };
    ['Spine','Spine1','Spine2','Neck','Head'].forEach(fk);
    // legs
    for (const s2 of 'LR') { const q = s2 === 'L' ? 1 : -1, f = this.F[s2], T_ = s2+' Thigh', C = s2+' Calf', Fo = s2+' Foot'; fk(T_);
      const u = (this.ph + (q > 0 ? 0 : .5)) % 1, st = stride * 1.02; let a, h = 0, tilt = 0; if (u < .5) { a = .5 - u * 2 } else { const w = (u - .5) * 2; a = -.5 + w * w * (3 - 2 * w); h = Math.sin(w * Math.PI) * (.08 + .13 * run); tilt = Math.sin(w * Math.PI) * (.25 + .7 * run) * (1 - w * 1.4) }
      const ux = sp > .01 ? this.vl.x / sp : 0, uz = sp > .01 ? this.vl.z / sp : 1; const idle = armed ? V(q * .2, 0, q * .13) : V(q * .12, 0, 0), wk = V(q * .1 + ux * a * st, h, uz * a * st);
      const t = idle.lerp(wk, mv); t.y += Pb[Fo].y; const hip = P[T_], d = t.clone().sub(hip); let L = Math.min(d.length(), (f.lt + f.lc) * .998); d.normalize(); const x = (f.lt * f.lt - f.lc * f.lc + L * L) / (2 * L), hh = Math.sqrt(Math.max(0, f.lt * f.lt - x * x));
      const pole = V(q * .12, 0, 1).applyQuaternion(hy); pole.addScaledVector(d, -pole.dot(d)).normalize(); const knee = hip.clone().addScaledVector(d, x).addScaledVector(pole, hh), an = hip.clone().addScaledVector(d, L);
      const fw = V(q * .1, 0, 1).applyQuaternion(hy); D[T_].copy(basis(knee.clone().sub(hip), fw)).multiply(f.th); D[C].copy(basis(an.clone().sub(knee), fw)).multiply(f.ca); D[Fo].copy(rot(Y, this.hipYaw + q * .18)).multiply(rot(X, tilt)); P[C].copy(knee); P[Fo].copy(an) }
    // arms
    this.sway(dt, s); const H = this.hands(s);
    if (this.hol) { // the rig rides on the right thigh, and the hand goes to where the pistol really is
      const q = D['R Thigh'].clone().multiply(HQ), o = HOL.clone().sub(Pb['R Thigh']).applyQuaternion(D['R Thigh']).add(P['R Thigh']); this.hol.position.copy(o); this.hol.quaternion.copy(q);
      const dr = s.mode === 'draw' && s.k < .45, k = s.k || 0, lift = dr ? Math.max(0, k - .3) * 1.6 : s.mode === 'holster' ? .3 * Math.max(0, 1 - k * 2) : 0;
      if (dr || s.mode === 'holster') { const g = V(0, 0, -lift).applyQuaternion(q).add(o), h = GRIP.R, op = dr ? Math.max(0, 1 - k / .25) : Math.max(0, k * 4 - 3); H.R.p = h.o.clone().applyQuaternion(q).add(g).add(V(-.05 * op, .02 * op, -.01 * op)); H.R.f = h.f.clone().applyQuaternion(q); H.R.u = h.u.clone().applyQuaternion(q); H.R.g = 1 - op; H.R.c = .3; H.tie = 0; H.gd = V(0, 0, 1).applyQuaternion(q); H.gu = V(0, 1, 0).applyQuaternion(q); H.att = dr ? (k > .3 ? 1 : 0) : k < .55 ? 1 : 0; H.leg = true }
    }
    const e = damp(s.snap || s.mode === 'reload' || s.mode === 'rack' ? 200 : s.mode === 'aim' ? 26 : s.mode === 'show' && s.k > .08 ? 60 : H.leg ? 24 : 16, dt), adj = V(0, -this.cr * .8 + bob * .5 + br, this.lean * .25);
    this.rl = s.mode === 'rack' ? Math.min(1, (s.k || 0) * 10, (1 - (s.k || 0)) * 5) : 0;
    this.fp = V(-.05, 1.558, .12).add(adj).add(V(0, SIGHT, .1 - .14 * this.rl).applyQuaternion(rot(X, -s.pitch)));
    const sho = { L: V(.05,-.75,-.25), R: V(-.05,-.75,-.25) };
    const off = V(0, 0, 0); for (const s2 of 'RL') { const q = s2 === 'L' ? 1 : -1, f = this.F[s2], st = this[s2], w = H[s2]; st.g = (st.g || 0) + ((w.g || 0) - (st.g || 0)) * e; st.p.lerp(w.p, e); st.f.lerp(w.f.normalize(), e); st.u.lerp(w.u.normalize(), e); st.c += (w.c - st.c) * e; st.th = (st.th || 0) + ((w.th || 0) - (st.th || 0)) * e;
      const Cl = s2+' Clavicle', U = s2+' UpperArm', Fo = s2+' Forearm', Ha = s2+' Hand'; const reach = Math.min(1, Math.max(0, st.p.z / .5)); D[Cl].copy(D.Spine2).multiply(rot(Y, -q * (s.mode === 'rack' && s2 === 'L' ? .5 : .28) * reach)); fk(Cl); fk(U);
      // first person: the arms start low on both sides of the eye, so the forearms come in from both lower corners
      const ub = this.b[U]; if (ub) { ub.userData.home ??= ub.position.clone(); ub.position.copy(ub.userData.home) }
      const low = this.isFP && FP_MODES.includes(s.mode);
      if (low) P[U].copy(V(q * .40, -.36, 0).applyQuaternion(rot(X, -s.pitch))).add(this.fp);
      const sh = P[U], t = st.p.clone().addScaledVector(adj, H.leg && s2 === 'R' ? 0 : 1).add(off), d = t.clone().sub(sh); let L = Math.min(d.length(), (f.lu + f.lf) * .997); d.normalize(); const x = (f.lu * f.lu - f.lf * f.lf + L * L) / (2 * L), hh = Math.sqrt(Math.max(0, f.lu * f.lu - x * x));
      const pole = low ? V(q * 1.2, -.75, -.2) : V(q * .75, -.8, -.45); pole.addScaledVector(d, -pole.dot(d)).normalize(); const el = sh.clone().addScaledVector(d, x).addScaledVector(pole, hh), wr = sh.clone().addScaledVector(d, L), ud = el.clone().sub(sh), fd = wr.clone().sub(el), n = ud.clone().cross(fd).normalize();
      D[U].copy(basis(ud, n)).multiply(f.up); D[Fo].copy(basis(fd, n)).multiply(f.fo); P[Fo].copy(el); P[Ha].copy(wr); if (s2 === 'R' && H.tie) off.copy(wr).sub(t); D[Ha].copy(basis(st.f, st.u)).multiply(f.ha);
      const uu = st.u.clone().addScaledVector(st.f.clone().normalize(), -st.u.dot(st.f.clone().normalize())).normalize(), sg = s2 === 'R' ? 1 : -1, hb = basis(st.f, st.u);
      for (let i = 0; i < 5; i++) { let a = 0; ['', '1', '2'].forEach((j, z) => { const nn = `${s2} Finger${i}${j}`; if (!this.b[nn]) return; a += i === 0 ? st.c * .12 + (st.th || 0) * [1, .25, .2][z] : st.c * ((s2 === 'R' && i === 1) ? [.2, .75, .45][z] : [.75, 1.15, .7][z]); D[nn].copy(rot(uu, sg * a)); if (st.g > .01) D[nn].slerp(hb.clone().multiply(GRIP[s2].q[i][z]).multiply(hb.clone().invert()), Math.min(1, st.g)); if (i === 1 && s2 === 'R' && this.trig > .01) D[nn].premultiply(rot(uu, sg * this.trig * [.12, .28, .2].slice(0, z + 1).reduce((x, y) => x + y))); D[nn].multiply(D[Ha]) }) } }
    // write bones
    for (const n of ORDER) { const b = this.b[n]; if (!b) continue; const p = this.par[n], Qw = this.Qw[n].copy(D[n]).multiply(this.Qb[n]); b.quaternion.copy(p ? this.Qw[p] : this.rootQ).invert().multiply(Qw); if (n === 'Pelvis') b.position.copy(P.Pelvis).applyMatrix4(this.rootInv) }
    if (this.isFP && FP_MODES.includes(s.mode)) for (const s2 of 'LR') { const b = this.b[s2 + ' UpperArm']; if (!b) continue; this.g.updateMatrixWorld(true); b.position.copy(b.parent.worldToLocal(this.g.localToWorld(P[s2 + ' UpperArm'].clone()))) }
    // first person wears camouflage sleeves
    if (this.gun) {
      const show = this.isFP && !s.nogun;
      if (show && !this.sleeves) this.sleeves = [0, 1].map(() => { const m = new T.Mesh(SLEEVE(), sleeveMat()); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; this.g.add(m); return m });
      this.sleeves?.forEach((m, i) => { const s2 = 'LR'[i], el = P[s2 + ' Forearm'], wr = P[s2 + ' Hand']; m.visible = show && !!el && !!wr; if (!m.visible) return; const d = wr.clone().sub(el); m.position.copy(el); m.quaternion.setFromUnitVectors(Y, d.clone().normalize()); m.scale.set(1, d.length() * .97, 1) });
    }
    // gun
    if (this.gun) { const G = this.gun, m = new T.Matrix4(), z = H.gd.clone().normalize(), x = H.gu.clone().cross(z).normalize(), y = z.clone().cross(x); let gq, gp; if (H.att) { gq = new T.Quaternion().setFromRotationMatrix(m.makeBasis(x, y, z)); this.gq.slerp(gq, damp(s.snap || s.mode === 'rack' ? 200 : 30, dt)); gp = P['R Hand'].clone().add(GRIP.R.o.clone().negate().applyQuaternion(this.gq)); this.gp.copy(gp) } else { if (this.hol) { this.gq.copy(this.hol.quaternion); this.gp.copy(this.hol.position) } else { this.gq.setFromRotationMatrix(m.makeBasis(V(1,0,0), V(0,.1,1).normalize(), V(0,-1,.1).normalize())).premultiply(hy); this.gp.set(-.215, .93 - this.cr + bob, .0).applyQuaternion(hy) } }
      G.visible = !s.nogun; G.position.copy(this.gp); G.quaternion.copy(this.gq); this.slide *= Math.exp(-30 * dt); G.getObjectByName('slide').position.z = -.032 * Math.min(1.1, Math.max(this.slide, s.lock || 0, H.sl));
      const M = this.mag, h = H.mag; M.visible = !s.nogun && !!h && !(h === 1 && s.nomag); if (h && h !== 1) { M.quaternion.copy(h.q).multiply(TILT); M.position.copy(h.p).add(adj).add(off).addScaledVector(h.f, .088).add(V(-.052, 0, -.004).applyQuaternion(h.q)).add(SEAT.clone().sub(HOLD).applyQuaternion(h.q)) } else { M.quaternion.copy(this.gq).multiply(TILT); M.position.copy(SEAT).applyQuaternion(this.gq).add(this.gp) }
      if (s.snap && this.kick < .02) { const a = V(0, Math.sin(s.pitch), Math.cos(s.pitch)), d = V(0, SIGHT, .0385).applyQuaternion(this.gq).add(this.gp).sub(this.fp).sub(this.swayT); d.addScaledVector(a, -d.dot(a)); if (d.length() < .04) this.fe.lerp(d, damp(8, dt)) } this.fp.add(this.fe) }
  }
  // first person: only outer faces are drawn, so the camera can sit inside the head
  setFP(on) { if (this.isFP === on) return; this.isFP = on; this.body.traverse(o => { if (o.isMesh) { const m = o.material; m.side0 ??= m.side; m.side = on ? T.FrontSide : m.side0; m.shadowSide = T.DoubleSide; m.needsUpdate = true } }) }
  // reflex dot: where the bore line through the camera crosses the window
  // the dot sits where the line of aim passes through the window, however the gun is turned
  setDot(p, aim) { const d = this.gun.dot; if (!p) { d.position.set(0, SIGHT, .0385); d.visible = true; return } this.g.updateMatrixWorld(true); const o = this.gun.optic.worldToLocal(p.clone()), v = this.gun.optic.worldToLocal(p.clone().add(aim)).sub(o), q = o.addScaledVector(v, (.0385 - o.z) / v.z); d.position.set(q.x, q.y, .0385); d.visible = Math.abs(q.x) < .0144 && Math.abs(q.y - SIGHT) < .0112 }
  // recoil, for the picture only: a jolt that is gone by the next shot, and springs for back, up, side and roll.
  // The first shot of a string hits hardest.
  fire() { const k = this.t - this.last > .35 ? 1.3 : .86; this.last = this.t; this.kick = 1; this.trig = 1; this.kb[1] += .3 * k; this.ku[1] += .55 * k; this.ky[1] += (Math.random() - .5) * .5 * k; this.kr[1] += (Math.random() - .5) * 1.6 * k }
  springs(dt) { for (const s of [this.kb, this.ku, this.ky, this.kr]) for (let i = 0, h = dt / 3; i < 3; i++) { s[1] += (-260 * s[0] - 21 * s[1]) * h; s[0] += s[1] * h } }
  // how the gun moves in the hands: it trails a turn and settles, rises and falls with breath and steps,
  // tips into a sidestep and dips on a stop. Picture only: it turns about the sight window, so the dot stays on the line of fire.
  sway(dt, s) {
    const l = this.lag, k = this.calm ? .35 : 1, far = v => Math.max(-.09, Math.min(.09, v));
    const turn = l.yaw === null || dt <= 0 ? 0 : Math.atan2(Math.sin(s.yaw - l.yaw), Math.cos(s.yaw - l.yaw)) / dt, tip = l.yaw === null || dt <= 0 ? 0 : (s.pitch - l.pitch) / dt; l.yaw = s.yaw; l.pitch = s.pitch;
    l.x += (far(-turn * .045) * k - l.x) * damp(10, dt); l.y += (far(-tip * .045) * k - l.y) * damp(10, dt); l.vz += (this.vl.z - l.vz) * damp(5, dt); this.trig *= Math.exp(-16 * dt);
  }
  swayed(p, gd, gu) {
    const l = this.lag, k = this.calm ? .35 : 1, mv = Math.min(1, Math.hypot(this.vl.x, this.vl.z) / 2.5), step = this.ph * Math.PI * 2;
    const side = gu.clone().cross(gd).normalize(), q = gunQ(gd, gu), win = p.clone().add(V(0, SIGHT, .0385).sub(GRIP.R.o).applyQuaternion(q));
    const rot_ = new T.Quaternion().setFromAxisAngle(gu, l.x).multiply(new T.Quaternion().setFromAxisAngle(side, -l.y - (this.vl.z - l.vz) * .022 * k)).multiply(new T.Quaternion().setFromAxisAngle(gd, l.x * 1.6 + this.vl.x * .022 * k));
    this.swayT.copy(side).multiplyScalar(Math.sin(step) * .0055 * mv * k).addScaledVector(gu, (-Math.abs(Math.cos(step)) * .006 * mv + Math.sin(this.t * 1.7) * .0016 + Math.sin(this.t * .9) * .0009) * k);
    p.sub(win).applyQuaternion(rot_).add(win).add(this.swayT); gd.applyQuaternion(rot_); gu.applyQuaternion(rot_);
  }
  muzzle() { this.g.updateMatrixWorld(true); return this.gun.localToWorld(this.gun.muzzle.clone()) }
}
