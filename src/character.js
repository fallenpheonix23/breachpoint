// Rigged third-person soldier: one skinned body (shared geometry, per-instance skeleton) driven by
// procedural animation — IK foot placement with a speed-matched gait, two-hand IK onto the weapon,
// spine aim/twist, stance blends, punch, reload and a death fall.
//
// The mesh and rest pose come from charasset.js (authored soldier refitted to this rig); call loadCharacter() first.
import * as THREE from 'three';
import { mats } from './models.js';
import { buildGun } from './guns.js';
import { CHAR, BONE_NAMES, PARENT } from './charasset.js';

const BOUNDS = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 2.0);

// Grip points in gun-local space (unscaled): right wrist behind the pistol grip, left wrist under the
// handguard (or on the front grip / pump).
export const GRIPS = {
  ar: { r: [0.012, -0.05, 0.155], l: [-0.02, -0.055, -0.2] },
  smg: { r: [0.012, -0.05, 0.145], l: [-0.02, -0.07, -0.13] },
  hmg: { r: [0.012, -0.07, 0.19], l: [-0.02, -0.11, -0.13] },
  shotgun: { r: [0.012, -0.05, 0.175], l: [-0.02, -0.08, -0.22] },
  sniper: { r: [0.012, -0.05, 0.165], l: [-0.02, -0.08, -0.18] },
};
export const GUN_SCALE = 1.08;
// Hand orientation relative to the gun (rest: fingers down, palm inward, thumb forward).
const axis = (x, y, z, a) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(x, y, z), a);
export const HAND_R = axis(1, 0, 0, 1.15);                                                                   // fingers wrap the pistol grip
export const HAND_L = axis(0, 1, 0, -0.45).multiply(axis(0, 0, 1, 1.15)).multiply(axis(1, 0, 0, Math.PI / 2)); // palm up under the handguard
export const HAND_FIST = axis(1, 0, 0, 1.45);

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
export function setWorldQuat(bone, q) {
  wquat(bone.parent, _qp).invert();
  bone.quaternion.copy(_qp.multiply(q));
  bone.updateMatrixWorld(true);
}
// Analytic two-bone IK: a -> b -> c reaches `target` (world), bending toward `pole` (world).
export function ik2(a, b, c, target, pole) {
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

// Swing a clavicle part of the way toward the target, limited to `max` radians.
function protract(clav, arm, target, max) {
  wpos(clav, _p0); wpos(arm, _p1);
  _u.subVectors(_p1, _p0).normalize(); _v.subVectors(target, _p0).normalize();
  const a = _u.angleTo(_v); if (a < 1e-3) return;
  _v.lerp(_u, 1 - Math.min(0.5, max / a)).normalize();
  aim(clav, _u, _v);
}

const lerpK = (dt, rate) => 1 - Math.exp(-rate * dt);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (x) => x * x * (3 - 2 * x);

export class SoldierModel {
  constructor(game, s) {
    this.s = s;
    const M = mats(s.team);
    if (!CHAR) throw new Error('soldier model not loaded (await loadCharacter() first)');
    const R = CHAR.rest;
    this.hipY = R.Hips.y; this.ankle = R.RightFoot.y; this.hipDrop = R.Hips.y - R.RightUpLeg.y;
    this.legLen = R.RightUpLeg.y - R.RightFoot.y;
    this.root = new THREE.Group();
    this.pose = new THREE.Group(); this.root.add(this.pose);
    // per-instance skeleton
    this.b = {};
    const list = BONE_NAMES.map((name) => {
      const bone = new THREE.Bone(); bone.name = name;
      bone.position.copy(R[name]); if (PARENT[name]) bone.position.sub(R[PARENT[name]]);
      this.b[name] = bone;
      return bone;
    });
    for (const name of BONE_NAMES) if (PARENT[name]) this.b[PARENT[name]].add(this.b[name]);
    this.pose.add(this.b.Hips);
    this.skeleton = new THREE.Skeleton(list, CHAR.inverses);
    const ident = new THREE.Matrix4();
    for (const k in CHAR.parts) {
      const m = new THREE.SkinnedMesh(CHAR.parts[k], M[k]);
      m.bind(this.skeleton, ident);
      m.boundingSphere = BOUNDS;
      m.castShadow = m.receiveShadow = true;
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
    b.Hips.position.y = this.hipY + (-0.36 * cK - 0.05 * kneel - 0.04 * this.moveK - 0.03 * this.runK + bob) * (1 - pK);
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
    const hj = b.Hips.position.y - this.hipDrop - this.ankle, reach = Math.sqrt(Math.max(0.01, this.legLen * this.legLen * 0.98 - hj * hj));
    const L = Math.min(2 * duty * stride, 2 * reach); // never sweep the foot past what the leg can reach
    for (let i = 0; i < 2; i++) {
      const S = i ? 'Left' : 'Right', sx = i ? -1 : 1;
      const u = (((this.phase + i * Math.PI) / (Math.PI * 2)) % 1 + 1) % 1;
      let o, lift = 0;
      if (u < duty) o = L / 2 - (u / duty) * L;
      else { const w = (u - duty) / (1 - duty); o = -L / 2 + smooth(w) * L; lift = (0.08 + 0.07 * this.runK) * Math.sin(Math.PI * w); }
      const m = this.moveK * (1 - pK);
      // idle stance: bladed (left foot forward); kneel: right knee down
      let fx = 0.12 * sx, fy = this.ankle, fz = (i ? -0.08 : 0.07);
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
      _p0.x + 0.075 - 0.02 * pK,
      _p0.y + 0.085 + 0.02 * pK,
      _p0.z - 0.02 + 0.1 * pK,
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
    wquat(this.gun, _qw).multiply(punch ? HAND_FIST : HAND_R);
    setWorldQuat(b.RightHand, _qw);
    // left hand (to the magwell while reloading)
    this.gun.localToWorld(reload ? _tgt.set(-0.03, -0.17, -0.06) : _tgt.copy(this.gripL));
    this.pose.localToWorld(_pole.set(-0.6, 0.7, 0.1));
    protract(b.LeftShoulder, b.LeftArm, _tgt, 0.45);
    ik2(b.LeftArm, b.LeftForeArm, b.LeftHand, _tgt, _pole);
    wquat(this.gun, _qw).multiply(HAND_L);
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
    b.Hips.position.y = this.dp.hy + (this.hipY - this.dp.hy) * f;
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
