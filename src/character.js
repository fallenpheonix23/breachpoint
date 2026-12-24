// Rigged third-person soldier: one skinned body (shared geometry, per-instance skeleton) driven by
// procedural animation — IK foot placement with a speed-matched gait, two-hand IK onto the weapon,
// spine aim/twist, stance blends, punch, reload and a death fall.
//
// Bone names follow the Mixamo convention so an authored glTF character can replace BODY later
// without touching the animation code (only the rest positions in BONES would change).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mats } from './models.js';
import { buildGun } from './guns.js';

// ── skeleton (model space, rest pose: standing, arms straight down, facing -Z, +X = right) ──
const BONES = [
  ['Hips', null, [0, 0.98, 0]],
  ['Spine', 'Hips', [0, 1.08, 0]],
  ['Spine1', 'Spine', [0, 1.2, 0]],
  ['Spine2', 'Spine1', [0, 1.32, 0]],
  ['Neck', 'Spine2', [0, 1.47, 0]],
  ['Head', 'Neck', [0, 1.56, 0]],
];
for (const [S, sx] of [['Right', 1], ['Left', -1]]) {
  BONES.push(
    [`${S}Shoulder`, 'Spine2', [0.06 * sx, 1.43, 0]],
    [`${S}Arm`, `${S}Shoulder`, [0.19 * sx, 1.42, 0]],
    [`${S}ForeArm`, `${S}Arm`, [0.19 * sx, 1.12, 0]],
    [`${S}Hand`, `${S}ForeArm`, [0.19 * sx, 0.85, 0]],
    [`${S}UpLeg`, 'Hips', [0.1 * sx, 0.93, 0]],
    [`${S}Leg`, `${S}UpLeg`, [0.1 * sx, 0.51, 0]],
    [`${S}Foot`, `${S}Leg`, [0.1 * sx, 0.09, 0]],
    [`${S}ToeBase`, `${S}Foot`, [0.1 * sx, 0.02, -0.13]],
  );
}
const BI = Object.fromEntries(BONES.map((b, i) => [b[0], i]));
const REST = BONES.map((b) => new THREE.Vector3(...b[2]));
const INVERSES = REST.map((p) => new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
const BOUNDS = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 2.0);

// ── geometry helpers ──
function skin(geo, weights) { // weights(i, x, y, z) -> [[bone, w], [bone, w]]
  geo.deleteAttribute('uv');
  if (geo.index) geo = geo.toNonIndexed(); // RoundedBox is non-indexed; merge needs one kind
  const p = geo.attributes.position, n = p.count;
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const w = weights(i, p.getX(i), p.getY(i), p.getZ(i));
    for (let k = 0; k < w.length; k++) { si[i * 4 + k] = w[k][0]; sw[i * 4 + k] = w[k][1]; }
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  return geo;
}
// Blend weights along a chain of bones laid out vertically. chain = [[boneName, jointY], ...] in tube
// order; dir = -1 for chains that run downwards (legs, arms), +1 upwards (torso).
function chainWeights(chain, dir, band) {
  const J = chain.map(([b, y]) => [BI[b], y * -dir]);
  return (y) => {
    const v = y * -dir;
    let k = 0;
    while (k + 1 < J.length && J[k + 1][1] >= v) k++;
    if (k > 0 && Math.abs(v - J[k][1]) < band) {
      const w = Math.min(1, 0.5 + (J[k][1] - v) / (2 * band));
      return [[J[k][0], w], [J[k - 1][0], 1 - w]];
    }
    if (k + 1 < J.length && Math.abs(v - J[k + 1][1]) < band) {
      const w = Math.max(0, 0.5 + (J[k + 1][1] - v) / (2 * band));
      return [[J[k + 1][0], w], [J[k][0], 1 - w]];
    }
    return [[J[k][0], 1]];
  };
}
// Vertical tube through superelliptic rings: rings = [[y, rx, rz, cx, cz], ...] top to bottom.
function tube(rings, seg, ex, weightFn, capTop = false, capBot = false) {
  const pos = [], idx = [];
  const pt = (r, i) => {
    const th = (i / seg) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
    return [(r[3] || 0) + r[1] * Math.sign(c) * Math.abs(c) ** (2 / ex), r[0], (r[4] || 0) + r[2] * Math.sign(s) * Math.abs(s) ** (2 / ex)];
  };
  for (const r of rings) for (let i = 0; i < seg; i++) pos.push(...pt(r, i));
  for (let j = 0; j + 1 < rings.length; j++) {
    for (let i = 0; i < seg; i++) {
      const a = j * seg + i, b = j * seg + (i + 1) % seg, c = a + seg, d = b + seg;
      idx.push(a, b, c, b, d, c);
    }
  }
  const cap = (r, top) => {
    const base = pos.length / 3;
    for (let i = 0; i < seg; i++) pos.push(...pt(r, i));
    pos.push(r[3] || 0, r[0], r[4] || 0);
    const ctr = base + seg;
    for (let i = 0; i < seg; i++) {
      const a = base + i, b = base + (i + 1) % seg;
      if (top) idx.push(ctr, b, a); else idx.push(ctr, a, b);
    }
  };
  if (capTop) cap(rings[0], true);
  if (capBot) cap(rings[rings.length - 1], false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  return skin(g, (i, x, y) => weightFn(y));
}
function rigid(geo, bone, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  geo.scale(sx, sy, sz);
  geo.rotateX(rx); geo.rotateY(ry); geo.rotateZ(rz);
  geo.translate(x, y, z);
  const b = BI[bone];
  return skin(geo, () => [[b, 1]]);
}
const rbox = (w, h, d, r) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1));

let BODY = null;
function buildBody() {
  const B = { cloth: [], under: [], armor: [], plate: [], gear: [], glow: [], visor: [] };
  // torso (combat shirt), pelvis to neck
  B.cloth.push(tube([
    [1.6, 0.053, 0.058, 0, 0.005], [1.5, 0.066, 0.066, 0, 0.005], [1.47, 0.138, 0.085], [1.42, 0.196, 0.106],
    [1.35, 0.201, 0.122, 0, -0.01], [1.25, 0.191, 0.122, 0, -0.012], [1.15, 0.170, 0.111], [1.05, 0.161, 0.106],
    [0.95, 0.178, 0.117, 0, 0.005], [0.86, 0.170, 0.111, 0, 0.01], [0.8, 0.127, 0.085, 0, 0.01],
  ], 20, 2.6, chainWeights([['Hips', -1e9], ['Spine', 1.08], ['Spine1', 1.2], ['Spine2', 1.32], ['Neck', 1.47], ['Head', 1.56]], 1, 0.05), false, true));
  for (const [S, sx] of [['Right', 1], ['Left', -1]]) {
    const x = 0.1 * sx;
    // trousers
    B.cloth.push(tube([
      [0.98, 0.105, 0.112, x], [0.86, 0.100, 0.105, x, 0.004], [0.72, 0.089, 0.093, x, 0.006], [0.6, 0.075, 0.078, x],
      [0.51, 0.071, 0.073, x, -0.004], [0.43, 0.068, 0.073, x, 0.01], [0.33, 0.071, 0.075, x, 0.012],
      [0.22, 0.057, 0.060, x], [0.13, 0.052, 0.055, x],
    ], 14, 2, chainWeights([['Hips', 1e9], [`${S}UpLeg`, 0.93], [`${S}Leg`, 0.51], [`${S}Foot`, 0.09]], -1, 0.07)));
    // sleeves
    const ax = 0.19 * sx;
    B.cloth.push(tube([
      [1.47, 0.061, 0.063, ax], [1.4, 0.071, 0.073, ax], [1.27, 0.063, 0.067, ax], [1.13, 0.055, 0.057, ax],
      [1.03, 0.055, 0.057, ax], [0.93, 0.045, 0.048, ax], [0.86, 0.040, 0.041, ax],
    ], 12, 2, chainWeights([[`${S}Shoulder`, 1e9], [`${S}Arm`, 1.42], [`${S}ForeArm`, 1.12], [`${S}Hand`, 0.85]], -1, 0.06)));
    // gloves, boots, pads, holster
    B.under.push(rigid(rbox(0.065, 0.11, 0.045, 0.02), `${S}Hand`, ax, 0.8, 0));
    B.under.push(rigid(rbox(0.03, 0.06, 0.03, 0.012), `${S}Hand`, ax - 0.03 * sx, 0.82, -0.03, 0, 0, 0.3 * sx)); // thumb
    B.under.push(rigid(rbox(0.105, 0.1, 0.28, 0.035), `${S}Foot`, x, 0.05, -0.04));
    B.gear.push(rigid(rbox(0.11, 0.018, 0.29, 0.008), `${S}Foot`, x, 0.006, -0.04));                    // sole
    B.under.push(rigid(new THREE.CylinderGeometry(0.056, 0.06, 0.13, 12), `${S}Leg`, x, 0.15, 0.005));  // boot shaft
    B.armor.push(rigid(rbox(0.11, 0.12, 0.06, 0.025), `${S}Leg`, x, 0.5, -0.06));                       // knee pad
    B.plate.push(rigid(rbox(0.12, 0.09, 0.14, 0.035), `${S}Arm`, ax + 0.015 * sx, 1.43, 0, 0, 0, -0.25 * sx)); // shoulder pad
    B.armor.push(rigid(rbox(0.08, 0.07, 0.085, 0.025), `${S}ForeArm`, ax, 1.12, 0.01));                  // elbow pad
    B.gear.push(rigid(new THREE.CylinderGeometry(0.042, 0.042, 0.035, 14), 'Head', 0.11 * sx, 1.6, 0.0, 0, 0, Math.PI / 2)); // ear cup
  }
  B.gear.push(rigid(rbox(0.065, 0.15, 0.1, 0.02), 'RightUpLeg', 0.19, 0.78, 0.0));                       // thigh holster
  B.gear.push(rigid(rbox(0.07, 0.1, 0.08, 0.02), 'LeftUpLeg', -0.185, 0.8, 0.01));                      // dump pouch
  // head: balaclava, helmet, goggles, respirator
  B.under.push(rigid(new THREE.SphereGeometry(0.1, 18, 14), 'Head', 0, 1.625, -0.005, 0, 0, 0, 0.94, 1.12, 1.04));
  B.armor.push(rigid(new THREE.SphereGeometry(0.126, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.54), 'Head', 0, 1.64, 0.008, 0, 0, 0, 1, 0.95, 1.1));
  B.plate.push(rigid(new THREE.CylinderGeometry(0.129, 0.131, 0.022, 22, 1, true), 'Head', 0, 1.635, 0.008, 0, 0, 0, 1, 1, 1.1)); // helmet band
  B.visor.push(rigid(new THREE.CylinderGeometry(0.108, 0.104, 0.048, 16, 1, true, Math.PI - 0.95, 1.9), 'Head', 0, 1.6, -0.003, 0, 0, 0, 1, 1, 1.05));
  B.glow.push(rigid(new THREE.CylinderGeometry(0.106, 0.106, 0.007, 16, 1, true, Math.PI - 0.8, 1.6), 'Head', 0, 1.572, -0.003, 0, 0, 0, 1, 1, 1.05));
  B.gear.push(rigid(rbox(0.1, 0.06, 0.07, 0.025), 'Head', 0, 1.535, -0.085));                          // respirator
  B.under.push(rigid(rbox(0.05, 0.03, 0.03, 0.01), 'Head', 0, 1.72, -0.115));                            // NVG mount
  B.under.push(rigid(rbox(0.02, 0.15, 0.02, 0.008), 'Head', 0.085, 1.74, 0.07, -0.25));                  // antenna
  // plate carrier
  B.armor.push(rigid(rbox(0.34, 0.31, 0.07, 0.03), 'Spine2', 0, 1.27, -0.115));
  B.armor.push(rigid(rbox(0.34, 0.33, 0.06, 0.03), 'Spine2', 0, 1.28, 0.115));
  B.armor.push(rigid(rbox(0.37, 0.14, 0.24, 0.04), 'Spine1', 0, 1.17, 0));                              // cummerbund
  B.plate.push(rigid(rbox(0.27, 0.19, 0.025, 0.012), 'Spine2', 0, 1.33, -0.152));
  B.glow.push(rigid(rbox(0.2, 0.014, 0.01, 0.004), 'Spine2', 0, 1.225, -0.153));
  for (const x of [-0.11, 0, 0.11]) B.gear.push(rigid(rbox(0.08, 0.1, 0.05, 0.015), 'Spine1', x, 1.16, -0.155));
  for (const sx of [-1, 1]) B.armor.push(rigid(rbox(0.06, 0.03, 0.16, 0.012), 'Spine2', 0.12 * sx, 1.44, 0)); // straps
  B.gear.push(rigid(rbox(0.27, 0.33, 0.11, 0.04), 'Spine2', 0, 1.27, 0.19));                             // pack
  B.gear.push(rigid(new THREE.CylinderGeometry(0.035, 0.035, 0.26, 10), 'Spine2', 0, 1.47, 0.2, 0, 0, Math.PI / 2)); // bedroll
  B.glow.push(rigid(rbox(0.03, 0.22, 0.01, 0.004), 'Spine2', 0.09, 1.28, 0.248));
  B.under.push(rigid(rbox(0.35, 0.055, 0.235, 0.02), 'Hips', 0, 0.97, 0));                              // belt
  B.gear.push(rigid(rbox(0.07, 0.08, 0.05, 0.015), 'Hips', -0.13, 0.95, -0.11));                        // belt pouch
  B.gear.push(rigid(rbox(0.1, 0.08, 0.05, 0.015), 'Hips', 0.08, 0.95, 0.125));
  BODY = {};
  for (const k in B) BODY[k] = mergeGeometries(B[k]);
  return BODY;
}

// Grip points in gun-local space (unscaled): right wrist behind the pistol grip, left wrist under the
// handguard (or on the front grip / pump).
const GRIPS = {
  ar: { r: [0, -0.04, 0.13], l: [-0.01, -0.065, -0.24] },
  smg: { r: [0, -0.04, 0.12], l: [-0.01, -0.06, -0.18] },
  hmg: { r: [0, -0.06, 0.17], l: [-0.01, -0.12, -0.16] },
  shotgun: { r: [0, -0.04, 0.15], l: [-0.01, -0.06, -0.3] },
  sniper: { r: [0, -0.04, 0.14], l: [-0.01, -0.065, -0.28] },
};
const GUN_SCALE = 1.08;

// ── IK scratch ──
const _p0 = new THREE.Vector3(), _p1 = new THREE.Vector3(), _p2 = new THREE.Vector3();
const _t = new THREE.Vector3(), _d = new THREE.Vector3(), _n = new THREE.Vector3(), _e = new THREE.Vector3();
const _u = new THREE.Vector3(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
const _q = new THREE.Quaternion(), _qw = new THREE.Quaternion(), _qp = new THREE.Quaternion();
const _eu = new THREE.Euler();
const _tgt = new THREE.Vector3(), _pole = new THREE.Vector3();
const wpos = (o, out) => out.setFromMatrixPosition(o.matrixWorld);
const wquat = (o, out) => { o.matrixWorld.decompose(_s, out, _s); return out; };
// Rotate bone so its world-space vector `from` points along `to` (both from the bone's origin).
function aim(bone, from, to) {
  if (from.lengthSq() < 1e-10 || to.lengthSq() < 1e-10) return;
  _q.setFromUnitVectors(from.normalize(), to.normalize());
  wquat(bone, _qw).premultiply(_q);
  wquat(bone.parent, _qp).invert();
  bone.quaternion.copy(_qp.multiply(_qw));
  bone.updateMatrixWorld(true);
}
// Set a bone's world orientation.
function setWorldQuat(bone, q) {
  wquat(bone.parent, _qp).invert();
  bone.quaternion.copy(_qp.multiply(q));
  bone.updateMatrixWorld(true);
}
// Analytic two-bone IK: a -> b -> c reaches `target` (world), bending toward `pole` (world).
function ik2(a, b, c, target, pole) {
  wpos(a, _p0); wpos(b, _p1); wpos(c, _p2);
  const la = _p1.distanceTo(_p0), lb = _p2.distanceTo(_p1);
  _t.subVectors(target, _p0);
  const d = Math.min(Math.max(_t.length(), Math.abs(la - lb) + 1e-3), la + lb - 1e-4);
  _d.copy(_t).normalize();
  _n.subVectors(pole, _p0); _n.addScaledVector(_d, -_n.dot(_d));
  if (_n.lengthSq() < 1e-8) _n.set(0, 0, -1); _n.normalize();
  const ca = Math.min(1, Math.max(-1, (la * la + d * d - lb * lb) / (2 * la * d)));
  _e.copy(_p0).addScaledVector(_d, ca * la).addScaledVector(_n, Math.sqrt(1 - ca * ca) * la);
  aim(a, _u.subVectors(_p1, _p0), _v.subVectors(_e, _p0));
  wpos(b, _p1); wpos(c, _p2);
  _e.copy(_p0).addScaledVector(_d, d);
  aim(b, _u.subVectors(_p2, _p1), _v.subVectors(_e, _p1));
}

const lerpK = (dt, rate) => 1 - Math.exp(-rate * dt);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (x) => x * x * (3 - 2 * x);

export class SoldierModel {
  constructor(game, s) {
    this.s = s;
    const M = mats(s.team);
    const body = BODY || buildBody();
    this.root = new THREE.Group();
    this.pose = new THREE.Group(); this.root.add(this.pose);
    // per-instance skeleton
    this.b = {};
    const list = BONES.map(([name, parent, p]) => {
      const bone = new THREE.Bone(); bone.name = name;
      const pp = parent ? BONES[BI[parent]][2] : [0, 0, 0];
      bone.position.set(p[0] - pp[0], p[1] - pp[1], p[2] - pp[2]);
      this.b[name] = bone;
      return bone;
    });
    BONES.forEach(([name, parent]) => { if (parent) this.b[parent].add(this.b[name]); });
    this.pose.add(this.b.Hips);
    this.skeleton = new THREE.Skeleton(list, INVERSES);
    const ident = new THREE.Matrix4();
    for (const k in body) {
      const m = new THREE.SkinnedMesh(body[k], M[k]);
      m.bind(this.skeleton, ident);
      m.boundingSphere = BOUNDS;
      m.castShadow = k !== 'glow';
      this.pose.add(m);
    }
    // weapon
    this.gunPivot = new THREE.Group(); this.pose.add(this.gunPivot);
    this.gun = buildGun(s.weaponId).group;
    this.gun.scale.setScalar(GUN_SCALE);
    this.gun.position.set(0, -0.02, -0.25);
    this.gun.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.gunPivot.add(this.gun);
    const G = GRIPS[s.weaponId] || GRIPS.ar;
    this.gripR = new THREE.Vector3(...G.r); this.gripL = new THREE.Vector3(...G.l);
    // smoothed animation state
    this.phase = Math.random() * 6; this.moveK = 0; this.runK = 0; this.crouchK = 0; this.proneK = 0;
    this.airK = 0; this.lowK = 0; this.peek = 0; this.aimP = 0; this.lvx = 0; this.lvz = 0;
    this.deathT = 0;
    game.scene.add(this.root);
  }
  setVisible(v) { this.root.visible = v; }

  update(dt) {
    const s = this.s, b = this.b;
    dt = Math.min(dt, 0.1);
    this.root.position.copy(s.pos);
    this.root.rotation.y = s.cover ? s.cover.yaw : s.yaw;
    if (!s.alive) return this.updateDeath(dt);
    this.deathT = 0; this.dp = null;

    // ── inputs → smoothed blend weights ──
    const yaw = this.root.rotation.y, cy = Math.cos(yaw), sy = Math.sin(yaw);
    const vx = s.vel.x * cy - s.vel.z * sy, vz = s.vel.x * sy + s.vel.z * cy;   // pose-local velocity
    const k8 = lerpK(dt, 8);
    this.lvx += (vx - this.lvx) * k8; this.lvz += (vz - this.lvz) * k8;
    const sp = Math.hypot(this.lvx, this.lvz);
    const ground = s.onGround !== false;
    this.moveK += ((ground ? clamp(sp / 1.2, 0, 1) : 0) - this.moveK) * k8;
    this.runK += (clamp((sp - 3) / 4, 0, 1) - this.runK) * k8;
    this.crouchK += ((s.stance === 'crouch' ? 1 : 0) - this.crouchK) * lerpK(dt, 10);
    this.proneK += ((s.stance === 'prone' ? 1 : 0) - this.proneK) * lerpK(dt, 7);
    this.airK += ((ground ? 0 : 1) - this.airK) * lerpK(dt, 10);
    const low = s.sprinting || (s.punchAnim > 0) ? 1 : 0;
    this.lowK += (low - this.lowK) * lerpK(dt, 9);
    this.peek += ((s.cover && s.cover.peek ? -s.cover.edge : 0) - this.peek) * k8;
    this.aimP += ((s.cover && !s.cover.peek ? 0 : s.pitch || 0) - this.aimP) * lerpK(dt, 20);
    const cK = this.crouchK * (1 - this.proneK), pK = this.proneK;

    // gait phase: one full cycle per two strides
    const stride = (0.5 + sp * 0.07) * (1 - 0.3 * cK);
    this.phase += dt * Math.PI * sp / stride;

    // ── prone / whole-body ──
    this.pose.rotation.x = -Math.PI / 2 * pK;
    this.pose.position.set(0, 0.18 * pK, 0.85 * pK);

    // ── hips + spine FK ──
    for (const k in b) b[k].quaternion.identity();
    const kneel = cK * (1 - this.moveK);
    const bob = this.moveK * (0.018 + 0.02 * this.runK) * Math.cos(2 * this.phase);
    b.Hips.position.y = 0.98 + (-0.36 * cK - 0.05 * kneel - 0.04 * this.moveK - 0.03 * this.runK + bob) * (1 - pK);
    const fwdLean = -0.12 * this.runK * (s.sprinting ? 1.6 : 1) - 0.42 * cK;
    const blade = -0.22 * (1 - this.lowK * 0.6) * (1 - pK);
    _eu.set(fwdLean * (1 - pK), blade + 0.06 * this.moveK * Math.sin(this.phase) * (1 - pK), 0.03 * this.moveK * Math.sin(this.phase));
    b.Hips.quaternion.setFromEuler(_eu);
    const pitchUp = clamp(this.aimP, -1.2, 1.2) * (1 - pK);
    const counter = 0.13 * cK - fwdLean * 0.25;
    const roll = this.peek * 0.28;
    _eu.set(counter * 0.5 + pitchUp * 0.12, -0.08 * (1 - pK), roll * 0.4); b.Spine.quaternion.setFromEuler(_eu);
    _eu.set(counter * 0.5 + pitchUp * 0.18, -0.08 * (1 - pK), roll * 0.6); b.Spine1.quaternion.setFromEuler(_eu);
    _eu.set(pitchUp * 0.2, -0.06 * (1 - pK), 0); b.Spine2.quaternion.setFromEuler(_eu);
    if (pK > 0.01) { _eu.set(0.4 * pK, 0, 0); b.Spine2.quaternion.multiply(_q.setFromEuler(_eu)); }
    this.root.updateMatrixWorld(true);

    // ── legs: speed-matched gait with IK foot placement ──
    const dl = sp > 0.05 ? 1 / sp : 0, dx = this.lvx * dl, dz = this.lvz * dl;
    const duty = 0.6 - 0.24 * this.runK;
    const hj = b.Hips.position.y - 0.14, reach = Math.sqrt(Math.max(0.01, 0.84 * 0.84 * 0.98 - hj * hj));
    const L = Math.min(2 * duty * stride, 2 * reach); // never sweep the foot past what the leg can reach
    for (let i = 0; i < 2; i++) {
      const S = i ? 'Left' : 'Right', sx = i ? -1 : 1;
      const u = (((this.phase + i * Math.PI) / (Math.PI * 2)) % 1 + 1) % 1;
      let o, lift = 0;
      if (u < duty) o = L / 2 - (u / duty) * L;
      else { const w = (u - duty) / (1 - duty); o = -L / 2 + smooth(w) * L; lift = (0.08 + 0.07 * this.runK) * Math.sin(Math.PI * w); }
      const m = this.moveK * (1 - pK);
      // idle stance: bladed (left foot forward); kneel: right knee down
      let fx = 0.12 * sx, fy = 0.09, fz = (i ? -0.08 : 0.07);
      fz += kneel * (i ? -0.16 : 0.3); fy += kneel * (i ? 0 : 0.02); fx += kneel * 0.03 * sx;
      fx += dx * o * m; fz += dz * o * m; fy += lift * m;
      // airborne: tuck
      fy += this.airK * (i ? 0.38 : 0.25); fz += this.airK * (i ? -0.12 : 0.08);
      // prone: legs straight back, a little crawl shuffle
      if (pK > 0) {
        const crawl = Math.sin(this.phase + i * Math.PI) * 0.08 * this.moveK;
        fx = fx * (1 - pK) + 0.14 * sx * pK; fy = fy * (1 - pK) + (0.08 + Math.max(0, crawl)) * pK; fz = fz * (1 - pK) - 0.07 * pK;
      }
      this.pose.localToWorld(_tgt.set(fx, fy, fz));
      this.pose.localToWorld(_pole.set(0.1 * sx + 0.08 * sx * cK, 0.55, -1.0));
      ik2(b[`${S}UpLeg`], b[`${S}Leg`], b[`${S}Foot`], _tgt, _pole);
      // flat foot (toe-off pitch during swing)
      _eu.set(lift > 0 ? -lift * 2 : 0, 0, 0);
      wquat(this.pose, _qw).multiply(_q.setFromEuler(_eu));
      if (kneel > 0.5 && !i) _qw.multiply(_q.setFromEuler(_eu.set(0.9 * kneel, 0, 0)));
      setWorldQuat(b[`${S}Foot`], _qw);
    }

    // ── weapon placement (independent of the spine, so aim stays true) ──
    wpos(b.Spine2, _p0); this.pose.worldToLocal(_p0);
    const lowered = this.lowK, reload = s.reloading ? 1 : 0;
    this.gunPivot.position.set(
      _p0.x + 0.1 - 0.04 * pK,
      _p0.y + 0.08 + 0.02 * pK,
      _p0.z - 0.04 + 0.1 * pK,
    );
    this.gunPivot.rotation.set(
      clamp(this.aimP, -1.2, 1.2) * (1 - pK) + Math.PI / 2 * pK + clamp(this.aimP, -0.3, 0.4) * pK - 0.75 * lowered - 0.15 * reload,
      0.25 * lowered,
      -0.35 * reload,
    );
    this.gunPivot.updateMatrixWorld(true);

    // ── arms: two-hand IK onto the gun ──
    const punch = s.punchAnim > 0 ? Math.sin(clamp(1 - s.punchAnim / 0.28, 0, 1) * Math.PI) : 0;
    // right hand
    this.gun.localToWorld(_tgt.copy(this.gripR));
    if (punch > 0) _tgt.lerp(this.pose.localToWorld(_e.set(0.08, 1.38, -0.62)), punch);
    this.pose.localToWorld(_pole.set(0.55, 0.9, 0.35));
    ik2(b.RightArm, b.RightForeArm, b.RightHand, _tgt, _pole);
    wquat(this.gun, _qw).multiply(_q.setFromEuler(_eu.set(punch ? 1.4 : 1.15, 0, 0)));
    setWorldQuat(b.RightHand, _qw);
    // left hand (to the magwell while reloading)
    this.gun.localToWorld(reload ? _tgt.set(-0.03, -0.17, -0.06) : _tgt.copy(this.gripL));
    this.pose.localToWorld(_pole.set(-0.6, 0.7, 0.1));
    ik2(b.LeftArm, b.LeftForeArm, b.LeftHand, _tgt, _pole);
    wquat(this.gun, _qw).multiply(_q.setFromEuler(_eu.set(Math.PI / 2, 0, -0.5)));
    setWorldQuat(b.LeftHand, _qw);

    // ── head looks along the aim ──
    wquat(this.pose, _qw).multiply(_q.setFromEuler(_eu.set(clamp(this.aimP, -0.7, 0.7) * (1 - pK) + 0.95 * pK, 0, roll * 0.3)));
    setWorldQuat(b.Head, _qw);
  }

  updateDeath(dt) {
    const b = this.b;
    this.deathT += dt;
    const k = Math.min(1, this.deathT * 2.2), e = k * k, f = smooth(k);
    if (!this.dp) { // snapshot the live pose so the fall blends out of it instead of snapping
      this.dp = { q: {}, gp: this.gunPivot.position.clone(), gq: this.gunPivot.quaternion.clone(), pp: this.pose.position.clone(), hy: b.Hips.position.y };
      for (const n in b) this.dp.q[n] = b[n].quaternion.clone();
    }
    this.pose.rotation.x = e * (Math.PI / 2 - 0.08) * (1 - this.proneK) - Math.PI / 2 * this.proneK;
    this.pose.position.copy(this.dp.pp).lerp(_t.set(0, 0.12 + 0.06 * this.proneK, 0.85 * this.proneK), f);
    // knees buckle, arms go limp, weapon drops away
    const r = (bone, x, y, z) => bone.quaternion.copy(this.dp.q[bone.name]).slerp(_q.setFromEuler(_eu.set(x, y, z)), f);
    b.Hips.position.y = this.dp.hy + (0.98 - this.dp.hy) * f;
    r(b.Hips, 0, 0, 0); r(b.Spine, -0.08, 0, 0); r(b.Spine1, -0.06, 0, 0); r(b.Spine2, 0, 0, 0);
    r(b.Neck, 0, 0, 0); r(b.Head, -0.25, 0.6, 0);
    r(b.RightUpLeg, 0.35, 0, 0.08); r(b.RightLeg, -0.55, 0, 0); r(b.RightFoot, 0.5, 0, 0);
    r(b.LeftUpLeg, 0.1, 0, -0.12); r(b.LeftLeg, -0.15, 0, 0); r(b.LeftFoot, 0.6, 0, 0);
    r(b.RightArm, 0.1, 0, 0.55); r(b.RightForeArm, -0.5, 0, 0); r(b.RightHand, 0, 0, 0);
    r(b.LeftArm, 0.05, 0, -0.7); r(b.LeftForeArm, -0.3, 0, 0); r(b.LeftHand, 0, 0, 0);
    // weapon slips out of the hands and lands flat beside the body
    this.gunPivot.position.copy(this.dp.gp).lerp(_e.set(0.55, 0.5, 0.08), e);
    this.gunPivot.quaternion.copy(this.dp.gq).slerp(_q.setFromEuler(_eu.set(-Math.PI / 2, 0.9, 1.45)), e);
    this.root.visible = this.deathT < 3.2;
  }
  dispose(scene) { scene.remove(this.root); this.skeleton.dispose(); }
}
