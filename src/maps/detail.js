// Architectural dressing: turns the blocked-out map geometry into buildings. Purely visual (nothing here collides, and
// nothing sticks out more than ~15 cm), so sightlines, navigation and cover stay exactly as designed.
// Every wall face is probed first: only stretches that are outdoors, in bounds and not buried in something get dressed.
//   'town'  — plinths, string courses, sills, louvred shutters, windows, gutters, lanterns, ivy, tiled roofs outside
//   'works' — brick piers, steel-framed windows, pipe runs, conduit, plinths
import * as THREE from 'three';

const WOOD = new Set(['oak', 'timber', 'crate']), METAL = new Set(['steel', 'ochre', 'safety', 'coach', 'copper', 'olive', 'verdigris']), LOOSE = new Set(['clay', 'slag', 'hay']);
const FACADE = new Set(['lime', 'band', 'chapel', 'soot', 'buff', 'wall']);

function rng(seed) { let a = seed | 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function leafTexture(kind) { // alpha-cut foliage card
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), r = rng(kind === 'grass' ? 5 : 9);
  if (kind === 'grass') for (let i = 0; i < 46; i++) {
    const bx = 20 + r() * 88, h = 45 + r() * 75, lean = (r() - 0.5) * 50, g = 70 + r() * 70;
    x.fillStyle = `rgb(${g * (0.75 + r() * 0.35) | 0},${g | 0},${g * 0.42 | 0})`; x.beginPath(); x.moveTo(bx - 2.4, 128); x.quadraticCurveTo(bx + lean * 0.3, 128 - h * 0.6, bx + lean, 128 - h); x.quadraticCurveTo(bx + lean * 0.3 + 3, 128 - h * 0.55, bx + 2.4, 128); x.fill();
  } else for (let i = 0; i < 9; i++) {
    const cx = 24 + r() * 80, cy = 24 + r() * 80, s = 17 + r() * 13, a = r() * 6.28, g = 60 + r() * 55;
    x.save(); x.translate(cx, cy); x.rotate(a); x.fillStyle = `rgb(${g * 0.62 | 0},${g | 0},${g * 0.4 | 0})`; x.beginPath();
    for (let k = 0; k <= 10; k++) { const t = (k / 10) * Math.PI * 2, q = s * (k % 2 ? 0.62 : 1); x.lineTo(Math.cos(t) * q, Math.sin(t) * q); } x.fill();
    x.strokeStyle = 'rgba(190,205,140,.5)'; x.beginPath(); x.moveTo(-s, 0); x.lineTo(s, 0); x.stroke(); x.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
class Cards { // merged two-sided alpha-tested quads
  constructor(kind) { this.kind = kind; this.p = []; this.n = []; this.u = []; this.c = []; }
  add(o, ux, uy, n, shade) { // o = corner, ux/uy = edge vectors
    const q = [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]];
    for (const [a, b] of q) { this.p.push(o[0] + ux[0] * a + uy[0] * b, o[1] + ux[1] * a + uy[1] * b, o[2] + ux[2] * a + uy[2] * b); this.n.push(...n); this.u.push(a, b); this.c.push(shade, shade, shade); }
  }
  mesh() {
    if (!this.p.length) return null;
    const g = new THREE.BufferGeometry(), F = THREE.Float32BufferAttribute;
    g.setAttribute('position', new F(this.p, 3)); g.setAttribute('normal', new F(this.n, 3)); g.setAttribute('uv', new F(this.u, 2)); g.setAttribute('color', new F(this.c, 3));
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: leafTexture(this.kind), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.95, vertexColors: true })); m.material.userData.env = 0.45; m.receiveShadow = true; return m;
  }
}

// Boxes of loose material (sacks, bales) become collider-only here; decorate() draws them as real stacks.
const isLoose = (e) => { if (e.type !== 'box' || !LOOSE.has(e.mat) || e.layer === 'visual') return false; const [w, h, d] = [0, 1, 2].map((i) => e.max[i] - e.min[i]); return h >= 0.7 && h <= 3.7 && Math.min(w, d) >= 0.7 && Math.max(w, d) <= 9; };
export const drawnByDetail = (data, e) => !!data.detail && isLoose(e);

export function decorate(kit, data, entities) {
  const style = data.detail; if (!style) return;
  const town = style === 'town', W = kit.world, B = data.bounds, rand = rng(1234), grass = new Cards('grass'), ivy = new Cards('ivy');
  kit.defMat('dStone', { tex: 'concrete', color: town ? 0xb8ae9a : 0x8b867c, scale: 2.2, rough: 1.1, normal: 1, grime: 0.2 });
  kit.defMat('dPlinth', { noShadow: true, tex: town ? 'block' : 'concrete', color: 0x79746a, scale: 2.1, rough: 1.1, normal: 1 });
  kit.defMat('dShutter', { noShadow: true, tex: 'wood', color: 0x6f8574, scale: 1.1, rough: 1, normal: 0.7, grime: 0 });
  kit.defMat('dJoinery', { noShadow: true, tex: 'wood', color: town ? 0xd9d4c6 : 0x4b5246, scale: 1.3, rough: 1, normal: 0.4, grime: 0 });
  kit.defMat('dIron', { noShadow: true, color: 0x1d1f21, rough: 0.5, metal: 0.7 });
  kit.defMat('dPipe', { tex: 'metal', color: town ? 0x3a4144 : 0x7d8076, scale: 1, rough: 0.6, metal: 0.5, grime: 0 });
  kit.defMat('dGlass', { noShadow: true, color: 0x10161a, rough: 0.07, metal: 0.55, env: 1.5 });
  kit.defMat('dFrame', { tex: 'wood', color: 0xb39a78, scale: 0.9, rough: 1, normal: 1, grime: 0.1 });
  kit.defMat('dBrick', { ...(kit.matDefs.buff || kit.matDefs.lime || kit.matDefs.wall) });
  kit.defMat('dLamp', { basic: new THREE.Color(3.2, 2.2, 1.1) });
  kit.defMat('dSack', { tex: 'cloth', color: 0xb9a786, scale: 7, rough: 1, normal: 0.6 });

  if (!kit.matDefs.roof) kit.defMat('roof', { tex: 'corrugated', color: 0xa4a6a3, scale: 2, rough: 0.9, metal: 0.2 });
  if (!kit.matDefs.buff) kit.defMat('buff', kit.matDefs.dBrick);

  kit.defMat('dSackB', { tex: 'cloth', color: 0x86836f, scale: 7, rough: 1, normal: 0.6 }); kit.defMat('dHay', { tex: 'sand', color: 0x8f8058, scale: 0.6, rough: 1, normal: 1.6 }); kit.defMat('dCore', { noShadow: true, color: 0x1c1812, rough: 1 });
  const solid = (x, y, z) => { const a = W.hash.get(W.key(Math.floor(x / W.cs), Math.floor(z / W.cs))); return !!a && a.some((b) => x > b.min[0] && x < b.max[0] && y > b.min[1] && y < b.max[1] && z > b.min[2] && z < b.max[2]); };
  const inB = (x, z) => x > B[0] && x < B[2] && z > B[1] && z < B[3];
  const outdoors = (x, y, z) => { if (!inB(x, z) || solid(x, y, z)) return false; for (let h = y; h < y + 7; h += 0.14) if (solid(x, h, z)) return false; return true; };

  // ── collect wall faces ── {ax: along axis (0|2), a0, a1, c: plane, n: outward sign, y0, y1, holes}
  const faces = [];
  const addFaces = (x0, y0, z0, x1, y1, z1, holes, mat, only) => {
    for (const ax of only !== undefined ? [only] : [0, 2]) for (const n of [-1, 1]) {
      const c = ax === 0 ? (n < 0 ? z0 : z1) : (n < 0 ? x0 : x1); faces.push({ ax, a0: ax === 0 ? x0 : z0, a1: ax === 0 ? x1 : z1, c, n, y0, y1, holes, mat });
    }
  };
  const loose = [];
  for (const e of entities) {
    if (e.type === 'wall') {
      const [ax, az] = e.from, [bx, bz] = e.to, t = (e.t ?? 0.3) / 2, y = e.y || 0, along = Math.abs(az - bz) < 1e-6 ? 0 : 2, s0 = along ? az : ax, s1 = along ? bz : bx, sg = Math.sign(s1 - s0) || 1;
      const holes = (e.openings || []).map((o) => { const c = s0 + sg * o.at, w = o.w ?? 1.4, oy = y + (o.y ?? (o.kind === 'window' ? 1.1 : 0)), oh = o.h ?? (o.kind === 'window' ? 1.1 : 2.4); return [c - w / 2, c + w / 2, oy, oy + oh, o.kind]; });
      const lo = Math.min(s0, s1), hi = Math.max(s0, s1);
      if (along === 0) addFaces(lo, y, az - t, hi, y + (e.h ?? 4), az + t, holes, e.mat, 0); else addFaces(ax - t, y, lo, ax + t, y + (e.h ?? 4), hi, holes, e.mat, 2);
    } else if (e.type === 'box' && e.mat && e.layer !== 'visual') {
      const [x0, y0, z0] = e.min, [x1, y1, z1] = e.max, w = x1 - x0, h = y1 - y0, d = z1 - z0;
      if (FACADE.has(e.mat) && h >= 2.6 && Math.max(w, d) >= 1.5) addFaces(x0, y0, z0, x1, y1, z1, [], e.mat);
      else if (h >= 0.7 && h <= 3.7 && Math.min(w, d) >= 0.7 && Math.max(w, d) <= 9) loose.push(e);
    }
  }
  // box in face space: a = along, y, p = distance out from the wall
  const put = (f, a0, a1, y0, y1, p0, p1, mat) => { const lo = f.c + f.n * p0, hi = f.c + f.n * p1; if (f.ax === 0) kit.box(a0, y0, Math.min(lo, hi), a1, y1, Math.max(lo, hi), mat, { collide: false }); else kit.box(Math.min(lo, hi), y0, a0, Math.max(lo, hi), y1, a1, mat, { collide: false }); };
  const at = (f, a, p) => (f.ax === 0 ? [a, f.c + f.n * p] : [f.c + f.n * p, a]);
  const pipe = (f, a0, a1, y, p, r, mat = 'dPipe') => { const g = new THREE.CylinderGeometry(r, r, a1 - a0, 10); if (f.ax === 0) g.rotateZ(Math.PI / 2); else g.rotateX(Math.PI / 2); const [x, z] = at(f, (a0 + a1) / 2, p); g.translate(x, y, z); kit.put(g, mat); };
  const riser = (f, a, y0, y1, p, r, mat = 'dPipe') => { const [x, z] = at(f, a, p); kit.cyl(x, z, r, y0, y1, mat, { seg: 10 }); for (let y = y0 + 0.5; y < y1; y += 2.1) { kit.cyl(x, z, r * 1.35, y, y + 0.07, mat, { seg: 10 }); put(f, a - 0.02, a + 0.02, y + 0.01, y + 0.06, 0, p, 'dIron'); } };
  const clear = (f, a0, a1, y0, y1) => { for (let a = a0; a <= a1 + 1e-6; a += Math.max(0.2, (a1 - a0) / 6)) for (let y = y0; y <= y1 + 1e-6; y += Math.max(0.2, (y1 - y0) / 4)) { const [x, z] = at(f, a, 0.17), [x2, z2] = at(f, a, -0.05); if (solid(x, y, z) || !solid(x2, y, z2)) return false; } return true; };

  const shutter = (f, a0, a1, y0, y1) => { // framed louvred leaf lying flat against the wall
    const s = 0.055; put(f, a0, a0 + s, y0, y1, 0.012, 0.055, 'dShutter'); put(f, a1 - s, a1, y0, y1, 0.012, 0.055, 'dShutter');
    for (const y of [y0, (y0 + y1) / 2 - s / 2, y1 - s]) put(f, a0 + s, a1 - s, y, y + s, 0.012, 0.053, 'dShutter');
    for (let y = y0 + s + 0.012; y < y1 - s - 0.03; y += 0.088) if (Math.abs(y - (y0 + y1) / 2) > 0.05) put(f, a0 + s, a1 - s, y, y + 0.055, 0.012, 0.04, 'dShutter');
    put(f, a0 + s, a1 - s, y0 + s, y1 - s, 0.004, 0.026, 'dIron');
  };
  const window_ = (f, a, y, w, h, cols, rows, o = {}) => { // glazed, clearly not an opening
    const l = a - w / 2, r = a + w / 2, t = 0.05;
    put(f, l, r, y, y + h, -0.02, 0.012, 'dGlass');
    for (let i = 0; i <= cols; i++) { const x = l + (w * i) / cols, e = i === 0 || i === cols ? t : 0.022; put(f, x - e / 2, x + e / 2, y, y + h, 0, i === 0 || i === cols ? 0.05 : 0.034, 'dJoinery'); }
    for (let i = 0; i <= rows; i++) { const v = y + (h * i) / rows, e = i === 0 || i === rows ? t : 0.022; put(f, l, r, v - e / 2, v + e / 2, 0, i === 0 || i === rows ? 0.048 : 0.032, 'dJoinery'); }
    put(f, l - 0.14, r + 0.14, y - 0.13, y - 0.025, 0, 0.13, 'dStone'); put(f, l - 0.12, r + 0.12, y + h + 0.025, y + h + 0.23, 0, 0.06, 'dStone');
    if (!o.plain) { put(f, l - 0.12, l - 0.025, y - 0.025, y + h + 0.025, 0, 0.045, 'dStone'); put(f, r + 0.025, r + 0.12, y - 0.025, y + h + 0.025, 0, 0.045, 'dStone'); }
  };
  const overHole = (f, a0, a1, y0, y1, m = 0) => f.holes.some(([a, b, h0, h1]) => a1 > a - m && a0 < b + m && y1 > h0 - m && y0 < h1 + m);
  const lantern = (f, a, y) => { put(f, a - 0.04, a + 0.04, y + 0.1, y + 0.2, 0, 0.03, 'dIron'); put(f, a - 0.012, a + 0.012, y + 0.16, y + 0.185, 0.02, 0.15, 'dIron'); put(f, a - 0.05, a + 0.05, y - 0.13, y + 0.06, 0.075, 0.165, 'dLamp'); for (const s of [-1, 1]) for (const p of [0.068, 0.16]) put(f, a + s * 0.052 - 0.007, a + s * 0.052 + 0.007, y - 0.14, y + 0.08, p, p + 0.012, 'dIron'); put(f, a - 0.075, a + 0.075, y + 0.06, y + 0.085, 0.05, 0.19, 'dIron'); put(f, a - 0.065, a + 0.065, y - 0.155, y - 0.13, 0.06, 0.18, 'dIron'); };

  for (const f of faces) {
    // outdoor stretches
    const step = 0.4, runs = []; let s = null; const yTest = Math.min(f.y0 + 1.7, f.y1 - 0.3);
    for (let a = f.a0 + 0.02; a <= f.a1 + step; a += step) { const aa = Math.min(a, f.a1 - 0.02), [x, z] = at(f, aa, 0.35), ok = a <= f.a1 + step - 0.03 && outdoors(x, yTest, z); if (ok && s === null) s = aa; if ((!ok || aa >= f.a1 - 0.021) && s !== null) { const e = ok ? aa : aa - step; if (e - s > 0.8) runs.push([s <= f.a0 + 0.03 ? f.a0 : s, e >= f.a1 - 0.03 ? f.a1 : e]); s = null; } if (aa >= f.a1 - 0.021) break; }
    const H = f.y1 - f.y0, ground = f.y0 < 0.1, tall = f.y1 > 6.5;
    for (const [r0, r1] of runs) {
      const L = r1 - r0, doors = f.holes.filter((h) => h[2] - f.y0 < 0.35 && h[1] > r0 && h[0] < r1);
      if (ground && f.y0 > -0.1) { // plinth, broken at doorways; weeds along its foot
        let a = r0; for (const d of [...doors].sort((p, q) => p[0] - q[0])) { if (d[0] - 0.1 - a > 0.15) put(f, a, d[0] - 0.1, 0, 0.46, 0, 0.055, 'dPlinth'); a = Math.max(a, d[1] + 0.1); } if (r1 - a > 0.15) put(f, a, r1, 0, 0.46, 0, 0.055, 'dPlinth');
        for (let g = r0 + rand(); g < r1; g += (town ? 0.35 : 0.8) + rand() * rand() * 3.2) { if (overHole(f, g - 0.3, g + 0.3, 0, 0.3, 0.1)) continue; const [x, z] = at(f, g, 0.1 + rand() * 0.07), q = 0.13 + rand() * 0.2, sh = 0.6 + rand() * 0.5; for (let k = 0; k < 2; k++) { const t = rand() * 3.1, cx = Math.cos(t) * q * 0.6, cz = Math.sin(t) * q * 0.6; grass.add([x - cx, -0.01, z - cz], [cx * 2, 0, cz * 2], [0, q, 0], [0, 1, 0], sh * 0.62); } }
      }
      for (const h of f.holes) if (h[0] > r0 && h[1] < r1) { // real openings
        const w = h[1] - h[0];
        if (h[2] - f.y0 < 0.35) { put(f, h[0] - 0.24, h[1] + 0.24, h[3] + 0.1, h[3] + 0.36, 0, 0.075, 'dStone'); if (town) { const l = h[0] - 0.5; if (l > r0 + 0.1 && !overHole(f, l - 0.15, l + 0.15, h[3] - 0.5, h[3])) lantern(f, l, Math.min(2.25, h[3]) + f.y0); } }
        else { put(f, h[0] - 0.2, h[1] + 0.2, h[3] + 0.09, h[3] + 0.29, 0, 0.07, 'dStone'); put(f, h[0] - 0.18, h[1] + 0.18, h[2] - 0.2, h[2] - 0.085, 0, 0.15, 'dStone');
          if (town) for (const sd of [-1, 1]) { const a = sd < 0 ? h[0] - 0.11 - w / 2 : h[1] + 0.11, b = a + w / 2; if (a > r0 + 0.05 && b < r1 - 0.05 && !overHole(f, a, b, h[2], h[3], 0.02) && clear(f, a, b, h[2], h[3])) shutter(f, a, b, h[2], h[3]); } }
      }
      if (!ground && L > 1.5) put(f, r0, r1, f.y0 - 0.02, f.y0 + 0.15, 0, 0.075, 'dStone');                                     // string course between storeys
      // glazed windows on blank upper wall
      const w = town ? 1.05 : 2.3, h = town ? 1.55 : 1.7, pitch = town ? 3.1 : 4.4, rows = [];
      for (let y = Math.max(f.y0 + (ground ? 5.1 : 1.15), 4.9); y + h < f.y1 - 0.75; y += 3.4) rows.push(y);
      const n = Math.floor((L - 0.8) / pitch); if (n > 0) for (const y of rows) for (let i = 0; i < n; i++) {
        const a = r0 + (L - (n - 1) * pitch) / 2 + i * pitch, m = town ? w / 2 + 0.75 : w / 2 + 0.2; if (overHole(f, a - m - 0.6, a + m + 0.6, y - 0.3, y + h + 0.3) || !clear(f, a - m, a + m, y - 0.2, y + h + 0.25)) continue;
        window_(f, a, y, w, h, town ? 2 : 6, town ? 3 : 4, { plain: !town });
        if (town) for (const sd of [-1, 1]) { const b = a + sd * (w / 2 + 0.14 + w / 4); shutter(f, b - w / 4, b + w / 4, y, y + h); }
      }
      if (tall && L > 2) { // cornice, gutter, downpipes
        put(f, r0, r1, f.y1 - 0.34, f.y1 - 0.2, 0, 0.09, 'dStone'); put(f, r0, r1, f.y1 - 0.2, f.y1 - 0.02, 0, 0.172, 'dStone');
        if (L > 4) { const a = r0 + 0.35; let y = f.y1 - 0.3; const [x, z] = at(f, a, 0.12); while (y > 0.1 && !solid(x, y, z) && !overHole(f, a - 0.12, a + 0.12, y - 0.1, y, 0.1)) y -= 0.2; if (f.y1 - y > 2.5) riser(f, a, Math.max(0.05, y + 0.25), f.y1 - 0.2, 0.1, 0.05); }
      }
      if (!town && L > 5) {
        if (!ground || tall) for (let a = r0 + 0.3; a < r1; a += pitch) { const p = Math.min(a, r1 - 0.3), y0 = Math.max(f.y0, ground ? 0.46 : f.y0 + 0.15); if (!overHole(f, p - 0.3, p + 0.3, y0, f.y1, 0.05) && clear(f, p - 0.2, p + 0.2, y0 + 0.1, f.y1 - 0.5)) put(f, p - 0.22, p + 0.22, y0, f.y1 - 0.34, 0, 0.1, f.mat === 'buff' ? 'dBrick' : f.mat); } // piers
        if (ground && H > 3) { let k = 0; for (const [y, r] of [[3.35, 0.075], [3.58, 0.05]]) { const top = f.holes.every((q) => q[3] < y - 0.2 || q[1] < r0 || q[0] > r1); if (top && clear(f, r0 + 0.3, r1 - 0.3, y - 0.1, y + 0.1)) { pipe(f, r0 + 0.15, r1 - 0.15, y, 0.1, r); for (let a = r0 + 0.6; a < r1 - 0.4; a += 2.4) { put(f, a - 0.025, a + 0.025, y - r - 0.03, y + r + 0.02, 0, 0.1 + r * 0.3, 'dIron'); if (!k) pipe(f, a + 1.1, a + 1.17, y, 0.1, r * 1.5); } } k++; } }
        if (ground) for (let a = r0 + 1.7; a < r1 - 0.8; a += 9.3) if (!overHole(f, a - 0.3, a + 0.3, 0.8, 3.2, 0.1) && clear(f, a - 0.2, a + 0.2, 1, 3)) { put(f, a - 0.17, a + 0.17, 1.3, 1.78, 0, 0.12, 'dPipe'); put(f, a - 0.13, a + 0.13, 1.34, 1.74, 0.12, 0.128, 'dIron'); riser(f, a, 1.78, 3.25, 0.05, 0.02); } // junction box
      }
      if (town && L > 2.5 && ground && rand() < 0.34) { // ivy climbing from the foot of the wall
        const a = r0 + 0.8 + rand() * (L - 1.6), top = 2 + rand() * 3.2, spread = 0.9 + rand() * 1.2;
        for (let i = 0; i < 260; i++) { const t = Math.sqrt(rand()), y = t * top, sp = spread * (0.35 + 0.65 * Math.sin(t * 2.4)) * (1.05 - t * 0.55), b = a + (rand() + rand() - 1) * sp, q = 0.13 + rand() * 0.13; if (b < r0 + 0.1 || b > r1 - 0.1 || overHole(f, b - 0.15, b + 0.15, y - 0.1, y + q, 0.12)) continue; const [wx, wz] = at(f, b, -0.03); if (y > f.y1 - 0.2 && !solid(wx, y, wz)) continue; const p = 0.06 + rand() * 0.07, tl = (rand() - 0.5) * 0.09, [x, z] = at(f, b - q / 2, p), [x2, z2] = at(f, b + q / 2, p + tl); ivy.add([x, y, z], [x2 - x, 0, z2 - z], f.ax === 0 ? [0, q, f.n * tl] : [f.n * tl, q, 0], f.ax === 0 ? [0, 0.35, f.n * 0.94] : [f.n * 0.94, 0.35, 0], 0.24 + rand() * 0.3); }
      }
    }
  }

  // ── free-standing boxes ──
  const sack = (() => { const g = new THREE.SphereGeometry(1, 8, 5); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const q = (v, e) => Math.sign(v) * Math.abs(v) ** e; p.setXYZ(i, q(p.getX(i), 0.45), q(p.getY(i), 0.75), q(p.getZ(i), 0.5)); } g.computeVertexNormals(); return g; })();
  for (const e of loose) {
    const [x0, y0, z0] = e.min, [x1, y1, z1] = e.max, w = x1 - x0, h = y1 - y0, d = z1 - z0;
    if (LOOSE.has(e.mat)) { // stacked sacks / bales following the box's outline, bonded like brickwork
      const mat = e.mat === 'hay' ? 'dHay' : e.mat === 'slag' ? 'dSackB' : 'dSack', q = 0.17; kit.box(x0 + q, y0, z0 + q, x1 - q, y1 - q, z1 - q, 'dCore', { collide: false });
      const ph = 0.27, rowsN = Math.max(1, Math.round(h / ph)), rh = h / rowsN;
      const bag = (x, y, z, l, t, dep, turn) => { const g = sack.clone(); g.scale((l / 2) * 1.04, (t / 2) * 1.16, (dep / 2) * 1.02); g.rotateY((turn ? Math.PI / 2 : 0) + (rand() - 0.5) * 0.09); g.rotateZ((rand() - 0.5) * 0.05); g.translate(x, y, z); kit.put(g, mat); };
      for (let r = 0; r < rowsN; r++) { const y = y0 + (r + 0.5) * rh;
        for (const [len, turn] of [[w, false], [d, true]]) { const n = Math.max(1, Math.round(len / 0.78)), l = len / n; for (const s of [-1, 1]) for (let i = 0; i < n + (r % 2 ? 1 : 0); i++) { let a = (r % 2 ? i * l : (i + 0.5) * l), L = l; if (r % 2 && (i === 0 || i === n)) { L = l / 2; a = i === 0 ? l / 4 : len - l / 4; } const out = 0.2; if (turn) bag(s < 0 ? x0 + out : x1 - out, y, z0 + a, L, rh, 0.46, true); else bag(x0 + a, y, s < 0 ? z0 + out : z1 - out, L, rh, 0.46, false); } } }
      const nx = Math.max(1, Math.round((w - 0.5) / 0.78)), nz = Math.max(1, Math.round((d - 0.5) / 0.44)); if (w > 0.9 && d > 0.9) for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) bag(x0 + 0.25 + ((i + 0.5) * (w - 0.5)) / nx, y1 - rh * 0.45, z0 + 0.25 + ((k + 0.5) * (d - 0.5)) / nz, (w - 0.5) / nx, rh, (d - 0.5) / nz, false);
      continue;
    }
    if (e.round > 0.3 && y0 < 0.1) { const q = e.round * 0.28; kit.box(x0 + q, y0, z0 + q, x1 - q, y0 + e.round * 0.36, z1 - q, 'dPlinth', { collide: false }); } // vats sit on a footing
    const wood = WOOD.has(e.mat), metal = METAL.has(e.mat); if ((!wood && !metal) || (e.round || 0) > 0.16) continue;   // rounded vats and tanks stay smooth
    const mat = wood ? 'dFrame' : e.mat, t = wood ? 0.1 : 0.07, o = 0.022, bx = (a, b, c, dd, ee, ff) => kit.box(a, b, c, dd, ee, ff, mat, { collide: false });
    for (const [x, sx] of [[x0, -1], [x1, 1]]) for (const [z, sz] of [[z0, -1], [z1, 1]]) bx(Math.min(x + sx * o, x - sx * t), y0 + 0.004, Math.min(z + sz * o, z - sz * t), Math.max(x + sx * o, x - sx * t), y1 + o * 0.9, Math.max(z + sz * o, z - sz * t));
    for (const [y, s] of [[y0, 1], [y1, -1]]) { const a = Math.min(y - (s < 0 ? -o * 0.8 : -0.006), y + s * t), b = Math.max(y - (s < 0 ? -o * 0.8 : -0.006), y + s * t); for (const [z, sz] of [[z0, -1], [z1, 1]]) bx(x0 + t, a, Math.min(z + sz * o * 0.85, z - sz * 0.02), x1 - t, b, Math.max(z + sz * o * 0.85, z - sz * 0.02)); for (const [x, sx] of [[x0, -1], [x1, 1]]) bx(Math.min(x + sx * o * 0.85, x - sx * 0.02), a, z0 + t, Math.max(x + sx * o * 0.85, x - sx * 0.02), b, z1 - t); }
    if (wood) { // battens and a diagonal brace per bay
      const panel = (len, along, c, s) => { const n = Math.max(1, Math.round(len / 1.4)), bay = len / n; for (let i = 0; i < n; i++) { const m = (i + 0.5) * bay, dl = Math.hypot(bay - 2 * t, h - 2 * t), an = Math.atan2(h - 2 * t, bay - 2 * t) * (i % 2 ? -1 : 1); const g = new THREE.BoxGeometry(dl, 0.085, 0.026); g.rotateZ(an); if (along === 2) g.rotateY(-Math.PI / 2); along === 0 ? g.translate(x0 + m, y0 + h / 2, c + s * 0.005) : g.translate(c + s * 0.005, y0 + h / 2, z0 + m); kit.put(g, mat); if (i) { const q = i * bay; along === 0 ? bx(x0 + q - t / 2, y0 + t, Math.min(c, c + s * 0.0205), x0 + q + t / 2, y1 - t, Math.max(c, c + s * 0.0205)) : bx(Math.min(c, c + s * 0.0205), y0 + t, z0 + q - t / 2, Math.max(c, c + s * 0.0205), y1 - t, z0 + q + t / 2); } } };
      if (h > 0.9) { panel(w, 0, z0, -1); panel(w, 0, z1, 1); panel(d, 2, x0, -1); panel(d, 2, x1, 1); }
    } else if (h > 1.4) { // pressed ribs, like a container or steel cabinet
      const rib = (len, fn) => { const n = Math.floor((len - 2 * t - 0.1) / 0.24); for (let i = 0; i < n; i++) fn(t + 0.05 + ((i + 0.5) * (len - 2 * t - 0.1)) / n); };
      const m2 = (a, b, c, dd, ee, ff) => kit.box(a, b, c, dd, ee, ff, e.mat, { collide: false });
      rib(w, (q) => { m2(x0 + q - 0.05, y0 + t, z0 - 0.034, x0 + q + 0.05, y1 - t, z0 + 0.01); m2(x0 + q - 0.05, y0 + t, z1 - 0.01, x0 + q + 0.05, y1 - t, z1 + 0.034); });
      rib(d, (q) => { m2(x0 - 0.034, y0 + t, z0 + q - 0.05, x0 + 0.01, y1 - t, z0 + q + 0.05); m2(x1 - 0.01, y0 + t, z0 + q - 0.05, x1 + 0.034, y1 - t, z0 + q + 0.05); });
    }
  }

  // ── roofscape beyond the playable area (sits on / behind the perimeter walls, never inside the bounds) ──
  const roofMat = town ? 'slate' : 'roof', edge = entities.filter((e) => e.type === 'box' && e.mat && FACADE.has(e.mat) && e.max[1] >= 5.9 && (e.min[0] <= B[0] + 0.1 || e.max[0] >= B[2] - 0.1 || e.min[2] <= B[1] + 0.1 || e.max[2] >= B[3] - 0.1));
  for (const e of edge) {
    const w = e.max[0] - e.min[0], d = e.max[2] - e.min[2], along = w >= d ? 0 : 2, len = Math.max(w, d); if (len < 10) continue;
    const top = e.max[1], mid = along === 0 ? (e.min[2] + e.max[2]) / 2 : (e.min[0] + e.max[0]) / 2, ctr = along === 0 ? (B[1] + B[3]) / 2 : (B[0] + B[2]) / 2, sg = mid < ctr ? -1 : 1, inner = along === 0 ? (sg < 0 ? e.max[2] : e.min[2]) : (sg < 0 ? e.max[0] : e.min[0]);
    let a = along === 0 ? e.min[0] : e.min[2]; const end = a + len;
    while (a < end - 3) { let l = Math.min(end - a, 7 + rand() * 7); if (end - a - l < 4) l = end - a; const rise = town ? 3 + rand() * 1.6 : 1.6 + rand(), run = town ? 3.4 : 4, base = top + (town ? rand() * 1.3 : 0), c = a + l / 2;
      const P = (al, y, out) => (along === 0 ? [al, y, inner + sg * out] : [inner + sg * out, y, al]);
      const tri = [], q = (A, Bp, C, D) => tri.push(...A, ...Bp, ...C, ...A, ...C, ...D);
      const face = (pts, n) => { const v = pts.map((p) => new THREE.Vector3(...p)), nn = v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])); return nn.dot(n) < 0 ? [...pts].reverse() : pts; };
      const inN = along === 0 ? new THREE.Vector3(0, 1, -sg) : new THREE.Vector3(-sg, 1, 0), slab = (pts, n, mat) => { const f4 = face(pts, n); tri.length = 0; if (f4.length === 4) q(...f4); else tri.push(...f4.flat()); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(tri.slice(), 3)); g.computeVertexNormals(); kit.put(g, mat); };
      if (base > top) kit.box(...P(a, top, 0.02).map((v, i) => Math.min(v, P(a + l, base, run)[i])), ...P(a, top, 0.02).map((v, i) => Math.max(v, P(a + l, base, run)[i])), e.mat, { collide: false });
      slab([P(a, base, -0.12), P(a + l, base, -0.12), P(a + l, base + rise, run), P(a, base + rise, run)], inN, roofMat);
      const al = along === 0 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
      for (const [x, s] of [[a + 0.01, -1], [a + l - 0.01, 1]]) slab([P(x, base, 0), P(x, base, run), P(x, base + rise, run)], al.clone().multiplyScalar(s), e.mat);
      const [cx, , cz] = P(a + l * (0.2 + rand() * 0.6), 0, run * 0.72), cw = town ? 0.45 : 0.6; // chimney or stack
      if (town) { kit.box(cx - cw, base, cz - cw, cx + cw, base + rise + 1.3, cz + cw, 'band', { collide: false }); kit.box(cx - cw - 0.08, base + rise + 1.15, cz - cw - 0.08, cx + cw + 0.08, base + rise + 1.36, cz + cw + 0.08, 'dStone', { collide: false }); for (const s of [-0.2, 0.2]) kit.cyl(cx + s, cz, 0.12, base + rise + 1.36, base + rise + 1.85, 'dSack', { seg: 10, rTop: 0.1 }); }
      else if (rand() < 0.45) { kit.cyl(cx, cz, 0.7, base, base + 9 + rand() * 6, 'buff', { seg: 18, rTop: 0.5 }); }
      if (town && l > 6) { const [wx, , wz] = P(c, 0, run * 0.36), y = base + rise * 0.3, hw = 0.6; kit.box(wx - hw, y, wz - hw, wx + hw, y + 1.35, wz + hw, 'dJoinery', { collide: false }); kit.box(wx - hw - 0.1, y + 1.35, wz - hw - 0.1, wx + hw + 0.1, y + 1.47, wz + hw + 0.1, 'slate', { collide: false }); const gx = along === 0 ? 0.42 : hw + 0.012, gz = along === 0 ? hw + 0.012 : 0.42; kit.box(wx - gx, y + 0.35, wz - gz, wx + gx, y + 1.2, wz + gz, 'dGlass', { collide: false }); }
      a += l; }
  }
  for (const c of [grass, ivy]) { const m = c.mesh(); if (m) kit.extras.push(m); }
}
