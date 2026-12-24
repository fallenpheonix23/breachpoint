// Weapon models. Local space: barrel points -Z, +Y up, origin near the trigger. Used by the first-person view, the
// rigged soldiers and the loadout turntable. Each gun is assembled from extruded side profiles, lathed barrels and
// small machined parts, then merged to one mesh per material (plus separate meshes for parts that move).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// `accent` is UI-only (loadout ring colour); the weapons themselves wear plain service finishes.
export const FINISH = {
  ar:      { steel: 0x25272a, poly: 0x6e5d45, accent: 0x19c3b4 },
  smg:     { steel: 0x222326, poly: 0x2a2b2e, accent: 0xff3d9a },
  hmg:     { steel: 0x2c2e2d, poly: 0x474c36, accent: 0xff7a1a },
  shotgun: { steel: 0x2b2d31, poly: 0x5a3218, accent: 0xd8a640, wood: true },
  sniper:  { steel: 0x1f2123, poly: 0x505443, accent: 0xd4a53c },
};

const NOISE = /* glsl */`
varying vec3 vObj; varying vec3 vObjN;
float gH(vec3 p){ p = fract(p*.3183099 + .1); p *= 17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float gN(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
  return mix(mix(mix(gH(i), gH(i+vec3(1,0,0)), f.x), mix(gH(i+vec3(0,1,0)), gH(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(gH(i+vec3(0,0,1)), gH(i+vec3(1,0,1)), f.x), mix(gH(i+vec3(0,1,1)), gH(i+vec3(1,1,1)), f.x), f.y), f.z); }
`;
// kind: steel (parkerised, worn to bright metal on the bevels) | poly (stippled polymer) | wood (oiled walnut) | barrel
function finish(kind, color) {
  const o = { steel: [0.46, 0.8], barrel: [0.34, 0.9], poly: [0.78, 0], wood: [0.48, 0] }[kind];
  const m = new THREE.MeshStandardMaterial({ color, roughness: o[0], metalness: o[1] });
  m.userData.env = 1;
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj; varying vec3 vObjN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position; vObjN = normal;');
    const body = {
      steel: `float worn = smoothstep(.25, .5, abs(vObjN.x)) * (1. - smoothstep(.85, .97, abs(vObjN.x))) * smoothstep(.35, .7, gN(vObj*55.) + gN(vObj*190.)*.35);
        float haze = gN(vObj*28.); diffuseColor.rgb *= .8 + haze*.4; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.2, .195, .185), worn*.45);`,
      barrel: 'float worn = 0.; float haze = gN(vObj*vec3(60., 60., 8.)); diffuseColor.rgb *= .85 + haze*.3;',
      poly: 'float worn = 0.; float haze = gN(vObj*420.)*.6 + gN(vObj*24.)*.4; diffuseColor.rgb *= .78 + haze*.44;',
      wood: `float worn = 0.; float rings = gN(vec3(vObj.x*60., vObj.y*46. + gN(vObj*9.)*3.5, vObj.z*5.)); float haze = gN(vec3(vObj.xy*420., vObj.z*24.));
        diffuseColor.rgb *= mix(.45, 1.5, rings) * (.8 + haze*.4);`,
    }[kind];
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + NOISE)
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + body)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + (haze - .5)*.3 - worn*.12, .12, 1.);');
  };
  m.customProgramCacheKey = () => 'gun-' + kind;
  return m;
}

// ── part builders (all return geometry in gun space) ──
// side profile: pts = [[z, y], ...] extruded across `w`, with bevelled edges and optional holes
function side(pts, w, o = {}) {
  const b = o.bevel ?? 0.003, path = (P, S) => { const s = new S(); P.forEach(([z, y], i) => (i ? s.lineTo(-z, y) : s.moveTo(-z, y))); s.closePath(); return s; };
  const sh = path(pts, THREE.Shape); for (const h of o.holes || []) sh.holes.push(path(h, THREE.Path));
  const g = new THREE.ExtrudeGeometry(sh, { depth: w - 2 * b, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 2, curveSegments: 4 });
  g.translate(0, 0, -(w - 2 * b) / 2); g.rotateY(Math.PI / 2);
  return g.translate(o.x || 0, 0, 0);
}
// cross-section [[x, y], ...] extruded from z0 back to z1 (z0 < z1)
function bar(pts, z0, z1, b = 0.002) {
  const s = new THREE.Shape(); pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: z1 - z0 - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 1 }).translate(0, 0, z0 + b);
}
// lathe along the bore: prof = [[radius, z], ...] from the breech (+z) to the muzzle (-z)
const lathe = (prof, x, y, seg = 20) => new THREE.LatheGeometry(prof.map(([r, z]) => new THREE.Vector2(r, -z)), seg).rotateX(-Math.PI / 2).translate(x, y, 0);
const block = (w, h, d, x, y, z, rx = 0) => new THREE.BoxGeometry(w, h, d).rotateX(rx).translate(x, y, z);
const pin = (r, w, x, y, z) => new THREE.CylinderGeometry(r, r, w, 10).rotateZ(Math.PI / 2).translate(x, y, z);
const oct = (w, h, c, y = 0) => [[-w + c, -h + y], [w - c, -h + y], [w, -h + c + y], [w, h - c + y], [w - c, h + y], [-w + c, h + y], [-w, h - c + y], [-w, -h + c + y]];
const rail = (z0, z1, y, x = 0) => { const out = [block(0.017, 0.007, z1 - z0, x, y - 0.003, (z0 + z1) / 2)]; for (let z = z0 + 0.004; z < z1; z += 0.0102) out.push(block(0.0215, 0.0052, 0.0054, x, y + 0.0026, z)); return out; };
const guard = (z0, z1, y) => side([[z0, y], [z1, y], [z1 - 0.004, y - 0.036], [z0 + 0.012, y - 0.04]], 0.013, { bevel: 0.0015, holes: [[[z0 + 0.005, y - 0.004], [z1 - 0.005, y - 0.004], [z1 - 0.009, y - 0.031], [z0 + 0.015, y - 0.035]]] });
const trigger = (z, y) => side([[z + 0.004, y], [z - 0.006, y], [z - 0.002, y - 0.012], [z - 0.008, y - 0.026], [z - 0.002, y - 0.026], [z + 0.005, y - 0.012]], 0.007, { bevel: 0.001 });
// pistol grip: raked back, palm swell, finger grooves
const grip = (z, y, w = 0.032, l = 0.1) => side([[z - 0.024, y], [z + 0.03, y], [z + 0.037, y - 0.02], [z + 0.044, y - l * 0.55], [z + 0.056, y - l], [z + 0.012, y - l - 0.006],
  [z + 0.007, y - l * 0.8], [z - 0.001, y - l * 0.62], [z + 0.002, y - l * 0.52], [z - 0.009, y - l * 0.36], [z - 0.006, y - l * 0.26], [z - 0.02, y - l * 0.1]], w, { bevel: 0.007 });
const flashHider = (z, y, r = 0.0135, len = 0.055) => {
  const out = [lathe([[r * 0.8, z + 0.006], [r, z], [r, z - len * 0.35], [r * 0.86, z - len * 0.38], [r * 0.86, z - len * 0.42]], 0, y), lathe([[r * 0.9, z - len + 0.004], [r, z - len], [r * 0.55, z - len], [r * 0.5, z - len + 0.02]], 0, y)];
  for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; out.push(block(0.0055, 0.0045, len * 0.64, Math.cos(a) * r * 0.82, y + Math.sin(a) * r * 0.82, z - len * 0.7)); }
  return out;
};
// open reflex sight: hood you can see through, lens glass and dot are added separately
const reflex = (y, z) => [side([[z + 0.03, y - 0.032], [z - 0.034, y - 0.032], [z - 0.034, y - 0.018], [z + 0.03, y - 0.02]], 0.03), block(0.0035, 0.04, 0.012, -0.0185, y, z - 0.026), block(0.0035, 0.04, 0.012, 0.0185, y, z - 0.026),
  block(0.0405, 0.0035, 0.014, 0, y + 0.0205, z - 0.026), block(0.036, 0.004, 0.012, 0, y - 0.019, z - 0.026), pin(0.006, 0.04, 0, y - 0.026, z + 0.006)];

function parts(id) {
  const P = { steel: [], barrel: [], poly: [], dark: [], wood: [], lens: [], dot: [], brass: [] }, mv = {}, out = {};
  const furn = FINISH[id].wood ? P.wood : P.poly;
  if (id === 'ar') {
    P.steel.push(side([[0.135, 0.046], [0.135, 0.004], [-0.165, 0.004], [-0.165, 0.046]], 0.044, { bevel: 0.006 }));                                       // upper
    P.steel.push(side([[0.135, 0.006], [0.135, -0.022], [0.112, -0.036], [0.03, -0.036], [0.022, -0.046], [-0.026, -0.046], [-0.03, -0.078], [-0.108, -0.066], [-0.108, 0.006]], 0.037, { bevel: 0.004 })); // lower + magwell
    P.dark.push(block(0.002, 0.021, 0.062, 0.0222, 0.027, -0.052)); P.steel.push(side([[-0.018, 0.038], [-0.018, 0.018], [0.0, 0.024], [0.0, 0.034]], 0.01, { x: 0.024, bevel: 0.002 }));      // ejection port + deflector
    P.steel.push(pin(0.0075, 0.012, 0.026, 0.026, 0.028), pin(0.0045, 0.043, 0, -0.012, 0.118), pin(0.0045, 0.043, 0, -0.012, -0.096), pin(0.003, 0.042, 0, -0.03, 0.06), pin(0.003, 0.042, 0, -0.026, 0.036)); // forward assist, pins
    P.steel.push(block(0.046, 0.007, 0.013, 0, 0.043, 0.142), block(0.012, 0.006, 0.03, 0, 0.044, 0.128), block(0.005, 0.006, 0.02, -0.0215, -0.012, 0.078, 0.5), block(0.005, 0.02, 0.012, -0.021, -0.014, -0.018)); // charging handle, selector, bolt catch
    P.steel.push(guard(-0.026, 0.062, -0.034), trigger(0.02, -0.038));
    P.poly.push(grip(0.075, -0.03));
    P.poly.push(bar(oct(0.0225, 0.0265, 0.011, 0.02), -0.47, -0.166)); P.steel.push(lathe([[0.0245, -0.158], [0.0245, -0.172]], 0, 0.02, 24));                  // free-float handguard
    for (let i = 0; i < 6; i++) for (const s of [-1, 1]) P.dark.push(block(0.0015, 0.0085, 0.032, s * 0.0227, 0.02, -0.2 - i * 0.046));                 // M-LOK slots
    for (let i = 0; i < 6; i++) P.dark.push(block(0.0085, 0.0015, 0.032, 0, -0.0067, -0.2 - i * 0.046));
    P.steel.push(...rail(-0.465, 0.13, 0.05));
    P.barrel.push(lathe([[0.0098, -0.46], [0.0098, -0.6], [0.0075, -0.603], [0.0075, -0.64]], 0, 0.02)); P.steel.push(...flashHider(-0.64, 0.02), lathe([[0.0145, -0.49], [0.0145, -0.51]], 0, 0.02));
    P.poly.push(side([[-0.036, -0.066], [-0.1, -0.058], [-0.108, -0.11], [-0.122, -0.158], [-0.142, -0.205], [-0.083, -0.222], [-0.062, -0.17], [-0.046, -0.12]], 0.026, { bevel: 0.004 })); // curved magazine
    P.barrel.push(lathe([[0.0145, 0.32], [0.0145, 0.13]], 0, 0.022, 18));                                                                              // buffer tube
    P.poly.push(side([[0.2, 0.04], [0.35, 0.042], [0.362, 0.034], [0.366, -0.088], [0.352, -0.092], [0.335, -0.075], [0.245, -0.012], [0.2, -0.004]], 0.036, { bevel: 0.006, holes: [[[0.335, -0.012], [0.345, -0.014], [0.345, -0.06], [0.285, -0.014]]] }));
    P.dark.push(side([[0.362, 0.036], [0.376, 0.03], [0.38, -0.084], [0.364, -0.09]], 0.034, { bevel: 0.004 }));                                         // butt pad
    P.poly.push(side([[-0.29, 0.004], [-0.33, 0.004], [-0.335, -0.02], [-0.327, -0.075], [-0.297, -0.075], [-0.288, -0.02]], 0.026, { bevel: 0.006 }));   // stubby foregrip
    P.steel.push(...reflex(0.092, -0.03)); P.lens.push(block(0.034, 0.036, 0.0015, 0, 0.092, -0.0565)); P.dot.push(block(0.0022, 0.0022, 0.001, 0, 0.092, -0.055));
    out.sightY = 0.092; out.muzzle = [0, 0.02, -0.71]; out.mag = [-0.02, -0.17, -0.07];
  } else if (id === 'smg') {
    P.steel.push(bar(oct(0.021, 0.026, 0.009, 0.018), -0.2, 0.13, 0.003));
    P.poly.push(side([[0.125, 0.004], [0.13, -0.02], [0.1, -0.034], [0.025, -0.034], [0.018, -0.05], [-0.03, -0.075], [-0.09, -0.07], [-0.095, -0.03], [-0.195, -0.022], [-0.2, 0.004]], 0.038, { bevel: 0.005 }));
    P.poly.push(side([[-0.13, -0.014], [-0.29, -0.012], [-0.3, 0.0], [-0.3, 0.03], [-0.13, 0.034]], 0.046, { bevel: 0.009 }));
    for (let i = 0; i < 5; i++) for (const s of [-1, 1]) P.dark.push(block(0.0015, 0.01, 0.018, s * 0.0232, 0.012, -0.165 - i * 0.027, 0.25));
    P.dark.push(block(0.002, 0.018, 0.05, 0.0215, 0.024, -0.045)); P.steel.push(...rail(-0.19, 0.12, 0.047));
    P.barrel.push(lathe([[0.009, -0.29], [0.009, -0.33]], 0, 0.014), lathe([[0.016, -0.325], [0.0185, -0.33], [0.0185, -0.43], [0.016, -0.434], [0.0055, -0.434], [0.005, -0.42]], 0, 0.014, 24)); // short suppressor
    P.steel.push(lathe([[0.0065, -0.17], [0.0065, -0.2]], -0.024, 0.036, 10), pin(0.004, 0.042, 0, -0.012, 0.11), pin(0.004, 0.042, 0, -0.022, 0.045));
    P.poly.push(grip(0.066, -0.028, 0.03, 0.094)); P.steel.push(guard(-0.028, 0.055, -0.032), trigger(0.014, -0.036));
    P.steel.push(side([[-0.04, -0.066], [-0.085, -0.064], [-0.092, -0.14], [-0.106, -0.232], [-0.066, -0.24], [-0.05, -0.15]], 0.021, { bevel: 0.0025 })); P.dark.push(block(0.026, 0.01, 0.05, 0, -0.238, -0.086, 0.15));
    for (const s of [-1, 1]) P.steel.push(lathe([[0.0045, 0.13], [0.0045, 0.27]].reverse(), s * 0.016, 0.026, 8));                                        // wire stock
    P.steel.push(side([[0.264, 0.036], [0.276, 0.036], [0.28, -0.07], [0.268, -0.07]], 0.03, { bevel: 0.004 })); P.dark.push(block(0.032, 0.1, 0.006, 0, -0.017, 0.282));
    P.steel.push(...reflex(0.09, -0.04)); P.lens.push(block(0.034, 0.036, 0.0015, 0, 0.09, -0.0665)); P.dot.push(block(0.0022, 0.0022, 0.001, 0, 0.09, -0.065));
    out.sightY = 0.09; out.muzzle = [0, 0.014, -0.45]; out.mag = [-0.02, -0.18, -0.05];
  } else if (id === 'hmg') {
    P.steel.push(side([[0.2, 0.05], [0.2, -0.03], [0.17, -0.05], [-0.2, -0.05], [-0.23, -0.03], [-0.23, 0.044], [-0.19, 0.058], [0.05, 0.058], [0.08, 0.05]], 0.074, { bevel: 0.006 }));
    P.steel.push(side([[0.05, 0.057], [0.03, 0.07], [-0.17, 0.07], [-0.19, 0.057]], 0.064, { bevel: 0.004 }), pin(0.006, 0.078, 0, 0.056, -0.188));       // feed cover + hinge
    for (let i = 0; i < 5; i++) P.dark.push(block(0.05, 0.002, 0.012, 0, 0.0705, -0.13 + i * 0.03));
    P.dark.push(block(0.002, 0.024, 0.08, 0.0375, 0.012, -0.07)); P.steel.push(lathe([[0.008, 0.04], [0.008, 0.0]], 0.048, -0.004, 10));
    for (const [z, y] of [[0.17, -0.02], [-0.2, -0.02], [0.17, 0.03], [-0.02, -0.036]]) P.steel.push(pin(0.005, 0.077, 0, y, z));
    P.poly.push(side([[-0.02, -0.06], [-0.13, -0.06], [-0.135, -0.16], [-0.015, -0.16]], 0.085, { x: -0.055, bevel: 0.006 }));                              // ammo box
    for (const y of [-0.085, -0.135]) P.poly.push(block(0.09, 0.006, 0.122, -0.055, y, -0.076)); P.steel.push(block(0.004, 0.03, 0.02, -0.1, -0.075, -0.076));
    for (let i = 0; i < 7; i++) { const a = i / 6, x = -0.055 - Math.sin(a * 2.4) * 0.018, y = -0.055 + a * 0.085; P.brass.push(new THREE.CylinderGeometry(0.0052, 0.0052, 0.05, 8).rotateX(Math.PI / 2).translate(x, y, -0.07)); } // belt
    P.poly.push(grip(0.12, -0.046, 0.034, 0.1)); P.steel.push(guard(0.02, 0.108, -0.048), trigger(0.07, -0.052));
    P.poly.push(side([[0.2, 0.044], [0.4, 0.036], [0.41, -0.09], [0.33, -0.08], [0.2, -0.024]], 0.046, { bevel: 0.009 })); P.dark.push(side([[0.407, 0.036], [0.42, 0.03], [0.425, -0.085], [0.412, -0.09]], 0.042, { bevel: 0.004 }));
    P.steel.push(block(0.008, 0.012, 0.13, 0, 0.128, -0.12), block(0.008, 0.055, 0.01, 0, 0.1, -0.18, 0.2), block(0.008, 0.055, 0.01, 0, 0.1, -0.06, -0.2)); // carry handle
    P.steel.push(block(0.004, 0.03, 0.006, -0.012, 0.085, 0.02), block(0.004, 0.03, 0.006, 0.012, 0.085, 0.02), block(0.028, 0.004, 0.006, 0, 0.102, 0.02));
    P.poly.push(side([[-0.18, -0.036], [-0.225, -0.036], [-0.235, -0.07], [-0.222, -0.15], [-0.187, -0.15], [-0.178, -0.07]], 0.032, { bevel: 0.008 }));
    const B = []; // spinning barrel cluster (own pivot at the bore)
    for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; B.push(lathe([[0.0105, 0.05], [0.0105, -0.5], [0.0125, -0.502], [0.0125, -0.515], [0.0055, -0.515], [0.005, -0.5]], Math.cos(a) * 0.028, Math.sin(a) * 0.028, 12)); }
    for (const z of [0.03, -0.2, -0.46]) B.push(lathe([[0.02, z + 0.012], [0.042, z + 0.012], [0.044, z + 0.009], [0.044, z - 0.009], [0.042, z - 0.012], [0.02, z - 0.012]], 0, 0, 28));
    mv.barrels = { mat: 'barrel', geos: B, at: [0, -0.005, -0.28] };
    out.sightY = 0.1; out.muzzle = [0, 0, -0.82]; out.mag = [-0.06, -0.17, -0.02];
  } else if (id === 'shotgun') {
    P.steel.push(side([[0.115, 0.036], [0.13, 0.01], [0.12, -0.036], [-0.12, -0.042], [-0.155, -0.038], [-0.16, 0.036], [-0.15, 0.042], [0.095, 0.042]], 0.042, { bevel: 0.006 }));
    P.dark.push(block(0.002, 0.022, 0.075, 0.0212, 0.012, -0.045), block(0.026, 0.002, 0.08, 0, -0.0415, -0.05)); P.steel.push(pin(0.0045, 0.044, 0, -0.02, 0.07), pin(0.0045, 0.044, 0, -0.02, 0.012));
    P.barrel.push(lathe([[0.0125, -0.15], [0.0118, -0.68], [0.0125, -0.682], [0.0125, -0.69], [0.0092, -0.69], [0.009, -0.66]], 0, 0.024, 24), lathe([[0.0125, -0.15], [0.0125, -0.6], [0.0145, -0.602], [0.0145, -0.625], [0.01, -0.632]], 0, -0.012, 20));
    P.steel.push(block(0.01, 0.034, 0.014, 0, 0.006, -0.585), side([[-0.16, 0.04], [-0.67, 0.04], [-0.67, 0.0435], [-0.16, 0.0435]], 0.008, { bevel: 0.0008 }));  // barrel band + vent rib
    for (let i = 0; i < 9; i++) P.dark.push(block(0.0085, 0.0045, 0.03, 0, 0.0385, -0.2 - i * 0.052));
    P.brass.push(new THREE.SphereGeometry(0.0032, 8, 6).translate(0, 0.0475, -0.662)); P.steel.push(guard(-0.012, 0.078, -0.036), trigger(0.034, -0.04));
    P.wood.push(side([[0.112, 0.03], [0.17, 0.016], [0.24, 0.012], [0.42, 0.0], [0.43, -0.125], [0.415, -0.128], [0.27, -0.085], [0.2, -0.075], [0.165, -0.09], [0.128, -0.085], [0.118, -0.034]], 0.043, { bevel: 0.013 }));
    P.dark.push(side([[0.426, 0.0], [0.445, -0.004], [0.452, -0.12], [0.436, -0.127]], 0.04, { bevel: 0.006 }));
    for (let i = 0; i < 4; i++) for (const y of [0.018, -0.004]) P.brass.push(new THREE.CylinderGeometry(0.0095, 0.0095, 0.012, 12).translate(-0.031, y - 0.02, -0.095 + i * 0.024)); // side-saddle shells
    P.dark.push(block(0.004, 0.05, 0.1, -0.023, -0.002, -0.06));
    const F = [side([[-0.255, 0.004], [-0.265, 0.012], [-0.425, 0.012], [-0.435, 0.0], [-0.43, -0.034], [-0.262, -0.036]].map(([z, y]) => [z + 0.34, y]), 0.046, { bevel: 0.01 })];
    mv.pump = { mat: 'wood', geos: F, at: [0, 0, -0.34] };
    out.sightY = 0.053; out.muzzle = [0, 0.024, -0.71]; out.mag = [-0.03, -0.07, -0.02];
  } else {
    P.steel.push(lathe([[0.02, 0.13], [0.0215, 0.125], [0.0215, -0.17], [0.018, -0.18]], 0, 0.014, 24)); P.dark.push(block(0.002, 0.02, 0.085, 0.0208, 0.02, -0.03));
    P.barrel.push(lathe([[0.0165, -0.17], [0.0155, -0.26], [0.012, -0.42], [0.0112, -0.86]], 0, 0.014, 24));
    P.steel.push(lathe([[0.012, -0.84], [0.0195, -0.845], [0.0195, -0.865], [0.013, -0.868], [0.013, -0.878], [0.0195, -0.88], [0.0195, -0.898], [0.013, -0.9], [0.013, -0.91], [0.0195, -0.912], [0.0195, -0.93], [0.007, -0.93], [0.006, -0.9]], 0, 0.014, 20));
    P.poly.push(side([[0.13, 0.004], [0.135, -0.03], [0.105, -0.044], [0.03, -0.044], [0.02, -0.052], [-0.105, -0.052], [-0.12, -0.04], [-0.42, -0.026], [-0.44, -0.012], [-0.44, 0.01], [-0.16, 0.014], [-0.15, 0.006]], 0.048, { bevel: 0.008 })); // chassis fore-end
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) P.dark.push(block(0.0015, 0.01, 0.036, s * 0.0242, -0.008, -0.2 - i * 0.056));
    P.poly.push(grip(0.08, -0.036, 0.033, 0.102)); P.steel.push(guard(-0.014, 0.07, -0.042), trigger(0.028, -0.046));
    P.poly.push(side([[0.13, 0.016], [0.43, 0.014], [0.44, -0.105], [0.37, -0.1], [0.3, -0.045], [0.18, -0.03], [0.13, -0.03]], 0.04, { bevel: 0.009, holes: [[[0.31, -0.028], [0.4, -0.03], [0.4, -0.078], [0.375, -0.08]]] }));
    P.poly.push(side([[0.21, 0.012], [0.36, 0.012], [0.352, 0.05], [0.222, 0.05]], 0.036, { bevel: 0.01 })); for (const z of [0.25, 0.33]) P.steel.push(lathe([[0.004, z + 0.004], [0.004, z - 0.004]], 0, 0.02, 8));
    P.dark.push(side([[0.436, 0.016], [0.456, 0.01], [0.463, -0.098], [0.446, -0.106]], 0.038, { bevel: 0.005 }));
    P.steel.push(side([[-0.03, -0.05], [-0.105, -0.05], [-0.108, -0.115], [-0.034, -0.122]], 0.026, { bevel: 0.003 })); P.steel.push(...rail(-0.16, 0.12, 0.038));
    // scope: bells, tube, turrets, rings
    P.barrel.push(lathe([[0.017, 0.142], [0.021, 0.14], [0.021, 0.09], [0.0155, 0.072], [0.0155, -0.15], [0.0265, -0.2], [0.0265, -0.262], [0.0285, -0.264], [0.0285, -0.276], [0.0245, -0.277], [0.024, -0.262]], 0, 0.088, 32));
    P.steel.push(lathe([[0.0225, 0.098], [0.0225, 0.078]], 0, 0.088, 20), new THREE.CylinderGeometry(0.0095, 0.0105, 0.026, 16).translate(0, 0.113, -0.035), new THREE.CylinderGeometry(0.0095, 0.0105, 0.024, 16).rotateZ(Math.PI / 2).translate(0.026, 0.088, -0.035));
    for (const z of [0.045, -0.115]) P.steel.push(lathe([[0.0195, z + 0.011], [0.0195, z - 0.011]], 0, 0.088, 20), block(0.024, 0.03, 0.022, 0, 0.055, z));
    P.lens.push(new THREE.CylinderGeometry(0.0245, 0.0245, 0.002, 24).rotateX(Math.PI / 2).translate(0, 0.088, -0.268), new THREE.CylinderGeometry(0.017, 0.017, 0.002, 24).rotateX(Math.PI / 2).translate(0, 0.088, 0.138));
    for (const s of [-1, 1]) P.steel.push(lathe([[0.006, 0.0], [0.006, -0.11], [0.0045, -0.112], [0.0045, -0.19], [0.0075, -0.192], [0.0075, -0.206]], 0, 0, 10).rotateX(0.12).rotateZ(s * 0.1).translate(s * 0.02, -0.03, -0.39)); // folded bipod
    const Bt = [lathe([[0.0055, 0.03], [0.0055, -0.05]], 0, 0, 12), new THREE.CylinderGeometry(0.0045, 0.0045, 0.05, 10).rotateZ(Math.PI / 2 - 0.5).translate(0.03, -0.012, 0), new THREE.SphereGeometry(0.0105, 14, 10).translate(0.054, -0.024, 0)];
    mv.bolt = { mat: 'steel', geos: Bt, at: [0.012, 0.018, 0.1] };
    out.sightY = 0.088; out.muzzle = [0, 0.014, -0.95]; out.mag = [-0.02, -0.12, -0.02];
  }
  return { P, mv, out, furn };
}

const merge = (list) => mergeGeometries(list.map((g) => { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); return g; }));
const CACHE = {};
export function buildGun(id) {
  if (!FINISH[id]) id = 'ar';
  const C = (CACHE[id] ||= (() => {
    const { P, mv, out } = parts(id), geos = {}, moving = {};
    for (const k in P) if (P[k].length) geos[k] = merge(P[k]);
    for (const k in mv) moving[k] = { mat: mv[k].mat, at: mv[k].at, geo: merge(mv[k].geos) };
    return { geos, moving, out };
  })());
  const F = FINISH[id], g = new THREE.Group();
  const M = {
    steel: finish('steel', F.steel), barrel: finish('barrel', 0x1b1c1f), poly: finish('poly', F.poly), wood: finish('wood', F.poly),
    dark: new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.92 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xb08a3e, roughness: 0.3, metalness: 0.95 }),
    lens: new THREE.MeshStandardMaterial({ color: 0x1a2a30, roughness: 0.04, metalness: 0.4, transparent: true, opacity: id === 'sniper' ? 0.92 : 0.16, depthWrite: false }),
    dot: new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 0.4, 0.25) }),
  };
  const res = { group: g, mats: M, sightY: C.out.sightY, muzzle: new THREE.Vector3(...C.out.muzzle), mag: new THREE.Vector3(...C.out.mag) };
  for (const k in C.geos) { const m = new THREE.Mesh(C.geos[k], M[k]); m.castShadow = k !== 'lens' && k !== 'dot'; g.add(m); }
  for (const k in C.moving) { const mv = C.moving[k], m = new THREE.Mesh(mv.geo, M[mv.mat]); m.position.set(...mv.at); m.castShadow = true; g.add(m); res[k] = m; }
  return res;
}
