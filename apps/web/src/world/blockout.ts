/**
 * TEMPORARY blockout store (until store.glb + lightmaps exist, CLAUDE.md §20 stage 3).
 *
 * Built from public/assets/blockout/parts.json, which content/tools/export_web.py writes from the
 * same content/blender/store_model.py that Blender builds from, so the web blockout and the Blender
 * scene share one layout. Geometry is merged per material (one draw call per material), with
 * metric world-projected UVs and the CC0-derived PBR maps of material_specs.py.
 * Lighting here is one directional + one hemisphere light: NOT the final baked look.
 */
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  LinearMipmapLinearFilter,
  Mesh,
  MeshStandardMaterial,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  TextureLoader,
  type Texture,
} from 'three/webgpu';

export interface BlockoutMaterial {
  size: [number, number];
  roughSize: [number, number];
  metal: number;
  shader: 'principled' | 'glass' | 'emissive';
  color?: string;
  roughRange?: [number, number];
  emissive?: { strength: number; rgb?: [number, number, number]; hex?: string };
  albedo?: string;
  rough?: string;
  normal?: string;
  alpha?: string;
}

export interface BlockoutParts {
  materials: Record<string, BlockoutMaterial>;
  boxes: Record<string, number[]>;
  cyls: Record<string, number[]>;
  texts: { m: number[]; text: string; height: number; mat: string }[];
}

const BASE = '/assets/blockout/';
/** Materials that cast shadows from the (temporary) overhead directional light. */
const CASTERS = new Set([
  'gondola_paint',
  'gondola_back',
  'gondola_dark',
  'price_rail',
  'chiller_body',
  'chiller_interior',
  'chiller_trim',
  'checkout_body',
  'wood_veneer',
  'crate_plastic',
  'crate_wood',
  'crate_wood_b',
  'plastic_dark',
  'bumper',
  'brushed_steel',
  'basket_plastic',
  'chrome',
]);
const NO_RECEIVE = new Set(['led_diffuser', 'chiller_led', 'screen_glow', 'glass', 'acrylic']);

// ------------------------------------------------------------------------------------------------
// geometry

class Builder {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  idx: number[] = [];
  vert(p: number[], n: number[], u: number, v: number): number {
    this.pos.push(p[0]!, p[1]!, p[2]!);
    this.nor.push(n[0]!, n[1]!, n[2]!);
    this.uv.push(u, v);
    return this.pos.length / 3 - 1;
  }
  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    const n = this.pos.length / 3;
    g.setIndex(
      new BufferAttribute(n > 65535 ? new Uint32Array(this.idx) : new Uint16Array(this.idx), 1),
    );
    g.computeBoundingSphere();
    return g;
  }
}

/** Applies a row-major 3x4 matrix. */
const xf = (m: number[], o: number, x: number, y: number, z: number): number[] => [
  m[o]! * x + m[o + 1]! * y + m[o + 2]! * z + m[o + 3]!,
  m[o + 4]! * x + m[o + 5]! * y + m[o + 6]! * z + m[o + 7]!,
  m[o + 8]! * x + m[o + 9]! * y + m[o + 10]! * z + m[o + 11]!,
];
const dir = (m: number[], o: number, x: number, y: number, z: number): number[] => {
  const v = [
    m[o]! * x + m[o + 1]! * y + m[o + 2]! * z,
    m[o + 4]! * x + m[o + 5]! * y + m[o + 6]! * z,
    m[o + 8]! * x + m[o + 9]! * y + m[o + 10]! * z,
  ];
  const l = Math.hypot(v[0]!, v[1]!, v[2]!) || 1;
  return [v[0]! / l, v[1]! / l, v[2]! / l];
};
const dot = (a: number[], b: number[]): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;

// face: normal axis (0..2), sign
const FACES: [number, number][] = [
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [2, 1],
  [2, -1],
];

function addBox(b: Builder, a: number[], o: number, sw: number, sh: number): void {
  const s = [a[o + 12]! / 2, a[o + 13]! / 2, a[o + 14]! / 2];
  for (const [ax, sg] of FACES) {
    const u = (ax + 1) % 3;
    const v = (ax + 2) % 3;
    const ln = [0, 0, 0];
    ln[ax] = sg;
    const n = dir(a, o, ln[0]!, ln[1]!, ln[2]!);
    // world tangent axes of the face; for walls, V = the axis closest to world up
    const lu = [0, 0, 0];
    lu[u] = 1;
    const lv = [0, 0, 0];
    lv[v] = 1;
    let U = dir(a, o, lu[0]!, lu[1]!, lu[2]!);
    let V = dir(a, o, lv[0]!, lv[1]!, lv[2]!);
    if (Math.abs(n[1]!) < 0.7 && Math.abs(U[1]!) > Math.abs(V[1]!)) [U, V] = [V, U];
    if (Math.abs(n[1]!) < 0.7 && V[1]! < 0) V = V.map((c) => -c);
    const corners: number[][] = [];
    for (const [cu, cv] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      const l = [0, 0, 0];
      l[ax] = sg * s[ax]!;
      l[u] = cu! * s[u]!;
      l[v] = cv! * s[v]!;
      corners.push(xf(a, o, l[0]!, l[1]!, l[2]!));
    }
    const i0 = b.pos.length / 3;
    for (const p of corners) b.vert(p, n, dot(p, U) / sw, dot(p, V) / sh);
    // winding: (u x v) . n > 0 for sg = +1
    if (sg > 0) b.idx.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
    else b.idx.push(i0, i0 + 2, i0 + 1, i0, i0 + 3, i0 + 2);
  }
}

function addCyl(b: Builder, a: number[], o: number, sw: number, sh: number): void {
  const r = a[o + 12]!;
  const len = a[o + 13]!;
  const seg = Math.max(3, a[o + 14]!);
  const i0 = b.pos.length / 3;
  for (let i = 0; i <= seg; i++) {
    const t = (i / seg) * Math.PI * 2;
    const c = Math.cos(t);
    const s = Math.sin(t);
    const n = dir(a, o, c, 0, s);
    for (const y of [-len / 2, len / 2]) b.vert(xf(a, o, c * r, y, s * r), n, (t * r) / sw, y / sh);
  }
  for (let i = 0; i < seg; i++) {
    const k = i0 + i * 2;
    b.idx.push(k, k + 1, k + 3, k, k + 3, k + 2);
  }
  for (const sg of [1, -1]) {
    const n = dir(a, o, 0, sg, 0);
    const c0 = b.vert(xf(a, o, 0, (sg * len) / 2, 0), n, 0, 0);
    for (let i = 0; i <= seg; i++) {
      const t = (i / seg) * Math.PI * 2;
      b.vert(
        xf(a, o, Math.cos(t) * r, (sg * len) / 2, Math.sin(t) * r),
        n,
        (Math.cos(t) * r) / sw,
        (Math.sin(t) * r) / sh,
      );
    }
    for (let i = 0; i < seg; i++) {
      if (sg > 0) b.idx.push(c0, c0 + 2 + i, c0 + 1 + i);
      else b.idx.push(c0, c0 + 1 + i, c0 + 2 + i);
    }
  }
}

// ------------------------------------------------------------------------------------------------
// materials

const loader = new TextureLoader();
function tex(path: string, color: boolean, repeat: [number, number] = [1, 1]): Texture {
  const t = loader.load(BASE + path);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = color ? SRGBColorSpace : NoColorSpace;
  t.anisotropy = 8;
  t.minFilter = LinearMipmapLinearFilter;
  t.repeat.set(repeat[0], repeat[1]);
  return t;
}

function makeMaterial(key: string, m: BlockoutMaterial): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ name: `blockout_${key}` });
  const rr: [number, number] = [m.size[0] / m.roughSize[0], m.size[1] / m.roughSize[1]];
  if (m.albedo) mat.map = tex(m.albedo, true);
  else if (m.color) mat.color = new Color(m.color);
  if (m.rough) {
    mat.roughnessMap = tex(m.rough, false, rr);
    // polished floor tile: the map scaled down so the LED lines read as soft streaks in the store
    // environment (rule 6, low-tier reflection; SSR/planar comes with stage 4 post)
    mat.roughness = key === 'floor_tile' ? 0.55 : 1;
  } else mat.roughness = m.roughRange ? (m.roughRange[0] + m.roughRange[1]) / 2 : 0.6;
  if (m.normal) {
    mat.normalMap = tex(m.normal, false);
    mat.normalScale.set(1, 1);
  }
  mat.metalness = m.metal;
  if (m.alpha) {
    mat.alphaMap = tex(m.alpha, false);
    mat.alphaTest = 0.5;
    mat.side = DoubleSide;
  }
  if (m.shader === 'glass') {
    mat.map = null;
    mat.color = new Color(m.color ?? '#eef5f2');
    mat.transparent = true;
    mat.opacity = key === 'glass' ? 0.12 : 0.2;
    mat.depthWrite = false;
    mat.roughness = 0.04;
    mat.roughnessMap = null;
    mat.metalness = 0;
  }
  if (m.shader === 'emissive' && m.emissive) {
    const e = m.emissive;
    mat.emissive = e.hex ? new Color(e.hex) : new Color(...(e.rgb ?? [1, 1, 1]));
    // Blender radiance units -> display: calibrated by eye against AgX at exposure 1 (stage 4 redoes it)
    mat.emissiveIntensity = e.strength * (e.hex ? 0.9 : 0.28);
  }
  return mat;
}

// ------------------------------------------------------------------------------------------------
// text (hanging signs, lane numbers, door signs): one canvas atlas, one mesh

async function buildTexts(
  texts: BlockoutParts['texts'],
  parts: BlockoutParts,
): Promise<Mesh | null> {
  if (!texts.length || typeof document === 'undefined') return null;
  const font = new FontFace('HavasSign', 'url(/assets/fonts/pt-sans-bold.woff)');
  try {
    document.fonts.add(await font.load());
  } catch {
    /* fall back to the system sans */
  }
  const px = 96;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  ctx.font = `${px}px HavasSign, sans-serif`;
  const widths = texts.map((t) => Math.ceil(ctx.measureText(t.text).width) + 8);
  const W = 2048;
  const rows: { x: number; y: number }[] = [];
  let x = 0;
  let y = 0;
  const rowH = Math.ceil(px * 1.25);
  for (const w of widths) {
    if (x + w > W) {
      x = 0;
      y += rowH;
    }
    rows.push({ x, y });
    x += w;
  }
  canvas.width = W;
  canvas.height = 1 << Math.ceil(Math.log2(y + rowH));
  ctx.font = `${px}px HavasSign, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  texts.forEach((t, i) => ctx.fillText(t.text, rows[i]!.x + 4, rows[i]!.y + rowH / 2));
  const b = new Builder();
  texts.forEach((t, i) => {
    const w = (widths[i]! / px) * t.height;
    const h = (rowH / px) * t.height;
    const { x: rx, y: ry } = rows[i]!;
    const u0 = rx / W;
    const u1 = (rx + widths[i]!) / W;
    const v0 = 1 - (ry + rowH) / canvas.height;
    const v1 = 1 - ry / canvas.height;
    const n = dir(t.m, 0, 0, 0, 1);
    const i0 = b.pos.length / 3;
    b.vert(xf(t.m, 0, -w / 2, -h / 2, 0.0005), n, u0, v0);
    b.vert(xf(t.m, 0, w / 2, -h / 2, 0.0005), n, u1, v0);
    b.vert(xf(t.m, 0, w / 2, h / 2, 0.0005), n, u1, v1);
    b.vert(xf(t.m, 0, -w / 2, h / 2, 0.0005), n, u0, v1);
    b.idx.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
  });
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  const base = parts.materials['sign_text'];
  const mat = new MeshStandardMaterial({
    map,
    color: new Color(base?.color ?? '#ffffff'),
    roughness: 0.35,
    alphaTest: 0.4,
    transparent: false,
  });
  const mesh = new Mesh(b.build(), mat);
  mesh.name = 'blockout_texts';
  mesh.receiveShadow = true;
  return mesh;
}

// ------------------------------------------------------------------------------------------------

export interface Blockout {
  group: Group;
  meshes: number;
  triangles: number;
}

export async function loadBlockout(): Promise<Blockout> {
  const res = await fetch(BASE + 'parts.json');
  if (!res.ok) throw new Error(`blockout parts.json: ${res.status}`);
  const parts = (await res.json()) as BlockoutParts;
  const group = new Group();
  group.name = 'blockout';
  let triangles = 0;
  let built = 0;
  for (const [key, m] of Object.entries(parts.materials)) {
    // short tasks only: the entry screen keeps animating while the shell is assembled
    if (++built % 6 === 0) await new Promise((r) => setTimeout(r, 0));
    const boxes = parts.boxes[key] ?? [];
    const cyls = parts.cyls[key] ?? [];
    if (!boxes.length && !cyls.length) continue;
    const b = new Builder();
    for (let o = 0; o < boxes.length; o += 15) addBox(b, boxes, o, m.size[0], m.size[1]);
    for (let o = 0; o < cyls.length; o += 15) addCyl(b, cyls, o, m.size[0], m.size[1]);
    const geo = b.build();
    const mesh = new Mesh(geo, makeMaterial(key, m));
    mesh.name = `blockout_${key}`;
    mesh.castShadow = CASTERS.has(key);
    mesh.receiveShadow = !NO_RECEIVE.has(key);
    mesh.matrixAutoUpdate = false;
    if (m.shader === 'glass') mesh.renderOrder = 5;
    group.add(mesh);
    triangles += b.idx.length / 3;
  }
  const texts = await buildTexts(parts.texts, parts);
  if (texts) group.add(texts);
  return { group, meshes: group.children.length, triangles };
}
