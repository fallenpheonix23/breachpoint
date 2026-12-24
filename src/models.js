// Team materials (shared with the rigged soldier in character.js) + turret model.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { TEAM_COLORS } from './config.js';
import { buildGun } from './guns.js';

let cache = {};
// Enemy-visibility highlight: 'standard' | 'strong' | 'off'. The player is always on team 0 (blue),
// so team 1 (red) is always the enemy. Soldier materials ignore distance fog.
let HIGHLIGHT = 'standard';
export function setHighlight(level) { HIGHLIGHT = level || 'standard'; cache = {}; }
function addRim(mat, color, strength, base) {
  if (strength <= 0 && base <= 0) return mat;
  const rim = new THREE.Color(color).multiplyScalar(strength), flat = new THREE.Color(color).multiplyScalar(base);
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.rimColor = { value: rim }; sh.uniforms.flatColor = { value: flat };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 rimColor; uniform vec3 flatColor;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n{ float rim = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))); totalEmissiveRadiance += rimColor * pow(rim, 2.0) + flatColor; }');
  };
  mat.customProgramCacheKey = () => `rim-${strength}-${base}-${color}`;
  return mat;
}
export function mats(team) {
  if (cache[team]) return cache[team];
  const tc = new THREE.Color(TEAM_COLORS[team]);
  const enemy = team === 1;
  const lv = { standard: enemy ? [1.6, 0] : [0.6, 0], strong: enemy ? [3.2, 0.22] : [0.8, 0], off: [0, 0] }[HIGHLIGHT] || [1.6, 0];
  const R = (m) => { m.fog = false; return addRim(m, TEAM_COLORS[team], lv[0], lv[1]); };
  const m = {
    armor: R(new THREE.MeshStandardMaterial({ color: team ? 0x8c2a2a : 0x1f3f6a, roughness: 0.45, metalness: 0.3 })),
    plate: R(new THREE.MeshStandardMaterial({ color: team ? 0xff5a3a : 0x3f8ae0, roughness: 0.35, metalness: 0.35 })),
    cloth: R(new THREE.MeshStandardMaterial({ color: team ? 0x6a3a32 : 0x34485a, roughness: 0.9 })),
    under: R(new THREE.MeshStandardMaterial({ color: team ? 0x3a2020 : 0x1b2430, roughness: 0.8 })),
    gear: R(new THREE.MeshStandardMaterial({ color: team ? 0x8a5a40 : 0x5a6a58, roughness: 0.85 })),
    glow: new THREE.MeshBasicMaterial({ color: tc.clone().multiplyScalar(4.5), fog: false }),
    visor: R(new THREE.MeshStandardMaterial({ color: 0x0a0f16, roughness: 0.05, metalness: 0.9, emissive: tc.clone().multiplyScalar(0.8) })),
  };
  cache[team] = m;
  return m;
}
const G = {};
const rbox = (w, h, d, r) => { const k = `${w}|${h}|${d}|${r}`; return G[k] || (G[k] = new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1))); };
const caps = (r, l) => { const k = `c${r}|${l}`; return G[k] || (G[k] = new THREE.CapsuleGeometry(r, l, 4, 10)); };

export function buildTurretModel(team) {
  const root = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x4a5058, roughness: 0.4, metalness: 0.7 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c1e22, roughness: 0.6, metalness: 0.5 });
  const paint = new THREE.MeshStandardMaterial({ color: team ? 0xb8392e : 0x2f74c8, roughness: 0.4, metalness: 0.4 });
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(TEAM_COLORS[team]).multiplyScalar(4) });
  const add = (geo, mat, x, y, z, p = root) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; p.add(m); return m; };
  add(new THREE.CylinderGeometry(0.7, 0.85, 0.5, 16), metal, 0, 0.25, 0);
  add(new THREE.CylinderGeometry(0.25, 0.3, 0.8, 12), dark, 0, 0.9, 0);
  add(new THREE.TorusGeometry(0.72, 0.04, 6, 32), glow, 0, 0.5, 0).rotation.x = Math.PI / 2;
  const head = new THREE.Group(); head.position.y = 1.4; root.add(head);
  add(rbox(0.7, 0.45, 0.8, 0.12), paint, 0, 0, 0, head);
  add(rbox(0.72, 0.12, 0.6, 0.04), metal, 0, 0.2, 0.05, head);
  add(rbox(0.5, 0.08, 0.05, 0.02), glow, 0, 0.05, -0.42, head);
  const barrels = new THREE.Group(); barrels.position.set(0, -0.05, -0.4); head.add(barrels);
  for (const x of [-0.12, 0.12]) add(new THREE.CylinderGeometry(0.05, 0.05, 0.8, 10), dark, x, 0, -0.35, barrels).rotation.x = Math.PI / 2;
  return { root, head, glow };
}
