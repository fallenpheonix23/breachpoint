// World-space weathering for map materials (patched into MeshStandardMaterial via onBeforeCompile):
//  • macro variation — slow world-space noise on albedo/roughness so big walls and floors don't show the texture tile
//  • base grime — a soft, uneven dirt band where vertical surfaces meet each walkable floor level
// Kept low-contrast on purpose: the map readability rules want mid-tone, evenly lit surfaces.
import * as THREE from 'three';

export const weatherUniforms = { uFloors: { value: [0, -99, -99, -99] } };

const NOISE = /* glsl */`
float wHash(vec3 p){ p = fract(p*.3183099 + .1); p *= 17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float wNoise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
  return mix(mix(mix(wHash(i), wHash(i+vec3(1,0,0)), f.x), mix(wHash(i+vec3(0,1,0)), wHash(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(wHash(i+vec3(0,0,1)), wHash(i+vec3(1,0,1)), f.x), mix(wHash(i+vec3(0,1,1)), wHash(i+vec3(1,1,1)), f.x), f.y), f.z); }
`;

export function applyWeathering(m, o = {}) {
  const macro = o.macro ?? 0.15, grime = o.grime ?? 0.3;
  if (!macro && !grime) return;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uFloors = weatherUniforms.uFloors;
    sh.uniforms.uMacro = { value: macro }; sh.uniforms.uGrime = { value: grime };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNrm;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        { vec4 wp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            wp = instanceMatrix * wp;
          #endif
          vWPos = (modelMatrix * wp).xyz; vWNrm = normalize(mat3(modelMatrix) * objectNormal); }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNrm; uniform float uFloors[4]; uniform float uMacro, uGrime;\n' + NOISE)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float wN = wNoise(vWPos*.11)*.6 + wNoise(vWPos*.43 + 7.)*.4;
        diffuseColor.rgb *= 1. + (wN - .5)*2.*uMacro;
        float wall = 1. - abs(normalize(vWNrm).y);
        float above = 99.;
        for (int k = 0; k < 4; k++) { float d = vWPos.y - uFloors[k]; if (d > -.05) above = min(above, d); }
        float band = .55 + wN*.7;                                   // uneven height of the dirt line
        float gr = (1. - smoothstep(0., band, above)) * smoothstep(.5, .9, wall) * uGrime;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*vec3(.66, .62, .56), gr);
        float wGrime = gr;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n        roughnessFactor = clamp(roughnessFactor * (1. + (wN - .5)*.25) + wGrime*.15, .04, 1.);');
  };
  m.customProgramCacheKey = () => `wx${macro}_${grime}`;
}

export function setWeatherFloors(floors) {
  const v = [-99, -99, -99, -99];
  (floors || [{ y: 0 }]).slice(0, 4).forEach((f, i) => (v[i] = f.y));
  weatherUniforms.uFloors.value = v;
}
