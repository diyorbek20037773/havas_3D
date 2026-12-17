/**
 * Label atlas source for the runtime. Normally the content-time bake (`node content/run.mjs labels`
 * writes /assets/labels/atlas.json + atlas-{2048,4096}.webp): the app only downloads and decodes an
 * image off the main thread. The runtime generator runs for `?labels=runtime` (development) or when the
 * bake is missing or stale (its inputsHash differs from the current catalog/planogram/promos).
 */
import { CanvasTexture, SRGBColorSpace, Texture } from 'three/webgpu';
import { ATLAS_ACCENT, atlasColors, type Prepared } from '../atlasInputs';
import { buildAtlas, type AtlasEntry, type UVRect } from './atlas';
import { ATLAS_BASE as BASE, FIRST_ATLAS, preloadAtlas } from './preload';

export interface LoadedAtlas {
  tex: Texture;
  entries: Map<string, AtlasEntry>;
  size: number;
  density: number;
  source: 'baked' | 'runtime';
  /** Fetches the after-entry atlas: `full` = the 4096 bake (desktop, not on the low tier), else 2048;
   *  resolves with its texture and size (null if none). */
  upgrade: ((full: boolean) => Promise<{ tex: Texture; size: number } | null>) | null;
  canvas: OffscreenCanvas | HTMLCanvasElement | null;
}

interface BakedJson {
  inputsHash: string;
  size: number;
  density: number;
  images: Record<string, string>;
  entries: Record<string, { label: number[] | null; impostor: number[]; tag: number[] }>;
}

function setup(t: Texture): Texture {
  t.colorSpace = SRGBColorSpace;
  t.flipY = false;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

async function fetchTexture(url: string, pre?: Promise<Response>): Promise<Texture> {
  const r = await (pre ?? fetch(url));
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  // decoded off the main thread; flipY = false matches the atlas convention (v down)
  const bmp = await createImageBitmap(await r.blob(), {
    imageOrientation: 'none',
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  });
  return setup(new Texture(bmp as unknown as HTMLImageElement));
}

async function loadBaked(prep: Prepared, mobile: boolean): Promise<LoadedAtlas | null> {
  const pre = preloadAtlas();
  const r = await (pre?.json ?? fetch(`${BASE}atlas.json`));
  if (!r.ok) return null;
  const j = (await r.json()) as BakedJson;
  if (j.inputsHash !== prep.inputsHash) {
    console.warn(
      `baked label atlas is stale (${j.inputsHash} != ${prep.inputsHash}); run \`node content/run.mjs labels\``,
    );
    return null;
  }
  const entries = new Map<string, AtlasEntry>();
  for (const p of prep.placed) {
    const e = j.entries[p.id];
    if (!e) return null;
    entries.set(p.id, {
      label: e.label as UVRect | null,
      impostor: e.impostor as UVRect,
      tag: e.tag as UVRect,
    });
  }
  // §15: the 1024 downscale gates "ready" (0.15 MB on 4G); after entry 2048 (phones) or 4096 (desktop)
  const first = j.images['1024'] ?? j.images['2048'];
  if (!first) return null;
  const after = (full: boolean): [string, number] | null => {
    const f = full && !mobile && j.images['4096'];
    if (f) return [f, 4096];
    const m = j.images['2048'];
    return m && m !== first ? [m, 2048] : null;
  };
  const tex = await fetchTexture(BASE + first, first === FIRST_ATLAS ? pre?.small : undefined);
  const size = first === j.images['1024'] ? 1024 : 2048;
  return {
    tex,
    entries,
    size,
    density: (j.density * size) / j.size,
    source: 'baked',
    upgrade: (full) => {
      const a = after(full);
      return a
        ? fetchTexture(BASE + a[0]).then(
            (tex) => ({ tex, size: a[1] }),
            () => null,
          )
        : Promise.resolve(null);
    },
    canvas: null,
  };
}

export async function loadAtlas(prep: Prepared, mobile: boolean): Promise<LoadedAtlas> {
  const runtime =
    typeof location !== 'undefined' &&
    new URLSearchParams(location.search).get('labels') === 'runtime';
  if (!runtime) {
    try {
      const b = await loadBaked(prep, mobile);
      if (b) return b;
    } catch (e) {
      console.warn('baked label atlas failed, drawing at runtime', e);
    }
  }
  const atlas = await buildAtlas(prep.atlasInputs, {
    size: mobile ? 2048 : 4096,
    accent: ATLAS_ACCENT,
    colors: atlasColors,
  });
  return {
    tex: setup(new CanvasTexture(atlas.canvas as HTMLCanvasElement)),
    entries: atlas.entries,
    size: atlas.size,
    density: atlas.density,
    source: 'runtime',
    upgrade: null,
    canvas: atlas.canvas,
  };
}
