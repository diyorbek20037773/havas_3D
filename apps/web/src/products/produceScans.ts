/**
 * Photoscanned produce (CC0 Poly Haven scans rebaked by content/blender/produce_scans.py): per type three
 * LOD meshes in metres plus one atlas (albedo; normal xy + roughness). A quarter-resolution preview gates
 * the first frame; the full one streams in after the store is ready (upgrade()).
 */
import {
  BufferAttribute,
  BufferGeometry,
  LinearMipmapLinearFilter,
  NoColorSpace,
  SRGBColorSpace,
  TextureLoader,
  Texture,
} from 'three/webgpu';
import { bitmapFrom, take } from '../world/prefetch';

export const SCANS_BASE = '/assets/produce/';

interface LodInfo {
  verts: number;
  tris: number;
  /** Position quantisation box [min xyz, max xyz] (metres, three.js axes). */
  box: [[number, number, number], [number, number, number]];
  pos: number;
  nor: number;
  uv: number;
  idx: number;
}
interface ScanMeta {
  cols: number;
  rows: number;
  albedo: string;
  nr: string;
  albedoHalf: string;
  nrHalf: string;
  bin: string;
  types: Record<string, { scan: string; sizeM: [number, number, number]; lods: LodInfo[] }>;
}

export interface ProduceScans {
  /** LOD0..2 geometries per produce type, bottom at y = 0, centred on X/Z, in metres. */
  geos: Map<string, BufferGeometry[]>;
  /** Atlas tile of each type (row-major, `cols` x `rows`). */
  tiles: Map<string, number>;
  cols: number;
  rows: number;
  albedo: Texture;
  nr: Texture;
  /** Loads the full-resolution atlas; `swap` receives the new textures (call after the store is ready). */
  upgrade(swap: (albedo: Texture, nr: Texture) => void): Promise<void>;
}

const loader = new TextureLoader();
/** `early`: the prefetched half-resolution atlas, decoded off the main thread (it gates "ready"). */
function tex(url: string, srgb: boolean, early = false): Promise<Texture> {
  const tp = early
    ? take(url)
        .then(bitmapFrom)
        .then((b) => new Texture(b as unknown as HTMLImageElement))
    : loader.loadAsync(url);
  return tp.then((t) => {
    t.flipY = false; // the bake writes v = 1 - v_blender
    t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
    t.generateMipmaps = true;
    t.minFilter = LinearMipmapLinearFilter;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  });
}

/** Decodes the quantised blocks (int16 position over the box, int8 normal, uint16 uv) to float32. */
function geometry(bin: ArrayBuffer, l: LodInfo): BufferGeometry {
  const g = new BufferGeometry();
  const qp = new Int16Array(bin, l.pos, l.verts * 3);
  const qn = new Int8Array(bin, l.nor, l.verts * 3);
  const qu = new Uint16Array(bin, l.uv, l.verts * 2);
  const pos = new Float32Array(l.verts * 3);
  const nor = new Float32Array(l.verts * 3);
  const uv = new Float32Array(l.verts * 2);
  const [lo, hi] = l.box;
  for (let i = 0; i < l.verts * 3; i++) {
    const a = i % 3;
    pos[i] = lo[a]! + ((qp[i]! + 32768) / 65535) * (hi[a]! - lo[a]!);
    nor[i] = qn[i]! / 127;
  }
  for (let i = 0; i < l.verts * 2; i++) uv[i] = qu[i]! / 65535;
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(nor, 3));
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  g.setIndex(new BufferAttribute(new Uint16Array(bin, l.idx, l.tris * 3), 1));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/** Resolves null when the scans are not deployed (the procedural produce stays in use). */
export async function loadProduceScans(base = SCANS_BASE): Promise<ProduceScans | null> {
  try {
    const metaRes = await take(base + 'produce_scans.json');
    if (!metaRes.ok) return null;
    const meta = (await metaRes.json()) as ScanMeta;
    const [binRes, albedo, nr] = await Promise.all([
      take(base + meta.bin),
      tex(base + meta.albedoHalf, true, true),
      tex(base + meta.nrHalf, false, true),
    ]);
    if (!binRes.ok) return null;
    const bin = await binRes.arrayBuffer();
    const geos = new Map<string, BufferGeometry[]>();
    for (const [name, t] of Object.entries(meta.types))
      geos.set(
        name,
        t.lods.map((l) => geometry(bin, l)),
      );
    return {
      geos,
      tiles: new Map(Object.keys(meta.types).map((k, i) => [k, i])),
      cols: meta.cols,
      rows: meta.rows,
      albedo,
      nr,
      async upgrade(swap) {
        const [a, n] = await Promise.all([
          tex(base + meta.albedo, true),
          tex(base + meta.nr, false),
        ]);
        swap(a, n);
      },
    };
  } catch (e) {
    console.warn('produce scans unavailable', e);
    return null;
  }
}

/**
 * Copy of `g` scaled to the catalog size [w, h, d] (metres): the footprint matches (uniform scale by the
 * mean X/Z ratio, keeping the scan's own proportions), the height moves only halfway to the catalog height
 * (a scan stretched to an arbitrary box no longer looks like the fruit it was scanned from).
 */
export function fitToSize(
  g: BufferGeometry,
  size: readonly [number, number, number],
): BufferGeometry {
  const c = g.clone();
  const b = g.boundingBox!;
  const sx = b.max.x - b.min.x;
  const sy = b.max.y - b.min.y;
  const sz = b.max.z - b.min.z;
  const k = Math.sqrt((size[0] / sx) * (size[2] / sz));
  const ky = k * Math.sqrt(size[1] / (sy * k));
  c.scale(k, ky, k);
  c.computeBoundingBox();
  c.computeBoundingSphere();
  return c;
}
