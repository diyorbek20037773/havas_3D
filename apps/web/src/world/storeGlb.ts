/**
 * Baked store (CLAUDE.md §9, stage 4): store.glb from the Blender pipeline (content/blender/export_gltf.py
 * + gltf-transform meshopt/WebP) with Cycles lightmaps on uv1, the store-interior HDR as the PMREM
 * environment and the irradiance probe grid for the (dynamic) products.
 *
 *   lightMap: lm_<atlas>.webp, sRGB-encoded E/pi / scale  ->  lightMapIntensity = pi * scale * LM_CALIBRATION
 *   environment: specular only on lightmapped surfaces (the lightmap already holds the diffuse light);
 *                full (diffuse + specular) on metals, glass and the other unbaked parts
 * Progressive (§15): store.glb (shell, floor, ceiling, gondolas, chillers, checkouts; 512 px textures) and
 * the half-resolution atlases gate "ready"; store_detail.glb (signs, chiller interiors, baskets, track
 * lights, vents) and the full atlases stream in after entry.
 */
import {
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  MeshStandardNodeMaterial,
  type Object3D,
  PMREMGenerator,
  SRGBColorSpace,
  TextureLoader,
  Texture,
  type WebGPURenderer,
} from 'three/webgpu';
import { withEnvDiffuse } from './envDiffuse';
import { bitmapFrom, readWithProgress, take } from './prefetch';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export const STORE_BASE = '/assets/store/';

/** Lightmap scale on top of the physical pi * scale (calibrated against the Blender renders). */
export const LM_CALIBRATION = 1.0;
/** Specular environment weight on lightmapped surfaces / full environment weight on unbaked parts. */
export const ENV_SPECULAR = 1.0;
export const ENV_UNBAKED = 1.0;

interface AtlasInfo {
  size: number;
  scale: number;
  files: { full: string; half?: string };
}

export interface StoreManifest {
  glb: string;
  /** Streamed after the store is enterable (export_gltf.py DETAIL_PREFIXES). */
  detail?: string;
  lightmaps: Record<string, AtlasInfo>;
  lightmapChannel: number;
  env?: { position: [number, number, number]; file: string; size: [number, number] } | null;
  probes?: string | null;
  objects: Record<string, string>;
}

function toBaked(src: MeshStandardMaterial): MeshStandardNodeMaterial {
  // reflections from the store HDR, diffuse only from the lightmap
  const m = withEnvDiffuse(new MeshStandardNodeMaterial(), 0);
  m.name = src.name;
  m.color.copy(src.color);
  m.map = src.map;
  m.roughness = src.roughness;
  m.roughnessMap = src.roughnessMap;
  m.metalness = src.metalness;
  m.metalnessMap = src.metalnessMap;
  m.normalMap = src.normalMap;
  m.normalScale.copy(src.normalScale);
  m.alphaMap = src.alphaMap;
  m.alphaTest = src.alphaTest;
  m.transparent = src.transparent;
  m.side = src.side;
  m.emissive.copy(src.emissive);
  m.emissiveMap = src.emissiveMap;
  m.emissiveIntensity = src.emissiveIntensity;
  return m;
}

const texLoader = new TextureLoader();
/** Half lightmaps gate "ready": prefetched, decoded off the main thread. Full ones (after ready) as before. */
function loadLightmap(url: string, early = false): Promise<Texture> {
  const tp = early
    ? take(url)
        .then(bitmapFrom)
        .then((b) => new Texture(b as unknown as HTMLImageElement))
    : texLoader.loadAsync(url);
  return tp.then((t) => {
    t.channel = 1;
    t.flipY = false; // glTF UV convention (export flips V)
    t.colorSpace = SRGBColorSpace;
    t.generateMipmaps = true;
    t.needsUpdate = true;
    return t;
  });
}

export interface BakedStore {
  group: Group;
  manifest: StoreManifest;
  /** Swaps the half-resolution lightmaps for the full ones (call after the store is ready). */
  upgradeLightmaps(): Promise<void>;
  /** Loads store_detail.glb (call after the store is ready), lets `compile` build its pipelines off-screen,
   *  then adds it to `group`; resolves to its triangle count. */
  loadDetail(compile?: (root: Object3D) => Promise<unknown>): Promise<number>;
  meshes: number;
  triangles: number;
}

export async function fetchStoreManifest(): Promise<StoreManifest | null> {
  try {
    const r = await take(STORE_BASE + 'store_manifest.json');
    if (!r.ok) return null;
    return (await r.json()) as StoreManifest;
  } catch {
    return null;
  }
}

export async function loadBakedStore(
  manifest: StoreManifest,
  onProgress?: (f: number) => void,
): Promise<BakedStore> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const atlasNames = Object.keys(manifest.lightmaps);
  const first = atlasNames.map((a) => {
    const info = manifest.lightmaps[a]!;
    return loadLightmap(STORE_BASE + (info.files.half ?? info.files.full), true);
  });
  const glbUrl = STORE_BASE + manifest.glb;
  const [gltf, ...lms] = await Promise.all([
    take(glbUrl).then(async (r) => {
      if (!r.ok) throw new Error(`${glbUrl}: ${r.status}`);
      return loader.parseAsync(await readWithProgress(r, onProgress), STORE_BASE);
    }),
    ...first,
  ]);
  const lmByAtlas = new Map<string, Texture>(atlasNames.map((a, i) => [a, lms[i]!]));
  const baked = new Map<string, MeshStandardNodeMaterial[]>();
  const group = new Group();
  group.name = 'store_baked';

  /** Lightmapped PBR on baked meshes, cheap glass, full environment on the rest. Returns triangles. */
  const prepare = (root: Group): { meshes: number; triangles: number } => {
    let triangles = 0;
    let meshes = 0;
    const all: Mesh[] = [];
    root.traverse((o) => {
      if ((o as Mesh).isMesh) all.push(o as Mesh);
    });
    for (const mesh of all) {
      const extras = (mesh.userData ?? {}) as { havas_lightmap?: string; havas_material?: string };
      const atlas =
        extras.havas_lightmap ||
        (mesh.parent?.userData as { havas_lightmap?: string } | undefined)?.havas_lightmap ||
        '';
      const key =
        extras.havas_material ??
        (mesh.parent?.userData as { havas_material?: string } | undefined)?.havas_material ??
        '';
      const src = mesh.material as MeshStandardMaterial;
      // grazing floor tiles, shelf edges and angled signs stay sharp (no smeared mip)
      for (const t of [src.map, src.normalMap, src.roughnessMap, src.emissiveMap])
        if (t) t.anisotropy = 8;
      if (atlas && lmByAtlas.has(atlas) && mesh.geometry.getAttribute('uv1')) {
        const m = toBaked(src);
        m.lightMap = lmByAtlas.get(atlas)!;
        m.lightMapIntensity = Math.PI * manifest.lightmaps[atlas]!.scale * LM_CALIBRATION;
        m.envMapIntensity = ENV_SPECULAR;
        mesh.material = m;
        const list = baked.get(atlas) ?? [];
        list.push(m);
        baked.set(atlas, list);
      } else if (key === 'glass' || key === 'acrylic') {
        // cheap glass: tinted, glossy, thin; no transmission pass (WebGPU cost) and no depth write
        const m = new MeshStandardNodeMaterial({
          color: new Color('#eef3f1'),
          roughness: 0.04,
          metalness: 0,
        });
        m.transparent = true;
        m.opacity = key === 'glass' ? 0.1 : 0.18;
        m.depthWrite = false;
        m.side = DoubleSide;
        mesh.material = m;
        mesh.renderOrder = 5;
      } else {
        src.envMapIntensity = ENV_UNBAKED;
        if (key === 'glass_dark') src.transparent = false;
      }
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      const idx = mesh.geometry.index;
      triangles += (idx ? idx.count : mesh.geometry.getAttribute('position').count) / 3;
      meshes++;
    }
    root.updateMatrixWorld(true);
    return { meshes, triangles };
  };

  const core = prepare(gltf.scene);
  group.add(gltf.scene);
  const store: BakedStore = {
    group,
    manifest,
    meshes: core.meshes,
    triangles: core.triangles,
    async upgradeLightmaps() {
      for (const a of atlasNames) {
        const info = manifest.lightmaps[a]!;
        if (!info.files.half) continue;
        const t = await loadLightmap(STORE_BASE + info.files.full);
        const old = lmByAtlas.get(a);
        for (const m of baked.get(a) ?? []) m.lightMap = t;
        lmByAtlas.set(a, t);
        old?.dispose();
      }
    },
    async loadDetail(compile) {
      if (!manifest.detail) return 0;
      const d = await loader.loadAsync(STORE_BASE + manifest.detail);
      const r = prepare(d.scene);
      await compile?.(d.scene);
      group.add(d.scene);
      store.meshes += r.meshes;
      store.triangles += r.triangles;
      return r.triangles;
    },
  };
  return store;
}

/** The Blender HDR of this store (equirect) prefiltered to a PMREM. */
export async function loadStoreEnvironment(
  renderer: WebGPURenderer,
  manifest: StoreManifest,
): Promise<Texture | null> {
  if (!manifest.env) return null;
  const hdr = await new HDRLoader().loadAsync(STORE_BASE + manifest.env.file);
  const pmrem = new PMREMGenerator(renderer);
  const rt = pmrem.fromEquirectangular(hdr);
  pmrem.dispose();
  hdr.dispose();
  return rt.texture;
}
