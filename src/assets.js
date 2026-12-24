// Everything that has to be downloaded before a match can be built: the soldier, the scanned surface set and the sky.
// Textures and sky are CC0 scans from Poly Haven (see README credits).
import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { loadCharacter } from './charasset.js';

// mean = average linear albedo of the scan; target = the luminance it is normalised to. Maps tint surfaces with
// material.color, so each scan is brought to a neutral mid-tone first — its own hue *variation* (moss, dirt, age) survives.
export const SCANS = {
  stone:      { mean: [0.2808, 0.2286, 0.1474], target: 0.5, keep: 0.8, contrast: 0.85 },   // cobblestone_floor_04
  block:      { mean: [0.1903, 0.0830, 0.0380], target: 0.64, keep: 0.25, contrast: 0.62 },   // castle_brick_07
  brick:      { mean: [0.2807, 0.1373, 0.0822], target: 0.5, keep: 0.35, contrast: 0.75 },   // red_brick
  plaster:    { mean: [0.4434, 0.3995, 0.3412], target: 0.72, keep: 0.9, contrast: 1 },  // plastered_wall
  concrete:   { mean: [0.2711, 0.2409, 0.1629], target: 0.58, keep: 0.7, contrast: 1 },  // concrete_wall_008
  cfloor:     { mean: [0.0915, 0.0926, 0.0871], target: 0.52, keep: 1, contrast: 0.9 },  // concrete_floor_worn_001
  wood:       { mean: [0.1186, 0.0703, 0.0395], target: 0.36, keep: 0.3, contrast: 0.85 },  // weathered_brown_planks
  plate:      { mean: [0.0453, 0.0295, 0.0084], target: 0.35, keep: 0.4, contrast: 0.8 },  // metal_plate
  corrugated: { mean: [0.4095, 0.4575, 0.4341], target: 0.6, keep: 1, contrast: 1 },   // corrugated_iron
  slate:      { mean: [0.2905, 0.2472, 0.1866], target: 0.5, keep: 0.7, contrast: 0.75 },   // roof_slates_02
  sand:       { mean: [0.2930, 0.1596, 0.0704], target: 0.55, keep: 0.6, contrast: 1 },  // gravelly_sand
};
export const A = { scans: null, sky: null };

const url = (p) => new URL('../assets/' + p, import.meta.url).href;
async function texture(path, srgb) {
  const r = await fetch(url(path)); if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  const t = new THREE.Texture(await createImageBitmap(await r.blob(), { imageOrientation: 'flipY', colorSpaceConversion: 'none' }));
  t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true;
  return t;
}
async function loadScans() {
  const out = {};
  await Promise.all(Object.entries(SCANS).map(async ([k, s]) => {
    const [map, normalMap, ormMap] = await Promise.all([texture(`tex/${k}_d.jpg`, true), texture(`tex/${k}_n.jpg`), texture(`tex/${k}_r.jpg`)]);
    const lum = 0.299 * s.mean[0] + 0.587 * s.mean[1] + 0.114 * s.mean[2], toned = s.mean.map((m) => lum + (m - lum) * s.keep);
    out[k] = { map, normalMap, ormMap, scan: true, tint: toned.map((m) => s.target / m), tone: { lum, keep: s.keep, contrast: s.contrast, mean: toned } };
  }));
  A.scans = out;
}
// Real sky: find where the sun sits in the panorama (so the map's own sun direction can be matched) and measure the sky.
async function loadSky() {
  const t = await new RGBELoader().setDataType(THREE.FloatType).loadAsync(url('sky/day_1k.hdr'));
  const { data, width: w, height: h } = t.image; let best = 0, bi = 0, sum = 0, ws = 0; const hz = [0, 0, 0]; let hn = 0;
  for (let y = 0; y < h / 2; y++) { const lat = (0.5 - (y + 0.5) / h) * Math.PI;
    for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, l = data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11; if (l > best) { best = l; bi = y * w + x; }
      sum += Math.min(l, 4) * Math.cos(lat); ws += Math.cos(lat); if (lat < 0.09) { for (let c = 0; c < 3; c++) hz[c] += Math.min(data[i + c], 4); hn++; } } }
  t.wrapS = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true;
  A.sky = { tex: t, sunPhi: (((bi % w) + 0.5) / w - 0.5) * Math.PI * 2, mean: sum / ws, horizon: hz.map((v) => v / hn) };
}
let pending = null;
export const loadAssets = () => (pending ||= Promise.all([loadCharacter(), loadScans(), loadSky()]).catch((e) => { pending = null; throw e; }));
