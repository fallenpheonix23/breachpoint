// Easter egg: a 1-in-100,000 chance per match that an ogre spawns in a random part of the map and
// sprints around it, instantly killing anyone it touches (respects spawn protection). Force it with
// ?shrek in the URL. The model (assets/shrek.glb) is only downloaded when the roll hits.
//
// Model: "Shrek" by HarrisonHag1 (https://sketchfab.com/3d-models/shrek-ee9fbba7e7a841dbb817cc6cec678355),
// licensed CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/).
import * as THREE from 'three';
import { RETRO, retroScene } from './retro.js';

export const SHREK_CHANCE = 1 / 100000;
const SPEED = 15;          // m/s — sprinting soldiers do ~9
const ROAM = 28;           // stays within this radius of its random home spot
const HEIGHT = 2.4;        // metres, feet to head
const TOUCH = 1.15;        // kill radius (horizontal)

export class Shrek {
  static roll(game) {
    const forced = typeof location !== 'undefined' && new URLSearchParams(location.search).has('shrek');
    if (!forced && Math.random() >= SHREK_CHANCE) return null;
    const nav = game.map?.nav;
    if (!nav || !nav.reach) return null;
    return new Shrek(game);
  }
  constructor(g) {
    this.g = g;
    this.isShrek = true; this.name = 'SHREK'; this.color = '#8fd14f'; this.team = -1; this.alive = true;
    this.pos = new THREE.Vector3(); this.heading = 0; this.t = 0; this.path = null; this.pi = 0; this.idle = 0;
    this.limbs = [];
    // random home: any reachable nav node
    const nav = g.map.nav, nodes = [];
    for (let n = 0; n < nav.reach.length; n++) if (nav.reach[n]) nodes.push(n);
    this.nodes = nodes;
    const n = nodes[(Math.random() * nodes.length) | 0];
    const [x, z] = nav.nodeXZ(n);
    this.home = new THREE.Vector3(x, nav.nh[n], z);
    const at = typeof location !== 'undefined' && new URLSearchParams(location.search).get('shrek'); // ?shrek=x,z pins the home spot (testing)
    if (at && at.includes(',')) { const [hx, hz] = at.split(',').map(Number); const hn = nav.reachableNear(nav.nodeAt(hx, 0, hz)); if (hn >= 0) { const [ax, az] = nav.nodeXZ(hn); this.home.set(ax, nav.nh[hn], az); } }
    this.pos.copy(this.home);
    this.root = new THREE.Group(); this.root.visible = false; g.scene.add(this.root);
    this.load();
  }
  async load() {
    try {
      const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
      const gltf = await new GLTFLoader().loadAsync(new URL('../assets/shrek.glb', import.meta.url).href);
      if (this.disposed) return;
      const m = gltf.scene;
      m.traverse((o) => {
        if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; if (o.material) o.material.fog = false; }
        if (o.isBone) { const k = /(?:^|[^A-Za-z0-9_])(R|L)_(\d+)$/.exec(o.name); if (k && LIMB[k[2]]) this.limbs.push({ b: o, side: k[1] === 'R' ? 1 : -1, ...LIMB[k[2]] }); }
      });
      retroScene(m, RETRO.on);
      m.updateMatrixWorld(true);
      // limb rest frames in model space, so swings can be applied about model axes whatever the bone axes are
      const mq = m.getWorldQuaternion(new THREE.Quaternion()).invert(), wq = new THREE.Quaternion();
      for (const l of this.limbs) {
        const Bi = mq.clone().multiply(l.b.getWorldQuaternion(wq)).invert();
        l.rest = l.b.quaternion.clone();
        l.ax = _x.clone().applyQuaternion(Bi); l.az = _z.clone().applyQuaternion(Bi); l.drop = 0;
        if (l.kind === 'arm' && l.b.children[0]) { // drop the arms out of the T-pose
          const dx = l.b.children[0].getWorldPosition(new THREE.Vector3()).sub(l.b.getWorldPosition(new THREE.Vector3())).applyQuaternion(mq).x;
          l.drop = -Math.sign(dx) * 0.7;
        }
      }
      const box = new THREE.Box3().setFromObject(m);
      const s = HEIGHT / Math.max(0.01, box.max.y - box.min.y);
      m.scale.setScalar(s);
      m.position.set(-(box.min.x + box.max.x) / 2 * s, -box.min.y * s, -(box.min.z + box.max.z) / 2 * s);
      this.root.add(m);
      this.root.position.copy(this.pos);
      this.animLimbs(0, 0);
      this.root.visible = true;
      this.ready = true;
      console.log(`[shrek] loose near ${this.home.x.toFixed(1)},${this.home.z.toFixed(1)} limbs=${this.limbs.length}`);
      this.g.hud?.toast?.('Something big is loose on the map… don’t let it touch you');
    } catch (e) { console.warn('[shrek] failed to load', e); this.dispose(); }
  }
  center(out = new THREE.Vector3()) { return out.set(this.pos.x, this.pos.y + 1.4, this.pos.z); }
  headPos(out = new THREE.Vector3()) { return out.set(this.pos.x, this.pos.y + 2.1, this.pos.z); }
  eyePos(out = new THREE.Vector3()) { return this.headPos(out); }
  newPath() {
    const nav = this.g.map.nav;
    for (let tries = 0; tries < 12; tries++) {
      const n = this.nodes[(Math.random() * this.nodes.length) | 0];
      const [x, z] = nav.nodeXZ(n);
      const d = Math.hypot(x - this.home.x, z - this.home.z), far = Math.hypot(x - this.pos.x, z - this.pos.z);
      if (d > ROAM || far < 6) continue;
      const p = nav.findPath(this.pos.x, this.pos.z, x, z, this.pos.y, nav.nh[n]);
      if (p && p.length > 1) { this.path = p; this.pi = 1; return; }
    }
    this.idle = 0.5; // nothing found this time; try again shortly
  }
  update(dt) {
    if (!this.ready || this.disposed) return;
    this.t += dt;
    if (this.idle > 0) this.idle -= dt;
    else if (!this.path) this.newPath();
    // run along the path
    let moving = false;
    if (this.path) {
      let step = SPEED * dt;
      while (step > 0 && this.path) {
        const w = this.path[this.pi];
        const dx = w.x - this.pos.x, dz = w.z - this.pos.z, d = Math.hypot(dx, dz);
        if (d <= step) {
          this.pos.set(w.x, w.y, w.z); step -= d;
          if (++this.pi >= this.path.length) { this.path = null; this.idle = Math.random() * 0.6; }
        } else {
          const k = step / d;
          this.pos.x += dx * k; this.pos.z += dz * k; this.pos.y += (w.y - this.pos.y) * Math.min(1, k * 1.5);
          this.heading = Math.atan2(dx, dz); step = 0;
        }
        moving = true;
      }
    }
    // body: turn toward travel, bob + waddle, swing arms and legs
    let dh = this.heading - this.root.rotation.y;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    this.root.rotation.y += dh * Math.min(1, dt * 12);
    const ph = this.t * 16, amp = moving ? 1 : 0.15;
    this.root.position.set(this.pos.x, this.pos.y + Math.abs(Math.sin(ph)) * 0.12 * amp, this.pos.z);
    this.root.rotation.z = Math.sin(ph) * 0.08 * amp;
    this.root.rotation.x = 0.12 * amp;
    this.animLimbs(ph, amp);
    // touch = death
    const g = this.g;
    for (const s of g.soldiers) {
      if (!s.alive) continue;
      if (Math.hypot(s.pos.x - this.pos.x, s.pos.z - this.pos.z) < TOUCH && Math.abs(s.pos.y - this.pos.y) < 2.2) {
        if (s.takeDamage(99999, this, { weapon: 'OGRE', kind: 'melee' })) g.shake?.(0.3);
      }
    }
    for (const d of g.decoys) if (d.alive && Math.hypot(d.pos.x - this.pos.x, d.pos.z - this.pos.z) < TOUCH) d.takeDamage(999, this);
  }
  animLimbs(ph, amp) {
    for (const l of this.limbs) {
      const sw = Math.sin(ph + (l.side > 0 ? 0 : Math.PI) + (l.kind === 'arm' || l.kind === 'fore' ? Math.PI : 0)) * amp;
      const ang = l.kind === 'leg' ? sw * 0.8 : l.kind === 'knee' ? -Math.max(0, -sw) * 1.3 : l.kind === 'arm' ? sw * 0.9 : -0.5 * amp - Math.max(0, sw) * 0.6;
      l.b.quaternion.copy(l.rest).multiply(_q.setFromAxisAngle(l.ax, ang)).multiply(_q2.setFromAxisAngle(l.az, l.drop));
    }
  }
  dispose() {
    this.disposed = true; this.ready = false;
    this.g.scene.remove(this.root);
  }
}
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _x = new THREE.Vector3(1, 0, 0), _z = new THREE.Vector3(0, 0, 1);
// bone-name suffix -> role (from the model's skeleton: thigh, knee, upper arm, forearm)
const LIMB = { 6: { kind: 'leg' }, 10: { kind: 'leg' }, 5: { kind: 'knee' }, 9: { kind: 'knee' }, 72: { kind: 'arm' }, 94: { kind: 'arm' }, 71: { kind: 'fore' }, 93: { kind: 'fore' } };
