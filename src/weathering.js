// World-space weathering for map materials (patched into MeshStandardMaterial via onBeforeCompile):
//  • macro variation — slow world-space noise on albedo/roughness so big walls and floors don't show the texture tile
//  • base grime — a soft, uneven dirt band where vertical surfaces meet each walkable floor level
// Kept low-contrast on purpose: the map readability rules want mid-tone, evenly lit surfaces.
import * as THREE from 'three';

export const weatherUniforms = { uFloors: { value: [0, -99, -99, -99] } };

// 3D value noise from one texture fetch: slices of a 256² random texture, where G holds R shifted by one z step
const noiseTex = (() => {
  const N = 256, d = new Uint8Array(N * N * 4), r = new Uint8Array(N * N); let q = 1234567;
  for (let i = 0; i < r.length; i++) { q = (q * 16807) % 2147483647; r[i] = q >> 8; }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = (y * N + x) * 4; d[i] = r[y * N + x]; d[i + 1] = r[((y + 17) % N) * N + ((x + 37) % N)]; d[i + 3] = 255; }
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
})();
const NOISE = /* glsl */`
uniform sampler2D uNoise;
float wNoise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
  vec2 rg = textureLod(uNoise, (i.xy + vec2(37., 17.)*i.z + f.xy + .5)/256., 0.).rg; return mix(rg.x, rg.y, f.z); }
`;

export function applyWeathering(m, o = {}) {
  const macro = o.macro ?? 0.15, grime = o.grime ?? 0.35, streak = o.streak ?? 0.22, tone = o.tone, lum = tone?.lum || 0;
  if (!macro && !grime) return;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uFloors = weatherUniforms.uFloors; sh.uniforms.uNoise = { value: noiseTex };
    sh.uniforms.uMacro = { value: macro }; sh.uniforms.uGrime = { value: grime };
    sh.uniforms.uStreak = { value: streak }; sh.uniforms.uLum = { value: lum || 1 };
    if (tone) { sh.uniforms.uTone = { value: new THREE.Vector2(tone.keep, tone.contrast) }; sh.uniforms.uMean = { value: new THREE.Vector3(...tone.mean) }; }
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNrm;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        { vec4 wp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            wp = instanceMatrix * wp;
          #endif
          vWPos = (modelMatrix * wp).xyz; vWNrm = normalize(mat3(modelMatrix) * objectNormal); }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNrm; uniform float uFloors[4]; uniform float uMacro, uGrime, uStreak, uLum; uniform vec2 uTone; uniform vec3 uMean;\n' + NOISE)
      .replace('#include <map_fragment>', `${lum ? `
        vec3 scan = texture2D(map, vMapUv).rgb; scan = mix(vec3(dot(scan, vec3(.299, .587, .114))), scan, uTone.x);
        diffuseColor.rgb *= max(mix(uMean, scan, uTone.y), 0.);` : '#include <map_fragment>'}
        float wN = wNoise(vWPos*.11)*.6 + wNoise(vWPos*.43 + 7.)*.4;
        diffuseColor.rgb *= 1. + (wN - .5)*2.*uMacro;
        ${lum ? '{ float big = dot(texture2D(map, vMapUv*.231 + .37).rgb, vec3(.299, .587, .114))/uLum; diffuseColor.rgb *= mix(1., clamp(big, .55, 1.5), .4); }   // the scan at 4x scale breaks up its own repeat' : ''}
        float wall = 1. - abs(normalize(vWNrm).y);
        float above = 99.;
        for (int k = 0; k < 4; k++) { float d = vWPos.y - uFloors[k]; if (d > -.05) above = min(above, d); }
        float band = .55 + wN*.7;                                   // uneven height of the dirt line
        float gr = (1. - smoothstep(0., band, above)) * smoothstep(.5, .9, wall) * uGrime;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*vec3(.66, .62, .56), gr);
        vec3 sp = vec3(vWPos.x*3.1, vWPos.y*.22, vWPos.z*3.1);              // rain streaks and damp running down walls
        float run = smoothstep(.52, .82, wNoise(sp)*.6 + wNoise(sp*vec3(3.7, 2., 3.7) + 5.)*.4) * smoothstep(.3, .7, wNoise(vWPos*.31 + 11.));
        diffuseColor.rgb *= mix(vec3(1.), vec3(.6, .58, .54), run*wall*uStreak*2.);
        float wGrime = gr;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n        roughnessFactor = clamp(roughnessFactor * (1. + (wN - .5)*.25) + wGrime*.15, .04, 1.);');
  };
  m.customProgramCacheKey = () => `wx${macro}_${grime}_${!!lum}`;
}

export function setWeatherFloors(floors) {
  const v = [-99, -99, -99, -99];
  (floors || [{ y: 0 }]).slice(0, 4).forEach((f, i) => (v[i] = f.y));
  weatherUniforms.uFloors.value = v;
}
