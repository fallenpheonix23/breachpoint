// PS2-era graphics style ("Retro"). One switch flips the whole look:
//  • geometry: fewer segments on round things, hard-edged boxes (helpers below)
//  • textures: 128 px, no anisotropy, no normal / roughness / metal maps — diffuse only, like a PS2 texture page
//  • lighting: matte Lambert-style shading, hard low-res sun shadows, no AO, short coloured distance fog
//  • frame: ~448-line internal resolution, no anti-aliasing, 15-bit colour with a 4×4 ordered dither,
//    and a soft 'console glow' bloom
// Modern mode keeps the full PBR pipeline. The flag is set by Game before anything is built.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const RETRO = { on: false };
export const RETRO_LINES = 448;     // PS2 NTSC frame height

/** Segment count for round geometry: roughly halved in retro, never below `min`. */
export const seg = (n, min = 5) => (RETRO.on ? Math.max(min, Math.round(n * 0.45)) : n);
export const Sph = (r, w = 32, h = 16, ...a) => new THREE.SphereGeometry(r, seg(w, 6), seg(h, 4), ...a);
export const Cyl = (rt, rb, h, rs = 32, ...a) => new THREE.CylinderGeometry(rt, rb, h, seg(rs, 5), ...a);
export const Tor = (r, t, rs, ts, ...a) => new THREE.TorusGeometry(r, t, seg(rs, 3), seg(ts, 8), ...a);
export const Caps = (r, l, cs = 4, rs = 8) => new THREE.CapsuleGeometry(r, l, RETRO.on ? 1 : cs, seg(rs, 6));
/** Rounded box: in retro a single bevel step (chunky chamfer) instead of a smooth round. */
export const RBox = (w, h, d, s, r) => new RoundedBoxGeometry(w, h, d, RETRO.on ? 1 : s, r);

/** Strip a standard material down to PS2-style diffuse shading, or restore it. Originals are kept in userData. */
export function retroMaterial(m, on) {
  if (!m || !m.isMeshStandardMaterial) return;
  const u = m.userData;
  if (on) {
    if (u.hd) return;
    u.hd = { normalMap: m.normalMap, roughnessMap: m.roughnessMap, metalnessMap: m.metalnessMap, aoMap: m.aoMap, roughness: m.roughness, metalness: m.metalness, env: u.env };
    m.normalMap = null; m.roughnessMap = null; m.metalnessMap = null; m.aoMap = null;
    // shiny things keep a little gloss (PS2 games faked chrome with env maps); everything else goes matte
    m.metalness = Math.min(m.metalness, 0.25);
    m.roughness = Math.max(m.roughness, m.metalness > 0.2 ? 0.55 : 0.95);
    u.env = (u.env ?? 0.8) * 0.45;
  } else {
    if (!u.hd) return;
    Object.assign(m, { normalMap: u.hd.normalMap, roughnessMap: u.hd.roughnessMap, metalnessMap: u.hd.metalnessMap, aoMap: u.hd.aoMap, roughness: u.hd.roughness, metalness: u.hd.metalness });
    u.env = u.hd.env; delete u.hd;
  }
  m.needsUpdate = true;
}
export function retroScene(root, on) {
  root.traverse((o) => {
    if (!o.material) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) retroMaterial(m, on);
  });
}

/** Final pass: 15-bit colour (5 bits/channel) with a 4×4 Bayer dither in internal-pixel space, plus a slight
 *  saturation lift and gentle black crush — the PS2 framebuffer look. */
export const PS2Shader = {
  uniforms: { tDiffuse: { value: null }, res: { value: new THREE.Vector2(640, 448) }, levels: { value: 31 }, sat: { value: 1.12 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform vec2 res; uniform float levels, sat; varying vec2 vUv;
    float bayer(vec2 p){
      vec2 q = mod(floor(p), 4.0);
      int i = int(q.x + q.y * 4.0);
      float m[16];
      m[0]=0.;m[1]=8.;m[2]=2.;m[3]=10.;m[4]=12.;m[5]=4.;m[6]=14.;m[7]=6.;
      m[8]=3.;m[9]=11.;m[10]=1.;m[11]=9.;m[12]=15.;m[13]=7.;m[14]=13.;m[15]=5.;
      for (int k = 0; k < 16; k++) if (k == i) return m[k] / 16.0 - 0.5;
      return 0.0;
    }
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(vec3(l), c, sat);
      c = max(c - 0.012, 0.0) / 0.988;
      c = floor(c * levels + 0.5 + bayer(vUv * res)) / levels;
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
};
