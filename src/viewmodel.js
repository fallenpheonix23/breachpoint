// First-person weapon + the soldier's own armoured arms (IK onto the gun), rendered in its own scene on top of the world.
import * as THREE from 'three';
import { mats } from './models.js';
import { CHAR } from './charasset.js';
import { ik2, setWorldQuat, GRIPS, GUN_SCALE, HAND_L, HAND_R, HAND_FIST } from './character.js';
import { buildGun } from './guns.js';

function flashTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,235,1)'); g.addColorStop(0.25, 'rgba(255,200,90,0.9)'); g.addColorStop(1, 'rgba(255,120,20,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  x.globalCompositeOperation = 'lighter'; x.fillStyle = 'rgba(255,220,150,0.6)';
  for (let i = 0; i < 6; i++) { x.save(); x.translate(32, 32); x.rotate((i * Math.PI) / 3); x.fillRect(-2, -30, 4, 30); x.restore(); }
  return new THREE.CanvasTexture(c);
}

// Arms cut out of the soldier mesh: every triangle that belongs to an arm bone, re-skinned to six bones.
const ARM_BONES = ['RightArm', 'RightForeArm', 'RightHand', 'LeftArm', 'LeftForeArm', 'LeftHand'];
let ARMS = null;
function armGeometry(names) {
  const src = CHAR.parts.body, si = src.attributes.skinIndex, sw = src.attributes.skinWeight, idx = src.index.array;
  const map = names.map((n) => ARM_BONES.indexOf(n));
  const n = si.count, main = new Int8Array(n), SI = new Uint8Array(n * 4), SW = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    let best = -1, bw = 0, sum = 0;
    for (let c = 0; c < 4; c++) { const w = sw.getComponent(i, c), b = map[si.getComponent(i, c)]; if (w > bw) { bw = w; best = b; } if (b >= 0) { SI[i * 4 + c] = b; SW[i * 4 + c] = w; sum += w; } }
    main[i] = best; if (sum) for (let c = 0; c < 4; c++) SW[i * 4 + c] /= sum;
  }
  const keep = []; for (let t = 0; t < idx.length; t += 3) if (main[idx[t]] >= 0 && main[idx[t + 1]] >= 0 && main[idx[t + 2]] >= 0) keep.push(idx[t], idx[t + 1], idx[t + 2]);
  const g = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, src.attributes[k]);
  g.setAttribute('skinIndex', new THREE.BufferAttribute(SI, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(SW, 4)); g.setIndex(keep);
  return g;
}
const _g = new THREE.Vector3(), _sh = new THREE.Vector3(), _po = new THREE.Vector3(), _hq = new THREE.Quaternion(), _q = new THREE.Quaternion();
const VM_GUN = 0.6, VM_ARM = VM_GUN / GUN_SCALE;

export class Viewmodel {
  constructor(weaponId, team) {
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(56, innerWidth / innerHeight, 0.01, 10);
    this.hemi = new THREE.HemisphereLight(0xdfe8ff, 0x3a3228, 1.3); this.scene.add(this.hemi);
    this.key = new THREE.DirectionalLight(0xfff2dd, 2.4); this.key.position.set(1, 2, 0.5); this.scene.add(this.key);
    const rim = new THREE.DirectionalLight(0xaebfd6, 0.35); rim.position.set(-1, 0.5, -1); this.scene.add(rim);
    this.root = new THREE.Group(); this.scene.add(this.root);
    this.gun = new THREE.Group(); this.root.add(this.gun);
    const built = buildGun(weaponId);
    this.model = built; this.gun.add(built.group);
    this.sightY = built.sightY; this.muzzle = built.muzzle;
    // arms
    const names = CHAR.names, R = CHAR.rest;
    ARMS ||= armGeometry(names);
    this.arms = new THREE.Group(); this.arms.scale.setScalar(VM_ARM); this.root.add(this.arms);
    this.b = {};
    const bones = ARM_BONES.map((n) => { const b = new THREE.Bone(); b.name = n; this.b[n] = b; return b; });
    for (const S of ['Right', 'Left']) {
      this.b[`${S}ForeArm`].position.copy(R[`${S}ForeArm`]).sub(R[`${S}Arm`]); this.b[`${S}Hand`].position.copy(R[`${S}Hand`]).sub(R[`${S}ForeArm`]);
      this.b[`${S}Arm`].add(this.b[`${S}ForeArm`]); this.b[`${S}ForeArm`].add(this.b[`${S}Hand`]); this.arms.add(this.b[`${S}Arm`]);
    }
    this.reach = (R.RightArm.y - R.RightHand.y) * VM_ARM * 0.985;
    const skin = new THREE.SkinnedMesh(ARMS, mats(team).body);
    skin.bind(new THREE.Skeleton(bones, ARM_BONES.map((n) => CHAR.inverses[names.indexOf(n)])), new THREE.Matrix4());
    skin.material = skin.material.clone(); skin.material.onBeforeCompile = mats(team).body.onBeforeCompile; skin.material.customProgramCacheKey = mats(team).body.customProgramCacheKey; // own env level
    skin.frustumCulled = false; this.arms.add(skin);
    const G = GRIPS[weaponId] || GRIPS.ar;
    this.gripR = new THREE.Vector3(...G.r); this.gripL = new THREE.Vector3(...G.l);
    built.group.traverse((o) => { if (o.isMesh) o.castShadow = false; });
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.flash.scale.setScalar(0.24); this.flash.position.copy(this.muzzle); this.flash.visible = false;
    this.gun.add(this.flash);
    this.flashLight = new THREE.PointLight(0xffb060, 0, 2, 2); this.flashLight.position.copy(this.muzzle); this.gun.add(this.flashLight);
    this.gun.scale.setScalar(VM_GUN);
    this.hip = new THREE.Vector3(0.15, -0.16, -0.46);
    this.adsPos = new THREE.Vector3(0, -this.sightY * VM_GUN, -0.37);
    this.t = 0; this.kick = 0; this.kickRot = 0; this.swayX = 0; this.swayY = 0; this.bob = 0; this.punchT = 0; this.flashT = 0;
    this.pump = 0; this.reloadK = 0; this.sprintK = 0; this.landK = 0;
  }
  setLighting(theme) {
    this.scene.traverse((o) => { if (o.material?.isMeshStandardMaterial) o.material.envMapIntensity = 0.62; });
    this.hemi.color.set(theme.hemi.sky); this.hemi.groundColor.set(theme.hemi.ground);
    this.hemi.intensity = 0.25 + theme.hemi.intensity * 0.2;
    this.key.color.set(theme.sun.color); this.key.intensity = 0.4 + theme.sun.intensity * 0.45;
  }
  resize() { this.cam.aspect = innerWidth / innerHeight; this.cam.updateProjectionMatrix(); }
  onFire(s) {
    const heavy = s.weapon.id === 'shotgun' || s.weapon.id === 'sniper';
    this.kick = Math.min(0.09, this.kick + (heavy ? 0.08 : 0.025));
    this.kickRot = Math.min(0.3, this.kickRot + (s.weapon.id === 'sniper' ? 0.22 : s.weapon.id === 'shotgun' ? 0.18 : 0.04));
    this.flashT = 0.05; this.flash.material.rotation = Math.random() * Math.PI;
    if (heavy) this.pump = 1;
  }
  onPunch() { this.punchT = 0.3; }
  onLand(v) { this.landK = Math.min(0.08, v * 0.006); }
  update(dt, s, look) {
    this.t += dt;
    const ads = s.adsT;
    const sp = Math.hypot(s.vel.x, s.vel.z);
    if (s.onGround) this.bob += dt * sp * 1.25;
    const bobAmt = Math.min(1, sp / 6) * (1 - ads * 0.9) * (s.onGround ? 1 : 0.2);
    this.swayX += (-look.dx * 0.0009 - this.swayX) * Math.min(1, dt * 10);
    this.swayY += (look.dy * 0.0009 - this.swayY) * Math.min(1, dt * 10);
    this.kick *= Math.exp(-dt * 14); this.kickRot *= Math.exp(-dt * 12);
    this.landK *= Math.exp(-dt * 8);
    this.reloadK += ((s.reloading ? 1 : 0) - this.reloadK) * Math.min(1, dt * 8);
    this.sprintK += ((s.sprinting ? 1 : 0) - this.sprintK) * Math.min(1, dt * 8);
    this.punchT -= dt;
    this.pump = Math.max(0, this.pump - dt * 1.4);
    const pos = this.hip.clone().lerp(this.adsPos, ads);
    pos.x += Math.sin(this.bob) * 0.014 * bobAmt + this.swayX * (1 - ads * 0.7);
    pos.y += Math.abs(Math.cos(this.bob)) * 0.014 * bobAmt + this.swayY * (1 - ads * 0.7) - this.landK;
    pos.y += Math.sin(this.t * 1.6) * 0.002 * (1 - ads);
    pos.z += this.kick;
    pos.y -= this.reloadK * 0.015; pos.x += this.sprintK * 0.04;
    const rx = this.kickRot + this.reloadK * 0.22 - this.sprintK * 0.25;
    const ry = this.sprintK * 0.7 + this.swayX * 2;
    let rz = this.reloadK * 0.4 + this.sprintK * 0.15;
    if (this.punchT > 0) {
      const k = 1 - this.punchT / 0.3;
      const jab = k < 0.35 ? k / 0.35 : 1 - (k - 0.35) / 0.65;
      pos.x += jab * 0.08; pos.y -= jab * 0.12; rz -= jab * 0.4;
      this.jab = jab;
    } else this.jab = 0;
    this.gun.position.copy(pos);
    this.gun.rotation.set(rx, ry, rz);
    const M = this.model;
    if (M.pump) M.pump.position.z = -0.34 + Math.sin(Math.min(1, this.pump * 1.6) * Math.PI) * 0.07 * (this.pump > 0.35 ? 1 : 0);
    if (M.bolt) M.bolt.position.z = 0.06 + (this.pump > 0.3 ? Math.sin(((this.pump - 0.3) / 0.7) * Math.PI) * 0.08 : 0);
    if (M.barrels) M.barrels.rotation.z += dt * s.spin * 40;
    this.flashT -= dt;
    this.flash.visible = this.flashT > 0;
    this.flashLight.intensity = this.flashT > 0 ? 3 : 0;
    this.root.visible = !(s.weapon.scope && ads > 0.85);
    if (this.root.visible) this.poseArms();
  }
  // both hands stay on the weapon; the off hand leaves it to reload or punch
  poseArms() {
    this.root.updateMatrixWorld(true);
    const reload = this.reloadK, tug = reload * (0.5 + 0.5 * Math.sin(this.t * 7));
    for (const S of ['Right', 'Left']) {
      const L = S === 'Left', b = this.b;
      this.gun.localToWorld(_g.copy(L ? this.gripL : this.gripR));
      if (L) {
        if (this.model.pump) _g.z += (this.model.pump.position.z + 0.34) * VM_GUN;
        if (reload > 0.01) { _po.copy(this.model.mag); _po.y -= 0.03 + tug * 0.1; _po.z += 0.07; _g.lerp(this.gun.localToWorld(_po), reload); }
        if (this.jab > 0) _g.lerp(_po.set(-0.05, -0.1, -0.62), this.jab);
      }
      // shoulders sit just out of frame and slide along if the weapon swings out of reach
      _sh.set(L ? -0.02 : 0.24, -0.33, L ? -0.36 : -0.2).sub(_g); if (_sh.length() > this.reach) _sh.setLength(this.reach); _sh.add(_g);
      b[`${S}Arm`].quaternion.identity(); b[`${S}ForeArm`].quaternion.identity();
      b[`${S}Arm`].position.copy(this.arms.worldToLocal(_sh)); b[`${S}Arm`].updateMatrixWorld(true);
      _po.set(L ? -0.35 : 0.45, -0.5, 0);
      ik2(b[`${S}Arm`], b[`${S}ForeArm`], b[`${S}Hand`], _g, _po);
      this.gun.getWorldQuaternion(_hq).multiply(L ? _q.copy(HAND_L).slerp(HAND_FIST, this.jab) : HAND_R);
      setWorldQuat(b[`${S}Hand`], _hq);
    }
  }
}
