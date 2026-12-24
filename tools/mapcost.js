// Build time and geometry cost of a map: node tools/mapcost.js [mapId ...]
import * as THREE from 'three';
const noop = () => {};
const ctx2d = new Proxy({}, { get: (t, k) => (k === 'getImageData' || k === 'createImageData') ? (a, b, w = 4, h = 4) => ({ data: new Uint8ClampedArray(w * h * 4) }) : (typeof k === 'string' && k.startsWith('create')) ? () => ({ addColorStop: noop }) : noop, set: () => true });
globalThis.document = { createElement: () => ({ width: 64, height: 64, getContext: () => ctx2d }) };
const { MAPS, TEST_MAPS } = await import('../src/maps/index.js'); const { buildMap } = await import('../src/map.js');
const tex = new THREE.Texture(); const T = new Proxy({}, { get: (_, k) => (k === 'waterNormal' || k === 'hex') ? tex : { map: tex, normalMap: tex } });
const ids = process.argv.slice(2);
for (const def of [...MAPS, ...TEST_MAPS].filter((m) => !ids.length || ids.includes(m.id))) {
  const s = new THREE.Scene(), t0 = performance.now(); buildMap(s, T, def); const ms = performance.now() - t0, by = []; let n = 0;
  s.traverse((o) => { if (o.isMesh) { const k = (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; n += k; by.push([o.name || o.material.type, Math.round(k)]); } });
  console.log(def.id, `${ms.toFixed(0)} ms`, `${Math.round(n)} tris`, `${by.length} meshes`, by.sort((a, b) => b[1] - a[1]).slice(0, 8).map((b) => b.join(':')).join(' '));
}
