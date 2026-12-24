// Loads the authored soldier (assets/chars/soldier.glb — Mixamo "Vanguard") and refits it to the game's own
// skeleton, so the procedural animation in character.js drives it unchanged.
//
// The game rig's rest pose is: standing, arms and legs straight down, every bone unrotated, facing -Z, +X = right.
// The file's bind pose is a T-pose. Rather than re-posing vertices (which would skin the shoulders twice), each game
// bone gets a rigid 'refit' transform D (T-pose -> rest pose) folded into its inverse bind matrix:
//     skin matrix = boneWorld · T(-rest) · D
// Finger bones are baked into a closed grip and then follow the hand bone.
import * as THREE from 'three';

export const CHAR_HEIGHT = 1.8;                       // metres, boots to helmet
const URL_GLB = new URL('../assets/chars/soldier.glb', import.meta.url);
const SIDES = [['Right', 1], ['Left', -1]];
const CORE = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head'];
const LIMB = ['Shoulder', 'Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot', 'ToeBase'];
export const BONE_NAMES = [...CORE, ...SIDES.flatMap(([S]) => LIMB.map((l) => S + l))];
export const PARENT = { Hips: null, Spine: 'Hips', Spine1: 'Spine', Spine2: 'Spine1', Neck: 'Spine2', Head: 'Neck' };
for (const [S] of SIDES) Object.assign(PARENT, { [`${S}Shoulder`]: 'Spine2', [`${S}Arm`]: `${S}Shoulder`, [`${S}ForeArm`]: `${S}Arm`, [`${S}Hand`]: `${S}ForeArm`, [`${S}UpLeg`]: 'Hips', [`${S}Leg`]: `${S}UpLeg`, [`${S}Foot`]: `${S}Leg`, [`${S}ToeBase`]: `${S}Foot` });

const COMP = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

function parseGLB(buf) {
  const dv = new DataView(buf), jl = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jl))), base = 28 + jl;
  const accessor = (i) => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView], A = COMP[a.componentType], n = SIZE[a.type];
    const off = base + (v.byteOffset || 0) + (a.byteOffset || 0), stride = v.byteStride || n * A.BYTES_PER_ELEMENT, out = new A(a.count * n);
    const get = { 5121: (o) => dv.getUint8(o), 5123: (o) => dv.getUint16(o, true), 5125: (o) => dv.getUint32(o, true), 5126: (o) => dv.getFloat32(o, true) }[a.componentType];
    for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) out[k * n + c] = get(off + k * stride + c * A.BYTES_PER_ELEMENT);
    return out;
  };
  const image = (i) => { const m = json.images[i], v = json.bufferViews[m.bufferView]; return new Blob([new Uint8Array(buf, base + (v.byteOffset || 0), v.byteLength)], { type: m.mimeType }); };
  return { json, accessor, image };
}

const about = (p, q) => new THREE.Matrix4().makeTranslation(p.x, p.y, p.z).multiply(new THREE.Matrix4().makeRotationFromQuaternion(q)).multiply(new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));

function build(buf) {
  const { json, accessor, image } = parseGLB(buf);
  const skin = json.skins[0], ibm = accessor(skin.inverseBindMatrices);
  const names = skin.joints.map((n) => json.nodes[n].name.replace(/^mixamorig:?/, ''));
  // file space (cm, Z up, facing -Y or +Y) -> game space (m, Y up, facing -Z)
  const body = json.meshes.find((m) => /mesh/i.test(m.name)).primitives[0], maxZ = json.accessors[body.attributes.POSITION].max[2];
  const k = CHAR_HEIGHT / maxZ;
  const A = new THREE.Matrix4().makeRotationX(-Math.PI / 2).scale(new THREE.Vector3(k, k, k));
  const at = (name) => new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().fromArray(ibm, names.indexOf(name) * 16).invert()).applyMatrix4(A);
  if (at('LeftToeBase').z > at('LeftFoot').z) A.premultiply(new THREE.Matrix4().makeRotationY(Math.PI));
  const P = {}; names.forEach((n) => (P[n] = at(n)));

  // refit transforms: straighten arms and legs to hang along -Y
  const D = {}, rest = {}, down = new THREE.Vector3(0, -1, 0);
  for (const n of CORE) { D[n] = new THREE.Matrix4(); rest[n] = P[n].clone(); }
  const straighten = (chain, tip) => { // chain of bone names, each aligned to -Y; `tip` closes the last one (null = keep its orientation)
    chain.forEach((n, i) => {
      const origin = i ? P[n].clone().applyMatrix4(D[chain[i - 1]]) : P[n].clone();
      const next = i + 1 < chain.length ? P[chain[i + 1]] : tip;
      const q = next ? new THREE.Quaternion().setFromUnitVectors(next.clone().sub(P[n]).normalize(), down) : new THREE.Quaternion();
      D[n] = new THREE.Matrix4().makeTranslation(origin.x, origin.y, origin.z).multiply(new THREE.Matrix4().makeRotationFromQuaternion(q)).multiply(new THREE.Matrix4().makeTranslation(-P[n].x, -P[n].y, -P[n].z));
      rest[n] = origin;
    });
  };
  for (const [S] of SIDES) {
    D[`${S}Shoulder`] = new THREE.Matrix4(); rest[`${S}Shoulder`] = P[`${S}Shoulder`].clone();
    straighten([`${S}Arm`, `${S}ForeArm`, `${S}Hand`], P[`${S}HandMiddle1`]);
    straighten([`${S}UpLeg`, `${S}Leg`, `${S}Foot`], null);
    D[`${S}ToeBase`] = D[`${S}Foot`].clone(); rest[`${S}ToeBase`] = P[`${S}ToeBase`].clone().applyMatrix4(D[`${S}Foot`]);
  }

  // finger curl (T-pose, palms down): chains of rotations about the knuckles
  const curl = {};
  const Z = new THREE.Vector3(0, 0, 1), Y = new THREE.Vector3(0, 1, 0);
  for (const [S, sx] of SIDES) for (const F of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) {
    let M = new THREE.Matrix4();
    const ang = F === 'Thumb' ? [0.25, 0.35, 0.3, 0] : S === 'Right' && F === 'Index' ? [0.45, 0.55, 0.3, 0] : S === 'Right' ? [1.05, 1.25, 0.7, 0] : [0.75, 0.95, 0.6, 0];
    ang.forEach((a, i) => {
      const n = `${S}Hand${F}${i + 1}`; if (!P[n]) return;
      const q = new THREE.Quaternion().setFromAxisAngle(Z, -sx * a);
      if (F === 'Thumb') q.setFromAxisAngle(Y, -sx * a * 0.6).multiply(new THREE.Quaternion().setFromAxisAngle(Z, -sx * a * 0.9));
      M = M.clone().multiply(about(P[n], q)); curl[n] = M;
    });
  }

  const slot = names.map((n) => { let b = n.replace(/(Hand)(Thumb|Index|Middle|Ring|Pinky)\d$/, '$1').replace(/Toe_End$/, 'ToeBase').replace(/HeadTop_End$/, 'Head'); return BONE_NAMES.indexOf(b); });
  const N3 = new THREE.Matrix3().getNormalMatrix(A), parts = {};
  for (const mesh of json.meshes) {
    const pr = mesh.primitives[0], at2 = pr.attributes, pos = accessor(at2.POSITION), nor = accessor(at2.NORMAL), uv = accessor(at2.TEXCOORD_0), J = accessor(at2.JOINTS_0), W = accessor(at2.WEIGHTS_0);
    const n = pos.length / 3, v = new THREE.Vector3(), t = new THREE.Vector3(), nn = new THREE.Vector3(), si = new Uint8Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      v.fromArray(pos, i * 3).applyMatrix4(A); nn.fromArray(nor, i * 3).applyMatrix3(N3).normalize();
      const p2 = new THREE.Vector3(), n2 = new THREE.Vector3(), acc = new Map(); let sum = 0;
      for (let c = 0; c < 4; c++) {
        const w = W[i * 4 + c]; if (!w) continue; sum += w;
        const M = curl[names[J[i * 4 + c]]];
        t.copy(v); if (M) t.applyMatrix4(M); p2.addScaledVector(t, w);
        t.copy(nn); if (M) t.transformDirection(M); n2.addScaledVector(t, w);
        const b = slot[J[i * 4 + c]]; acc.set(b, (acc.get(b) || 0) + w);
      }
      p2.multiplyScalar(1 / sum).toArray(pos, i * 3); n2.normalize().toArray(nor, i * 3);
      let c = 0; for (const [b, w] of acc) { si[i * 4 + c] = b; sw[i * 4 + c++] = w / sum; }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    g.setIndex(new THREE.BufferAttribute(accessor(pr.indices), 1));
    parts[/visor/i.test(mesh.name) ? 'visor' : 'body'] = g;
  }
  const inverses = BONE_NAMES.map((n) => new THREE.Matrix4().makeTranslation(-rest[n].x, -rest[n].y, -rest[n].z).multiply(D[n]));
  return { names: BONE_NAMES, parts, rest, inverses, images: { normal: image(0), diffuse: image(1) } };
}

export let CHAR = null;
let pending = null;
/** Must resolve before the first SoldierModel / Viewmodel is built. */
export function loadCharacter() {
  return (pending ||= (async () => {
    let buf;
    if (URL_GLB.protocol === 'file:') { const fs = await import(/* @vite-ignore */ 'node:fs'); const b = fs.readFileSync(URL_GLB); buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } // node tools
    else { const r = await fetch(URL_GLB); if (!r.ok) throw new Error(`soldier model: HTTP ${r.status}`); buf = await r.arrayBuffer(); }
    const c = build(buf);
    if (typeof createImageBitmap === 'function') {
      const tex = async (blob, srgb) => { const t = new THREE.Texture(await createImageBitmap(blob)); t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; };
      [c.map, c.normalMap] = await Promise.all([tex(c.images.diffuse, true), tex(c.images.normal, false)]);
    }
    delete c.images;
    return (CHAR = c);
  })().catch((e) => { pending = null; throw e; }));
}
