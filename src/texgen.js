// GPU material baker: procedural, seamlessly tiling PBR maps rendered with a fragment shader, read back once
// into DataTextures (with mipmaps + anisotropy). Each material gives
//   map       — albedo (sRGB), kept light/neutral so each map's palette tints it via material.color
//   normalMap — tangent-space normal from the exact float height field (no 8-bit banding)
//   orm       — R = ambient occlusion, G = roughness factor (×material.roughness), B = metalness factor
// One UV tile = the kit's texScale metres. Everything here is periodic in [0,1)² so it tiles without seams.
import * as THREE from 'three';

const LIB = /* glsl */`
precision highp float;
#define TAU 6.28318530718
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
// periodic gradient noise, ~[0,1]
vec2 grd(vec2 i, vec2 per){ float a = hash12(mod(i, per)) * TAU; return vec2(cos(a), sin(a)); }
float gnoise(vec2 p, vec2 per){
  vec2 i = floor(p), f = fract(p); vec2 u = f*f*f*(f*(f*6.-15.)+10.);
  float a = dot(grd(i, per), f), b = dot(grd(i+vec2(1,0), per), f-vec2(1,0));
  float c = dot(grd(i+vec2(0,1), per), f-vec2(0,1)), d = dot(grd(i+vec2(1,1), per), f-vec2(1,1));
  return clamp(0.5 + 0.75*mix(mix(a,b,u.x), mix(c,d,u.x), u.y), 0., 1.);
}
float fbm(vec2 uv, vec2 base, int oct){
  float v = 0., a = .5, t = 0.; vec2 f = base;
  for (int k = 0; k < 8; k++){ if (k >= oct) break; v += a*gnoise(uv*f + float(k)*7.31, f); t += a; a *= .5; f *= 2.; }
  return v / t;
}
float fbm1(vec2 uv, float base, int oct){ return fbm(uv, vec2(base), oct); }
float ridge(vec2 uv, float base, int oct){ float v = 0., a = .5, t = 0., f = base;
  for (int k = 0; k < 8; k++){ if (k >= oct) break; v += a*(1. - abs(gnoise(uv*f + float(k)*3.1, vec2(f))*2. - 1.)); t += a; a *= .5; f *= 2.; } return v / t; }
// periodic voronoi: x = F1, y = F2-F1 (edge distance), z = cell id, w = unused
vec4 voro(vec2 uv, float n, float jit){
  vec2 p = uv*n, i = floor(p), f = fract(p); float d1 = 9., d2 = 9., id = 0.; vec2 best = vec2(0);
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++){
    vec2 g = vec2(x, y), c = mod(i + g, vec2(n)); vec2 o = .5 + (hash22(c) - .5)*jit; vec2 r = g + o - f; float d = dot(r, r);
    if (d < d1){ d2 = d1; d1 = d; id = hash12(c + 17.3); best = r; } else if (d < d2) d2 = d;
  }
  return vec4(sqrt(d1), sqrt(d2) - sqrt(d1), id, 0.);
}
float lum(vec3 c){ return dot(c, vec3(.299,.587,.114)); }
vec3 tint(float v, vec3 warm){ return v * warm; }
// running-bond bricks/blocks: returns (local xy in brick 0..1, brick id, mortar mask 0..1 (1 = brick face))
vec4 bond(vec2 uv, vec2 n, float mortar){
  vec2 p = uv*n; float row = floor(p.y); p.x += mod(row, 2.)*.5; vec2 cell = floor(p); vec2 f = fract(p);
  vec2 e = min(f, 1.-f) / n;                      // distance to the brick edge in uv units
  float face = smoothstep(mortar*.4, mortar, min(e.x, e.y)) ;
  return vec4(f, hash12(mod(cell, n) + 5.1), face);
}
`;

// Each material: GLSL body filling (vec3 alb, float h, float ao, float rough, float metal) from vec2 uv.
const MATS = {
  plaster: { strength: 1.6, glsl: `
    float big = fbm1(uv, 3., 5), mid = fbm1(uv, 12., 4), fine = fbm1(uv, 48., 3);
    vec4 cr = voro(uv + (vec2(fbm1(uv, 6., 3), fbm1(uv + .5, 6., 3)) - .5)*.06, 5., .9);
    float crackMask = smoothstep(.62, .72, fbm1(uv + 3.3, 4., 4));
    float crack = (1. - smoothstep(0., .018, cr.y)) * crackMask;
    float patchy = smoothstep(.45, .7, fbm1(uv + 9., 5., 4));             // re-plastered patches
    float v = .86 + (big - .5)*.22 + (mid - .5)*.1 + (fine - .5)*.06 - patchy*.05 - crack*.22;
    alb = vec3(v*1.0, v*.975, v*.94);
    h = mid*.35 + fine*.25 + patchy*.18 - crack*.5;
    ao = 1. - crack*.6; rough = .82 + fine*.18; metal = 0.;` },
  brick: { strength: 3, glsl: `
    vec4 b = bond(uv, vec2(4., 8.), .012);
    float id = b.z, chip = fbm1(uv, 24., 4), fine = fbm1(uv, 64., 3);
    float face = b.w * smoothstep(.25, .5, chip + b.w*.4);
    vec3 brick = vec3(.80, .74, .68) * (.84 + id*.24) * (.9 + chip*.2);
    vec3 mort = vec3(.86, .84, .80) * (.88 + fine*.18);
    alb = mix(mort, brick, face);
    h = face*(.75 + chip*.25) + fine*.06;
    ao = mix(.55, 1., face); rough = mix(.97, .82 + fine*.12, face); metal = 0.;` },
  stone: { strength: 4, glsl: `              // cobbles: rounded setts in loose rows, bedded in sandy grit
    vec2 w = uv + (vec2(fbm1(uv, 5., 3), fbm1(uv + 2.1, 5., 3)) - .5)*.05;
    vec4 c = voro(w, 9., .55);
    float stoneMask = smoothstep(.04, .13, c.y) * (1. - smoothstep(.5, .66, c.x));   // edge distance AND radius → rounded corners
    float dome = sqrt(smoothstep(.0, .4, c.y)) * (1. - smoothstep(.2, .66, c.x)*.5);
    float grit = fbm1(uv, 48., 4), big = fbm1(uv, 5., 3), pit = fbm1(uv + c.z*7., 24., 3);
    vec3 st = vec3(.88, .85, .80) * (.84 + c.z*.24) * (.9 + pit*.2) * (.94 + big*.12);
    vec3 joint = vec3(.68, .65, .60) * (.85 + grit*.3);
    alb = mix(joint, st, stoneMask);
    h = stoneMask*(.3 + dome*.5 + pit*.08) + grit*.06;
    ao = mix(.55, 1., stoneMask); rough = mix(.98, .7 + pit*.2 - dome*.1, stoneMask); metal = 0.;` },
  tiles: { strength: 2, glsl: `
    vec2 p = uv*4.; vec2 cell = floor(p), f = fract(p); float id = hash12(mod(cell, 4.) + 1.7);
    vec2 e = min(f, 1. - f); float face = smoothstep(.018, .04, min(e.x, e.y));
    float wear = fbm1(uv, 10., 4), fine = fbm1(uv, 60., 3);
    vec3 t = vec3(.9, .89, .86) * (.92 + id*.1) * (.94 + wear*.08);
    alb = mix(vec3(.62, .6, .57), t, face);
    h = face*.8 + (f.x - .5)*id*.06 + fine*.04;
    ao = mix(.6, 1., face); rough = mix(.95, .42 + wear*.3, face); metal = 0.;` },
  wood: { strength: 1.2, glsl: `             // planks along u
    float n = 5.; float row = floor(uv.y*n); float fy = fract(uv.y*n); float id = hash12(vec2(row, 3.));
    float joint = fract(uv.x + id*.73); float jm = smoothstep(0., .006, joint) * smoothstep(0., .006, 1. - joint);
    float gap = smoothstep(0., .05, fy) * smoothstep(0., .05, 1. - fy);
    vec2 g = vec2(uv.x + id*3., uv.y*n);
    float grain = fbm(vec2(g.x, uv.y), vec2(2., 60.), 4);
    float rings = sin((fbm(vec2(g.x, uv.y), vec2(3., 30.), 3)*12. + uv.y*n*6.))*.5 + .5;
    float knots = smoothstep(.82, .9, fbm1(uv + id, 8., 3));
    float v = .64 + (id - .5)*.16 + (grain - .5)*.3 + rings*.06 - knots*.18;
    alb = vec3(v, v*.86, v*.7) * mix(.55, 1., gap*jm);
    h = gap*jm*(.7 + grain*.2 + rings*.06) - knots*.1;
    ao = mix(.5, 1., gap*jm); rough = .72 + grain*.2; metal = 0.;` },
  concrete: { strength: 0.8, glsl: `
    float big = fbm1(uv, 3., 5), mid = fbm1(uv, 14., 4), fine = fbm1(uv, 70., 3);
    vec4 pores = voro(uv, 46., 1.);
    float pore = (1. - smoothstep(.04, .1, pores.x)) * step(.72, pores.z);
    float seam = 1. - smoothstep(0., .006, min(min(uv.x, 1. - uv.x), min(uv.y, 1. - uv.y)));
    float stain = smoothstep(.5, .8, fbm1(uv + 4., 4., 5));
    float v = .8 + (big - .5)*.07 + (mid - .5)*.07 + (fine - .5)*.06 - stain*.04 - pore*.25 - seam*.2;
    alb = vec3(v, v*.985, v*.96);
    h = mid*.3 + fine*.2 - pore*.4 - seam*.6;
    ao = 1. - pore*.5 - seam*.5; rough = .86 + fine*.12 - stain*.1; metal = 0.;` },
  metal: { strength: 1.5, glsl: `            // painted steel panel, seam + rivets at the tile border, edge wear
    float fine = fbm(uv, vec2(4., 120.), 3), big = fbm1(uv, 4., 4), scr = ridge(uv, 20., 3);
    vec2 e = min(uv, 1. - uv); float seam = 1. - smoothstep(.0, .008, min(e.x, e.y));
    vec2 rp = fract(uv*8.) - .5; float onEdge = step(min(e.x, e.y), .05);
    float rivet = (1. - smoothstep(.12, .17, length(rp))) * onEdge * step(.015, min(e.x, e.y));
    float wear = smoothstep(.8, .9, big*.45 + scr*.6) * .8;
    float v = .78 + (big - .5)*.12 + (fine - .5)*.05 - seam*.4;
    alb = mix(vec3(v, v, v*.98), vec3(.62, .62, .63), wear);
    h = rivet*.7 - seam*.6 + fine*.05 - wear*.05;
    ao = 1. - seam*.6; rough = mix(.62 + fine*.15, .42, wear); metal = 1.;` },
  plate: { strength: 3, glsl: `            // diamond tread plate
    vec2 p = uv*10.; vec2 c = floor(p), f = fract(p) - .5; float o = mod(c.x + c.y, 2.);
    vec2 r = o > .5 ? vec2(f.x + f.y, f.x - f.y) : vec2(f.x - f.y, f.x + f.y);
    float lug = 1. - smoothstep(.12, .2, length(vec2(r.x*.32, r.y*1.25)));
    float grime = fbm1(uv, 6., 4), fine = fbm1(uv, 80., 3);
    float v = .74 + (grime - .5)*.14 + lug*.06;
    alb = vec3(v, v*.99, v*.97);
    h = lug*.8 + fine*.05; ao = .85 + lug*.15; rough = mix(.62, .4, lug) + grime*.15; metal = 1.;` },
  corrugated: { strength: 2.2, glsl: `
    float rib = sin(uv.x*TAU*12.)*.5 + .5; float streak = fbm(uv, vec2(10., 2.), 4), fine = fbm1(uv, 60., 3);
    float rust = smoothstep(.6, .8, fbm1(uv + 2., 6., 4) + (1. - uv.y)*.15);
    float v = .78 + (streak - .5)*.16 - rust*.12;
    alb = vec3(v, v*.97, v*.92);
    h = rib*.8 + fine*.04; ao = .7 + rib*.3; rough = .5 + streak*.25 + rust*.2; metal = mix(1., .6, rust);` },
  roof: { strength: 3, glsl: `             // barrel tiles
    vec2 p = uv*vec2(6., 8.); float row = floor(p.y); p.x += mod(row, 2.)*.5; vec2 f = fract(p); float id = hash12(mod(floor(p), vec2(6., 8.)) + 2.);
    float barrel = sin(f.x*3.14159); float lap = smoothstep(.0, .15, f.y);
    float moss = smoothstep(.62, .8, fbm1(uv, 6., 5)), fine = fbm1(uv, 50., 3);
    float v = .8 + (id - .5)*.14 + (fine - .5)*.08;
    alb = vec3(v, v*.88, v*.78) * mix(.62, 1., lap) * (1. - moss*.15);
    h = barrel*.6*lap + (1. - f.y)*.2; ao = mix(.55, 1., lap*barrel*.5 + .5); rough = .85 + fine*.1; metal = 0.;` },
  asphalt: { strength: 0.8, glsl: `
    vec4 ag = voro(uv, 90., 1.); float stone = (1. - smoothstep(.15, .35, ag.x)) * step(.55, ag.z);
    float big = fbm1(uv, 4., 5), fine = fbm1(uv, 120., 2);
    float v = .52 + (big - .5)*.14 + stone*(ag.z - .5)*.35 + (fine - .5)*.06;
    alb = vec3(v); h = stone*.5 + fine*.2; ao = .85 + stone*.15; rough = .9 - stone*.12; metal = 0.;` },
  sand: { strength: 0.6, glsl: `
    float rip = sin((uv.x + fbm1(uv, 3., 4)*.4)*TAU*18.)*.5 + .5; float fine = fbm1(uv, 140., 2), big = fbm1(uv, 4., 4);
    float v = .86 + (big - .5)*.12 + (fine - .5)*.1;
    alb = vec3(v, v*.95, v*.85); h = rip*.25 + fine*.35; ao = 1.; rough = .95; metal = 0.;` },
  grass: { strength: 0.8, glsl: `
    float blades = fbm(uv, vec2(160., 40.), 2), clump = fbm1(uv, 8., 4), dry = smoothstep(.55, .75, fbm1(uv + 1., 5., 4));
    float v = .62 + (clump - .5)*.25 + (blades - .5)*.25;
    alb = mix(vec3(v*.78, v, v*.62), vec3(v*.95, v*.9, v*.68), dry); h = blades*.6 + clump*.3; ao = .75 + blades*.25; rough = .95; metal = 0.;` },
  cloth: { strength: 0.5, glsl: `            // awning canvas: two broad stripes (tinted by the map), weave, fold dirt
    float stripe = step(.5, fract(uv.x*2.)); vec2 wv = fract(uv*vec2(180., 180.));
    float weave = (sin(wv.x*TAU)*sin(wv.y*TAU))*.5 + .5; float dirt = fbm1(uv, 6., 4);
    float v = mix(.92, .7, stripe) * (.92 + weave*.08) * (.9 + dirt*.12);
    alb = vec3(v); h = weave*.4; ao = .9 + weave*.1; rough = .95; metal = 0.;` },
};

const VS = 'attribute vec3 position; varying vec2 vUv; void main(){ vUv = position.xy*.5 + .5; gl_Position = vec4(position.xy, 0., 1.); }';
function fragFor(body) {
  return LIB + `
uniform float pass; uniform float texel; uniform float strength; uniform float gain; varying vec2 vUv;
void mat(vec2 uv, out vec3 alb, out float h, out float ao, out float rough, out float metal){ ${body} }
float H(vec2 uv){ vec3 a; float h, o, r, m; mat(fract(uv), a, h, o, r, m); return h; }
void main(){
  vec2 uv = vUv; vec3 alb; float h, ao, rough, metal; mat(uv, alb, h, ao, rough, metal);
  if (pass < .5) gl_FragColor = vec4(clamp(pow(pow(max(alb, 0.), vec3(2.2))*gain, vec3(1./2.2)), 0., 1.), 1.);
  else if (pass < 1.5) gl_FragColor = vec4(clamp(ao, 0., 1.), clamp(rough, .04, 1.), clamp(metal, 0., 1.), 1.);
  else {
    float e = texel; float sx = (H(uv + vec2(e, 0.)) - H(uv - vec2(e, 0.))) / (2.*e), sy = (H(uv + vec2(0., e)) - H(uv - vec2(0., e))) / (2.*e);
    vec3 n = normalize(vec3(-sx*strength*.01, -sy*strength*.01, 1.));
    gl_FragColor = vec4(n*.5 + .5, 1.);
  }
}`;
}

// size: base resolution; key materials get `size`, minor ones half. Returns { name: {map, normalMap, ormMap} }.
// linear albedo gain per material: matches the mean brightness of the canvas textures the maps were tuned with
const GAIN = {plaster: 1.18, tiles: 1.19, wood: 0.8, stone: 0.95, concrete: 0.91, plate: 0.69, corrugated: 1.29, roof: 0.48, asphalt: 0.42, grass: 1.23, cloth: 1.41};
const KEY = new Set(['plaster', 'stone', 'concrete', 'wood', 'metal', 'brick']);
export function bakeMaterials(renderer, size = 512, aniso = 8, skip = {}) {
  const out = {};
  const scene = new THREE.Scene(), cam = new THREE.Camera();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false; scene.add(quad);
  const prevRT = renderer.getRenderTarget(), prevTM = renderer.toneMapping, prevAC = renderer.autoClear;
  renderer.toneMapping = THREE.NoToneMapping; renderer.autoClear = true;
  const rts = {};
  const getRT = (n) => rts[n] || (rts[n] = new THREE.WebGLRenderTarget(n, n, { depthBuffer: false, type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false }));
  for (const [name, def] of Object.entries(MATS)) {
    if (skip[name]) continue; // a scanned version exists
    const n = KEY.has(name) ? size : Math.max(128, size >> 1);
    const mat = new THREE.RawShaderMaterial({ vertexShader: VS, fragmentShader: fragFor(def.glsl), uniforms: { pass: { value: 0 }, texel: { value: 1 / n }, strength: { value: def.strength }, gain: { value: GAIN[name] ?? 1 } }, depthTest: false, depthWrite: false });
    quad.material = mat;
    const rt = getRT(n), maps = [];
    for (let pass = 0; pass < 3; pass++) {
      mat.uniforms.pass.value = pass;
      renderer.setRenderTarget(rt); renderer.render(scene, cam);
      const px = new Uint8Array(n * n * 4); renderer.readRenderTargetPixels(rt, 0, 0, n, n, px);
      const t = new THREE.DataTexture(px, n, n, THREE.RGBAFormat, THREE.UnsignedByteType);
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = true; t.anisotropy = aniso; t.flipY = false;
      if (pass === 0) t.colorSpace = THREE.SRGBColorSpace;
      t.needsUpdate = true; maps.push(t);
    }
    out[name] = { map: maps[0], ormMap: maps[1], normalMap: maps[2] };
    mat.dispose();
  }
  for (const rt of Object.values(rts)) rt.dispose();
  quad.geometry.dispose();
  renderer.setRenderTarget(prevRT); renderer.toneMapping = prevTM; renderer.autoClear = prevAC;
  return out;
}
