/**
 * Content-time label atlas bake (content/tools/bake_labels.mjs opens this page headless).
 * Runs the same generator as the runtime and hands back WebP images + UV rects, so the app only
 * downloads and decodes an image instead of drawing ~500 tiles of type on the main thread.
 */
import type { PlanogramFile, ShelvesFile } from '../../world/shelves';
import { ATLAS_ACCENT, atlasColors, prepare } from '../atlasInputs';
import type { CatalogProduct, PromoLite } from '../types';
import { buildAtlas } from './atlas';
import { fetchJson } from '../../data/fetchJson';

export interface BakeResult {
  inputsHash: string;
  size: number;
  density: number;
  entries: Record<string, { label: number[] | null; impostor: number[]; tag: number[] }>;
  images: Record<string, string>; // name -> base64 webp
}

function getJson<T>(url: string): Promise<T> {
  return fetchJson<T>(url);
}

async function toBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000)
    s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

async function bake(): Promise<BakeResult> {
  const [catalog, planogram, promoFile, shelves] = await Promise.all([
    getJson<{ products: CatalogProduct[] }>('/data/catalog.json'),
    getJson<PlanogramFile>('/data/planogram.json'),
    getJson<{ promos: PromoLite[] }>('/data/promos.json').catch(() => ({
      promos: [] as PromoLite[],
    })),
    getJson<ShelvesFile>('/data/shelves.json'),
  ]);
  const prep = prepare(catalog, planogram, promoFile.promos, shelves);
  const atlas = await buildAtlas(prep.atlasInputs, {
    size: 4096,
    accent: ATLAS_ACCENT,
    colors: atlasColors,
  });
  const src = atlas.canvas as OffscreenCanvas;
  const images: Record<string, string> = {};
  const q = Number(new URLSearchParams(location.search).get('q') ?? '0.9');
  images['atlas-4096.webp'] = await toBase64(
    await src.convertToBlob({ type: 'image/webp', quality: q }),
  );
  // UV rects are normalised, so the mobile/first-load atlas is a plain high-quality downscale
  const half = new OffscreenCanvas(2048, 2048);
  const hc = half.getContext('2d')!;
  hc.imageSmoothingQuality = 'high';
  hc.drawImage(src, 0, 0, 2048, 2048);
  images['atlas-2048.webp'] = await toBase64(
    await half.convertToBlob({ type: 'image/webp', quality: q }),
  );
  // first-load atlas (gates "ready" on 4G: ~0.15 MB); the 2048/4096 replace it after entry
  const quarter = new OffscreenCanvas(1024, 1024);
  const qc = quarter.getContext('2d')!;
  qc.imageSmoothingQuality = 'high';
  qc.drawImage(half, 0, 0, 1024, 1024);
  images['atlas-1024.webp'] = await toBase64(
    await quarter.convertToBlob({ type: 'image/webp', quality: q }),
  );
  const entries: BakeResult['entries'] = {};
  for (const [id, e] of atlas.entries)
    entries[id] = { label: e.label, impostor: e.impostor, tag: e.tag };
  return { inputsHash: prep.inputsHash, size: atlas.size, density: atlas.density, entries, images };
}

const w = window as unknown as { __bake?: Promise<BakeResult> };
w.__bake = bake();
