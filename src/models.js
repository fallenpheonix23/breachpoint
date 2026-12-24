// Team materials (shared with the rigged soldier in character.js) + turret model.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { TEAM_COLORS } from './config.js';
import { CHAR } from './charasset.js';

let cache = {};
// Enemy-visibility highlight: 'natural' | 'standard' | 'strong' | 'off'. The player is always on team 0 (blue),
// so team 1 (red) is always the enemy. Soldier materials ignore distance fog.
let HIGHLIGHT = 'natural';
export function setHighlight(level) { HIGHLIGHT = level || 'natural'; cache = {}; }
// [rim, flat] emissive strength for [ally, enemy]
const LEVELS = { natural: [[0.03, 0], [0.1, 0]], standard: [[0.6, 0], [1.6, 0]], strong: [[0.8, 0], [3.2, 0.22]], off: [[0, 0], [0, 0]] };
// Armour paint per team (linear): allies worn slate-grey, enemies coyote tan. Stripes carry the team colour.
const PAINT = [[0.075, 0.092, 0.112], [0.3, 0.2, 0.115]];
const FABRIC = [[0.75, 0.9, 1.15], [1.2, 1.0, 0.75]];

function soldierMaterial(team, visor) {
  const [rim, flat] = (LEVELS[HIGHLIGHT] || LEVELS.natural)[team], tc = new THREE.Color(TEAM_COLORS[team]);
  const m = new THREE.MeshStandardMaterial({ map: CHAR?.map || null, normalMap: CHAR?.normalMap || null, roughness: visor ? 0.12 : 1, metalness: visor ? 0.6 : 0, fog: false });
  m.userData.env = visor ? 1.6 : 0.8;
  if (!m.map) return m; // headless tools
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { rimColor: { value: tc.clone().multiplyScalar(rim) }, flatColor: { value: tc.clone().multiplyScalar(flat) },
      teamCol: { value: tc.clone().multiplyScalar(0.55) }, paint: { value: new THREE.Vector3(...PAINT[team]) }, fabric: { value: new THREE.Vector3(...FABRIC[team]) } });
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 rimColor, flatColor, teamCol, paint, fabric;
        float cHash(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }
        float cNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3. - 2.*f); return mix(mix(cHash(i), cHash(i + vec2(1,0)), f.x), mix(cHash(i + vec2(0,1)), cHash(i + 1.), f.x), f.y); }`)
      .replace('#include <map_fragment>', `
        vec3 src = texture2D(map, vMapUv).rgb;                          // the painted texture is also the material mask
        float hi = max(src.r, max(src.g, src.b)), lum = dot(src, vec3(.3, .59, .11));
        float stripe = smoothstep(.06, .2, src.r - 4.*max(src.g, src.b));
        float armour = smoothstep(.16, .34, src.r) * smoothstep(1.15, 1.5, src.r/max(src.b, .01)) * (1. - stripe);
        float chip = smoothstep(.02, .05, src.r) * (1. - smoothstep(.16, .3, src.r)) * smoothstep(1.4, 1.9, src.r/max(src.b, .005)) * (1. - stripe);
        float steel = smoothstep(.0, .05, src.b - src.r) * (1. - armour);
        float soft = (1. - armour)*(1. - chip)*(1. - stripe)*(1. - steel);
        float grime = cNoise(vMapUv*9.)*.55 + cNoise(vMapUv*31.)*.3 + cNoise(vMapUv*110.)*.15;
        vec2 wv = vMapUv*620.; float weave = .5 + .5*sin(wv.x)*sin(wv.y);
        vec3 c = src * mix(vec3(1.), fabric*(1.25 + weave*.5), soft);
        c = mix(c, paint*(lum/.5)*1.05, armour);
        c = mix(c, vec3(.11, .1, .09), chip*.75);
        c = mix(c, teamCol*(.6 + src.r), stripe);
        c *= mix(1.1, .62, smoothstep(.45, .8, grime));                 // dust and handling wear
        c = mix(c, vec3(.2, .165, .12), smoothstep(.62, .85, grime)*.35*(armour + stripe));
        diffuseColor.rgb *= ${visor ? 'vec3(.02, .025, .03)' : 'c'};`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        ${visor ? '' : `roughnessFactor = mix(.92, .5, clamp(armour + stripe, 0., 1.)); roughnessFactor = mix(roughnessFactor, .36, clamp(chip + steel, 0., 1.));
        roughnessFactor = clamp(roughnessFactor + (grime - .5)*.35, .25, 1.);`}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        ${visor ? '' : 'metalnessFactor = clamp(chip*.8 + steel*.85, 0., .9);'}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { float rim = 1. - abs(dot(normalize(vNormal), normalize(vViewPosition))); totalEmissiveRadiance += rimColor*pow(rim, 3.) + flatColor; }`);
  };
  m.customProgramCacheKey = () => `soldier-${visor}`;
  return m;
}
export function mats(team) {
  return (cache[team] ||= { body: soldierMaterial(team, false), visor: soldierMaterial(team, true) });
}
const G = {};
const rbox = (w, h, d, r) => { const k = `${w}|${h}|${d}|${r}`; return G[k] || (G[k] = new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1))); };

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
