// Rig smoke test: builds a rigged soldier in Node, cycles every stance, checks for NaNs, planted feet
// and hand-on-gun error, and times the per-frame animation update. Usage: node tools/rigtest.js
import * as THREE from 'three';
await (await import('../src/charasset.js')).loadCharacter();
const { SoldierModel } = await import('../src/character.js');
const scene = new THREE.Scene();
const s = { team: 1, weaponId: 'ar', pos: new THREE.Vector3(), vel: new THREE.Vector3(), yaw: 0.7, pitch: 0.2,
  stance: 'stand', onGround: true, alive: true, punchAnim: 0 };
const m = new SoldierModel({ scene }, s);
const bad = () => m.skeleton.bones.some(b => b.matrixWorld.elements.some(Number.isNaN));
const head = new THREE.Vector3(), hand = new THREE.Vector3(), foot = new THREE.Vector3(), grip = new THREE.Vector3();
const cases = [['stand',0,0],['stand',4,0],['stand',8,0],['crouch',0,0],['crouch',2,0],['prone',0,0],['prone',1,0],['stand',0,1]];
for (const [st, v, side] of cases) {
  s.stance = st; s.vel.set(side ? v : 0, 0, side ? 0 : -v); s.sprinting = v > 7;
  for (let i = 0; i < 90; i++) m.update(1/60);
  m.root.updateMatrixWorld(true);
  m.b.Head.getWorldPosition(head); m.b.RightFoot.getWorldPosition(foot);
  m.b.LeftHand.getWorldPosition(hand); m.gun.localToWorld(grip.copy(m.gripL));
  console.log(st.padEnd(6), 'v'+v, 'head y', head.y.toFixed(2), 'footR y', foot.y.toFixed(2), 'Lhand err', hand.distanceTo(grip).toFixed(3), bad() ? 'NaN!' : 'ok');
}
s.alive = false; for (let i = 0; i < 60; i++) m.update(1/60); console.log('dead ok', !bad());
s.alive = true; s.stance='stand'; s.vel.set(3,0,-3);
const t0 = performance.now(); for (let i = 0; i < 6000; i++) m.update(1/60);
console.log('update ms/soldier', ((performance.now()-t0)/6000).toFixed(4));
const tri = Object.values(m.pose.children).filter(c=>c.isSkinnedMesh).reduce((a,c)=>a+c.geometry.index.count/3,0);
console.log('body tris', tri, 'meshes', m.pose.children.filter(c=>c.isSkinnedMesh).length);
