/**
 * Puts the catalog on the shelves (CLAUDE.md §8, stage 5): planogram -> blocks -> units, one
 * InstancedMesh per archetype and LOD, label atlas, price cards, contact shadows, produce piles.
 *
 * LOD per block (rebuilt only when the camera moved/turned noticeably):
 *   near  (< NEAR m): front row full detail, rows behind at LOD1
 *   mid   (< MID m):  front row LOD1 (+ the unit behind a gap)
 *   far:              one alpha-cut card per block (front print repeated facings x stack)
 * Produce stays mesh at all distances (LOD0 near, LOD1 beyond); crates get a mound under the top layer.
 * Per-unit realism (rule 8): seeded ±1.5 mm offset, ±1.5° yaw, columns pulled back, 1-2 gaps in some rows.
 */
import { effect } from '@preact/signals';
import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Frustum,
  Group,
  InstancedInterleavedBuffer,
  InstancedMesh,
  InterleavedBufferAttribute,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshStandardNodeMaterial,
  PlaneGeometry,
  Ray,
  Vector2,
  Vector3,
  type Material,
  type PerspectiveCamera,
  type Raycaster,
  type Scene,
  type WebGPURenderer,
} from 'three/webgpu';
import { float, normalWorld, vertexColor } from 'three/tsl';
import { probeIrradiance, probeWeight } from '../world/probes';
import { withEnvDiffuse } from '../world/envDiffuse';
import { addSceneNote, loadMark } from '../engine/debugNote';
import { onTierApplied, precompile } from '../engine/display';
import { qualityTier, TIERS } from '../engine/quality';
import { onFrame } from '../engine/frame';
import { highlightedIds } from '../state/ui';
import { ROW_GAP, UNIT_GAP, type PlanogramFile, type ShelvesFile } from '../world/shelves';
import { ARCHETYPES, type Archetype, type MeshData, type V3 } from './archetypes';
import { setPickImpl } from './index';
import { bodyColor, OIL, prepare, produceKey, type Prepared } from './atlasInputs';
import { buildSize, type AtlasEntry } from './labels/atlas';
import { loadAtlas, type LoadedAtlas } from './labels/load';
import {
  clearMaterial,
  contactMaterial,
  impostorMaterial,
  INSTANCE_ATTRS,
  INSTANCE_STRIDE,
  netMaterial,
  opaqueMaterial,
  produceDetail,
  produceMaterial,
  scanProduceMaterial,
  setAtlasTexture,
  setScanTextures,
  tagMaterial,
} from './materials';
import { moundColor, PRODUCE, tintRGB, vnoise, type ProduceLod, type ProduceMesh } from './produce';
import { fitToSize, loadProduceScans, type ProduceScans } from './produceScans';
import type { CatalogProduct, PromoLite } from './types';
import { fetchJson } from '../data/fetchJson';

export interface ProductWorldContext {
  scene: Scene;
  camera: PerspectiveCamera;
  renderer: WebGPURenderer;
  shelvesFile: ShelvesFile;
}

/** Product triangle budget at full density (the baked store glb takes ~300k of the 600k cap). The tier
 *  budget is TRI_BUDGET * density^1.5: high/medium 250k (~550k total), low 146k (~445k total). */
const TRI_BUDGET = 250_000;
/** Whole-frame triangle caps (store + products): §15 allows 600k; the low tier (weak phones) is held at
 *  440k. The product budget shrinks to what the loaded store geometry leaves (setStoreTriangles). */
const FRAME_TRIS: Record<keyof typeof TIERS, number> = {
  low: 440_000,
  medium: 580_000,
  high: 580_000,
};
/** Instanced price tags, impostor cards and other per-frame extras outside the product layers. */
const FRAME_MARGIN = 12_000;
let storeTris = 300_000;
let onStoreTris: (() => void) | null = null;
/** The store geometry currently in the scene (core, then + detail once it has streamed in). */
export function setStoreTriangles(n: number): void {
  storeTris = n;
  onStoreTris?.();
}
const NEAR0 = 2.8;
const MID0 = 6.0;
const PRODUCE_FAR = 22;
const MAX_ROWS_NEAR = 4;
const S = INSTANCE_STRIDE;
/** > 1024 so the instance matrices are an attribute, not a count-specialised uniform array. */
const MIN_LAYER_CAPACITY = 1100;
/** Stock closure colours (bottled water, oils, drinks). */
const CAPS = ['#2f5aa8', '#e8e6e0', '#b8352a', '#2d6a3a', '#d9b432', '#1e2a44', '#e8e6e0'];
/** Produce sold in knitted net bags (sRGB thread colours): every crate-wall (PW) crate of these types,
 *  and every other island crate, holds bags instead of a loose pile. */
const NET_BAGS: Record<string, string> = { onion: '#9c2a1c', potato: '#b8902a' };

/** Unit net bag (lathe along +Z, body z -1..1, radius 1): a full sausage body, gathered into a neck
 *  and a clipped tail at +Z. Instances scale it to (W/2, H/2, L/2). */
function netBagGeometry(): BufferGeometry {
  const pts: Vector2[] = [];
  for (let i = 0; i <= 12; i++) {
    const y = -1 + (i / 12) * 1.9;
    pts.push(new Vector2(Math.pow(Math.max(0, 1 - Math.pow(Math.abs(y), 2.6)), 1 / 2.6), y));
  }
  pts.push(new Vector2(0.34, 0.99), new Vector2(0.12, 1.07), new Vector2(0.07, 1.12));
  pts.push(new Vector2(0.11, 1.2), new Vector2(0.13, 1.27), new Vector2(0.0, 1.28));
  pts[0]!.x = 0.0;
  const g = new LatheGeometry(pts, 14);
  g.rotateX(Math.PI / 2);
  return g;
}

// ------------------------------------------------------------------------------------------------
// small utils

function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashStr(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}
const lin = (h: string | undefined, fb: string): V3 =>
  tintRGB(h && /^#[0-9a-f]{6}$/i.test(h) ? h : fb);

function getJson<T>(url: string): Promise<T> {
  return fetchJson<T>(url);
}

// ------------------------------------------------------------------------------------------------
// geometry

function archGeometry(m: MeshData): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(m.pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(m.nor), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(m.uv), 2));
  g.setAttribute('region', new BufferAttribute(new Float32Array(m.region), 1));
  const [a, b] = m.idx;
  const n = m.pos.length / 3;
  const Arr = n > 65535 ? Uint32Array : Uint16Array;
  g.setIndex(new BufferAttribute(new Arr([...a, ...b]), 1));
  g.addGroup(0, a.length, 0);
  if (b.length) g.addGroup(a.length, b.length, 1);
  return g;
}

function produceGeometry(m: ProduceMesh): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(m.pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(m.col), 4));
  g.setIndex(new BufferAttribute(new Uint16Array(m.idx), 1));
  if (m.nor && m.nor.length === m.pos.length)
    g.setAttribute('normal', new BufferAttribute(new Float32Array(m.nor), 3));
  else g.computeVertexNormals();
  return g;
}

/** Unit quad, v pointing down (atlas convention, flipY = false). */
function quadGeometry(): BufferGeometry {
  const g = new PlaneGeometry(1, 1);
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
  return g;
}

/** Dynamic instanced mesh with the interleaved per-instance data. */
class Layer {
  readonly mesh: InstancedMesh;
  readonly data: Float32Array;
  readonly mats: Float32Array;
  private readonly ib: InstancedInterleavedBuffer;
  count = 0;
  readonly tris: number;

  readonly capacity: number;

  constructor(geo: BufferGeometry, material: Material | Material[], capacity: number, name: string) {
    // three's InstanceNode keeps up to 1024 matrices (64 KB) in a uniform array sized to the instance count,
    // which bakes the count into the shader: every layer then compiled its own pipeline (cold-start
    // stalls of seconds). Past that size the matrices are a vertex attribute and all layers of a material
    // share one pipeline.
    capacity = Math.max(capacity, MIN_LAYER_CAPACITY);
    this.capacity = capacity;
    this.data = new Float32Array(capacity * S);
    this.ib = new InstancedInterleavedBuffer(this.data, S);
    this.ib.setUsage(DynamicDrawUsage);
    for (const [n, off] of INSTANCE_ATTRS)
      geo.setAttribute(n, new InterleavedBufferAttribute(this.ib, 4, off));
    this.mesh = new InstancedMesh(geo, material, capacity);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mats = this.mesh.instanceMatrix.array as Float32Array;
    this.mesh.name = name;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.tris = (geo.index ? geo.index.count : geo.getAttribute('position').count) / 3;
  }

  reset(): void {
    this.count = 0;
  }

  push(mats: Float32Array, data: Float32Array, i: number): boolean {
    if (this.count >= this.capacity) return false;
    this.mats.set(mats.subarray(i * 16, i * 16 + 16), this.count * 16);
    this.data.set(data.subarray(i * S, i * S + S), this.count * S);
    this.count++;
    return true;
  }

  commit(): void {
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.ib.needsUpdate = true;
  }
}

// ------------------------------------------------------------------------------------------------
// model

interface Kind {
  key: string;
  /** Packs: [near, far]; produce: [near, mid, far]. */
  lods: Layer[];
}

interface Block {
  productId: string;
  center: Vector3;
  radius: number;
  produce: boolean;
  /** Units ordered by row; rowStart[r] = first unit of row r. */
  u0: number;
  u1: number;
  rows: number;
  /** Bit per unit-row: front unit missing above this unit (show it at mid range). */
  low: boolean;
  kind: number;
  impostor: number; // index into impostor arrays, -1 if none
  /** Net bag shells of this block (produce in bags), [s0, s1) into the bag arrays. */
  s0: number;
  s1: number;
  /** For picking: world->local and the local box. */
  inv: Matrix4;
  bmin: Vector3;
  bmax: Vector3;
}

interface Units {
  n: number;
  mats: Float32Array;
  data: Float32Array;
  row: Uint8Array;
  behindGap: Uint8Array;
  block: Int32Array;
}

function growUnits(u: Units, need: number): void {
  if (need <= u.mats.length / 16) return;
  const cap = Math.max(need, Math.ceil((u.mats.length / 16) * 1.5));
  const g = (a: Float32Array, k: number): Float32Array => {
    const b = new Float32Array(cap * k);
    b.set(a);
    return b;
  };
  u.mats = g(u.mats, 16);
  u.data = g(u.data, S);
  const r = new Uint8Array(cap);
  r.set(u.row);
  u.row = r;
  const bg = new Uint8Array(cap);
  bg.set(u.behindGap);
  u.behindGap = bg;
  const bl = new Int32Array(cap);
  bl.set(u.block);
  u.block = bl;
}

// ------------------------------------------------------------------------------------------------

/** Data + label atlas, fetched/decoded while the store shell is still loading (no GPU work). */
export interface ProductPrefetch {
  prep: Prepared;
  atlas: LoadedAtlas;
  /** Photoscanned produce meshes + atlas (null: procedural produce only). */
  scans: ProduceScans | null;
}

let prefetched: Promise<ProductPrefetch> | null = null;
/** Started once (world/prefetch.ts calls it before the WebGPU init; the store load reuses it). */
export function prefetchProducts(shelvesFile: ShelvesFile): Promise<ProductPrefetch> {
  prefetched ??= prefetchProductsNow(shelvesFile);
  return prefetched;
}

async function prefetchProductsNow(shelvesFile: ShelvesFile): Promise<ProductPrefetch> {
  const scansP = loadProduceScans();
  const [catalog, planogram, promoFile] = await Promise.all([
    getJson<{ products: CatalogProduct[] }>('/data/catalog.json'),
    getJson<PlanogramFile>('/data/planogram.json'),
    getJson<{ promos: PromoLite[] }>('/data/promos.json').catch(() => ({
      promos: [] as PromoLite[],
    })),
  ]);
  loadMark('products-data');
  const prep = prepare(catalog, planogram, promoFile.promos, shelvesFile);
  if (prep.index.errors.length) console.warn('planogram errors', prep.index.errors.slice(0, 10));
  const mobile =
    typeof navigator !== 'undefined' &&
    navigator.maxTouchPoints > 0 &&
    Math.min(screen.width, screen.height) < 900;
  const [atlas, scans] = await Promise.all([
    loadAtlas(prep, mobile).then((a) => (loadMark('atlas-decoded'), a)),
    scansP.then((s) => (loadMark('scans-decoded'), s)),
  ]);
  loadMark(`atlas-${atlas.source}`);
  return { prep, atlas, scans };
}

let afterReadyTask: (() => void) | null = null;
/** Work deferred until the store is enterable (desktop: swap in the full-resolution label atlas). */
export function afterReady(): void {
  const t = afterReadyTask;
  afterReadyTask = null;
  t?.();
}

let early: {
  done: Promise<void>;
  ctx: (c: ProductWorldContext) => void;
  progress: { fn?: (f: number) => void };
} | null = null;

/** Starts the CPU unit build as soon as the product data is in, while the GPU device is still being
 *  created (§15 "kirish <= 6 s"); the pipeline compile waits for `loadProducts` to hand over the scene. */
export function startProductsEarly(shelvesFile: ShelvesFile): void {
  if (early) return;
  let resolveCtx!: (c: ProductWorldContext) => void;
  const ctxP = new Promise<ProductWorldContext>((r) => (resolveCtx = r));
  const progress: { fn?: (f: number) => void } = {};
  const done = buildAndCompile(shelvesFile, ctxP, undefined, (f) => progress.fn?.(f));
  done.catch(() => undefined); // surfaced in loadProducts
  early = { done, ctx: resolveCtx, progress };
}

export async function loadProducts(
  ctx: ProductWorldContext,
  pre?: ProductPrefetch,
  onProgress?: (f: number) => void,
): Promise<void> {
  if (!early) {
    // no early start (or it lost the race): build now; a later startProductsEarly is then a no-op
    const done = buildAndCompile(ctx.shelvesFile, Promise.resolve(ctx), pre, onProgress);
    early = { done, ctx: () => undefined, progress: {} };
    return done;
  }
  early.progress.fn = onProgress;
  early.ctx(ctx);
  return early.done;
}

async function buildAndCompile(
  shelvesFile: ShelvesFile,
  ctxP: Promise<ProductWorldContext>,
  pre?: ProductPrefetch,
  onProgress?: (f: number) => void,
): Promise<void> {
  const { prep, atlas, scans } = pre ?? (await prefetchProducts(shelvesFile));
  const { products, index, used, refSize, placed } = prep;
  const binsByKey = new Map(shelvesFile.bins.map((b) => [`${b.shelf}/${b.level}/${b.slot}`, b]));
  const tex = atlas.tex;

  // ---- kinds (one per archetype / produce shape), two LODs each
  const kinds: Kind[] = [];
  const kindOf = new Map<string, number>();
  const unitTotals = new Map<string, number>();
  for (const s of index.list) {
    const p = products.get(s.productId)!;
    const k = produceKey(p) ?? p.pack;
    unitTotals.set(
      k,
      (unitTotals.get(k) ?? 0) + s.item.facings * s.item.depth * (s.item.stack ?? 1),
    );
  }
  const prodMat = produceMaterial(scans?.albedo ?? null, scans?.cols, scans?.rows);
  const scanMat = scans ? scanProduceMaterial(scans.albedo, scans.nr) : null;
  const producePending: { kind: number; k: string; shape: (typeof PRODUCE)[string]; sz: V3 }[] = [];
  for (const [k, ps] of used) {
    const total = unitTotals.get(k) ?? 0;
    if (k.startsWith('p:')) {
      const shape = PRODUCE[k.slice(2)];
      if (!shape) continue;
      // piles: the unit count is only known once the crates are filled, the layers are made after that
      const sz = ps[0]!.size;
      kinds.push({ key: k, lods: [] });
      producePending.push({ kind: kinds.length - 1, k, shape, sz });
    } else {
      const a = ARCHETYPES[k];
      const ref = refSize.get(k);
      if (!a || !ref) continue;
      const mats: Material[] = [opaqueMaterial(tex, a.mat, ref[1])];
      if (a.mat.clear) mats.push(clearMaterial(a.mat));
      const m = mats.length > 1 ? mats : mats[0]!;
      kinds.push({
        key: k,
        lods: [
          new Layer(archGeometry(a.build(ref, 0)), m, Math.min(total, 2500), `pack-${k}-lod0`),
          new Layer(archGeometry(a.build(ref, 1)), m, Math.min(total, 9000), `pack-${k}-lod1`),
        ],
      });
    }
    kindOf.set(k, kinds.length - 1);
  }
  // everything is parented to `group`, which joins the scene only after its pipelines are compiled
  const group = new Group();
  group.name = 'products';

  // ---- units, blocks, tags, contact shadows, impostors
  const units: Units = {
    n: 0,
    mats: new Float32Array(16 * 4096),
    data: new Float32Array(S * 4096),
    row: new Uint8Array(4096),
    behindGap: new Uint8Array(4096),
    block: new Int32Array(4096),
  };
  const blocks: Block[] = [];
  const tagM: number[] = [];
  const tagD: number[] = [];
  const tagIds: string[] = [];
  const blobM: number[] = [];
  const blobD: number[] = [];
  const impM: number[] = [];
  const impD: number[] = [];
  const mound: ProduceMesh = { pos: [], col: [], idx: [] };
  const bagM: number[] = [];
  const bagD: number[] = [];

  const M = new Matrix4();
  const L = new Matrix4();
  const T = new Matrix4();
  const R = new Matrix4();
  const SC = new Matrix4();
  const tmpV = new Vector3();

  const pushUnit = (
    world: Matrix4,
    data: number[],
    row: number,
    behindGap: boolean,
    block: number,
  ): void => {
    growUnits(units, units.n + 1);
    world.toArray(units.mats, units.n * 16);
    units.data.set(data, units.n * S);
    units.row[units.n] = Math.min(255, row);
    units.behindGap[units.n] = behindGap ? 1 : 0;
    units.block[units.n] = block;
    units.n++;
  };

  let slotN = 0;
  for (const slot of index.list) {
    // stay responsive while loading (the player can already walk): short tasks only
    if (++slotN % 150 === 0) {
      onProgress?.((0.25 * slotN) / index.list.length);
      await new Promise((r) => setTimeout(r, 0));
    }
    const p = products.get(slot.productId);
    if (!p) continue;
    const shelf = index.shelves.get(slot.shelfId)!;
    const level = shelf.levels.find((l) => l.level === slot.level)!;
    const pk = produceKey(p);
    const kind = kindOf.get(pk ?? p.pack);
    if (kind === undefined) continue;
    const entry = atlas.entries.get(p.id);
    const rnd = mulberry32(hashStr(`${slot.shelfId}/${slot.level}/${slot.slot}`));
    const hl = 0;
    M.fromArray(slot.matrix);
    const bi = blocks.length;
    const u0 = units.n;
    const s0 = bagM.length / 16;
    const [w, h, d] = p.size;
    const facings = slot.item.facings;
    const rows = slot.item.depth;
    const stack = slot.item.stack ?? 1;
    const bw = slot.x1 - slot.x0;
    let impIndex = -1;
    let localMin = new Vector3(-bw / 2, 0, -level.depth);
    let localMax = new Vector3(bw / 2, Math.min(level.clearance, h * stack + 0.01), 0.01);

    if (pk) {
      const shape = PRODUCE[pk.slice(2)]!;
      const bin = binsByKey.get(`${slot.shelfId}/${slot.level}/${slot.slot}`);
      const tints = shape.tints.map((t) => tintRGB(t));
      // procedural types borrow a photoscan's skin (iBody.w = atlas tile + 1; 0 = none)
      const skinTile = shape.skinScan && scans ? (scans.tiles.get(shape.skinScan) ?? -1) + 1 : 0;
      const sk = shape.skin;
      // surfY: world height of the pile surface over this piece, invH: 1 / piece height; the material
      // darkens what lies below the surface (light inside a pile only leaks through the gaps)
      const unitData = (
        r: () => number,
        occl: number,
        surfY: number,
        invH: number,
        shade = 1,
      ): number[] => {
        const t = tints[Math.floor(r() * tints.length)]!;
        // value jitter per piece, plus a small hue drift (riper / greener pieces)
        // (wider than a render farm would pick: real crates mix lots, ripeness and sun-side colour)
        const b = 0.84 + r() * 0.24;
        const hue = (r() - 0.5) * 0.14;
        return [
          sk.bump,
          sk.freq,
          sk.warp,
          sk.speck,
          shape.rough,
          sk.mottle,
          invH,
          hl,
          t[0] * b * (1 + hue),
          t[1] * b,
          t[2] * b * (1 - hue),
          skinTile,
          Math.min(1, shade),
          r() * 100,
          occl,
          surfY,
        ];
      };
      // footprint of one item as it lies: [along X, height, along Z]
      const foot: V3 = shape.lying ? [w, w, h] : [w, h, d];
      const itemLocal = (
        x: number,
        y: number,
        z: number,
        r: () => number,
        tilt: number,
      ): Matrix4 => {
        const sj = 0.9 + r() * 0.18;
        L.makeTranslation(x, y, z);
        R.makeRotationY(shape.lying ? (r() - 0.5) * 0.5 : r() * Math.PI * 2);
        L.multiply(R);
        if (tilt)
          L.multiply(R.makeRotationX((r() - 0.5) * tilt)).multiply(
            R.makeRotationZ((r() - 0.5) * tilt),
          );
        if (shape.lying) {
          // mesh Y (length) -> along Z, resting on its side
          L.multiply(T.makeTranslation(0, w / 2, h / 2)).multiply(R.makeRotationX(-Math.PI / 2));
        }
        return L.multiply(SC.makeScale(sj, sj * (0.94 + r() * 0.12), sj));
      };
      const netHex = bin ? NET_BAGS[pk.slice(2)] : undefined;
      const bagged =
        !!netHex &&
        (slot.shelfId.startsWith('PW') ||
          hashStr(`${slot.shelfId}/${slot.level}/${slot.slot}`) % 2 === 0);
      if (bin && bagged) {
        // net bags lying in the crate (rule 8: produce is sold bagged too): two bags side by side along
        // the crate, a third across them on top; each bag is a tight bundle of the same scan pieces
        // (instanced like a pile) inside a knitted net shell
        const C = new Matrix4().set(
          ...(bin.m.slice(0, 4) as [number, number, number, number]),
          ...(bin.m.slice(4, 8) as [number, number, number, number]),
          ...(bin.m.slice(8, 12) as [number, number, number, number]),
          0,
          0,
          0,
          1,
        );
        const [BW, BH, BD] = bin.size;
        const f = Math.max(foot[0], foot[2]);
        const ih = foot[1];
        const nL = Math.max(2, Math.min(5, Math.round((BD * 0.74) / f)));
        const sp = f * 0.9;
        const bagL = (nL - 1) * sp + f;
        const bagW = Math.min(BW * 0.5, 2 * sp * 0.95 + f * 0.6);
        const bagH = ih * 1.5;
        const nc = new Color(netHex);
        const bagAt = (x: number, y: number, z: number, yaw: number, roll: number): void => {
          const B = C.clone()
            .multiply(T.makeTranslation(x, y, z))
            .multiply(R.makeRotationY(yaw))
            .multiply(SC.makeRotationZ(roll));
          const top = tmpV.set(0, bagH * 0.5, 0).applyMatrix4(B).y;
          // bottom layer: two columns along the bag; top layer: one column in their hollows
          for (let layer = 0; layer < 2; layer++) {
            const n = layer ? nL - 1 : nL;
            const cols = layer ? 1 : 2;
            for (let i = 0; i < n; i++)
              for (let c = 0; c < cols; c++) {
                const px = cols > 1 ? (c - 0.5) * sp * 0.95 : 0;
                const pz = (i - (n - 1) / 2) * sp;
                const py = -bagH / 2 + 0.002 + layer * ih * 0.52;
                pushUnit(
                  B.clone().multiply(
                    itemLocal(
                      px + (rnd() - 0.5) * f * 0.12,
                      py,
                      pz + (rnd() - 0.5) * f * 0.12,
                      rnd,
                      0.9,
                    ),
                  ),
                  unitData(rnd, 1, top, 1 / ih, 0.82 + layer * 0.1),
                  0,
                  false,
                  bi,
                );
              }
          }
          const S2 = B.clone().multiply(
            SC.makeScale(bagW / 2 + 0.003, bagH / 2 + 0.004, bagL / 2 + f * 0.08),
          );
          bagM.push(...S2.elements);
          const k = 0.88 + rnd() * 0.2;
          bagD.push(0, 0, 0, 0, 0, 0, 0, 0, nc.r * k, nc.g * k, nc.b * k, 22, 1, 13, 0, 0);
        };
        const fy = bin.floorY + bagH / 2;
        const half = Math.min(BW / 4, bagW / 2 + 0.004);
        const flip = (): number => (rnd() < 0.5 ? 0 : Math.PI);
        bagAt(-half, fy, (rnd() - 0.5) * 0.02, flip() + (rnd() - 0.5) * 0.08, (rnd() - 0.5) * 0.12);
        bagAt(half, fy, (rnd() - 0.5) * 0.02, flip() + (rnd() - 0.5) * 0.08, (rnd() - 0.5) * 0.12);
        // on top, lying across (or diagonally where the crate is too narrow for the bag)
        const across = bagL + f * 0.2 < BW ? Math.PI / 2 : 0.55;
        bagAt(
          (rnd() - 0.5) * 0.03,
          fy + bagH * 0.78,
          (rnd() - 0.5) * BD * 0.2,
          (rnd() < 0.5 ? 1 : -1) * across + (rnd() - 0.5) * 0.25,
          (rnd() - 0.5) * 0.1,
        );
        localMin = new Vector3(-BW / 2, bin.floorY, -BD / 2);
        localMax = new Vector3(BW / 2, bin.floorY + BH + bagH, BD / 2);
        M.copy(C);
      } else if (bin) {
        // crate pile (rule 8): items hex-packed and nestled into each other on a dome that rises from just
        // under the rim to a heap above it, a second layer on the crown, a dark pile surface underneath
        const C = new Matrix4().set(
          ...(bin.m.slice(0, 4) as [number, number, number, number]),
          ...(bin.m.slice(4, 8) as [number, number, number, number]),
          ...(bin.m.slice(8, 12) as [number, number, number, number]),
          0,
          0,
          0,
          1,
        );
        const [BW, BH, BD] = bin.size;
        const ih = foot[1];
        // touching, not interpenetrating (intersection seams read as cracks)
        const nest = shape.nest ?? 1.05;
        let fx = foot[0] * nest;
        let fz = foot[2] * nest;
        const heap = Math.min(0.07, ih * 0.9);
        const dome = (x: number, z: number): number => {
          const a = Math.max(0, 1 - Math.pow((2 * x) / BW, 2));
          const b = Math.max(0, 1 - Math.pow((2 * z) / BD, 2));
          return Math.pow(a * b, 0.55);
        };
        // pile surface (top of the pieces) at (x, z)
        const H = (x: number, z: number): number =>
          bin.floorY + BH * 0.88 + heap * dome(x, z) + 0.006 * vnoise(x * 30, z * 30, bi, 7);
        // fill wall to wall: round the counts, then stretch the spacing a little to fit
        const nx = Math.max(1, Math.round(BW / fx - 0.1));
        fx = Math.max(fx * 0.92, Math.min(fx * 1.12, BW / nx));
        const nz = Math.max(1, Math.round(BD / (fz * 0.866) - 0.1));
        fz = Math.max(fz * 0.92, Math.min(fz * 1.12, BD / nz / 0.866));
        const rz = fz * 0.866;
        const ox = (BW - nx * fx) / 2;
        const oz = (BD - nz * rz) / 2;
        const place = (x: number, z: number, lift: number, tilt: number): void => {
          x = Math.max(-BW / 2 + fx * 0.48, Math.min(BW / 2 - fx * 0.48, x));
          z = Math.max(-BD / 2 + fz * 0.48, Math.min(BD / 2 - fz * 0.48, z));
          // the mesh origin is its bottom: sink each piece so its top meets the pile surface
          const y = H(x, z) - ih * (0.92 - lift);
          const surf = tmpV.set(x, H(x, z) + lift * ih * 0.5, z).applyMatrix4(C).y;
          // pieces along the crate walls sit lower than the rim and in the walls' shade
          const wall = Math.min(BW / 2 - Math.abs(x), BD / 2 - Math.abs(z));
          const shade = 0.7 + 0.3 * Math.min(1, wall / (Math.min(fx, fz) * 1.2)) + lift * 0.1;
          pushUnit(
            C.clone().multiply(itemLocal(x, y, z, rnd, tilt + (shape.tumble ?? 0))),
            unitData(rnd, 1, surf, 1 / ih, shade),
            0,
            false,
            bi,
          );
        };
        for (let iz = 0; iz < nz; iz++) {
          const stag = iz % 2 ? 0.5 : 0;
          for (let ix = 0; ix < nx - (stag ? 1 : 0); ix++) {
            const x = -BW / 2 + ox + fx * (ix + 0.5 + stag) + (rnd() - 0.5) * fx * 0.1;
            const z = -BD / 2 + oz + rz * (iz + 0.5) + (rnd() - 0.5) * rz * 0.1;
            place(x, z, 0, 0.5);
          }
        }
        // second layer in the hollows of the crown (where the heap is high), tilted more
        for (let iz = 0; iz < nz - 1; iz++)
          for (let ix = 0; ix < nx - 1; ix++) {
            // centre of a triangle of three pieces below: sits 0.6 of a piece higher
            const x = -BW / 2 + ox + fx * (ix + 1 + (iz % 2 ? 0.5 : 0)) + (rnd() - 0.5) * fx * 0.08;
            const z = -BD / 2 + oz + rz * (iz + 0.5 + 1 / 3) + (rnd() - 0.5) * rz * 0.08;
            if (dome(x, z) < 0.5 || rnd() < 0.3) continue;
            place(x, z, 0.62, 0.8);
          }
        // pile surface below the pieces: the dark gaps between them (hides the empty crate)
        const mc = moundColor(pk.slice(2));
        // deep crevices: a fraction of the skin colour, greyed (the light inside a pile is neutral, dim)
        const gap = (c: V3, k: number): V3 => {
          const y = (c[0] + c[1] + c[2]) / 3;
          return [
            0.07 * k * (y + (c[0] - y) * 0.6),
            0.07 * k * (y + (c[1] - y) * 0.6),
            0.07 * k * (y + (c[2] - y) * 0.6),
          ];
        };
        const base = mound.pos.length / 3;
        const GX = 7;
        const GZ = 9;
        const v = new Vector3();
        for (let j = 0; j <= GZ; j++)
          for (let i = 0; i <= GX; i++) {
            const x = -BW / 2 + (BW * i) / GX;
            const z = -BD / 2 + (BD * j) / GZ;
            v.set(x, H(x * 0.94, z * 0.94) - ih * 1.02, z).applyMatrix4(C);
            mound.pos.push(v.x, v.y, v.z);
            const n = 0.75 + 0.25 * vnoise(x * 40, z * 40, bi, 3);
            mound.col.push(...gap(mc, n), 1);
          }
        for (let j = 0; j < GZ; j++)
          for (let i = 0; i < GX; i++) {
            const a = base + j * (GX + 1) + i;
            mound.idx.push(a, a + GX + 1, a + 1, a + 1, a + GX + 1, a + GX + 2);
          }
        localMin = new Vector3(-BW / 2, bin.floorY, -BD / 2);
        localMax = new Vector3(BW / 2, bin.floorY + BH + heap + 0.02, BD / 2);
        M.copy(C);
      } else {
        // loose produce on a chiller deck: a jittered bed, round items get a partial second layer in
        // the hollows where the deck leaves room (piles, not a grid)
        const len = foot[2];
        const nrows = shape.lying ? Math.max(1, Math.floor((rows * d) / len)) : rows;
        const layers = shape.lying || foot[1] * 1.7 < level.clearance - 0.03 ? 2 : 1;
        const cw = shape.lying ? w * 1.02 : w * 0.96 + UNIT_GAP;
        const rl = shape.lying ? len + ROW_GAP : len * 0.9;
        for (let L2 = 0; L2 < layers; L2++)
          for (let r = 0; r < nrows - (L2 && !shape.lying ? 1 : 0); r++)
            for (let f = 0; f < facings - (L2 ? 1 : 0); f++) {
              if (L2 && !shape.lying && rnd() < 0.35) continue;
              const stag = !shape.lying && r % 2 ? 0.25 : 0;
              const x =
                -bw / 2 +
                cw * (f + 0.5 + L2 * 0.5 + stag) +
                (rnd() - 0.5) * cw * (shape.lying ? 0.06 : 0.18);
              const z =
                -(r * rl + len / 2 + (L2 && !shape.lying ? rl * 0.5 : 0)) -
                0.004 +
                (rnd() - 0.5) * rl * 0.12;
              const y = L2 * foot[1] * (shape.lying ? 0.8 : 0.62);
              pushUnit(
                M.clone().multiply(
                  itemLocal(Math.min(bw / 2 - cw * 0.45, x), y, z, rnd, shape.lying ? 0.15 : 0.3),
                ),
                unitData(
                  rnd,
                  0.6,
                  tmpV
                    .set(x, foot[1] * (layers > 1 ? (shape.lying ? 1.3 : 1.25) : 0.9), z)
                    .applyMatrix4(M).y,
                  1 / foot[1],
                ),
                L2 ? 0 : r,
                false,
                bi,
              );
            }
      }
    } else {
      const arch: Archetype = ARCHETYPES[p.pack]!;
      const ref = refSize.get(p.pack)!;
      const bs = buildSize(p);
      const sc: V3 = [bs[0] / ref[0], bs[1] / ref[1], bs[2] / ref[2]];
      const flat = p.lay === 'flat' && (p.pack === 'pillow_chips' || p.pack === 'sachet');
      // clear packs: tint = liquid (oil defaults to golden), else the plastic/glass; dark liquids are opaque-ish
      const liquid = p.label.liquid ?? (p.pack === 'oil_bottle' ? OIL : undefined);
      const body = arch.mat.clear
        ? lin(liquid ?? p.label.pet ?? p.label.glass, '#8fa3ab')
        : lin(bodyColor(p), '#cccccc');
      const lum = 0.2126 * body[0] + 0.7152 * body[1] + 0.0722 * body[2];
      const clearOp = arch.mat.clear
        ? Math.min(0.9, arch.mat.clear.opacity + (liquid ? 0.12 + 0.5 * (1 - Math.sqrt(lum)) : 0))
        : 1;
      // caps: mostly the brand ink, some products use a stock colour from the closure supplier
      const capHex = CAPS[hashStr(p.id) % CAPS.length] ?? p.label.fg;
      const cap = lin(arch.mat.clear || p.pack === 'bottle_hdpe' ? capHex : p.label.fg, '#808080');
      const lab = entry?.label ?? [0, 0, 0, 0];
      const topLevel = level.level === Math.max(...shelf.levels.map((l) => l.level));
      const free = level.clearance - h * stack;
      const openAbove = topLevel ? 1 : 0.45 + 0.4 * Math.min(1, Math.max(0, free / 0.25));
      const dNeed = rows * d + (rows - 1) * ROW_GAP;
      const slack = Math.max(0, level.depth - dNeed);
      // which front units are missing (sold out look), only where a unit stands behind
      const gaps = new Set<number>();
      if (rows > 1 && facings > 2 && rnd() < 0.3) {
        gaps.add(Math.floor(rnd() * facings));
        if (rnd() < 0.4) gaps.add(Math.floor(rnd() * facings));
      }
      for (let f = 0; f < facings; f++) {
        const pull = slack > 0.004 && rnd() < 0.35 ? rnd() * Math.min(slack, 0.02) : 0;
        for (let r = 0; r < rows; r++) {
          for (let k = 0; k < stack; k++) {
            if (r === 0 && gaps.has(f) && k === stack - 1) continue;
            const x = -bw / 2 + w / 2 + f * (w + UNIT_GAP) + (rnd() - 0.5) * 0.003;
            const z = -(pull + r * (d + ROW_GAP) + d / 2) + (rnd() - 0.5) * 0.003;
            const y = k * (h + 0.0008) + 0.0004;
            const yaw = ((rnd() - 0.5) * 3 * Math.PI) / 180;
            L.makeTranslation(x, y, z).multiply(R.makeRotationY(yaw));
            if (flat)
              L.multiply(T.makeTranslation(0, h / 2, d / 2)).multiply(
                R.makeRotationX(-Math.PI / 2),
              );
            L.multiply(SC.makeScale(sc[0], sc[1], sc[2]));
            const shade = Math.max(0.72, 1 - r * 0.07) * (topLevel ? 1 : 0.9);
            pushUnit(
              M.clone().multiply(L),
              [
                ...lab,
                cap[0],
                cap[1],
                cap[2],
                hl,
                body[0],
                body[1],
                body[2],
                clearOp,
                shade,
                rnd() * 100,
                openAbove,
                1,
              ],
              r,
              r === 1 && gaps.has(f),
              bi,
            );
          }
        }
      }
      // far card: front print repeated facings x stack
      if (entry && !(shelf.tilt ?? 0) && h * stack >= 0.06) {
        const ch = h * stack;
        const local = new Matrix4()
          .makeTranslation(0, ch / 2, 0.0015)
          .multiply(SC.makeScale(bw, ch, 1));
        const wm = M.clone().multiply(local);
        impIndex = impM.length / 16;
        impM.push(...wm.elements);
        impD.push(...entry.impostor, 0, 0, 0, hl, 0, 0, 0, 1, 0.97, 0, facings, stack);
      }
      // contact shadow under the block
      const used = Math.min(level.depth, dNeed + 0.01);
      const bl = new Matrix4()
        .makeTranslation(0, 0.0012, -used / 2)
        .multiply(R.makeRotationX(-Math.PI / 2))
        .multiply(SC.makeScale(bw + 0.024, used + 0.024, 1));
      blobM.push(...M.clone().multiply(bl).elements);
      blobD.push(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.72, 0, bw / 2 + 0.012, used / 2 + 0.012);
      // the ceiling LEDs sit over the aisle, so packs throw a soft shadow back across the deck behind
      // them; where the packs reach the back panel the shadow climbs the panel instead (rule 5)
      const packH = Math.min(level.clearance, h * stack);
      const room = level.depth - used;
      const tail = Math.min(room - 0.004, Math.max(0.05, packH * 0.6));
      if (tail > 0.02) {
        const tl = new Matrix4()
          .makeTranslation(0, 0.0011, -used - tail / 2 + 0.006)
          .multiply(R.makeRotationX(-Math.PI / 2))
          .multiply(SC.makeScale(bw + 0.03, tail + 0.012, 1));
        blobM.push(...M.clone().multiply(tl).elements);
        blobD.push(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.42, 1, bw / 2 + 0.015, tail / 2 + 0.006);
      }
      if (room < 0.08) {
        const wh = Math.min(level.clearance, packH * 0.9 + 0.04);
        const wl = new Matrix4()
          .makeTranslation(0, wh / 2, -level.depth + 0.002)
          .multiply(SC.makeScale(bw + 0.04, wh, 1));
        blobM.push(...M.clone().multiply(wl).elements);
        blobD.push(
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0.38 * (1 - room / 0.08),
          1,
          bw / 2 + 0.02,
          wh / 2,
        );
      }
    }

    // price card on the shelf edge
    if (level.tag && entry) {
      const fe = new Vector3(slot.matrix[12], slot.matrix[13], slot.matrix[14]);
      const tilt = shelf.tilt ?? 0;
      if (tilt) {
        // front edge point of the untilted frame at this x
        fe.set(shelf.origin[0], level.y, shelf.origin[2])
          .addScaledVector(new Vector3(...shelf.normal), -level.inset)
          .addScaledVector(new Vector3(...shelf.along), (slot.x0 + slot.x1) / 2);
      }
      const n = new Vector3(...shelf.normal);
      const a = new Vector3(...shelf.along);
      fe.addScaledVector(n, level.tag[0] + (slot.slot % 2) * 0.0004).add(
        tmpV.set(0, level.tag[1], 0),
      );
      // big, readable cards: A6-ish on the produce crates, 60-90 mm on shelf rails
      const big = shelf.kind === 'produce_table';
      const tw = big ? 0.2 : Math.min(0.09, Math.max(0.06, bw * 0.9));
      const th = tw * 0.5;
      // produce: hung proud of the crate rail (in front of its lip), not tucked behind it
      if (big) fe.addScaledVector(n, 0.035).y -= 0.03;
      const tm = new Matrix4()
        .makeBasis(a, new Vector3(0, 1, 0), n)
        .setPosition(fe)
        .multiply(SC.makeScale(tw, th, 1));
      tagM.push(...tm.elements);
      tagD.push(...entry.tag, 0, 0, 0, hl, 0, 0, 0, 1, 1, 0, 1, 1);
      tagIds.push(p.id);
    }

    // block record (centre, pick box)
    const c = localMin.clone().add(localMax).multiplyScalar(0.5);
    blocks.push({
      productId: p.id,
      center: c.clone().applyMatrix4(M),
      radius: localMax.clone().sub(localMin).length() / 2,
      produce: !!pk,
      u0,
      u1: units.n,
      rows,
      low: level.y < 1.1,
      kind,
      impostor: impIndex,
      s0,
      s1: bagM.length / 16,
      inv: M.clone().invert(),
      bmin: localMin,
      bmax: localMax,
    });
  }

  // ---- produce layers sized to the piles just built
  const unitsPerKind = new Map<number, number>();
  for (const b of blocks) unitsPerKind.set(b.kind, (unitsPerKind.get(b.kind) ?? 0) + b.u1 - b.u0);
  for (const pp of producePending) {
    const n = unitsPerKind.get(pp.kind) ?? 0;
    // a photoscan of this type (or of its nearest type, recoloured) replaces the procedural mesh
    const scan = scanMat ? scans!.geos.get(pp.k.slice(2)) : undefined;
    const geo = (lod: ProduceLod): BufferGeometry =>
      scan ? fitToSize(scan[lod]!, pp.sz) : produceGeometry(pp.shape.build(pp.sz, lod));
    const mat = scan ? scanMat! : prodMat;
    kinds[pp.kind]!.lods = [
      new Layer(geo(0), mat, Math.max(1, Math.min(n, 4000)), `produce-${pp.k}-lod0`),
      new Layer(geo(1), mat, Math.max(1, Math.min(n, 9000)), `produce-${pp.k}-lod1`),
      new Layer(geo(2), mat, Math.max(1, Math.min(n, 9000)), `produce-${pp.k}-lod2`),
    ];
  }
  for (const k of kinds) for (const l of k.lods) group.add(l.mesh);

  // ---- static layers: tags, contact shadows, mounds
  const staticLayer = (
    geo: BufferGeometry,
    mat: Material,
    m: number[],
    d: number[],
    name: string,
  ): Layer => {
    const n = m.length / 16;
    const l = new Layer(geo, mat, Math.max(1, n), name);
    l.mats.set(m);
    l.data.set(d);
    l.count = n;
    l.commit();
    group.add(l.mesh);
    return l;
  };
  const tags = staticLayer(quadGeometry(), tagMaterial(tex), tagM, tagD, 'price-tags');
  const bagLayer = new Layer(netBagGeometry(), netMaterial(), Math.max(1, bagM.length / 16), 'net-bags');
  group.add(bagLayer.mesh);
  const bagMats = new Float32Array(bagM);
  const bagData = new Float32Array(bagD);
  const blobs = staticLayer(quadGeometry(), contactMaterial(), blobM, blobD, 'contact-shadows');
  blobs.mesh.receiveShadow = false;
  blobs.mesh.renderOrder = 1;
  // clear packs (PET/glass shells, depthWrite off) must blend after the shadow quads behind them,
  // or the quads are painted over the liquid
  for (const k of kinds)
    for (const l of k.lods) if (Array.isArray(l.mesh.material)) l.mesh.renderOrder = 2;
  const impLayer = new Layer(
    quadGeometry(),
    impostorMaterial(tex),
    Math.max(1, impM.length / 16),
    'impostors',
  );
  group.add(impLayer.mesh);
  const impMats = new Float32Array(impM);
  const impData = new Float32Array(impD);

  if (mound.idx.length) {
    const mg = produceGeometry(mound);
    // the gaps between pieces: diffuse from the probes only (no env diffuse on top), matte
    const mm = withEnvDiffuse(new MeshStandardNodeMaterial(), probeWeight.oneMinus());
    mm.colorNode = vertexColor().rgb;
    mm.roughnessNode = float(0.9);
    mm.emissiveNode = vertexColor().rgb.mul(probeIrradiance(normalWorld));
    const mesh = new Mesh(mg, mm);
    mesh.name = 'produce-mounds';
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  loadMark('units-built');
  onProgress?.(0.25);
  // the scene and the initialised renderer (precompile needs the device) come from loadProducts
  const { scene, camera } = await ctxP;
  // ---- compile every pipeline up front, off the frame path (WebGPU creates pipelines synchronously on
  // first draw, which starves requestAnimationFrame for seconds; LOD layers would otherwise stall on
  // their first appearance while walking)
  // (compiled for the pass the display actually draws with: post render target + MRT layout)
  const compileRoot = new Group();
  compileRoot.add(group);
  loadMark('products-compile-start');
  // parallel: next to the cart compile (queued compiles would wait for it)
  await precompile(compileRoot, (f) => onProgress?.(0.25 + 0.75 * f), true);
  loadMark('products-compiled');
  onProgress?.(1);
  scene.add(group);
  const scanUpgrade = scanMat
    ? () =>
        void scans!.upgrade((a, nr) => {
          const [oa, on] = [scans!.albedo, scans!.nr];
          setScanTextures(a, nr);
          window.setTimeout(() => (oa.dispose(), on.dispose()), 2000);
          loadMark('produce-scans-upgraded');
        })
    : null;
  afterReadyTask = scanUpgrade;
  if (atlas.upgrade) {
    const up = atlas.upgrade;
    afterReadyTask = () => {
      scanUpgrade?.();
      // the 1024 first-load atlas -> 2048 (phones and the low tier) or the 4096 bake (desktop)
      void up(qualityTier.peek() !== 'low').then((big) => {
        if (!big) return;
        setAtlasTexture(big.tex);
        // the old texture is released once the bindings have moved to the new one
        window.setTimeout(() => tex.dispose(), 2000);
        loadMark('atlas-upgraded');
        addSceneNote(`atlas ${big.size}`);
      });
    };
  }

  // ---- highlight (recipes/search)
  const applyHighlight = (ids: Set<string>): void => {
    for (let b = 0; b < blocks.length; b++) {
      const blk = blocks[b]!;
      const on = ids.has(blk.productId) ? 1 : 0;
      for (let i = blk.u0; i < blk.u1; i++) units.data[i * S + 7] = on;
      if (blk.impostor >= 0) impData[blk.impostor * S + 7] = on;
    }
    tagIds.forEach((id, t) => (tags.data[t * S + 7] = ids.has(id) ? 1 : 0));
    tags.commit();
    dirty = true;
  };

  // ---- LOD rebuild (density < 1 on the low tier: shallower rows and shorter LOD radii, ~70 % instances)
  let density = 1;
  let near0 = NEAR0;
  let mid0 = MID0;
  let budget = TRI_BUDGET;
  let rowsNear = MAX_ROWS_NEAR;
  let rowsNear0 = MAX_ROWS_NEAR;
  /** Budget squeeze beyond the minimum LOD radii (0 = none, 1-3 see rebuild). */
  let squeeze = 0;
  /** Last budget resort: produce LOD radii scale (LOD1->2 radius first, down to 0.5; then LOD0->1, to 0.6). */
  let pMid = 1;
  let pNear = 1;
  let near = NEAR0;
  let mid = MID0;
  let dirty = true;
  let lastBuild = -1;
  const lastPos = new Vector3(1e9, 0, 0);
  const lastDir = new Vector3();
  const dir = new Vector3();
  const frustum = new Frustum();
  const pv = new Matrix4();
  let productTris = 0;

  const visible = (b: Block, dist: number): boolean => {
    if (dist < b.radius + 0.6) return true;
    const margin = b.radius + 0.4 + dist * 0.12;
    for (const pl of frustum.planes) if (pl.distanceToPoint(b.center) < -margin) return false;
    return true;
  };

  const rebuild = (): void => {
    camera.updateMatrixWorld();
    pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(pv);
    const cam = camera.getWorldPosition(tmpV);
    for (const k of kinds) for (const l of k.lods) l.reset();
    impLayer.reset();
    bagLayer.reset();
    // squeeze 3: produce piles beyond 12 m dropped, card-less far packs (trays, flat packs) front row only
    const produceFar = squeeze >= 3 ? 12 : PRODUCE_FAR;
    const farRows = squeeze >= 3 ? 1 : 3;
    for (const b of blocks) {
      const dist = cam.distanceTo(b.center);
      if (b.produce) {
        if (dist > produceFar || !visible(b, dist)) continue;
        // produce keeps its anatomy a little further out than packs (piles are seen from above, close)
        const pl = kinds[b.kind]!.lods;
        const layer =
          pl[
            dist < Math.max(near * 1.15, 1.6) * pNear ? 0 : dist < Math.max(mid, 4.5 * pMid) ? 1 : 2
          ]!;
        for (let i = b.u0; i < b.u1; i++) layer.push(units.mats, units.data, i);
        for (let i = b.s0; i < b.s1; i++) bagLayer.push(bagMats, bagData, i);
        continue;
      }
      if (dist >= mid) {
        if (b.impostor >= 0) impLayer.push(impMats, impData, b.impostor);
        else if (dist < produceFar && visible(b, dist)) {
          // low/flat packs on tilted racks: no card (it would be a sliver); front rows as LOD1 mesh
          const l1 = kinds[b.kind]!.lods[1]!;
          for (let i = b.u0; i < b.u1; i++)
            if (units.row[i]! < farRows) l1.push(units.mats, units.data, i);
        }
        continue;
      }
      if (!visible(b, dist)) continue;
      const k = kinds[b.kind]!;
      const isNear = dist < near;
      // squeeze 1: tall packs show one row near; squeeze 2: near packs use the light LOD as well
      const maxRow = isNear ? (b.low ? rowsNear : squeeze >= 1 ? 1 : 2) : 1;
      for (let i = b.u0; i < b.u1; i++) {
        const r = units.row[i]!;
        if (r >= maxRow && !(units.behindGap[i] && r < maxRow + 1)) continue;
        const lod = isNear && r === 0 && squeeze < 2 ? 0 : 1;
        if (!k.lods[lod]!.push(units.mats, units.data, i))
          k.lods[1]!.push(units.mats, units.data, i);
      }
    }
    productTris = impLayer.count * 2 + tags.count * 2 + bagLayer.count * bagLayer.tris;
    for (const k of kinds)
      for (const l of k.lods) {
        l.commit();
        productTris += l.count * l.tris;
      }
    impLayer.commit();
    bagLayer.commit();
    // adapt the LOD radii (then the near row depth) to the triangle budget
    const nearMin = 1.4 * density;
    const midMin = 3.5 * density;
    if (productTris > budget) {
      if (near > nearMin || mid > midMin) {
        near = Math.max(nearMin, near * 0.88);
        mid = Math.max(midMin, mid * 0.9);
      } else if (rowsNear > 1) rowsNear--;
      else if (squeeze < 3) squeeze++;
      else if (mid > 1.6)
        mid = Math.max(1.6, mid * 0.85); // then far cards come closer
      else if (pMid > 0.4)
        pMid = Math.max(0.4, pMid * 0.85); // then produce piles drop to lighter LODs
      else if (pNear > 0.45) pNear = Math.max(0.45, pNear * 0.9);
      else return finishRebuild();
      dirty = true;
    } else if (productTris < budget * 0.6) {
      if (pNear < 1) pNear = Math.min(1, pNear * 1.05);
      else if (pMid < 1) pMid = Math.min(1, pMid * 1.05);
      else if (mid < midMin) mid = Math.min(midMin, mid * 1.05);
      else if (squeeze > 0) squeeze--;
      else if (rowsNear < rowsNear0) rowsNear++;
      else if (near < near0 || mid < mid0) {
        near = Math.min(near0, near * 1.06);
        mid = Math.min(mid0, mid * 1.05);
      }
    }
    finishRebuild();
  };
  function finishRebuild(): void {
    lastPos.copy(camera.getWorldPosition(tmpV));
    camera.getWorldDirection(lastDir);
  }

  onFrame((_dt, t) => {
    const cam = camera.getWorldPosition(tmpV);
    camera.getWorldDirection(dir);
    const moved =
      cam.distanceToSquared(lastPos) > 0.18 * 0.18 ||
      dir.dot(lastDir) < Math.cos((7 * Math.PI) / 180);
    if ((moved || dirty) && t - lastBuild > 0.08) {
      dirty = false;
      lastBuild = t;
      rebuild();
    }
  });
  rebuild();
  let tierNow: keyof typeof TIERS = 'high';
  const updateBudget = (): void => {
    budget = Math.max(
      60_000,
      Math.min(TRI_BUDGET * density ** 1.5, FRAME_TRIS[tierNow] - storeTris - FRAME_MARGIN),
    );
    dirty = true;
  };
  onStoreTris = updateBudget;
  updateBudget();
  onTierApplied((tier) => {
    tierNow = tier;
    produceDetail.value = tier === 'low' ? 0 : 1;
    density = TIERS[tier].density;
    near0 = NEAR0 * Math.sqrt(density);
    mid0 = MID0 * density;
    updateBudget();
    rowsNear0 = Math.max(2, Math.round(MAX_ROWS_NEAR * density));
    rowsNear = rowsNear0;
    near = Math.min(near, near0);
    mid = Math.min(mid, mid0);
    dirty = true;
  });

  effect(() => applyHighlight(new Set(highlightedIds.value)));

  // ---- picking: nearest block box hit within maxDist
  const ray = new Ray();
  const hit = new Vector3();
  const box = new Box3();
  const tmpM = new Matrix4();
  setPickImpl((raycaster: Raycaster, maxDist: number) => {
    let best: string | null = null;
    let bestD = maxDist;
    const o = raycaster.ray.origin;
    for (const b of blocks) {
      if (o.distanceTo(b.center) > maxDist + b.radius) continue;
      ray.copy(raycaster.ray).applyMatrix4(b.inv);
      box.min.copy(b.bmin);
      box.max.copy(b.bmax);
      if (!ray.intersectBox(box, hit)) continue;
      // back to world distance
      const wd = hit.applyMatrix4(tmpM.copy(b.inv).invert()).distanceTo(o);
      if (wd < bestD) {
        bestD = wd;
        best = b.productId;
      }
    }
    return best;
  });

  const counts = { units: units.n, blocks: blocks.length, tags: tags.count };
  addSceneNote(
    `products ${placed.length} sku, ${counts.blocks} blocks, ${counts.units} units, atlas ${atlas.size}px@${Math.round(atlas.density)}px/m`,
  );
  (window as unknown as { __havasProducts?: unknown }).__havasProducts = {
    counts,
    tris: () => productTris,
    /** Debug: product triangles per kind and LOD (largest first) plus the budget state. */
    breakdown: () => ({
      budget,
      squeeze,
      rowsNear,
      kinds: kinds
        .flatMap((k) =>
          k.lods.map((l, li) => [`${k.key}:${li}`, l.count, l.count * l.tris] as const),
        )
        .filter((e) => e[2] > 0)
        .sort((a, b) => b[2] - a[2])
        .slice(0, 8),
      impostors: impLayer.count,
    }),
    lod: () => ({ near, mid, density, pNear, pMid }),
    /** Debug: force LOD radii (e.g. setLod(0, 0) shows every block as its far card). */
    setLod: (n: number, m: number) => {
      near = n;
      mid = m;
      rebuild();
    },
    canvas: atlas.canvas,
    /** Debug: the products group (toggle layers by name). */
    group,
  };
}

export type { AtlasEntry };
